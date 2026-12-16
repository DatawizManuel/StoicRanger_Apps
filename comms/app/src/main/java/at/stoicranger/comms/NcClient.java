package at.stoicranger.comms;

import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Minimal WebDAV client for Nextcloud (https only): GET, PUT (with If-Match / If-None-Match), MKCOL, PROPFIND,
 * DELETE. Paths are relative to the user's files: https://host/remote.php/dav/files/<user>/<path>. Only the address
 * saved in Store (SR_Comms settings) is ever contacted. HttpURLConnection does not allow MKCOL/PROPFIND, so the method field is set
 * directly (it is a protected field of java.net.HttpURLConnection).
 */
final class NcClient {
    private NcClient() { }

    static String davUrl(String base, String user, String path) throws Exception {
        StringBuilder b = new StringBuilder(base).append("/remote.php/dav/files/").append(enc(user));
        for (String seg : path.split("/")) if (!seg.isEmpty()) b.append('/').append(enc(seg));
        if (path.endsWith("/")) b.append('/');
        return b.toString();
    }
    private static String enc(String s) throws Exception { return URLEncoder.encode(s, "UTF-8").replace("+", "%20"); }

    /** → {status, etag, body (base64), error} */
    static JSONObject request(JSONObject cfg, String method, String path, byte[] body, String ifMatch, String depth) {
        JSONObject out = new JSONObject();
        HttpURLConnection c = null;
        try {
            String base = cfg.optString("url"), user = cfg.optString("user"), pw = cfg.optString("password");
            if (!base.startsWith("https://")) throw new Exception("Die Nextcloud-Adresse muss mit https:// beginnen.");
            if (user.isEmpty() || pw.isEmpty()) throw new Exception("Benutzer oder App-Passwort fehlt.");
            c = (HttpURLConnection) new URL(davUrl(base, user, path)).openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(false);
            setMethod(c, method);
            c.setRequestProperty("Authorization", "Basic " + Base64.encodeToString((user + ":" + pw).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
            c.setRequestProperty("OCS-APIRequest", "true");
            if (ifMatch != null && !ifMatch.isEmpty()) {
                if ("*new*".equals(ifMatch)) c.setRequestProperty("If-None-Match", "*");
                else c.setRequestProperty("If-Match", ifMatch);
            }
            if (depth != null) c.setRequestProperty("Depth", depth);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "PROPFIND".equals(method) ? "application/xml; charset=utf-8" : "application/octet-stream");
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = c.getOutputStream()) { os.write(body); }
            }
            int st = c.getResponseCode();
            out.put("status", st);
            String et = c.getHeaderField("ETag"); if (et == null) et = c.getHeaderField("OC-ETag");
            out.put("etag", et == null ? "" : et);
            InputStream is = st >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] data = new byte[0];
            if (is != null) { try (InputStream in = is) { data = readAll(in); } }
            if ("GET".equals(method) || "PROPFIND".equals(method)) out.put("body", Base64.encodeToString(data, Base64.NO_WRAP));
        } catch (Exception e) {
            try { out.put("status", 0).put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        } finally {
            if (c != null) c.disconnect();
        }
        return out;
    }

    /** Progress of a download; return false to stop it. */
    interface Progress { boolean step(long done, long total); }

    /** Streams one file from Nextcloud into out (a .part file), with its SHA-256. → {status, bytes, sha256, error} */
    static JSONObject download(JSONObject cfg, String path, java.io.File out, Progress p) { return download(cfg, path, out, false, p); }
    /** append = add to the end of out (one part of a split map, remark #13); sha256 is then that part's only. */
    static JSONObject download(JSONObject cfg, String path, java.io.File out, boolean append, Progress p) {
        JSONObject r = new JSONObject();
        HttpURLConnection c = null;
        try {
            String base = cfg.optString("url"), user = cfg.optString("user"), pw = cfg.optString("password");
            if (!base.startsWith("https://")) throw new Exception("Zuerst Nextcloud in den Einstellungen einrichten.");
            if (user.isEmpty() || pw.isEmpty()) throw new Exception("Benutzer oder App-Passwort fehlt.");
            c = (HttpURLConnection) new URL(davUrl(base, user, path)).openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Authorization", "Basic " + Base64.encodeToString((user + ":" + pw).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
            int st = c.getResponseCode();
            r.put("status", st);
            if (st != 200) return r;
            long total = c.getContentLength();
            try { total = Long.parseLong(c.getHeaderField("Content-Length")); } catch (Exception ignored) { }
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            long done = 0, last = 0;
            try (InputStream in = c.getInputStream(); java.io.FileOutputStream os = new java.io.FileOutputStream(out, append)) {
                byte[] buf = new byte[131072]; int n;
                while ((n = in.read(buf)) > 0) {
                    os.write(buf, 0, n); md.update(buf, 0, n); done += n;
                    long now = System.currentTimeMillis();
                    if (now - last > 300) { last = now; if (!p.step(done, total)) { r.put("status", 0).put("error", "cancelled"); return r; } }
                }
                os.getFD().sync();
            }
            p.step(done, total);
            r.put("bytes", done).put("sha256", MapFiles.hex(md.digest()));
        } catch (Exception e) {
            try { r.put("status", 0).put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        } finally {
            if (c != null) c.disconnect();
        }
        return r;
    }

    /** SR_Comms (Vault packages): read-only public link with an expiry date for one file. → {status, body (text), error} */
    static JSONObject share(JSONObject cfg, String path, String expireDate) {
        JSONObject out = new JSONObject();
        HttpURLConnection c = null;
        try {
            String base = cfg.optString("url"), user = cfg.optString("user"), pw = cfg.optString("password");
            if (!base.startsWith("https://")) throw new Exception("Die Nextcloud-Adresse muss mit https:// beginnen.");
            if (user.isEmpty() || pw.isEmpty()) throw new Exception("Benutzer oder App-Passwort fehlt.");
            String form = "path=" + enc(path) + "&shareType=3&permissions=1" + (expireDate == null || expireDate.isEmpty() ? "" : "&expireDate=" + enc(expireDate));
            byte[] body = form.getBytes(StandardCharsets.UTF_8);
            c = (HttpURLConnection) new URL(base + "/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json").openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST");
            c.setRequestProperty("Authorization", "Basic " + Base64.encodeToString((user + ":" + pw).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
            c.setRequestProperty("OCS-APIRequest", "true");
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            c.setDoOutput(true); c.setFixedLengthStreamingMode(body.length);
            try (OutputStream os = c.getOutputStream()) { os.write(body); }
            int st = c.getResponseCode();
            out.put("status", st);
            InputStream is = st >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] data = new byte[0];
            if (is != null) { try (InputStream in = is) { data = readAll(in); } }
            out.put("text", new String(data, StandardCharsets.UTF_8));
        } catch (Exception e) {
            try { out.put("status", 0).put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        } finally {
            if (c != null) c.disconnect();
        }
        return out;
    }

    /** SR_Comms: downloads a public share (no account needed; https only, at most max bytes). token: for the old
     *  /public.php/webdav address (share token as user name), else null. Result bytes in holder[0]. → {status, error} */
    static JSONObject publicGet(String url, String token, long max, byte[][] holder) {
        JSONObject out = new JSONObject();
        HttpURLConnection c = null;
        try {
            if (!url.startsWith("https://")) throw new Exception("Nur https:// ist erlaubt.");
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000); c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(false);
            if (token != null && !token.isEmpty()) c.setRequestProperty("Authorization", "Basic " + Base64.encodeToString((token + ":").getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
            int st = c.getResponseCode();
            out.put("status", st);
            if (st == 200) {
                ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n; long tot = 0;
                try (InputStream in = c.getInputStream()) { while ((n = in.read(buf)) > 0) { tot += n; if (tot > max) throw new Exception("Datei zu groß"); b.write(buf, 0, n); } }
                holder[0] = b.toByteArray();
            }
        } catch (Exception e) {
            try { out.put("status", 0).put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        } finally {
            if (c != null) c.disconnect();
        }
        return out;
    }

    static void setMethod(HttpURLConnection c, String m) throws Exception {
        try { c.setRequestMethod(m); return; } catch (java.net.ProtocolException ignored) { }
        Field f = HttpURLConnection.class.getDeclaredField("method");
        f.setAccessible(true);
        f.set(c, m);
        // some implementations wrap a delegate connection
        try {
            Field d = c.getClass().getDeclaredField("delegate");
            d.setAccessible(true);
            Object inner = d.get(c);
            if (inner instanceof HttpURLConnection) f.set(inner, m);
        } catch (NoSuchFieldException ignored) { }
    }

    private static byte[] readAll(InputStream is) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[16384]; int n;
        while ((n = is.read(buf)) > 0) b.write(buf, 0, n);
        return b.toByteArray();
    }
}
