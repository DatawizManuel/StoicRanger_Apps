package at.rangebook.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.WebStorage;

import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * App lock for the whole of SR Shooting (1.7.0, remark #30), the Android part. Same design and code as SR Field Kit
 * 0.10.0 (Lock there) and SR_Comms 0.3.0, so the apps behave the same; the logic without Android is in LockCore.
 * Optional and off by default.
 *
 * Prefs "sr-lock" (the two key copies are unreadable without the Keystore key "sr-lock-ks"):
 *   pc    = Keystore( K under the passcode )       rk = Keystore( K under the recovery key )
 *   fails = wrong passcodes in a row (3 = blocked)  wipe = "00" emergency wipe switched on
 *   boot  = phone boot count at the last passcode unlock (fingerprint needs the passcode once after a restart)
 *   newpc = the recovery key was used: a new passcode must be set; until then passcode and fingerprint stay blocked
 *   after = seconds in the background before the app locks (0, 30, 60, 300; default 30)
 *
 * The lock guards the app; it does not encrypt db.json (decided 2026-12-27 for all apps, open to change: K exists,
 * so encryption can be added later).
 *
 * Emergency wipe: removes this phone's SR Shooting data (db.json, its previous copies, backups, thoughts.json, the
 * database.xlsx sync state and its copies), the link to a database.xlsx (the file itself is never touched), the
 * Nextcloud login and settings, the stored Claude API key, the fingerprint key, temporary files and the lock itself,
 * so the app starts like a fresh install. Data on Nextcloud and the linked database.xlsx stay (rule 1: this device
 * only). No lambdas (the cloud build cannot run them on Android).
 */
final class Lock {
    private static final String P = "sr-lock", KS = "sr-lock-ks";
    private static volatile byte[] K;

