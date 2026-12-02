package com.householdledger.expenses;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class ReceiptKeyStore {
    private static final String PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "PocketExpensesDeepSeekKey";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final Object LOCK = new Object();
    private final SharedPreferences records;

    ReceiptKeyStore(Context context) {
        records = context.getSharedPreferences("pocket_expenses_deepseek", Context.MODE_PRIVATE);
    }

    boolean contains(String account) {
        return records.contains(account);
    }

    void save(String account, String apiKey) throws GeneralSecurityException, IOException {
        synchronized (LOCK) {
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey(true));
            cipher.updateAAD(account.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(apiKey.getBytes(StandardCharsets.UTF_8));
            String record = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                    + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP);
            if (!records.edit().putString(account, record).commit()) {
                throw new IOException("Could not write receipt settings");
            }
        }
    }

    String read(String account) throws GeneralSecurityException, IOException {
        synchronized (LOCK) {
            String record = records.getString(account, null);
            if (record == null) return null;
            String[] parts = record.split(":", 2);
            if (parts.length != 2) throw new GeneralSecurityException("Invalid receipt key record");
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey(false),
                    new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            cipher.updateAAD(account.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        }
    }

    boolean remove(String account) {
        synchronized (LOCK) {
            return records.edit().remove(account).commit();
        }
    }

    private SecretKey encryptionKey(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance(PROVIDER);
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY_ALIAS, null);
        if (existing != null) return existing;
        if (!create) throw new GeneralSecurityException("Receipt key unavailable");

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }
}
