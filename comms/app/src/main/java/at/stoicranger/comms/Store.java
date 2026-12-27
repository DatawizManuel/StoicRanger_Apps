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
    /** 0.3.0: the secret part of the state is also encrypted with the master key K from the passcode (Lock, #31). */
    static final String[] SECRET = {"session", "storeKey", "levels", "seenTx", "ssss", "mesh", "drafts"};
    static boolean secret(String name) { for (String n : SECRET) if (n.equals(name)) return true; return false; }

    static String get(Context c, String name) {
        String enc = c.getSharedPreferences(STATE, Context.MODE_PRIVATE).getString(safe(name), "");
        String v = enc.isEmpty() ? "" : decrypt(enc);
        if (!v.startsWith(LockCore.SEAL)) return v;                 // not sealed (settings, or 0.2.0 data before the passcode)
        byte[] k = Lock.key(); if (k == null) return "";           // locked
        String o = LockCore.open(k, v); return o == null ? "" : o;
    }
    static boolean set(Context c, String name, String value) {
        SharedPreferences.Editor e = c.getSharedPreferences(STATE, Context.MODE_PRIVATE).edit();
        if (value == null || value.isEmpty()) e.remove(safe(name));
        else {
            String plain = value;
            if (secret(name)) {
                byte[] k = Lock.key();
                if (k != null) { try { plain = LockCore.seal(k, value); } catch (Exception x) { return false; } }
                else if (Lock.isSet(c)) return false;              // locked: nothing secret is written unsealed
            }
            String enc = encrypt(plain); if (enc.isEmpty()) return false; e.putString(safe(name), enc);
        }
        return e.commit();
    }
    /**
     * When the first passcode is set (update from 0.2.0, or a new login): seal the secret values that are still only
     * Keystore-encrypted. Standing rule "never lose data": a copy of the state is kept first, every value is read back
     * after sealing, and the copy is removed only when all of them are right.
     */
    static synchronized boolean sealLegacy(Context c, byte[] k) {
        SharedPreferences st = c.getSharedPreferences(STATE, Context.MODE_PRIVATE), bak = c.getSharedPreferences(STATE + "-bak", Context.MODE_PRIVATE);
        SharedPreferences.Editor be = bak.edit().clear();
        for (java.util.Map.Entry<String, ?> en : st.getAll().entrySet()) if (en.getValue() instanceof String) be.putString(en.getKey(), (String) en.getValue());
        if (!be.commit()) return false;
        try {
            for (String n : SECRET) {
                String enc = st.getString(n, ""); if (enc.isEmpty()) continue;
                String v = decrypt(enc);
                if (v.isEmpty()) throw new Exception("unreadable " + n);
                if (v.startsWith(LockCore.SEAL)) { if (LockCore.open(k, v) == null) throw new Exception("other key " + n); continue; }
                String sealed = encrypt(LockCore.seal(k, v));
                if (sealed.isEmpty() || !st.edit().putString(n, sealed).commit()) throw new Exception("write " + n);
                if (!v.equals(LockCore.open(k, decrypt(st.getString(n, ""))))) throw new Exception("check " + n);
            }
        } catch (Exception e) {
            SharedPreferences.Editor back = st.edit().clear();         // put the copy back as it was
            for (java.util.Map.Entry<String, ?> en : bak.getAll().entrySet()) if (en.getValue() instanceof String) back.putString(en.getKey(), (String) en.getValue());
            back.commit();
            return false;
        }
        bak.edit().clear().commit();
        return true;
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

    /** Emergency wipe: the Keystore key goes, so anything left over can never be decrypted again. */
    static void forgetKey() {
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(KEY); } catch (Exception ignored) { }
    }

    // ---------- Android Keystore (AES-256-GCM) ----------
    /** True if this phone's Keystore holds the state key (false on a fresh install or after a device-to-device copy). */
    static boolean hasKey() {
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); return ks.containsAlias(KEY); } catch (Exception e) { return true; }
    }
    /**
     * 0.5.0 lock-out guard: prefs that arrived without this phone's Keystore key (e.g. a phone-to-phone transfer from an
     * older build whose manifest lost dataExtractionRules) can never be decrypted: not by the passcode, not by the
     * recovery key, by nobody. Left in place they keep SR_Comms locked for good. They are cleared so the app starts
     * like a fresh install: sign in with the account password and the recovery key brings the chats back from the Pi
     * (key backup). Nothing is opened or made readable by this. Only when the key is really missing (not on errors).
     */
    static boolean dropOrphans(Context c) {
        if (!c.getSharedPreferences("src-lock", Context.MODE_PRIVATE).contains("pc") && c.getSharedPreferences(STATE, Context.MODE_PRIVATE).getAll().isEmpty()) return false;
        if (hasKey()) return false;
        for (String n : new String[]{"src-lock", STATE, STATE + "-bak", NC}) c.getSharedPreferences(n, Context.MODE_PRIVATE).edit().clear().commit();
        return true;
    }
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
