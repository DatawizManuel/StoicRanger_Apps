package at.stoicranger.comms;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Small state of SR_Comms, always encrypted with an AES-256-GCM key that lives in the Android Keystore (it never
 * leaves the phone's secure hardware). Two parts:
 *  - "src-state": what the page keeps (access token, the key of the local crypto store, trust levels, settings).
 *  - "src-nc": the Nextcloud login for Vault packages and maps (address, user, folder; the app password encrypted).
 * The app has android:allowBackup="false", so none of it goes into a phone or cloud backup. Clearing the app's data
 * or uninstalling removes it, and the Keystore key with it. No lambdas (the cloud build cannot run them on Android).
 */
final class Store {
    private static final String KEY = "src-state-key", STATE = "src-state", NC = "src-nc", DEFAULT_FOLDER = "/Stoic Ranger/vault/";

    private Store() { }

    // ---------- page state ----------
    static String get(Context c, String name) {
        String enc = c.getSharedPreferences(STATE, Context.MODE_PRIVATE).getString(safe(name), "");
        return enc.isEmpty() ? "" : decrypt(enc);
    }
    static boolean set(Context c, String name, String value) {
        SharedPreferences.Editor e = c.getSharedPreferences(STATE, Context.MODE_PRIVATE).edit();
        if (value == null || value.isEmpty()) e.remove(safe(name));
        else { String enc = encrypt(value); if (enc.isEmpty()) return false; e.putString(safe(name), enc); }
        return e.commit();
    }
    private static String safe(String n) { return n == null ? "" : n.replaceAll("[^A-Za-z0-9_.-]", "_"); }

    // ---------- Nextcloud ----------
    static String folder(String f) {
        if (f == null || f.trim().isEmpty()) return DEFAULT_FOLDER;
        f = f.trim().replace('\\', '/');
        if (!f.startsWith("/")) f = "/" + f;
        if (!f.endsWith("/")) f = f + "/";
        return f;
    }
    /** {url, user, folder, set} for the page; with password only for the Java side (WebDAV client). */
    static JSONObject ncConfig(Context c, boolean withPassword) {
        SharedPreferences s = c.getSharedPreferences(NC, Context.MODE_PRIVATE);
        JSONObject o = new JSONObject();
        try {
            String url = s.getString("url", ""), pw = s.getString("pw", "");
            o.put("url", url).put("user", s.getString("user", "")).put("folder", folder(s.getString("folder", DEFAULT_FOLDER)));
            o.put("set", url.startsWith("https://") && !pw.isEmpty());
            if (withPassword) o.put("password", decrypt(pw));
        } catch (Exception ignored) { }
        return o;
    }
    /** password: null keeps the saved one. Returns false for an address that is not https. */
    static boolean ncSet(Context c, JSONObject o, String password) {
        String url = o.optString("url", "").trim();
        while (url.endsWith("/")) url = url.substring(0, url.length() - 1);
        if (!url.isEmpty() && !url.startsWith("https://")) return false;
        SharedPreferences.Editor e = c.getSharedPreferences(NC, Context.MODE_PRIVATE).edit()
            .putString("url", url).putString("user", o.optString("user", "").trim()).putString("folder", folder(o.optString("folder", DEFAULT_FOLDER)));
        if (password != null) e.putString("pw", password.isEmpty() ? "" : encrypt(password));
        return e.commit();
    }

    /** Log out: everything of this app's own state goes (the crypto store is deleted by the page). */
    static void wipe(Context c) {
        c.getSharedPreferences(STATE, Context.MODE_PRIVATE).edit().clear().commit();
    }

    // ---------- Android Keystore (AES-256-GCM) ----------
    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return g.generateKey();
    }
    static String encrypt(String plain) {
        try {
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = ci.getIV(), ct = ci.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
        } catch (Exception e) { return ""; }
    }
    static String decrypt(String enc) {
        if (enc == null || enc.isEmpty() || !enc.contains(":")) return "";
        try {
            String[] parts = enc.split(":", 2);
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(ci.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }
    }
}
