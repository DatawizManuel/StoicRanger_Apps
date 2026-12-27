package at.stoicranger.comms;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONObject;

/**
 * SR_Comms link for SR Recon (0.5.0, REMARKS #40; contract: recon/LINK-CONTRACT.md §4).
 * content://at.stoicranger.comms.link, ContentResolver.call(uri, method, arg JSON, null) → Bundle "json".
 *
 * Who may call: the manifest guards it with the Stoic Ranger signature permission (declared by SR Field Kit); on top
 * of that only the package at.stoicranger.recon, signed with the same key as SR_Comms, gets an answer (everyone else
 * "unknown method"). Data methods need the user's one-time "SR Recon erlauben" (Einstellungen › Verknüpfte Apps);
 * until then they answer no-consent and SR_Comms asks the user the next time it is open.
 * 0.6.0 (#44, contract v3 §5): with the user's switch "Teams für SR Recon auch gesperrt" (default on) groups,
 * positions and shareState also answer while SR_Comms is locked. Nothing behind the passcode is opened for that:
 *  - live: SR_Comms was unlocked since it started and its process still runs (the lock is a screen over the running
 *    app; master key and Matrix keys are in memory anyway) → the page answers as when unlocked;
 *  - not live (cold start, nothing decrypted yet): groups from a small cache (ids, names, member counts; Keystore-
 *    encrypted, no content, no keys), positions = the last answer still in memory (or none) with asOf, shareState
 *    likewise. Stop sharing works always (stored, applied before any share resumes); start needs live.
 * Messages, chats, the recovery key and the master key never go through here. The "00" wipe and log out clear it all.
 */
public final class LinkProvider extends ContentProvider {
    static final String RECON = "at.stoicranger.recon";
    private static final String PREFS = "src-link";

    @Override public boolean onCreate() { return true; }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        String json;
        try { json = answer(method, arg); }
        catch (Exception e) { json = err("failed"); }
        Bundle b = new Bundle();
        b.putString("json", json);
        return b;
    }

    private String answer(String method, String arg) throws Exception {
        Context c = getContext();
        String caller = getCallingPackage();
        if (c == null || !RECON.equals(caller) || !sameKey(c, caller)) return err("unknown method");
        if ("status".equals(method)) {
            return new JSONObject().put("app", "sr-comms").put("version", version(c)).put("link", 2)
                .put("unlocked", MainActivity.linkOpen()).put("linkWhileLocked", whileLocked(c)).put("live", MainActivity.pageLive()).toString();
        }
        if (!"groups".equals(method) && !"positions".equals(method) && !"shareState".equals(method) && !"share".equals(method)) return err("unknown method");
        if (!allowed(c)) {
            prefs(c).edit().putBoolean("asked", true).apply();
            MainActivity.js("window.SRC && SRC.linkAsk && SRC.linkAsk()");
            return err("no-consent");
        }
        boolean open = MainActivity.linkOpen();
        if (!open && !whileLocked(c)) return err("locked");
        String a = arg == null || arg.length() == 0 ? "{}" : arg;
        if (a.length() > 8192) return err("failed");
        if (MainActivity.pageLive()) {
            String r = MainActivity.askPage(method, a, open, 8000);
            if (r != null) { remember(method, a, r); return r; }
            if (open) return err("failed");
        }
        return cold(c, method, a);
    }

    /* ---------- answers while SR_Comms has nothing decrypted (not live) ---------- */
    private static final java.util.Map<String, String> last = new java.util.HashMap<String, String>();
    private static synchronized void remember(String method, String arg, String r) {
        if (r.contains("\"error\"")) return;
        if ("positions".equals(method)) last.put("positions" + arg, r);
        else if ("shareState".equals(method)) last.put("shareState", r);
    }
    private static synchronized String cold(Context c, String method, String arg) throws Exception {
        if ("groups".equals(method)) {
            String g = Store.decrypt(prefs(c).getString("groups", ""));
            return g.isEmpty() ? "{\"groups\":[]}" : g;
        }
        if ("positions".equals(method)) { String r = last.get("positions" + arg); return r != null ? r : "{\"positions\":[],\"asOf\":null}"; }
        if ("shareState".equals(method)) { String r = last.get("shareState"); return r != null ? r : "{\"on\":false}"; }
        // share
        JSONObject o = new JSONObject(arg);
        if (o.optInt("minutes", -1) == 0 && o.optString("group").length() > 0) {
            org.json.JSONArray st = new org.json.JSONArray(prefs(c).getString("stops", "[]"));
            st.put(o.getString("group"));
            prefs(c).edit().putString("stops", st.toString()).apply();
            last.remove("shareState");
            return "{\"ok\":true}";
        }
        return "{\"error\":\"locked\",\"needs\":\"unlock\"}";
    }
    /** Group list for the cold answers (written by the page whenever it answers groups or starts). */
    static void cacheGroups(Context c, String json) {
        if (json == null || json.length() > 65536) return;
        String enc = Store.encrypt(json);
        if (!enc.isEmpty()) prefs(c).edit().putString("groups", enc).apply();
    }
    /** Stops asked for while SR_Comms was not running: the page applies them before resuming live shares. */
    static String takeStops(Context c) { String s = prefs(c).getString("stops", "[]"); prefs(c).edit().remove("stops").apply(); return s; }
    static boolean whileLocked(Context c) { return prefs(c).getBoolean("whileLocked", true); }
    static void setWhileLocked(Context c, boolean on) { prefs(c).edit().putBoolean("whileLocked", on).apply(); }
    /** Log out and "00" wipe: consent, cache and pending stops go too. */
    static synchronized void clear(Context c) { prefs(c).edit().clear().commit(); last.clear(); }

    static boolean sameKey(Context c, String pkg) {
        try { return c.getPackageManager().checkSignatures(c.getPackageName(), pkg) == PackageManager.SIGNATURE_MATCH; }
        catch (Exception e) { return false; }
    }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static boolean allowed(Context c) { return prefs(c).getBoolean("recon", false); }
    /** {recon: consent given, asked: Recon asked without consent, installed} for Einstellungen › Verknüpfte Apps. */
    static String info(Context c) {
        try {
            return new JSONObject().put("recon", allowed(c)).put("asked", prefs(c).getBoolean("asked", false)).put("whileLocked", whileLocked(c))
                .put("installed", Push.installed(c, RECON)).toString();
        } catch (Exception e) { return "{}"; }
    }
    static void set(Context c, boolean on) { prefs(c).edit().putBoolean("recon", on).putBoolean("asked", false).apply(); }
    static void clearAsked(Context c) { prefs(c).edit().putBoolean("asked", false).apply(); }

    private static String version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }
    private static String err(String why) { return "{\"error\":\"" + why + "\"}"; }

    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
