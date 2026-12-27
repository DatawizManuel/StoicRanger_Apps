package at.stoicranger.recon;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * SR Recon's side of the links to SR Field Kit and SR_Comms (recon/LINK-CONTRACT.md). Both answer only apps signed
 * with the same key (signature permission at.stoicranger.permission.LINK), and the page calls this only after the
 * user agreed once in Recon (Settings › Linked apps). Only the methods listed here can be called.
 *   SR Field Kit (at.stoicranger.fieldkit.link): status, storage (Nextcloud login, password stays in Java), navData,
 *     openFile maps/<name> (read-only copy of one offline map).
 *   SR_Comms (at.stoicranger.comms.link): status, groups, positions, share, shareState; a sighting card goes by the
 *     intent at.stoicranger.comms.action.SIGHTING, where Comms shows its own green-only chat picker.
 * An app that does not offer a method answers "no-provider" / "unknown method": Recon then says which update it needs.
 */
final class Links {
    static final String FK = "at.stoicranger.fieldkit", COMMS = "at.stoicranger.comms";
    static final String ACTION_SIGHTING = "at.stoicranger.comms.action.SIGHTING";
    private Links() { }

    private static JSONObject app(Context c, String pkg) throws Exception {
        JSONObject o = new JSONObject();
        try { PackageInfo pi = c.getPackageManager().getPackageInfo(pkg, 0); o.put("installed", true).put("version", pi.versionName); }
        catch (PackageManager.NameNotFoundException e) { o.put("installed", false); }
        return o;
    }
    static JSONObject apps(Context c) {
        JSONObject o = new JSONObject();
        try { o.put("fieldkit", app(c, FK)).put("comms", app(c, COMMS)); } catch (Exception ignored) { }
        return o;
    }

    private static String pkg(String app) { return "fieldkit".equals(app) ? FK : "comms".equals(app) ? COMMS : null; }
    private static boolean allowed(String app, String m) {
        if ("fieldkit".equals(app)) return "status".equals(m) || "storage".equals(m) || "navData".equals(m) || "navTaken".equals(m);
        if ("comms".equals(app)) return "status".equals(m) || "groups".equals(m) || "positions".equals(m) || "share".equals(m) || "shareState".equals(m);
        return false;
    }

    static String call(Context c, String app, String method, String arg) {
        String p = pkg(app);
        if (p == null || !allowed(app, method)) return "{\"error\":\"unknown method\"}";
        try {
            Bundle b = c.getContentResolver().call(Uri.parse("content://" + p + ".link"), method, arg, null);
            String j = b == null ? null : b.getString("json");
            if (j == null) return "{\"error\":\"no-provider\"}";
            if ("storage".equals(method)) {     // the page never sees the Nextcloud password
                JSONObject o = new JSONObject(j); o.put("hasPassword", o.optString("password").length() > 0); o.remove("password"); return o.toString();
            }
            return j;
        } catch (IllegalArgumentException e) { return "{\"error\":\"no-provider\"}"; }      // not installed, or no link in that version
        catch (SecurityException e) { return "{\"error\":\"not-permitted\"}"; }            // other signing key, or permission missing
        catch (Exception e) { return "{\"error\":\"failed\"}"; }
    }

    /** Field Kit's Nextcloud login, password included, straight into Recon's encrypted setting. */
    static boolean adoptStorage(Context c) {
        try {
            Bundle b = c.getContentResolver().call(Uri.parse("content://" + FK + ".link"), "storage", null, null);
            String j = b == null ? null : b.getString("json");
            if (j == null) return false;
            JSONObject o = new JSONObject(j);
            if (o.has("error") || o.optString("url").isEmpty()) return false;
            o.put("mode", "nextcloud");
            String pw = o.has("password") ? o.optString("password", "") : null;
            return SyncStore.set(c, o, pw, o.optString("changed", ""));
        } catch (Exception e) { return false; }
    }

    /** One map file from Field Kit → files/maps/<name> (.part first, checked for the PMTiles header). null = done. */
    static String copyMap(Context c, String name) {
        if (!MapFiles.safe(name)) return "bad map name";
        File part = new File(MapFiles.dir(c), name + ".part"), target;
        try { target = MapFiles.file(c, name); } catch (Exception e) { return "bad map name"; }
        try (InputStream is = c.getContentResolver().openInputStream(Uri.parse("content://" + FK + ".link/maps/" + Uri.encode(name)))) {
            if (is == null) return "SR Field Kit did not hand over " + name + ".";
            byte[] head = new byte[7];
            try (OutputStream os = new FileOutputStream(part)) {
                byte[] buf = new byte[262144]; int n; boolean first = true;
                while ((n = is.read(buf)) > 0) {
                    if (first) { System.arraycopy(buf, 0, head, 0, Math.min(7, n)); first = false; }
                    os.write(buf, 0, n);
                }
            }
            if (!"PMTiles".equals(new String(head, StandardCharsets.US_ASCII))) { part.delete(); return name + " is not a map file."; }
            if (!MapFiles.finish(part, target)) { part.delete(); return "Could not store " + name + "."; }
            return null;
        } catch (SecurityException e) { part.delete(); return "SR Field Kit does not allow it (different signing key)."; }
        catch (java.io.FileNotFoundException e) { part.delete(); return "SR Field Kit can't hand over map files yet (needs SR Field Kit 0.11.0)."; }
        catch (Exception e) { part.delete(); return e.getMessage() == null ? "failed" : e.getMessage(); }
    }

    /** The intent that hands a sighting card to SR_Comms, or null when the installed Comms can't take one. */
    static Intent sightingIntent(Context c, String json) throws Exception {
        JSONObject card = new JSONObject(json);
        Intent i = new Intent(ACTION_SIGHTING).setPackage(COMMS);
        i.putExtra("card", card.toString());
        i.putExtra(Intent.EXTRA_TEXT, card.optString("text"));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return c.getPackageManager().resolveActivity(i, 0) == null ? null : i;
    }
}
