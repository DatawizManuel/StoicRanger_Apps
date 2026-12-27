package at.stoicranger.comms;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;

/**
 * Shared map store (0.5.0, Manuel 2026-12-27: every map only once on the phone). SR Recon holds the map files;
 * SR_Comms reads them read-only through Recon's link (recon/LINK-CONTRACT.md v2 §4: call "maps", openFile
 * content://at.stoicranger.recon.link/maps/NAME, mode "r", a real file descriptor so PMTiles range reads can seek).
 * Recon missing, an error or no consent → SR_Comms uses its own files/maps as before.
 * Own copies of maps Recon also has are deleted only after the same byte size AND the same SHA-256 read through Recon.
 */
final class ReconMaps {
    static final String AUTH = "at.stoicranger.recon.link";
    static final String ACTION_MAPS = "at.stoicranger.recon.action.MAPS";
    private static final Map<String, FileChannel> open = new HashMap<String, FileChannel>();
    private static final Map<String, ParcelFileDescriptor> pfds = new HashMap<String, ParcelFileDescriptor>();
    private static volatile Map<String, Long> files = new HashMap<String, Long>();
    static volatile String state = "missing";            // ok | no-consent | missing | error

    private ReconMaps() { }

    /** Recon's answer to "maps", or null (state says why). Remembers the file list for read(). */
    static JSONObject list(Context c) {
        if (!Push.installed(c, LinkProvider.RECON)) { state = "missing"; files = new HashMap<String, Long>(); return null; }
        try {
            Bundle b = c.getContentResolver().call(Uri.parse("content://" + AUTH), "maps", null, null);
            String s = b == null ? null : b.getString("json");
            JSONObject o = s == null ? null : new JSONObject(s);
            if (o == null || o.has("error")) {
                state = o != null && "no-consent".equals(o.optString("error")) ? "no-consent" : "error";
                files = new HashMap<String, Long>();
                return null;
            }
            Map<String, Long> f = new HashMap<String, Long>();
            JSONArray fa = o.optJSONArray("files");
            if (fa != null) for (int i = 0; i < fa.length(); i++) {
                JSONObject x = fa.getJSONObject(i);
                if (MapFiles.safe(x.optString("name"))) f.put(x.getString("name"), x.optLong("bytes", -1));
            }
            files = f;
            state = "ok";
            return o;
        } catch (Exception e) {
            state = "error"; files = new HashMap<String, Long>();
            return null;
        }
    }

    static boolean has(String name) { return files.containsKey(name); }
    static long bytes(String name) { Long b = files.get(name); return b == null ? -1 : b; }

    private static synchronized FileChannel channel(Context c, String name) throws IOException {
        FileChannel ch = open.get(name);
        if (ch != null && ch.isOpen()) return ch;
        if (!MapFiles.safe(name)) throw new IOException("bad file name");
        ParcelFileDescriptor p = c.getContentResolver().openFileDescriptor(Uri.parse("content://" + AUTH + "/maps/" + Uri.encode(name)), "r");
        if (p == null) throw new IOException("no file");
        ch = new FileInputStream(p.getFileDescriptor()).getChannel();
        open.put(name, ch); pfds.put(name, p);
        return ch;
    }

    static byte[] read(Context c, String name, long offset, int length) throws IOException {
        if (length < 0 || length > 16 * 1024 * 1024 || offset < 0) throw new IOException("bad range");
        FileChannel ch = channel(c, name);
        long size = ch.size();
        if (offset >= size) return new byte[0];
        ByteBuffer buf = ByteBuffer.allocate((int) Math.min(length, size - offset));
        long pos = offset;
        while (buf.hasRemaining()) { int n = ch.read(buf, pos); if (n < 0) break; pos += n; }
        if (buf.hasRemaining()) { byte[] b = new byte[buf.position()]; System.arraycopy(buf.array(), 0, b, 0, b.length); return b; }
        return buf.array();
    }

    static synchronized void closeAll() {
        for (ParcelFileDescriptor p : pfds.values()) { try { p.close(); } catch (Exception ignored) { } }
        pfds.clear(); open.clear();
    }

    static String sha256(Context c, String name) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        FileChannel ch = channel(c, name);
        ByteBuffer buf = ByteBuffer.allocate(1 << 20);
        long pos = 0;
        while (true) {
            buf.clear();
            int n = ch.read(buf, pos);
            if (n <= 0) break;
            d.update(buf.array(), 0, n);
            pos += n;
        }
        return MapFiles.hex(d.digest());
    }

    /** Deletes own map files that Recon has too: only with the same size and the same SHA-256. → {removed:[…], kept:[…]} */
    static String dedupe(Context c) {
        JSONArray removed = new JSONArray(), kept = new JSONArray();
        try {
            if (list(c) == null) return new JSONObject().put("ok", false).put("reason", state).toString();
            java.io.File[] all = MapFiles.dir(c).listFiles();
            if (all != null) for (java.io.File f : all) {
                String n = f.getName();
                if (!f.isFile() || !MapFiles.safe(n) || !has(n)) continue;
                if (bytes(n) != f.length()) { kept.put(n); continue; }
                String mine = MapFiles.sha256(f), theirs = sha256(c, n);
                if (mine.equals(theirs) && f.delete()) removed.put(n); else kept.put(n);
            }
            return new JSONObject().put("ok", true).put("removed", removed).put("kept", kept).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("ok", false).put("reason", "error").put("removed", removed).toString(); } catch (Exception e2) { return "{\"ok\":false}"; }
        }
    }

    /** Opens Recon's Maps page (downloads happen there, once for all apps). */
    static boolean openMaps(Context c) {
        try {
            Intent i = new Intent(ACTION_MAPS).setPackage(LinkProvider.RECON).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            return true;
        } catch (Exception e) { return false; }
    }
}
