package at.stoicranger.comms;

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
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * SR_Comms own passcode (0.3.0, REMARKS #29-#32), the Android part. The logic without Android is in LockCore.
 *
 * Prefs "src-lock" (nothing in it is readable without the Keystore key):
 *   pc    = Keystore( K under the passcode )       rk = Keystore( K under the recovery key )
 *   fails = wrong passcodes in a row (3 = blocked)  wipe = "00" emergency wipe switched on
 *   boot  = phone boot count at the last passcode unlock (fingerprint needs the passcode once after a restart)
 *   newpc = the recovery key was used: a new passcode must be set; until then the passcode and fingerprint stay blocked
 * The master key K lives in memory while the app's process runs and is never written down in plain.
 *
 * Emergency wipe (#30): wipes everything of SR_Comms on the phone (session, encrypted local store and its keys,
 * Nextcloud login, settings, temporary files, fingerprint key, passcode) and logs this device out on the Pi, so its
 * keys stop working there. If the Pi can't be reached, a small marker (own Keystore key, only server + access token)
 * survives the wipe and the logout is finished on the next start. Offline maps (public map data) are kept.
 */
final class Lock {
    private static final String P = "src-lock", WIPE_P = "src-wipe", WIPE_KEY = "src-wipe-key";
    private static volatile byte[] K;

    private Lock() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(P, Context.MODE_PRIVATE); }
    static boolean isSet(Context c) { return prefs(c).contains("pc"); }
    static byte[] key() { return K; }
    static boolean open() { return K != null; }

    private static LockCore.Prefs core(final Context c) {
        final SharedPreferences p = prefs(c);
        return new LockCore.Prefs() {
            @Override public int fails() { return p.getBoolean("newpc", false) ? LockCore.MAX_FAILS : p.getInt("fails", 0); }
            @Override public void setFails(int n) { p.edit().putInt("fails", n).commit(); }
            @Override public boolean wipeArmed() { return p.getBoolean("wipe", false); }
            @Override public String pcBlob() { return Store.decrypt(p.getString("pc", "")); }
        };
    }

    /** {set, open, fails, blocked, wipe, newpc, bio:{avail,on}, bioNow} – nothing secret. */
    static String info(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        try {
            int f = core(c).fails();
            boolean bioOn = false, bioAvail = Bio.available(c);
            try { JSONObject b = new JSONObject(Bio.state(c)); bioOn = b.optBoolean("on"); } catch (Exception ignored) { }
            o.put("set", isSet(c)).put("open", open()).put("fails", f).put("blocked", f >= LockCore.MAX_FAILS)
             .put("max", LockCore.MAX_FAILS).put("wipe", p.getBoolean("wipe", false)).put("newpc", p.getBoolean("newpc", false))
             .put("bioAvail", bioAvail).put("bioOn", bioOn)
             .put("bioNow", bioOn && f < LockCore.MAX_FAILS && p.getInt("boot", -2) == Bio.bootCount(c) && Bio.bootCount(c) != -1)
             .put("pending", c.getSharedPreferences(WIPE_P, Context.MODE_PRIVATE).contains("m"));
        } catch (Exception ignored) { }
        return o.toString();
    }

    private static String res(boolean ok, String msg) {
        try { return new JSONObject().put("ok", ok).put("msg", msg == null ? "" : msg).toString(); } catch (Exception e) { return "{\"ok\":false}"; }
    }

    /** First passcode (after login or the update from 0.2.0) and the recovery key (32 bytes, base64). */
    static synchronized String setup(Context c, String pc, String rkB64) {
        String bad = LockCore.checkNewPasscode(pc); if (bad != null) return res(false, bad);
        byte[] rk = null;
        try {
            rk = Base64.decode(rkB64, Base64.NO_WRAP);
            if (rk.length != 32) return res(false, "Wiederherstellungsschlüssel ungültig.");
            if (isSet(c) && K == null) return res(false, "Gesperrt.");
            byte[] k = K != null ? K : LockCore.newKey();
            String pcw = Store.encrypt(LockCore.wrapPasscode(k, pc)), rkw = Store.encrypt(LockCore.wrapRecovery(k, rk));
            if (pcw.isEmpty() || rkw.isEmpty()) return res(false, "Android Keystore nicht verfügbar.");
            K = k;
            if (!Store.sealLegacy(c, k)) return res(false, "Die gespeicherten Daten konnten nicht umgestellt werden (nichts verloren, bitte nochmal).");
            prefs(c).edit().putString("pc", pcw).putString("rk", rkw).putInt("fails", 0).putBoolean("newpc", false)
                .putInt("boot", Bio.bootCount(c)).commit();
            return res(true, "");
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
        finally { if (rk != null) Arrays.fill(rk, (byte) 0); }
    }

    /** One unlock attempt → {ok, wipe, fails, blocked}. Slow on purpose (PBKDF2): call off the UI thread. */
    static synchronized String attempt(Context c, String input, boolean allowWipe) {
        try {
            if (!isSet(c)) return res(false, "nopc");
            LockCore.Prefs cp = core(c);
            final boolean armed = allowWipe && cp.wipeArmed();
            LockCore.Prefs use = armed ? cp : new NoWipe(cp);
            LockCore.Result r = LockCore.attempt(use, input);
            JSONObject o = new JSONObject().put("ok", r.code == LockCore.OK).put("wipe", r.code == LockCore.WIPE)
                .put("fails", r.fails).put("blocked", r.code == LockCore.BLOCKED).put("max", LockCore.MAX_FAILS);
            if (r.code == LockCore.OK) { K = r.key; prefs(c).edit().putInt("boot", Bio.bootCount(c)).commit(); }
            if (r.code == LockCore.WIPE) { K = r.key; }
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

    /** Recovery key (32 bytes, base64) instead of the passcode: opens and resets the counter; a new passcode is due. */
    static synchronized String recover(Context c, String rkB64) {
        byte[] rk = null;
        try {
            rk = Base64.decode(rkB64, Base64.NO_WRAP);
            byte[] k = LockCore.unwrapRecovery(Store.decrypt(prefs(c).getString("rk", "")), rk);
            if (k == null) return res(false, "Dieser Wiederherstellungsschlüssel passt nicht.");
            K = k;
            prefs(c).edit().putBoolean("newpc", true).commit();          // passcode stays blocked until a new one is set
            return res(true, "");
        } catch (Exception e) { return res(false, "Dieser Wiederherstellungsschlüssel passt nicht."); }
        finally { if (rk != null) Arrays.fill(rk, (byte) 0); }
    }

    /** New passcode (open only). The fingerprint copy stays valid (same K). */
    static synchronized String change(Context c, String pc) {
        if (K == null) return res(false, "Gesperrt.");
        String bad = LockCore.checkNewPasscode(pc); if (bad != null) return res(false, bad);
        try {
            String pcw = Store.encrypt(LockCore.wrapPasscode(K, pc));
            if (pcw.isEmpty()) return res(false, "Android Keystore nicht verfügbar.");
            prefs(c).edit().putString("pc", pcw).putInt("fails", 0).putBoolean("newpc", false).putInt("boot", Bio.bootCount(c)).commit();
            return res(true, "");
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
    }

    /** New recovery key (open only), e.g. after "Neuen Wiederherstellungsschlüssel erstellen". */
    static synchronized String setRecovery(Context c, String rkB64) {
        if (K == null) return res(false, "Gesperrt.");
        byte[] rk = null;
        try {
            rk = Base64.decode(rkB64, Base64.NO_WRAP);
            if (rk.length != 32) return res(false, "Wiederherstellungsschlüssel ungültig.");
            String rkw = Store.encrypt(LockCore.wrapRecovery(K, rk));
            if (rkw.isEmpty()) return res(false, "Android Keystore nicht verfügbar.");
            prefs(c).edit().putString("rk", rkw).commit();
            return res(true, "");
        } catch (Exception e) { return res(false, String.valueOf(e.getMessage())); }
        finally { if (rk != null) Arrays.fill(rk, (byte) 0); }
    }

    static void setWipe(Context c, boolean on) { if (K != null) prefs(c).edit().putBoolean("wipe", on).commit(); }

    // ---------- fingerprint (#31: allowed for everyday unlocking, #32: can be switched off) ----------
    static void bioOn(Activity a, Bio.Done d) {
        if (K == null) { d.done(false, "Gesperrt."); return; }
        Bio.enroll(a, "comms", Base64.encodeToString(K, Base64.NO_WRAP), d);
    }
    static void bioOff(Context c) { Bio.forget(c); }
    static void bioUnlock(final Activity a, final Bio.Done d) {
        try {
            JSONObject i = new JSONObject(info(a));
            if (!i.optBoolean("bioNow")) { d.done(false, i.optBoolean("blocked") ? "blocked" : "off"); return; }
        } catch (Exception e) { d.done(false, "off"); return; }
        Bio.unlock(a, "comms", new Bio.Done() {
            @Override public void done(boolean ok, String msg) {
                if (!ok) { d.done(false, msg); return; }
                byte[] k = Base64.decode(msg, Base64.NO_WRAP);
                if (k.length != 32) { d.done(false, "off"); return; }
                synchronized (Lock.class) {
                    if (core(a).fails() >= LockCore.MAX_FAILS) { d.done(false, "blocked"); return; }
                    K = k; prefs(a).edit().putInt("fails", 0).commit();
                }
                d.done(true, "");
            }
        });
    }

    /** Log out: the passcode belongs to the account on this phone, it goes with it (a new login sets a new one). */
    static synchronized void reset(Context c) {
        prefs(c).edit().clear().commit();
        Bio.forget(c);
        K = null;
    }

    // ---------- emergency wipe (#30) ----------
    /** Wipes this phone's SR_Comms data. Call on the UI thread with the WebView already on about:blank. */
    static synchronized void wipe(Context c) {
        String server = "", token = "";
        try { JSONObject s = new JSONObject(Store.get(c, "session")); server = s.optString("server"); token = s.optString("token"); } catch (Exception ignored) { }
        if (server.startsWith("https://") && !token.isEmpty()) saveMarker(c, server, token);
        try { Push.unregister(c); } catch (Exception ignored) { }
        K = null;
        for (String n : new String[]{"src-state", "src-state-bak", "src-nc", "src-push", "src-shell", "src-mapdl", "src-link", P}) c.getSharedPreferences(n, Context.MODE_PRIVATE).edit().clear().commit();
        Bio.forget(c);
        Store.forgetKey();
        deleteTree(c.getCacheDir(), false);
        try { WebStorage.getInstance().deleteAllData(); } catch (Exception ignored) { }
        try { CookieManager.getInstance().removeAllCookies(null); CookieManager.getInstance().flush(); } catch (Exception ignored) { }
    }
    private static void deleteTree(File d, boolean self) {
        File[] fs = d == null ? null : d.listFiles();
        if (fs != null) for (File f : fs) { if (f.isDirectory()) deleteTree(f, true); else f.delete(); }
        if (self && d != null) d.delete();
    }

    /** Logs the wiped device out on the Pi; keeps the marker until the server has answered. Off the UI thread. */
    static void finishWipe(Context c) {
        SharedPreferences w = c.getSharedPreferences(WIPE_P, Context.MODE_PRIVATE);
        if (!w.contains("m")) return;
        try {
            JSONObject m = new JSONObject(markerDecrypt(w.getString("m", "")));
            String server = m.optString("server"), token = m.optString("token");
            if (!server.startsWith("https://") || token.isEmpty()) { dropMarker(c); return; }
            HttpURLConnection h = (HttpURLConnection) new URL(server.replaceAll("/+$", "") + "/_matrix/client/v3/logout").openConnection();
            h.setRequestMethod("POST"); h.setConnectTimeout(15000); h.setReadTimeout(15000); h.setDoOutput(true);
            h.setRequestProperty("Authorization", "Bearer " + token); h.setRequestProperty("Content-Type", "application/json");
            OutputStream os = h.getOutputStream(); os.write("{}".getBytes(StandardCharsets.UTF_8)); os.close();
            int st = h.getResponseCode(); h.disconnect();
            if (st == 200 || st == 401) dropMarker(c);      // 401: the token is already invalid, nothing left to do
        } catch (Exception ignored) { /* offline: try again on the next start */ }
    }
    private static void saveMarker(Context c, String server, String token) {
        try {
            String m = new JSONObject().put("server", server).put("token", token).toString();
            Cipher ci = Cipher.getInstance("AES/GCM/NoPadding"); ci.init(Cipher.ENCRYPT_MODE, markerKey());
            byte[] ct = ci.doFinal(m.getBytes(StandardCharsets.UTF_8));
            c.getSharedPreferences(WIPE_P, Context.MODE_PRIVATE).edit()
                .putString("m", Base64.encodeToString(ci.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP)).commit();
        } catch (Exception ignored) { }
    }
    private static String markerDecrypt(String enc) throws Exception {
        String[] p = enc.split(":", 2);
        Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
        ci.init(Cipher.DECRYPT_MODE, markerKey(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
        return new String(ci.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }
    private static void dropMarker(Context c) {
        c.getSharedPreferences(WIPE_P, Context.MODE_PRIVATE).edit().clear().commit();
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(WIPE_KEY); } catch (Exception ignored) { }
    }
    private static SecretKey markerKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(WIPE_KEY)) return ((KeyStore.SecretKeyEntry) ks.getEntry(WIPE_KEY, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(WIPE_KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }
}
