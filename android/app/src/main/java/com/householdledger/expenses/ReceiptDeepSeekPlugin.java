package com.householdledger.expenses;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "ReceiptDeepSeek")
public class ReceiptDeepSeekPlugin extends Plugin {
    private static final String API = "https://api.deepseek.com";
    private static final int MAX_REQUEST = 6_000_000;
    private static final int MAX_RESPONSE = 512_000;
    private final Map<String, PendingRequest> requests = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(3, 3, 15, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(12));
    private ReceiptKeyStore keys;

    @Override
    public void load() {
        keys = new ReceiptKeyStore(getContext().getApplicationContext());
        workers.allowCoreThreadTimeOut(true);
    }

    @PluginMethod
    public void settings(PluginCall call) {
        String account = account(call);
        if (account != null) call.resolve(configured(keys.contains(account)));
    }

    @PluginMethod
    public void removeKey(PluginCall call) {
        String account = account(call);
        if (account == null) return;
        if (keys.remove(account)) call.resolve(configured(false));
        else call.reject("Could not remove the DeepSeek key from this phone.");
    }

    @PluginMethod
    public void saveKey(PluginCall call) {
        String account = account(call);
        if (account == null) return;
        String key = call.getString("key", "").trim();
        call.getData().remove("key");
        if (!key.matches("sk-[A-Za-z0-9_-]{15,250}")) {
            call.reject("Enter a valid DeepSeek API key.");
            return;
        }
        start(call, pending -> {
            send(pending, "/models", key, null);
            try {
                synchronized (pending) {
                    if (pending.cancelled) throw new IOException("Request cancelled");
                    keys.save(account, key);
                }
                return configured(true);
            } catch (Exception error) {
                throw new UserError("Could not save the DeepSeek key securely on this phone.");
            }
        });
    }

    @PluginMethod
    public void complete(PluginCall call) {
        String account = account(call);
        if (account == null) return;
        String body = call.getString("body", "");
        call.getData().remove("body");
        if (body.isEmpty() || body.length() > MAX_REQUEST) {
            call.reject("The DeepSeek request is too large.");
            return;
        }
        start(call, pending -> {
            String key;
            try {
                key = keys.read(account);
            } catch (Exception error) {
                throw new UserError("Replace your DeepSeek API key in Receipt settings on this phone.");
            }
            if (key == null) throw new UserError("Add your DeepSeek API key in Receipt settings on this phone first.");
            String response = send(pending, "/chat/completions", key, body);
            return new JSObject().put("response", response);
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("requestId", "");
        PendingRequest pending = requests.remove(id);
        if (pending != null) pending.cancel();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        requests.forEach((id, request) -> {
            if (requests.remove(id, request)) request.cancel();
        });
        workers.shutdownNow();
    }

    private static String account(PluginCall call) {
        String account = call.getString("account", "");
        if (account.matches("[a-f0-9]{64}")) return account;
        call.reject("Sign in to use DeepSeek.");
        return null;
    }

    private static JSObject configured(boolean configured) {
        return new JSObject().put("configured", configured);
    }

    private void start(PluginCall call, Work work) {
        String id = call.getString("requestId", "");
        PendingRequest pending = new PendingRequest(call);
        if (!id.matches("[a-f0-9-]{36}") || requests.putIfAbsent(id, pending) != null) {
            call.reject("Could not start the DeepSeek request.");
            return;
        }
        try {
            workers.execute(() -> {
                if (!requests.containsKey(id)) return;
                try {
                    JSObject result = work.run(pending);
                    if (requests.remove(id, pending)) call.resolve(result);
                } catch (UserError error) {
                    if (requests.remove(id, pending)) call.reject(error.getMessage());
                } catch (Exception error) {
                    if (requests.remove(id, pending)) call.reject("Could not reach DeepSeek. Check your connection and try again.");
                }
            });
        } catch (RejectedExecutionException error) {
            if (requests.remove(id, pending)) call.reject("DeepSeek is busy. Try again in a moment.");
        }
    }

    private static String send(PendingRequest pending, String path, String key, String body) throws IOException, UserError {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(API + path).openConnection();
        try {
            pending.attach(connection);
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(12_000);
            connection.setReadTimeout(body == null ? 12_000 : 60_000);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Accept", "application/json");
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                if (bytes.length > MAX_REQUEST) throw new UserError("The DeepSeek request is too large.");
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(bytes);
                }
            }
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new UserError(errorMessage(status));
            if (body == null) return "";
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > MAX_RESPONSE) throw new UserError("DeepSeek returned a response that was too large.");
                    output.write(buffer, 0, count);
                }
                return new String(output.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }

    static String errorMessage(int status) {
        switch (status) {
            case 401:
            case 403:
                return "DeepSeek rejected this key. Check the key in Receipt settings.";
            case 402:
                return "This DeepSeek account has insufficient API balance.";
            case 429:
                return "DeepSeek is rate limited. Try again in a moment.";
            default:
                return "DeepSeek could not process this request. Try again.";
        }
    }

    private interface Work {
        JSObject run(PendingRequest pending) throws IOException, UserError;
    }

    private static class UserError extends Exception {
        UserError(String message) {
            super(message);
        }
    }

    private static final class PendingRequest {
        private final PluginCall call;
        private HttpsURLConnection connection;
        private boolean cancelled;

        PendingRequest(PluginCall call) {
            this.call = call;
        }

        synchronized void attach(HttpsURLConnection connection) throws IOException {
            if (cancelled) throw new IOException("Request cancelled");
            this.connection = connection;
        }

        void cancel() {
            HttpsURLConnection active;
            synchronized (this) {
                cancelled = true;
                active = connection;
            }
            call.reject("DeepSeek request cancelled.", "ABORTED");
            if (active != null) active.disconnect();
        }
    }
}
