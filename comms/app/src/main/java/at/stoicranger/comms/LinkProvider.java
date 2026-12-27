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
 * While SR_Comms is locked (or not open: a new window always starts locked) every data method answers "locked":
 * no position leaves SR_Comms. The answers come from the page (js/link.js, green groups only), which holds the
 * decrypted chats in memory; nothing is cached here.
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
            return new JSONObject().put("app", "sr-comms").put("version", version(c)).put("link", 1)
                .put("unlocked", MainActivity.linkOpen()).toString();
        }
        if (!"groups".equals(method) && !"positions".equals(method) && !"shareState".equals(method) && !"share".equals(method)) return err("unknown method");
        if (!allowed(c)) {
            prefs(c).edit().putBoolean("asked", true).apply();
            MainActivity.js("window.SRC && SRC.linkAsk && SRC.linkAsk()");
            return err("no-consent");
        }
        if (!MainActivity.linkOpen()) return err("locked");
        String a = arg == null || arg.length() == 0 ? "{}" : arg;
        if (a.length() > 8192) return err("failed");
        String r = MainActivity.askPage(method, a, 8000);
        return r == null ? err("failed") : r;
    }

    static boolean sameKey(Context c, String pkg) {
        try { return c.getPackageManager().checkSignatures(c.getPackageName(), pkg) == PackageManager.SIGNATURE_MATCH; }
        catch (Exception e) { return false; }
    }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static boolean allowed(Context c) { return prefs(c).getBoolean("recon", false); }
    /** {recon: consent given, asked: Recon asked without consent, installed} for Einstellungen › Verknüpfte Apps. */
    static String info(Context c) {
        try {
            return new JSONObject().put("recon", allowed(c)).put("asked", prefs(c).getBoolean("asked", false))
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
