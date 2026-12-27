package at.stoicranger.fieldkit;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;

/**
 * Offline map files on the phone (remark #7): files/maps/<name>.pmtiles, in the app's own storage (not in the
 * phone backup, removed with the app). Files come from the user's Nextcloud (/StoicRanger_Maps/, written by the
 * Stoic Ranger Map Manager) or are picked by hand. Only plain names ending in .pmtiles are accepted.
 * The page reads them in pieces: https://appassets.androidplatform.net/maps/<name>?o=<offset>&l=<length>.
 *
 * 0.11.0 (Manuel 2026-12-27: one storage place, all apps read it): when SR Recon is installed and lets Field Kit use
 * its maps, the maps live in Recon's files/maps/. A file Field Kit no longer has itself is read from Recon's
 * provider (content://at.stoicranger.recon.link/maps/<name>, a real file, so ranges work) and listed with
 * src "recon". Field Kit's own copy is deleted only after Recon's copy was checked (navTaken, same size and SHA-256).
 */
final class MapFiles {
    private MapFiles() { }

    static File dir(Context c) { File d = new File(c.getFilesDir(), "maps"); d.mkdirs(); return d; }

    static boolean safe(String name) {
        return name != null && name.matches("[A-Za-z0-9._ ()-]{1,120}\\.pmtiles") && !name.contains("..") && !name.startsWith(".");
    }

    static File file(Context c, String name) throws IOException {
        if (!safe(name)) throw new IOException("bad file name");
        return new File(dir(c), name);
    }

    /** [{name, bytes, mtime}] of the finished map files (no .part files); 0.11.0 plus Recon's files {.., src:"recon"}. */
    static String list(Context c) {
        JSONArray a = new JSONArray();
        java.util.HashSet<String> own = new java.util.HashSet<String>();
        File[] all = dir(c).listFiles();
        if (all != null) for (File f : all) {
            if (!f.isFile() || !safe(f.getName())) continue;
            try { a.put(new JSONObject().put("name", f.getName()).put("bytes", f.length()).put("mtime", f.lastModified())); own.add(f.getName()); }
            catch (Exception ignored) { }
        }
        JSONArray r = reconFiles(c);
        for (int i = 0; r != null && i < r.length(); i++) {
            JSONObject f = r.optJSONObject(i);
            if (f == null || !safe(f.optString("name")) || own.contains(f.optString("name"))) continue;
            try { a.put(new JSONObject().put("name", f.optString("name")).put("bytes", f.optLong("bytes")).put("src", "recon")); } catch (Exception ignored) { }
        }
        return a.toString();
    }

    // ---------- SR Recon's maps (0.11.0) ----------
    static final String RECON_LINK = "content://at.stoicranger.recon.link";
    /** Recon's "maps" answer {maps, files} or {error}; {error:"no-provider"} when Recon is missing or too old. */
    static JSONObject reconMaps(Context c) {
        try {
            android.os.Bundle b = c.getContentResolver().call(android.net.Uri.parse(RECON_LINK), "maps", null, null);
            String j = b == null ? null : b.getString("json");
            return j == null ? new JSONObject().put("error", "no-provider") : new JSONObject(j);
        } catch (SecurityException e) { return err("not-permitted"); }
        catch (Exception e) { return err("no-provider"); }
    }
    private static JSONObject err(String code) { try { return new JSONObject().put("error", code); } catch (Exception e) { return new JSONObject(); } }
    private static JSONArray cache; private static long cacheAt;
    static synchronized JSONArray reconFiles(Context c) {
        if (cache != null && System.currentTimeMillis() - cacheAt < 10000) return cache;
        JSONObject o = reconMaps(c);
        cache = o.has("error") ? new JSONArray() : o.optJSONArray("files");
        if (cache == null) cache = new JSONArray();
        cacheAt = System.currentTimeMillis();
        return cache;
    }
    static synchronized void dropCache() { cache = null; }
    static android.os.ParcelFileDescriptor openRecon(Context c, String name) throws IOException {
        if (!safe(name)) throw new IOException("bad file name");
        android.os.ParcelFileDescriptor pfd;
        try { pfd = c.getContentResolver().openFileDescriptor(android.net.Uri.parse(RECON_LINK + "/maps/" + android.net.Uri.encode(name)), "r"); }
        catch (Exception e) { throw new IOException("SR Recon did not hand over " + name); }
        if (pfd == null) throw new IOException("SR Recon did not hand over " + name);
        return pfd;
    }

    static byte[] read(Context c, String name, long offset, int length) throws IOException {
        File f = file(c, name);
        if (length < 0 || length > 16 * 1024 * 1024 || offset < 0) throw new IOException("bad range");
        if (!f.isFile()) {                       // 0.11.0: the map lives in SR Recon
            try (android.os.ParcelFileDescriptor pfd = openRecon(c, name);
                 FileInputStream in = new FileInputStream(pfd.getFileDescriptor())) {
                java.nio.channels.FileChannel ch = in.getChannel();
                long len = ch.size();
                if (offset >= len) return new byte[0];
                java.nio.ByteBuffer bb = java.nio.ByteBuffer.allocate((int) Math.min(length, len - offset));
                while (bb.hasRemaining()) { if (ch.read(bb, offset + bb.position()) < 0) break; }
                return bb.array();
            }
        }
        try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
            long len = r.length();
            if (offset >= len) return new byte[0];
            int n = (int) Math.min(length, len - offset);
            byte[] b = new byte[n];
            r.seek(offset);
            r.readFully(b);
            return b;
        }
    }

    /** A piece of a file as a stream, for the WebView (shouldInterceptRequest). */
    static InputStream slice(Context c, String name, long offset, int length) throws IOException {
        return new java.io.ByteArrayInputStream(read(c, name, offset, length));
    }

    static boolean delete(Context c, String name) {
        try { File f = file(c, name); return !f.exists() || f.delete(); } catch (IOException e) { return false; }
    }

    static long free(Context c) { return dir(c).getUsableSpace(); }

    /** Moves a finished .part file into place (replacing an older copy only now, when the new one is complete). */
    static boolean finish(File part, File target) {
        File old = new File(target.getPath() + ".old");
        old.delete();
        if (target.exists() && !target.renameTo(old)) return false;
        if (!part.renameTo(target)) { old.renameTo(target); return false; }
        old.delete();
        return true;
    }

    static String sha256(File f) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        try (InputStream is = new FileInputStream(f)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = is.read(buf)) > 0) md.update(buf, 0, n);
        }
        return hex(md.digest());
    }

    static String hex(byte[] d) {
        StringBuilder b = new StringBuilder();
        for (byte x : d) b.append(String.format("%02x", x & 0xff));
        return b.toString();
    }
}
