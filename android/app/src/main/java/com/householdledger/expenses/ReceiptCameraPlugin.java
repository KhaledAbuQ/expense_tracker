package com.householdledger.expenses;

import android.app.Activity;
import android.content.Intent;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

@CapacitorPlugin(name = "ReceiptCamera")
public class ReceiptCameraPlugin extends Plugin {
    @PluginMethod
    public void capture(PluginCall call) {
        Intent intent = new Intent(getContext(), ReceiptCameraActivity.class);
        getActivity().runOnUiThread(() -> startActivityForResult(call, intent, "onCapture"));
    }

    @ActivityCallback
    private void onCapture(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            if (call == null) return;
            String error = data == null ? null : data.getStringExtra(ReceiptCameraActivity.ERROR);
            if (error == null) call.resolve(new JSObject().put("cancelled", true));
            else call.reject(error);
            return;
        }

        String name = data.getStringExtra(ReceiptCameraActivity.PHOTO);
        if (name == null || !name.matches("receipt-camera-[A-Za-z0-9-]+\\.jpg")) {
            if (call != null) call.reject("Could not open the receipt photo.");
            return;
        }
        File photo = new File(getContext().getCacheDir(), name);
        getBridge().execute(() -> {
            try {
                if (call == null) return;
                int maxBytes = 12_000_000;
                if (!photo.isFile() || photo.length() <= 0 || photo.length() > maxBytes) {
                    throw new IOException("Invalid receipt image size");
                }
                try (FileInputStream input = new FileInputStream(photo);
                     ByteArrayOutputStream output = new ByteArrayOutputStream((int) photo.length())) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (output.size() + count > maxBytes) throw new IOException("Receipt image too large");
                        output.write(buffer, 0, count);
                    }
                    call.resolve(new JSObject().put("base64", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)));
                }
            } catch (IOException error) {
                if (call != null) call.reject("Could not read this receipt photo. Try again or choose a photo.");
            } finally {
                photo.delete();
            }
        });
    }
}
