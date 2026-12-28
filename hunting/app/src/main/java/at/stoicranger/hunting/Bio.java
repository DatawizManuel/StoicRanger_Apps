package at.stoicranger.hunting;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.fingerprint.FingerprintManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.Executor;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Vault fingerprint unlock (0.8.0, remark #24). The vault key is encrypted with an AES key that lives in the Android
 * Keystore and can only be used right after a fingerprint check (no time window). A new fingerprint added to the
 * phone destroys that key, so fingerprint unlock then switches itself off. The page also asks for the vault password
 * once after every phone restart (boot count). Android 9+ only (BiometricPrompt). No lambdas: the cloud build can't.
 * 0.10.0: the same code also serves the app lock (remark #30) with its own Keystore key and prefs (id LOCK).
 */
final class Bio {
    /** Two independent fingerprint keys: the vault (0.8.0) and the app lock (0.10.0, remark #30). */
    static final String VAULT = "hu-unused-bio", LOCK = "hu-lock-bio";
    interface Done { void done(boolean ok, String msg); }

    private Bio() { }

    static boolean available(Context c) {
        if (Build.VERSION.SDK_INT < 28) return false;
        try {
            KeyguardManager km = (KeyguardManager) c.getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null || !km.isDeviceSecure()) return false;
            FingerprintManager fm = (FingerprintManager) c.getSystemService(Context.FINGERPRINT_SERVICE);
            return fm != null && fm.isHardwareDetected() && fm.hasEnrolledFingerprints();
        } catch (Exception e) { return false; }
    }
    static int bootCount(Context c) {
        try { return Settings.Global.getInt(c.getContentResolver(), "boot_count"); } catch (Exception e) { return -1; }
    }
    private static SharedPreferences prefs(Context c, String id) { return c.getSharedPreferences(id, Context.MODE_PRIVATE); }

    /** {avail, on, account, boot, bootNow} – nothing secret. */
    static String state(Context c) { return state(c, VAULT); }
    static String state(Context c, String id) {
        SharedPreferences p = prefs(c, id);
        JSONObject o = new JSONObject();
        try {
            boolean on = p.contains("ct") && key(id) != null;
            o.put("avail", available(c)).put("on", on).put("account", on ? p.getString("account", "") : "")
             .put("boot", p.getInt("boot", -2)).put("bootNow", bootCount(c));
        } catch (Exception ignored) { }
        return o.toString();
    }

    static void forget(Context c) { forget(c, VAULT); }
    static void forget(Context c, String id) {
        prefs(c, id).edit().clear().commit();
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(id); } catch (Exception ignored) { }
    }

    private static SecretKey key(String id) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        return (SecretKey) ks.getKey(id, null);
    }
    private static SecretKey newKey(String id) throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(id, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).setUserAuthenticationRequired(true);
        try {   // API 24+, not in the API 23 android.jar the cloud build uses
            KeyGenParameterSpec.Builder.class.getMethod("setInvalidatedByBiometricEnrollment", boolean.class).invoke(b, true);
        } catch (Exception ignored) { }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(b.build());
        return kg.generateKey();
    }

    /** Turn on: fingerprint check, then the vault key (base64) is encrypted and kept in the app's private storage. */
    static void enroll(final Activity a, final String account, final String secretB64, final Done d) {
        enroll(a, VAULT, account, secretB64, "Turn on fingerprint unlock", "Touch the sensor to unlock the vault with your fingerprint from now on", d);
    }
    static void enroll(final Activity a, final String id, final String account, final String secretB64, String title, String sub, final Done d) {
        try {
            if (!available(a)) { d.done(false, "Richte zuerst einen Fingerabdruck und eine Displaysperre auf dem Handy ein."); return; }
            forget(a, id);
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.ENCRYPT_MODE, newKey(id));
            prompt(a, ci, title, sub, new Got() {
                @Override public void got(Cipher c) throws Exception {
                    byte[] plain = Base64.decode(secretB64, Base64.DEFAULT);
                    byte[] ct = c.doFinal(plain); Arrays.fill(plain, (byte) 0);
                    prefs(a, id).edit().putString("account", account).putString("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                        .putString("ct", Base64.encodeToString(ct, Base64.NO_WRAP)).putInt("boot", bootCount(a)).apply();
                    d.done(true, "");
                }
            }, d);
        } catch (Exception e) { forget(a, id); d.done(false, "Entsperren mit Fingerabdruck ist auf diesem Handy nicht möglich (" + e.getMessage() + ")."); }
    }

    /** Unlock: fingerprint check, then the vault key (base64) goes back to the page. */
    static void unlock(final Activity a, final String account, final Done d) { unlock(a, VAULT, account, "Unlock the vault", d); }
    static void unlock(final Activity a, final String id, final String account, String title, final Done d) {
        try {
            final SharedPreferences p = prefs(a, id);
            SecretKey k = key(id);
            if (k == null || !p.contains("ct")) { forget(a, id); d.done(false, "off"); return; }
            if (!account.equals(p.getString("account", ""))) { d.done(false, "off"); return; }
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            try { ci.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, Base64.decode(p.getString("iv", ""), Base64.DEFAULT))); }
            catch (KeyPermanentlyInvalidatedException e) { forget(a, id); d.done(false, "changed"); return; }
            prompt(a, ci, title, "Sensor berühren", new Got() {
                @Override public void got(Cipher c) throws Exception {
                    byte[] plain = c.doFinal(Base64.decode(p.getString("ct", ""), Base64.DEFAULT));
                    String out = Base64.encodeToString(plain, Base64.NO_WRAP); Arrays.fill(plain, (byte) 0);
                    d.done(true, out);
                }
            }, d);
        } catch (Exception e) { d.done(false, "Fingerabdruck fehlgeschlagen (" + e.getMessage() + "). Bitte den Code verwenden."); }
    }

    private interface Got { void got(Cipher c) throws Exception; }

    private static void prompt(Activity a, Cipher ci, String title, String sub, final Got got, final Done d) {
        prompt(a, ci, title, sub, title.contains("vault") ? "Use password" : "Code verwenden", got, d);
    }
    private static void prompt(Activity a, Cipher ci, String title, String sub, String neg, final Got got, final Done d) {
        final Handler h = new Handler(Looper.getMainLooper());
        final Executor ex = new Executor() { @Override public void execute(Runnable r) { h.post(r); } };
        final boolean[] once = { false };
        BiometricPrompt bp = new BiometricPrompt.Builder(a).setTitle(title).setSubtitle(sub)
            .setNegativeButton(neg, ex, new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface di, int w) { if (!once[0]) { once[0] = true; d.done(false, "cancelled"); } }
            }).build();
        bp.authenticate(new BiometricPrompt.CryptoObject(ci), new CancellationSignal(), ex, new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                if (once[0]) return; once[0] = true;
                try { got.got(r.getCryptoObject().getCipher()); }
                catch (Exception e) { d.done(false, "Fingerabdruck fehlgeschlagen (" + e.getMessage() + "). Bitte den Code verwenden."); }
            }
            @Override public void onAuthenticationError(int code, CharSequence msg) {
                if (once[0]) return; once[0] = true;
                // 5 canceled, 10 user canceled, 13 negative button: the user chose the password
                d.done(false, code == 5 || code == 10 || code == 13 ? "cancelled" : String.valueOf(msg));
            }
        });
    }
}
