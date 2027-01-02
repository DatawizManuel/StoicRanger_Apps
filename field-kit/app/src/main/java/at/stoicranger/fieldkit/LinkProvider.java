package at.stoicranger.fieldkit;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;

import java.io.FileNotFoundException;

import org.json.JSONObject;

/**
 * Field Kit's side of the link between Stoic Ranger apps (authority at.stoicranger.fieldkit.link), guarded by the
 * signature permission at.stoicranger.permission.LINK: only apps signed with the same key can call it.
 * Shared storage rule (Manuel 2026-11-07): one database file for all linked apps; switching storage in one app
 * switches all linked apps.
 *   call("status")              → {app, version, link}
 *   call("storage")             → {mode, url, user, folder, file, changed, password, vaultFolder}
 *                                 vaultFolder (0.10.0, remark #29): the vault folder from the vault settings, always
 *                                 given (the default <folder>vault/ when none was chosen); SR_Comms reads it.
 *   call("setStorage", json)    → {ok}; json as above (password optional). Applied only if newer than ours.
 * 0.11.0 (remark #33, 13_recon/releases/v0.1.0/LINK-CONTRACT.md §3), for SR Recon only (caller package
 * at.stoicranger.recon) and only after "Allow" in Field Kit; read-only:
 *   call("status")              → {app, version, link: 2, unlocked}
 *   call("navData")             → {points, routes, routeCur, decl, pos, mapsCfg, mapView, maps} | {error: no-consent|locked}
 *   openFile maps/<name>, "r"   → one finished map file that sr-maps lists (also while locked: public map data)
 *   call("navTaken", json)      → {ok, deleted, kept}: Recon took over; checked duplicates of map files are deleted
 *                                 (contract v2, recon/LINK-CONTRACT.md); navData carries "fp" for it
 * Any other caller gets "unknown method" for the new methods. While the app lock is closed: "locked".
 */
public class LinkProvider extends ContentProvider {
    static final String PERMISSION = "at.stoicranger.permission.LINK";

    @Override public boolean onCreate() { return true; }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        if (getContext().checkCallingPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED)
            throw new SecurityException("needs " + PERMISSION);
        Bundle out = new Bundle();
        try {
            JSONObject o;
            if ("status".equals(method)) {
                o = new JSONObject();
                o.put("app", "sr-field-kit");
                o.put("version", getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName);
                o.put("link", 2);
                o.put("unlocked", Lock.openNow(getContext()));
            } else if ("storage".equals(method)) {
                o = SyncStore.get(getContext(), true);
                String vf = SyncStore.vaultFolder(getContext());
                o.put("vaultFolder", vf.isEmpty() ? o.optString("folder", "/Stoic Ranger/") + "vault/" : vf);
            } else if ("navData".equals(method)) {
                if (!NavLink.RECON.equals(getCallingPackage())) o = new JSONObject().put("error", "unknown method");
                else if (!"allow".equals(NavLink.consent(getContext()))) { NavLink.asked(getContext()); o = new JSONObject().put("error", "no-consent"); }
                else if (!Lock.openNow(getContext())) o = new JSONObject().put("error", "locked");
                else { o = NavLink.navData(getContext()); NavLink.recordRead(getContext(), o); }
            } else if ("navTaken".equals(method)) {
                // map files are public data, so this works with Field Kit locked too; it only deletes checked duplicates
                if (!NavLink.RECON.equals(getCallingPackage())) o = new JSONObject().put("error", "unknown method");
                else if (!"allow".equals(NavLink.consent(getContext()))) o = new JSONObject().put("error", "no-consent");
                else o = NavLink.taken(getContext(), new JSONObject(arg == null ? "{}" : arg));
            } else if ("setStorage".equals(method)) {
                JSONObject in = new JSONObject(arg == null ? "{}" : arg);
                String theirs = in.optString("changed", ""), ours = SyncStore.get(getContext(), false).optString("changed", "");
                o = new JSONObject();
                if (theirs.compareTo(ours) >= 0) {
                    String pw = in.has("password") ? in.optString("password", "") : null;
                    o.put("ok", SyncStore.set(getContext(), in, pw, theirs));
                } else o.put("ok", false).put("reason", "older");
            } else {
                o = new JSONObject().put("error", "unknown method");
            }
            out.putString("json", o.toString());
        } catch (Exception e) {
            out.putString("json", "{\"error\":\"failed\"}");
        }
        return out;
    }

    /** 0.11.0: one finished offline map for SR Recon (read-only). Same checks as navData; the name must be listed in sr-maps. */
    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (getContext().checkCallingPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) throw new SecurityException("needs " + PERMISSION);
        if (!"r".equals(mode)) throw new FileNotFoundException("read-only");
        if (!NavLink.RECON.equals(getCallingPackage())) throw new FileNotFoundException("not allowed");
        if (!"allow".equals(NavLink.consent(getContext()))) { NavLink.asked(getContext()); throw new FileNotFoundException("no-consent"); }
        // no lock check: map files are public map data, and a long copy must not break off when the lock time passes
        java.util.List<String> seg = uri.getPathSegments();
        if (seg.size() != 2 || !"maps".equals(seg.get(0))) throw new FileNotFoundException("bad path");
        String name = seg.get(1);
        if (name.contains("/") || name.contains("..") || name.endsWith(".part") || !MapFiles.safe(name) || !listed(name)) throw new FileNotFoundException("not a map");
        try {
            java.io.File f = MapFiles.file(getContext(), name);
            if (!f.isFile()) throw new FileNotFoundException("missing");
            return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        } catch (java.io.IOException e) { throw new FileNotFoundException("missing"); }
    }
    private boolean listed(String name) {
        try {
            org.json.JSONArray maps = NavLink.navData(getContext()).optJSONArray("maps");
            for (int i = 0; maps != null && i < maps.length(); i++) {
                JSONObject m = maps.optJSONObject(i); if (m == null) continue;
                for (String k : new String[]{"base", "terrain"}) { JSONObject f = m.optJSONObject(k); if (f != null && name.equals(f.optString("file"))) return true; }
            }
        } catch (Exception ignored) { }
        return false;
    }

    // no rows, no writes through the table API
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException("read-only"); }
    @Override public int delete(Uri u, String s, String[] a) { throw new UnsupportedOperationException("read-only"); }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException("read-only"); }
}