    private Lock() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(P, Context.MODE_PRIVATE); }
    /** Set = the passcode copy is there AND its Keystore key. Lock prefs without the key (copied to a new phone by a
     *  device transfer, or the key lost) can never be opened, not even with the recovery key: they are dropped, so the
     *  app is not locked out for good (same fix as SR Daily Thoughts 0.4.0). The backup rules copy no prefs at all. */
    static boolean isSet(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.contains("pc")) return false;
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
            if (!ks.containsAlias(KS)) { p.edit().clear().commit(); Bio.forget(c, Bio.LOCK); return false; }
        } catch (Exception ignored) { }
        return true;
    }
    static boolean open() { return K != null; }
    static void close() { byte[] k = K; K = null; if (k != null) Arrays.fill(k, (byte) 0); }
    static int afterSec(Context c) { return prefs(c).getInt("after", 30); }

    private static LockCore.Prefs core(final Context c) {
        final SharedPreferences p = prefs(c);
        return new LockCore.Prefs() {
            @Override public int fails() { return p.getBoolean("newpc", false) ? LockCore.MAX_FAILS : p.getInt("fails", 0); }
            @Override public void setFails(int n) { p.edit().putInt("fails", n).commit(); }
            @Override public boolean wipeArmed() { return p.getBoolean("wipe", false); }
            @Override public String pcBlob() { return decrypt(p.getString("pc", "")); }
        };
    }

    /** {set, open, fails, blocked, max, wipe, newpc, after, bioAvail, bioOn, bioNow, bioNo} – nothing secret.
     *  bioNo (1.8.0, remark #31): the user said no to fingerprint unlock or switched it off; fingerprint is the default
     *  otherwise, so the page offers it once when it is not on yet. */
    static String info(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        try {
            int f = core(c).fails();
            boolean bioOn = false, bioAvail = Bio.available(c);
            try { bioOn = new JSONObject(Bio.state(c, Bio.LOCK)).optBoolean("on"); } catch (Exception ignored) { }
            o.put("set", isSet(c)).put("open", open()).put("fails", f).put("blocked", f >= LockCore.MAX_FAILS)
             .put("max", LockCore.MAX_FAILS).put("wipe", p.getBoolean("wipe", false)).put("newpc", p.getBoolean("newpc", false))
             .put("after", afterSec(c)).put("bioAvail", bioAvail).put("bioOn", bioOn).put("bioNo", p.getBoolean("bioNo", false))
             .put("bioNow", bioOn && f < LockCore.MAX_FAILS && p.getInt("boot", -2) == Bio.bootCount(c) && Bio.bootCount(c) != -1);
        } catch (Exception ignored) { }
        return o.toString();
    }

    static String res(boolean ok, String msg) {
        try { return new JSONObject().put("ok", ok).put("msg", msg == null ? "" : msg).toString(); } catch (Exception e) { return "{\"ok\":false}"; }
    }

    /** Turn the lock on: first passcode and the recovery key (as shown to the user, 24 characters). Slow (PBKDF2). */
    static synchronized String setup(Context c, String pc, String rkTyped) {
        String bad = LockCore.checkNewPasscode(pc); if (bad != null) return res(false, bad);
        byte[] rk = LockCore.recoveryBytes(rkTyped);
        try {
            if (rk == null) return res(false, "The recovery key is not valid.");
            if (isSet(c) && K == null) return res(false, "Locked.");
            byte[] k = K != null ? K : LockCore.newKey();
            String pcw = encrypt(LockCore.wrapPasscode(k, pc)), rkw = encrypt(LockCore.wrapRecovery(k, rk));
            if (pcw.isEmpty() || rkw.isEmpty()) return res(false, "The Android Keystore is not available on this phone.");
            K = k;
            prefs(c).edit().putString("pc", pcw).putString("rk", rkw).putInt("fails", 0).putBoolean("newpc", false)
                .putInt("boot", Bio.bootCount(c)).commit();
            return res(true, "");
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
        finally { if (rk != null) Arrays.fill(rk, (byte) 0); }
    }

    /** One unlock attempt → {ok, wipe, fails, blocked, max}. Slow on purpose (PBKDF2): call off the UI thread. */
    static synchronized String attempt(Context c, String input, boolean allowWipe) {
        try {
            if (!isSet(c)) return res(false, "nopc");
            LockCore.Prefs cp = core(c);
            LockCore.Prefs use = allowWipe && cp.wipeArmed() ? cp : new NoWipe(cp);
            LockCore.Result r = LockCore.attempt(use, input);
            JSONObject o = new JSONObject().put("ok", r.code == LockCore.OK).put("wipe", r.code == LockCore.WIPE)
                .put("fails", r.fails).put("blocked", r.code == LockCore.BLOCKED).put("max", LockCore.MAX_FAILS);
            if (r.code == LockCore.OK) { K = r.key; prefs(c).edit().putInt("boot", Bio.bootCount(c)).commit(); }
            else if (r.key != null) Arrays.fill(r.key, (byte) 0);
            return o.toString();
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
    }
    private static final class NoWipe implements LockCore.Prefs {
        private final LockCore.Prefs p; NoWipe(LockCore.Prefs p) { this.p = p; }
        @Override public int fails() { return p.fails(); }
        @Override public void setFails(int n) { p.setFails(n); }
        @Override public boolean wipeArmed() { return false; }
        @Override public String pcBlob() { return p.pcBlob(); }
    }

    /** Recovery key instead of the passcode: opens and resets the counter; a new passcode is due. */
    static synchronized String recover(Context c, String rkTyped) {
        byte[] rk = LockCore.recoveryBytes(rkTyped);
        try {
            if (rk == null) return res(false, "That is not a recovery key (24 letters and digits).");
            byte[] k = LockCore.unwrapRecovery(decrypt(prefs(c).getString("rk", "")), rk);
            if (k == null) return res(false, "This recovery key does not fit.");
            K = k;
            prefs(c).edit().putBoolean("newpc", true).commit();          // passcode stays blocked until a new one is set
            return res(true, "");
        } catch (Exception e) { return res(false, "This recovery key does not fit."); }
        finally { if (rk != null) Arrays.fill(rk, (byte) 0); }
    }

    /** New passcode (open only). The fingerprint copy stays valid (same K). */
    static synchronized String change(Context c, String pc) {
        if (K == null) return res(false, "Locked.");
        String bad = LockCore.checkNewPasscode(pc); if (bad != null) return res(false, bad);
        try {
            String pcw = encrypt(LockCore.wrapPasscode(K, pc));
            if (pcw.isEmpty()) return res(false, "The Android Keystore is not available on this phone.");
            prefs(c).edit().putString("pc", pcw).putInt("fails", 0).putBoolean("newpc", false).putInt("boot", Bio.bootCount(c)).commit();
            return res(true, "");
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
    }

    /** New recovery key (open only); the old one stops working. */
    static synchronized String setRecovery(Context c, String rkTyped) {
        if (K == null) return res(false, "Locked.");
        byte[] rk = LockCore.recoveryBytes(rkTyped);
        try {
            if (rk == null) return res(false, "The recovery key is not valid.");
            String rkw = encrypt(LockCore.wrapRecovery(K, rk));
            if (rkw.isEmpty()) return res(false, "The Android Keystore is not available on this phone.");
            prefs(c).edit().putString("rk", rkw).commit();
            return res(true, "");
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
        finally { if (rk != null) Arrays.fill(rk, (byte) 0); }
    }

    static void setWipe(Context c, boolean on) { if (K != null) prefs(c).edit().putBoolean("wipe", on).commit(); }
    static void setAfter(Context c, int sec) {
        if (K == null) return;
        int s = sec <= 0 ? 0 : sec <= 30 ? 30 : sec <= 60 ? 60 : 300;
        prefs(c).edit().putInt("after", s).commit();
    }

    /** Turn the lock off (open only, the user confirmed with the passcode in the page): back to no lock at all. */
    static synchronized void off(Context c) {
        if (K == null) return;
        prefs(c).edit().clear().commit();
        Bio.forget(c, Bio.LOCK);
        dropKey();
        close();
    }

    // ---------- fingerprint (everyday unlocking, can be switched off) ----------
    static void bioOn(final Activity a, final Bio.Done d) {
        if (K == null) { d.done(false, "Locked."); return; }
        Bio.enroll(a, Bio.LOCK, "app", Base64.encodeToString(K, Base64.NO_WRAP), "Use fingerprint unlock",
            "Touch the sensor to open SR Shooting with your fingerprint from now on", new Bio.Done() {
                @Override public void done(boolean ok, String msg) {
                    if (ok) prefs(a).edit().putBoolean("bioNo", false).commit();
                    d.done(ok, msg);
                }
            });
    }
    /** Switched off or declined by the user: remembered, so the default never turns it back on by itself. */
    static void bioOff(Context c) { Bio.forget(c, Bio.LOCK); if (isSet(c)) prefs(c).edit().putBoolean("bioNo", true).commit(); }
    static void bioUnlock(final Activity a, final Bio.Done d) {
        try {
            JSONObject i = new JSONObject(info(a));
            if (!i.optBoolean("bioNow")) { d.done(false, i.optBoolean("blocked") ? "blocked" : "off"); return; }
        } catch (Exception e) { d.done(false, "off"); return; }
        Bio.unlock(a, Bio.LOCK, "app", "Unlock SR Shooting", new Bio.Done() {
            @Override public void done(boolean ok, String msg) {
                if (!ok) { d.done(false, msg); return; }
                byte[] k = Base64.decode(msg, Base64.NO_WRAP);
                if (k.length != 32) { d.done(false, "off"); return; }
                synchronized (Lock.class) {
                    if (core(a).fails() >= LockCore.MAX_FAILS) { Arrays.fill(k, (byte) 0); d.done(false, "blocked"); return; }
                    K = k; prefs(a).edit().putInt("fails", 0).commit();
                }
                d.done(true, "");
            }
        });
    }

    // ---------- emergency wipe ----------
    /** "00" + passcode. Call on the UI thread with the WebView already on about:blank. */
    static synchronized void wipe(Context c) {
        close();
        File dir = c.getFilesDir();
        File[] fs = dir.listFiles();
        if (fs != null) for (File f : fs) {
            String n = f.getName();
            // everything this app keeps: db*, thoughts*, xlsxbase*, link-inbox*, backups*, backups-<name>, backups-xlsx
            if (f.isDirectory()) { if (n.startsWith("backups")) deleteTree(f, true); }
            else if (n.startsWith("db.") || n.startsWith("thoughts") || n.startsWith("xlsxbase") || n.startsWith("link-inbox") || n.endsWith(".json") || n.endsWith(".tmp")) overwriteDelete(f);
        }
        // the link to a database.xlsx: give the permission back; the file itself stays where it is
        try {
            String u = c.getSharedPreferences("xlsx", Context.MODE_PRIVATE).getString("uri", "");
            if (!u.isEmpty()) c.getContentResolver().releasePersistableUriPermission(android.net.Uri.parse(u),
                android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) { }
        for (String n : new String[]{"xlsx", "secrets", "storage", P}) c.getSharedPreferences(n, Context.MODE_PRIVATE).edit().clear().commit();
        Nextcloud.forgetKey();
        Bio.forget(c, Bio.LOCK);
        dropKey();
        deleteTree(c.getCacheDir(), false);
        try { WebStorage.getInstance().deleteAllData(); } catch (Exception ignored) { }
        try { CookieManager.getInstance().removeAllCookies(null); CookieManager.getInstance().flush(); } catch (Exception ignored) { }
    }
    private static void overwriteDelete(File f) {
        if (!f.isFile()) return;
        try (java.io.FileOutputStream os = new java.io.FileOutputStream(f)) {
            byte[] z = new byte[65536]; long left = f.length();
            while (left > 0) { int n = (int) Math.min(z.length, left); os.write(z, 0, n); left -= n; }
            os.getFD().sync();
        } catch (Exception ignored) { }
        f.delete();
    }
    private static void deleteTree(File d, boolean self) {
        File[] fs = d == null ? null : d.listFiles();
        if (fs != null) for (File f : fs) { if (f.isDirectory()) deleteTree(f, true); else overwriteDelete(f); }
        if (self && d != null) d.delete();
    }

    // ---------- Android Keystore (AES-256-GCM) for the two key copies ----------
    private static SecretKey ksKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(KS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }
    private static void dropKey() {
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(KS); } catch (Exception ignored) { }
    }
    private static String encrypt(String plain) {
        try {
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding"); ci.init(Cipher.ENCRYPT_MODE, ksKey());
            byte[] ct = ci.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(ci.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
        } catch (Exception e) { return ""; }
    }
    private static String decrypt(String enc) {
        if (enc == null || !enc.contains(":")) return "";
        try {
            String[] p = enc.split(":", 2);
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
            ci.init(Cipher.DECRYPT_MODE, ksKey(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
            return new String(ci.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }
    }
}
