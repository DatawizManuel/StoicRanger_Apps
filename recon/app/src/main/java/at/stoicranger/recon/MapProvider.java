package at.stoicranger.recon;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;

/**
 * One map store on the phone (Manuel 2026-12-27: maps are downloaded and stored once, every app reads them from
 * there). SR Recon holds the maps in files/maps/; SR Field Kit and SR_Comms read them here, read-only.
 * Contract: recon/LINK-CONTRACT.md §4. Authority at.stoicranger.recon.link.
 *   call("status") → {app:"sr-recon", version, link:2}
 *   call("maps")   → {maps:[catalog entries as in sr-maps], files:[{name, bytes}]}
 *   openFile("maps/<name>", "r") → the map file itself (a real file descriptor, so PMTiles range reads can seek).
 * Each call is checked: Stoic Ranger signature permission, caller package (Field Kit or Comms only), and the user's
 * one-time "Share maps with …" in Recon (native prefs rc-link, key maps.<app>). No consent → {"error":"no-consent"}
 * and Recon shows the request on its next start. Map files are served while Recon is locked: they hold public map
 * data only. Sightings, routes, points and settings never leave through this provider.
 */
public class MapProvider extends ContentProvider {
    static final String PERMISSION = "at.stoicranger.permission.LINK";
    static final String PREFS = "rc-link";
    static final String CATALOG = "maps-catalog.json";

    @Override public boolean onCreate() { return true; }

    static String appOf(String pkg) {
        if ("at.stoicranger.fieldkit".equals(pkg)) return "fieldkit";
        if ("at.stoicranger.comms".equals(pkg)) return "comms";
        return null;
    }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static boolean allowed(Context c, String app) { return app != null && prefs(c).getBoolean("maps." + app, false); }
    static void setAllowed(Context c, String app, boolean on) { prefs(c).edit().putBoolean("maps." + app, on).remove("asked." + app).apply(); }
    /** {fieldkit:{allowed, asked}, comms:{…}} for the settings page. */
    static String shareState(Context c) {
        JSONObject o = new JSONObject();
        try {
            for (String a : new String[]{"fieldkit", "comms"})
                o.put(a, new JSONObject().put("allowed", allowed(c, a)).put("asked", prefs(c).getLong("asked." + a, 0)));
        } catch (Exception ignored) { }
        return o.toString();
    }
    /** The page writes the catalog (names, regions, files) here whenever sr-maps changes; the provider reads it. */
    static boolean setCatalog(Context c, String json) {
        try {
            new JSONArray(json);
            File t = new File(c.getFilesDir(), CATALOG + ".tmp");
            try (FileOutputStream o = new FileOutputStream(t)) { o.write(json.getBytes("UTF-8")); }
            return t.renameTo(new File(c.getFilesDir(), CATALOG));
        } catch (Exception e) { return false; }
    }
    private static JSONArray catalog(Context c) {
        File f = new File(c.getFilesDir(), CATALOG);
        if (!f.isFile()) return new JSONArray();
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] b = new byte[(int) Math.min(f.length(), 2 * 1024 * 1024)];
            int n = 0, r;
            while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r;
            return new JSONArray(new String(b, 0, n, "UTF-8"));
        } catch (Exception e) { return new JSONArray(); }
    }

    /** null = this caller may read maps; otherwise the error code. */
    private String check() {
        Context c = getContext();
        if (c.checkCallingPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) throw new SecurityException("needs " + PERMISSION);
        String app = appOf(getCallingPackage());
        if (app == null) return "unknown method";
        if (!allowed(c, app)) { prefs(c).edit().putLong("asked." + app, System.currentTimeMillis()).apply(); return "no-consent"; }
        return null;
    }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        Bundle out = new Bundle();
        try {
            JSONObject o;
            if ("status".equals(method)) {
                if (getContext().checkCallingPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) throw new SecurityException("needs " + PERMISSION);
                o = new JSONObject().put("app", "sr-recon").put("link", 2)
                        .put("version", getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName);
            } else if ("maps".equals(method)) {
                String err = check();
                if (err != null) o = new JSONObject().put("error", err);
                else o = new JSONObject().put("maps", catalog(getContext())).put("files", new JSONArray(MapFiles.list(getContext())));
            } else {
                o = new JSONObject().put("error", "unknown method");
            }
            out.putString("json", o.toString());
        } catch (SecurityException e) {
            throw e;
        } catch (Exception e) {
            out.putString("json", "{\"error\":\"failed\"}");
        }
        return out;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("read-only");
        String err = check();
        if (err != null) throw new FileNotFoundException(err);
        java.util.List<String> seg = uri.getPathSegments();
        if (seg.size() != 2 || !"maps".equals(seg.get(0)) || !MapFiles.safe(seg.get(1))) throw new FileNotFoundException("bad name");
        File f = new File(MapFiles.dir(getContext()), seg.get(1));
        if (!f.isFile()) throw new FileNotFoundException("no such map");
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    // no rows, no writes
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return "application/octet-stream"; }
    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException("read-only"); }
    @Override public int delete(Uri u, String s, String[] a) { throw new UnsupportedOperationException("read-only"); }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException("read-only"); }
}
