package at.stoicranger.fieldkit;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * 0.11.0 (remarks #33, #31): Navigate's data for SR Recon, read-only (13_recon/releases/v0.1.0/LINK-CONTRACT.md §3).
 * Only the package at.stoicranger.recon (signed with the Stoic Ranger key) and only after the user tapped "Allow" in
 * Field Kit. Every hand-out is recorded (time, counts, a fingerprint of points/routes/maps), so Field Kit can offer
 * "Navigate moved to SR Recon" only after Recon read exactly the data that is in Field Kit now.
 *
 * Prefs "fk-links" (nothing secret): recon = "allow" | "deny" | "" (not asked); askedAt = last refused call while
 * not allowed (ms); read = {t, points, routes, maps, hash} of the last hand-out; taken = Recon's navTaken report
 * {t, at, fp, points, routes, deleted, kept}. No lambdas (cloud build).
 */
final class NavLink {
    static final String RECON = "at.stoicranger.recon";
    static final String[] KEYS = {"sr-points", "sr-routes", "sr-route-cur", "sr-decl", "sr-pos", "sr-maps-cfg", "sr-map-view", "sr-maps"};
    static final String[] OUT = {"points", "routes", "routeCur", "decl", "pos", "mapsCfg", "mapView", "maps"};
    private NavLink() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("fk-links", Context.MODE_PRIVATE); }
    static String consent(Context c) { return prefs(c).getString("recon", ""); }
    static void setConsent(Context c, String v) {
        prefs(c).edit().putString("recon", "allow".equals(v) ? "allow" : "deny".equals(v) ? "deny" : "").remove("askedAt").commit();
    }
    static void asked(Context c) { prefs(c).edit().putLong("askedAt", System.currentTimeMillis()).commit(); }

    static JSONObject data(Context c) throws Exception {
        try (FileInputStream is = new FileInputStream(new File(c.getFilesDir(), "db.json"))) {
            JSONObject d = new JSONObject(new String(MainActivity.readAll(is), StandardCharsets.UTF_8)).optJSONObject("data");
            return d == null ? new JSONObject() : d;
        } catch (java.io.FileNotFoundException e) { return new JSONObject(); }
    }

    /** The answer to navData: the Navigate keys of db.json, unchanged. */
    static JSONObject navData(Context c) throws Exception {
        JSONObject d = data(c), o = new JSONObject();
        for (int i = 0; i < KEYS.length; i++) {
            Object v = d.opt(KEYS[i]);
            if (v != null) o.put(OUT[i], v);
        }
        if (!o.has("points")) o.put("points", new JSONArray());
        if (!o.has("routes")) o.put("routes", new JSONArray());
        if (!o.has("maps")) o.put("maps", new JSONArray());
        o.put("fp", hash(o));
        return o;
    }

    /** Fingerprint of what a take-over must carry: points, routes, maps list (not position or map view). */
    static String hash(JSONObject nav) {
        try {
            String s = String.valueOf(nav.opt("points")) + "|" + nav.opt("routes") + "|" + nav.opt("maps");
            return MapFiles.hex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) { return ""; }
    }

    static void recordRead(Context c, JSONObject nav) {
        try {
            JSONObject r = new JSONObject().put("t", System.currentTimeMillis()).put("points", nav.optJSONArray("points").length())
                .put("routes", nav.optJSONArray("routes").length()).put("maps", nav.optJSONArray("maps").length()).put("hash", hash(nav));
            prefs(c).edit().putString("read", r.toString()).commit();
        } catch (Exception ignored) { }
    }

    /** navTaken from SR Recon {fp, at, points, routes, maps:[files]}: for each listed map file Field Kit has itself,
     *  read Recon's copy and compare size and SHA-256; only a match deletes Field Kit's copy (it is then read from
     *  Recon). Records the take-over for the confirm step. → {ok, deleted, kept} */
    static JSONObject taken(Context c, JSONObject in) throws Exception {
        JSONArray del = new JSONArray(), kept = new JSONArray(), want = in.optJSONArray("maps");
        JSONObject nav = navData(c);
        java.util.HashSet<String> listed = new java.util.HashSet<String>();
        JSONArray maps = nav.optJSONArray("maps");
        for (int i = 0; maps != null && i < maps.length(); i++) {
            JSONObject m = maps.optJSONObject(i); if (m == null) continue;
            for (String k : new String[]{"base", "terrain"}) { JSONObject f = m.optJSONObject(k); if (f != null) listed.add(f.optString("file")); }
        }
        MapFiles.dropCache();
        for (int i = 0; want != null && i < want.length(); i++) {
            String name = want.optString(i);
            if (!MapFiles.safe(name) || !listed.contains(name)) { kept.put(name); continue; }
            File own = MapFiles.file(c, name);
            if (!own.isFile()) continue;                       // already gone (read from Recon)
            boolean same = false;
            try (android.os.ParcelFileDescriptor pfd = MapFiles.openRecon(c, name);
                 FileInputStream rin = new FileInputStream(pfd.getFileDescriptor())) {
                if (rin.getChannel().size() == own.length()) {
                    String theirs = sha(rin), mine = MapFiles.sha256(own);
                    same = !mine.isEmpty() && mine.equalsIgnoreCase(theirs);
                }
            } catch (Exception e) { same = false; }
            if (same && own.delete()) del.put(name); else kept.put(name);
        }
        // 0.12.0: Recon 0.1.4 reports one map file per call (same fp, smallest first). Calls with the same fp add up:
        // deleted = all files checked and deleted so far, kept = files whose latest check did not match.
        java.util.LinkedHashSet<String> allDel = new java.util.LinkedHashSet<String>(), allKept = new java.util.LinkedHashSet<String>();
        try {
            JSONObject prev = new JSONObject(prefs(c).getString("taken", "{}"));
            if (prev.optString("fp").equals(in.optString("fp"))) {
                JSONArray pd = prev.optJSONArray("deleted"), pk = prev.optJSONArray("kept");
                for (int i = 0; pd != null && i < pd.length(); i++) allDel.add(pd.optString(i));
                for (int i = 0; pk != null && i < pk.length(); i++) allKept.add(pk.optString(i));
            }
        } catch (Exception ignored) { }
        for (int i = 0; i < del.length(); i++) { allDel.add(del.optString(i)); allKept.remove(del.optString(i)); }
        for (int i = 0; i < kept.length(); i++) if (!allDel.contains(kept.optString(i))) allKept.add(kept.optString(i));
        JSONObject t = new JSONObject().put("t", System.currentTimeMillis()).put("at", in.optString("at")).put("fp", in.optString("fp"))
            .put("points", in.optInt("points")).put("routes", in.optInt("routes"))
            .put("deleted", new JSONArray(allDel)).put("kept", new JSONArray(allKept));
        prefs(c).edit().putString("taken", t.toString()).commit();
        return new JSONObject().put("ok", true).put("deleted", del).put("kept", kept);
    }
    private static String sha(java.io.InputStream in) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[262144]; int n;
        while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        return MapFiles.hex(md.digest());
    }

    /** For the page: {installed, version, consent, askedAt, read:{t, points, routes, maps}, changed} – nothing secret. */
    static String state(Context c) {
        JSONObject o = new JSONObject();
        try {
            try { PackageInfo pi = c.getPackageManager().getPackageInfo(RECON, 0); o.put("installed", true).put("version", pi.versionName); }
            catch (Exception e) { o.put("installed", false); }
            SharedPreferences p = prefs(c);
            o.put("consent", p.getString("recon", "")).put("askedAt", p.getLong("askedAt", 0));
            String r = p.getString("read", "");
            if (!r.isEmpty()) {
                JSONObject rd = new JSONObject(r);
                o.put("read", rd).put("changed", !rd.optString("hash").equals(hash(navData(c))));
            }
            String t = p.getString("taken", "");
            if (!t.isEmpty()) { JSONObject tk = new JSONObject(t); o.put("taken", tk).put("takenCurrent", tk.optString("fp").equals(hash(navData(c)))); }
            JSONObject rm = MapFiles.reconMaps(c);
            o.put("reconMaps", !rm.has("error")).put("reconMapsError", rm.optString("error", ""));
        } catch (Exception ignored) { }
        return o.toString();
    }
}
