package at.stoicranger.recon;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * SR Recon: single-activity shell, the same design as SR Field Kit (whose Navigate code it takes over). The UI is the
 * offline web app in assets/www, served from https://appassets.androidplatform.net/. Native code only does what a
 * page can't: the encrypted data file (Crypt), location on request, the compass, the camera, offline map files,
 * the Nextcloud login for maps and routes, saving and sharing files, the app lock, and the links to SR Field Kit and
 * SR_Comms (Links, recon/LINK-CONTRACT.md). The page itself never goes online.
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int REQ_CREATE = 12, REQ_LOCATION = 14, REQ_OPEN = 15, REQ_PHOTO = 16;

    private WebView web;
    private String pendingCb;
    private byte[] pendingBytes;
    private String openCb, openKind, photoCb, photoId;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;
    private boolean locked = false, authRunning = false;
    private long stoppedAt = 0, outsideAt = 0;   // outsideAt: the camera or a file picker of ours is open
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        PhoneMove.check(this);       // 0.1.2: files without their Keystore keys (phone move) never lock out or get overwritten
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(true);
        s.setTextZoom(100);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        clearShared();   // decrypted copies made for sharing never survive a restart
        web.addJavascriptInterface(new Bridge(), "FKNative");
        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                android.util.Log.d("SRRecon", m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
            /** "Use my position", Follow GPS, a sighting: the page asks, Android asks the user (only now). */
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (!ORIGIN.startsWith(origin.replaceAll("/$", ""))) { cb.invoke(origin, false, false); return; }
                if (hasLocation()) { cb.invoke(origin, true, false); return; }
                geoOrigin = origin; geoCallback = cb;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
            }
        });
        locked = Lock.isSet(this) && !Lock.open();     // a new process always starts locked
        if (state != null) web.restoreState(state);
        else web.loadUrl(ORIGIN + "/www/index.html" + (ACTION_MAPS.equals(getIntent().getAction()) ? "#maps" : ""));
    }

    /** SR Field Kit / SR_Comms "Download maps" opens Recon's Maps page (one map store, LINK-CONTRACT §4). */
    static final String ACTION_MAPS = "at.stoicranger.recon.action.MAPS";
    @Override
    protected void onNewIntent(android.content.Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (ACTION_MAPS.equals(i.getAction()) && web != null) web.evaluateJavascript("location.hash='#maps'", null);
    }

    // ---------- app lock ----------
    @Override
    protected void onStart() {
        super.onStart();
        long now = System.currentTimeMillis();
        boolean outsideLong = outsideAt > 0 && now - outsideAt > 5 * 60 * 1000L;   // camera / picker: at most 5 minutes
        if (!authRunning && Lock.isSet(this) && (locked || !Lock.open() || outsideLong
                || (outsideAt == 0 && stoppedAt > 0 && now - stoppedAt >= Lock.afterSec(this) * 1000L))) setLocked(true);
        stoppedAt = 0; outsideAt = 0;
    }
    @Override
    protected void onStop() {
        super.onStop();
        if (!authRunning && outsideAt == 0) stoppedAt = System.currentTimeMillis();
        Sensors.compassStop(this);
    }
    private void setLocked(boolean on) {
        if (!on && Lock.isSet(this) && !Lock.open()) on = true;
        if (on) { Lock.close(); clearShared(); }
        locked = on;
        if (web != null) web.evaluateJavascript(on ? "window.FK && FK.locked && FK.locked()" : "window.FK && FK.unlocked && FK.unlocked()", null);
    }
    /** "00" + passcode: wipe, then start again like a fresh install. */
    private void wipeNow() {
        locked = false;
        web.loadUrl("about:blank");
        Lock.wipe(this);
        web.clearCache(true);
        web.clearHistory();
        ui.postDelayed(new Runnable() { @Override public void run() { web.loadUrl(ORIGIN + "/www/index.html"); } }, 400);
    }
    private void clearShared() {
        File[] fs = new File(getCacheDir(), "shared").listFiles();
        if (fs != null) for (File f : fs) f.delete();
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_LOCATION && geoCallback != null) {
            geoCallback.invoke(geoOrigin, hasLocation(), false);
            geoCallback = null; geoOrigin = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.evaluateJavascript("window.FK && FK.pause && FK.pause()", null);
    }

    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    private void pushNight() {
        web.evaluateJavascript("window.FK && FK.setSysDark && FK.setSysDark(" + isNight() + ")", null);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (web != null) {
            pushNight();
            web.evaluateJavascript("window.FK && FK.resume && FK.resume()", null);
        }
    }

    /** Phone Back, the Stoic Ranger standard (as in SR Daily Thoughts and SR Field Kit): the page decides (FK.back in
     *  js/fk.js) and only a plain false closes the app. Each press is logged for ⋯ › About. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.FK && FK.back) ? FK.back() : false", new android.webkit.ValueCallback<String>() { @Override public void onReceiveValue(String value) {
            logBack("back", value);
            if ("false".equals(value)) finish();
        }});
    }

    private void logBack(String via, String value) {
        try {
            File f = new File(getFilesDir(), "back-log.txt");
            String old = "";
            if (f.exists()) try (FileInputStream is = new FileInputStream(f)) { old = new String(readAll(is), StandardCharsets.UTF_8); }
            String line = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ROOT).format(new java.util.Date())
                + " " + via + " → " + value + "\n";
            String[] rows = (old + line).split("\n");
            StringBuilder b = new StringBuilder();
            for (int i = Math.max(0, rows.length - 8); i < rows.length; i++) if (!rows[i].isEmpty()) b.append(rows[i]).append('\n');
            try (FileOutputStream os = new FileOutputStream(f)) { os.write(b.toString().getBytes(StandardCharsets.UTF_8)); }
        } catch (Exception ignored) { }
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        web.evaluateJavascript("window.dispatchEvent(new Event('resize'))", null);
        pushNight();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_CREATE) {
            String cb = pendingCb; byte[] bytes = pendingBytes;
            pendingCb = null; pendingBytes = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled"); return; }
            try (OutputStream os = getContentResolver().openOutputStream(data.getData(), "wt")) {
                os.write(bytes);
                callback(cb, true, displayName(data.getData()));
            } catch (Exception e) { callback(cb, false, e.getMessage()); }
        }
        if (req == REQ_OPEN) {
            final String cb = openCb, kind = openKind;
            openCb = null; openKind = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled"); return; }
            final Uri u = data.getData();
            new Thread(new Runnable() { @Override public void run() { readPicked(u, kind, cb); } }).start();
        }
        if (req == REQ_PHOTO) {
            String cb = photoCb, id = photoId; photoCb = null; photoId = null;
            File f = captureFile(id);
            if (res != RESULT_OK || f == null || !f.exists() || f.length() == 0) { if (f != null) f.delete(); callback(cb, false, "cancelled"); return; }
            callback(cb, true, id);
        }
    }

    /** A file the user picked: a GPX route comes back as text; a map file is copied into files/maps. */
    private void readPicked(Uri u, String kind, String cb) {
        String name = displayName(u);
        try (InputStream is = getContentResolver().openInputStream(u)) {
            if ("gpx".equals(kind)) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[65536]; int n; long tot = 0;
                while ((n = is.read(buf)) > 0) { tot += n; if (tot > 5L * 1024 * 1024) throw new IOException("The file is larger than 5 MB."); bo.write(buf, 0, n); }
                JSONObject o = new JSONObject().put("name", name == null ? "Route" : name).put("text", new String(bo.toByteArray(), StandardCharsets.UTF_8));
                callback(cb, true, o.toString());
                return;
            }
            String safe = name == null ? "" : name.replaceAll("[^A-Za-z0-9._ ()-]+", "_");
            if (!MapFiles.safe(safe)) throw new IOException("Pick a map file ending in .pmtiles.");
            File target = MapFiles.file(this, safe), part = new File(MapFiles.dir(this), safe + ".part");
            byte[] head = new byte[7];
            try (OutputStream os = new FileOutputStream(part)) {
                byte[] buf = new byte[131072]; int n; boolean first = true;
                while ((n = is.read(buf)) > 0) {
                    if (first) { System.arraycopy(buf, 0, head, 0, Math.min(7, n)); first = false; }
                    os.write(buf, 0, n);
                }
            }
            if (!"PMTiles".equals(new String(head, StandardCharsets.US_ASCII))) { part.delete(); throw new IOException("This is not a PMTiles map file."); }
            if (!MapFiles.finish(part, target)) { part.delete(); throw new IOException("Could not store the map file."); }
            callback(cb, true, safe);
        } catch (Exception e) { callback(cb, false, e.getMessage()); }
    }

    private String displayName(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) { }
        return u.getLastPathSegment();
    }

    private void callback(String cb, boolean ok, String msg) {
        if (cb == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("ok", ok); o.put("msg", msg == null ? "" : msg);
            final String js = "window.FKNativeCallback && FKNativeCallback(" + JSONObject.quote(cb) + "," + o.toString() + ")";
            runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
        } catch (Exception ignored) { }
    }

    static byte[] readAll(InputStream is) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[65536]; int n;
        while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toByteArray();
    }
    static byte[] readFile(File f) throws IOException { try (FileInputStream is = new FileInputStream(f)) { return readAll(is); } }
    static void writeFile(File f, byte[] b) throws IOException {
        try (FileOutputStream os = new FileOutputStream(f)) { os.write(b); os.getFD().sync(); }
    }

    // ---------- photos: files/photos/<id>.enc (encrypted); the camera writes into cache/shared/cap-<id>.jpg first ----------
    private static boolean safeId(String id) { return id != null && id.matches("[A-Za-z0-9_-]{1,40}"); }
    private File photoFile(String id) { return safeId(id) ? new File(new File(getFilesDir(), "photos"), id + ".enc") : null; }
    private File captureFile(String id) { return safeId(id) ? new File(new File(getCacheDir(), "shared"), "cap-" + id + ".jpg") : null; }
    private byte[] photoBytes(String id, boolean capture) {
        try {
            File f = capture ? captureFile(id) : photoFile(id);
            if (f == null || !f.exists()) return null;
            byte[] b = readFile(f);
            return capture ? b : Crypt.decrypt(b);
        } catch (Exception e) { return null; }
    }
    private static WebResourceResponse noStore(WebResourceResponse r) {
        java.util.Map<String, String> h = new java.util.HashMap<>();
        h.put("Cache-Control", "no-store");
        r.setResponseHeaders(h);
        return r;
    }
    private void share(File f, String mime, String subject, String text) {
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType(mime);
        if (f != null) { i.putExtra(Intent.EXTRA_STREAM, SharedFileProvider.uriFor(f)); i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); }
        if (subject != null) i.putExtra(Intent.EXTRA_SUBJECT, subject);
        if (text != null) i.putExtra(Intent.EXTRA_TEXT, text);
        startActivity(Intent.createChooser(i, "Share"));
    }

    /* ---------- assets served from a https origin ---------- */
    private class AssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            // the page stays offline: only the Java side talks to the user's Nextcloud (sync), the WebView loads nothing else
            if (!"appassets.androidplatform.net".equals(u.getHost())) {
                String sc = u.getScheme();
                if ("http".equals(sc) || "https".equals(sc)) return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null);
                return null;
            }
            String path = u.getPath();
            if (path != null && path.startsWith("/maps/")) {     // a piece of an offline map file: /maps/<name>?o=<offset>&l=<length>
                try {
                    String name = path.substring(6);
                    long o = Long.parseLong(u.getQueryParameter("o"));
                    int l = Integer.parseInt(u.getQueryParameter("l"));
                    WebResourceResponse resp = new WebResourceResponse("application/octet-stream", null, MapFiles.slice(MainActivity.this, name, o, l));
                    java.util.Map<String, String> h = new java.util.HashMap<>();
                    h.put("Cache-Control", "no-store");
                    resp.setResponseHeaders(h);
                    return resp;
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
                }
            }
            if (path != null && path.startsWith("/photos/")) {     // a sighting photo, decrypted only into memory
                byte[] b = photoBytes(path.substring(8), false);
                return b == null ? new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null) : noStore(new WebResourceResponse("image/jpeg", null, new java.io.ByteArrayInputStream(b)));
            }
            if (path != null && path.startsWith("/capture/")) {    // a photo just taken by the camera app, before it is stamped and encrypted
                byte[] b = photoBytes(path.substring(9), true);
                return b == null ? new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null) : noStore(new WebResourceResponse("image/jpeg", null, new java.io.ByteArrayInputStream(b)));
            }
            if (path == null || !path.startsWith("/www/") || path.contains("..")) return null;
            try {
                InputStream is = getAssets().open(path.substring(1));
                WebResourceResponse resp = new WebResourceResponse(mime(path), mime(path).startsWith("text") || path.endsWith(".js") ? "utf-8" : null, is);
                java.util.Map<String, String> h = new java.util.HashMap<>();
                h.put("Cache-Control", "no-cache");
                resp.setResponseHeaders(h);
                return resp;
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
            }
        }

        /** Links leave the app (the website in the About screen opens in the browser; the page never loads web content).
         *  (No @Override: the cloud build compiles against an API 23 android.jar that lacks this API 24 method.) */
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if ("appassets.androidplatform.net".equals(u.getHost())) return false;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
            return true;
        }
    }

    static String mime(String p) {
        p = p.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".txt") || p.endsWith(".md")) return "text/plain";
        if (p.endsWith(".gpx")) return "application/gpx+xml";
        if (p.endsWith(".kml")) return "application/vnd.google-earth.kml+xml";
        if (p.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (p.endsWith(".webp")) return "image/webp";
        return "application/octet-stream";
    }

    /* ---------- JS bridge ---------- */
    private class Bridge {
        private File dbFile() { return new File(getFilesDir(), "db.enc"); }
        private String readDb(File f) {
            if (!f.exists()) return "";
            try { return new String(Crypt.decrypt(readFile(f)), StandardCharsets.UTF_8); } catch (Exception e) { return ""; }
        }

        /** The data file, decrypted. "" when there is none or it can't be read (the page then keeps it untouched). */
        @JavascriptInterface
        public String loadDb() {
            String t = readDb(dbFile());
            return t.isEmpty() ? readDb(new File(getFilesDir(), "db.bak.enc")) : t;
        }

        /** Encrypted atomic write: temp file, keep the previous version as db.bak.enc, then rename. */
        @JavascriptInterface
        public boolean saveDb(String json) {
            File dir = getFilesDir(), tmp = new File(dir, "db.tmp"), f = dbFile(), bak = new File(dir, "db.bak.enc");
            try { writeFile(tmp, Crypt.encrypt(json.getBytes(StandardCharsets.UTF_8))); } catch (Exception e) { return false; }
            if (f.exists()) { bak.delete(); f.renameTo(bak); }
            return tmp.renameTo(f);
        }

        /** Copy of the data file (still encrypted) into files/backups/ before a migration or a delete; newest 10 kept. */
        @JavascriptInterface
        public boolean backupDb(String name) {
            File src = dbFile();
            if (!src.exists() || name == null || name.contains("/") || name.contains("..")) return false;
            File dir = new File(getFilesDir(), "backups");
            dir.mkdirs();
            try { writeFile(new File(dir, name.replaceAll("\\.json$", "") + ".enc"), readFile(src)); } catch (IOException e) { return false; }
            File[] all = dir.listFiles();
            if (all != null && all.length > 10) {
                java.util.Arrays.sort(all, new java.util.Comparator<File>() { @Override public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); } });
                for (int i = 10; i < all.length; i++) all[i].delete();
            }
            return true;
        }

        @JavascriptInterface
        public String loadDbBackup() { return readDb(new File(getFilesDir(), "db.bak.enc")); }

        @JavascriptInterface
        public boolean isNight() { return MainActivity.this.isNight(); }

        @JavascriptInterface
        public String appInfo() {
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                JSONObject o = new JSONObject();
                o.put("version", pi.versionName); o.put("code", pi.versionCode);
                o.put("android", Build.VERSION.RELEASE); o.put("sdk", Build.VERSION.SDK_INT);
                o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
                return o.toString();
            } catch (Exception e) { return "{}"; }
        }

        /** Following a route: keep the screen on (only while the user switched it on). */
        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }});
        }

        /** Last Back presses (for ⋯ › About) and whether the Android 13+ back callback is registered. */
        @JavascriptInterface
        public String backLog() {
            String t = "";
            try (FileInputStream is = new FileInputStream(new File(getFilesDir(), "back-log.txt"))) { t = new String(readAll(is), StandardCharsets.UTF_8); }
            catch (Exception ignored) { }
            return "Android " + Build.VERSION.RELEASE + " · " + Build.MANUFACTURER + " " + Build.MODEL + "\n" + t;
        }

        @JavascriptInterface
        public boolean hasLocation() { return MainActivity.this.hasLocation(); }

        /** After the user refused location: open this app's page in the Android settings. */
        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(new Runnable() { @Override public void run() {
                try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
                catch (Exception ignored) { }
            }});
        }

        // ---------- where the data is stored: phone only, or phone + Nextcloud (SHARED-DB-CONTRACT) ----------
        /** {mode, url, user, folder, file, changed, hasPassword}. The password never goes to the page. */
        @JavascriptInterface
        public String syncGet() { return SyncStore.get(MainActivity.this, false).toString(); }

        /** Save the storage setting. password: null/undefined keeps the saved one, "" removes it. */
        @JavascriptInterface
        public boolean syncSet(String json, String password, String changed) {
            try { return SyncStore.set(MainActivity.this, new JSONObject(json), password, changed); }
            catch (Exception e) { return false; }
        }

        /** One WebDAV request to the saved Nextcloud, off the UI thread. Result to FKNativeCallback(cb, {status, etag, body, error}). */
        @JavascriptInterface
        public void ncRequest(final String method, final String path, final String b64, final String ifMatch, final String depth, final String cb) {
            new Thread(new Runnable() { @Override public void run() {
                JSONObject cfg = SyncStore.get(MainActivity.this, true);
                byte[] body = b64 == null || b64.isEmpty() ? null : Base64.decode(b64, Base64.DEFAULT);
                JSONObject r;
                if (!"GET".equals(method) && !"PUT".equals(method) && !"MKCOL".equals(method) && !"PROPFIND".equals(method) && !"DELETE".equals(method)) {
                    r = new JSONObject(); try { r.put("status", 0).put("error", "method not allowed"); } catch (Exception ignored) { }
                } else if (path == null || path.contains("..")) {
                    r = new JSONObject(); try { r.put("status", 0).put("error", "bad path"); } catch (Exception ignored) { }
                } else r = NcClient.request(cfg, method, path, body, ifMatch, depth);
                final String js = "window.FKNativeCallback && FKNativeCallback(" + JSONObject.quote(cb) + "," + r.toString() + ")";
                runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
            } }).start();
        }

        // ---------- offline maps (remark #7) ----------
        @JavascriptInterface
        public String mapList() { return MapFiles.list(MainActivity.this); }

        /** Fallback reader (the page normally fetches /maps/<name>?o=&l=): base64 of a piece of a map file. */
        @JavascriptInterface
        public String mapRead(String name, double offset, int length) {
            try { return Base64.encodeToString(MapFiles.read(MainActivity.this, name, (long) offset, length), Base64.NO_WRAP); }
            catch (Exception e) { return null; }
        }

        @JavascriptInterface
        public boolean mapDelete(String name) { return MapFiles.delete(MainActivity.this, name); }

        @JavascriptInterface
        public double mapFree() { return (double) MapFiles.free(MainActivity.this); }

        /** {online, wifi}: for the "download on Wi-Fi only" setting. */
        @JavascriptInterface
        public String netState() {
            try {
                android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
                boolean online = nc != null && nc.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET);
                boolean wifi = nc != null && (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) || nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET));
                return new JSONObject().put("online", online).put("wifi", wifi).toString();
            } catch (Exception e) { return "{\"online\":true,\"wifi\":false}"; }
        }

        // ---------- 0.5.0 (#16): downloads in Android's download service, they go on with the app closed ----------
        /** job = {id, meta, wifi, files:[{key, name, sha256, bytes, pieces:[{path, bytes, sha256}]}]} → {ok, msg} */
        @JavascriptInterface
        public String mapQueue(String job) { return MapDl.start(MainActivity.this, job).toString(); }
        @JavascriptInterface
        public String mapJob() { return MapDl.state(MainActivity.this); }
        @JavascriptInterface
        public void mapJobCancel() { MapDl.cancel(MainActivity.this); }
        @JavascriptInterface
        public void mapJobClear() { MapDl.clear(MainActivity.this); }

        private void progress(String id, long done, long total, String state, String msg) {
            final String js = "window.FKMapProgress && FKMapProgress(" + JSONObject.quote(id) + "," + done + "," + total + "," + JSONObject.quote(state) + "," + JSONObject.quote(msg) + ")";
            runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
        }

        /** Let the user pick a file: kind "gpx" (route, comes back as {name, text}) or "map" (copied into files/maps). */
        @JavascriptInterface
        public void pickFile(final String kind, final String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                openCb = cb; openKind = kind;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                outsideAt = System.currentTimeMillis();
                try { startActivityForResult(i, REQ_OPEN); } catch (Exception e) { outsideAt = 0; callback(cb, false, e.getMessage()); }
            }});
        }

        // ---------- app lock (taken from SR Field Kit 0.10.0): the page shows the lock screen, Java checks the passcode ----------
        /** {set, open, locked, fails, blocked, max, wipe, newpc, after, bioAvail, bioOn, bioNow} – nothing secret. */
        @JavascriptInterface
        public String lockInfo() { try { return new JSONObject(Lock.info(MainActivity.this)).put("locked", locked).toString(); } catch (Exception e) { return "{}"; } }
        @JavascriptInterface
        public void lockNow() { ui.post(new Runnable() { @Override public void run() { if (Lock.isSet(MainActivity.this)) setLocked(true); } }); }
        /** Turn the lock on (or set it up again while open). → FKNativeCallback(cb, {ok, msg}) */
        @JavascriptInterface
        public void lockSetup(final String cb, final String pc, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.setup(MainActivity.this, pc, rk);
                ui.post(new Runnable() { @Override public void run() { if (r.contains("\"ok\":true")) locked = false; callback(cb, r.contains("\"ok\":true"), r); } });
            }}, "lock").start();
        }
        /** One passcode attempt (wipe = 1 on the lock screen: "00" + passcode wipes when switched on).
         *  → FKNativeCallback(cb, {ok, msg = {ok, wipe, fails, blocked, max}}); a wipe answers nothing: the app restarts. */
        @JavascriptInterface
        public void lockTry(final String cb, final String input, final int wipe) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.attempt(MainActivity.this, input, wipe == 1);
                ui.post(new Runnable() { @Override public void run() {
                    if (r.contains("\"wipe\":true")) { wipeNow(); return; }
                    if (r.contains("\"ok\":true")) { if (wipe == 1) setLocked(false); }
                    else if (r.contains("\"blocked\":true")) setLocked(true);
                    callback(cb, true, r);
                }});
            }}, "lock").start();
        }
        @JavascriptInterface
        public void lockRecover(final String cb, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.recover(MainActivity.this, rk);
                ui.post(new Runnable() { @Override public void run() { callback(cb, r.contains("\"ok\":true"), r); } });
            }}, "lock").start();
        }
        /** New passcode (open only, also after the recovery key). Unlocks the screen when it was waiting for it. */
        @JavascriptInterface
        public void lockChange(final String cb, final String pc) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.change(MainActivity.this, pc);
                ui.post(new Runnable() { @Override public void run() { boolean ok = r.contains("\"ok\":true"); if (ok && locked) setLocked(false); callback(cb, ok, r); } });
            }}, "lock").start();
        }
        @JavascriptInterface
        public String lockSetRecovery(String rk) { return Lock.setRecovery(MainActivity.this, rk); }
        @JavascriptInterface
        public void lockWipeArm(boolean on) { Lock.setWipe(MainActivity.this, on); }
        @JavascriptInterface
        public void lockAfter(int sec) { Lock.setAfter(MainActivity.this, sec); }
        /** Turn the lock off (the page asked for the passcode first). */
        @JavascriptInterface
        public void lockOff() { Lock.off(MainActivity.this); ui.post(new Runnable() { @Override public void run() { locked = false; } }); }
        @JavascriptInterface
        public void lockBioOn(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                authRunning = true;
                Lock.bioOn(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) { authRunning = false; callback(cb, ok, msg); } });
            }});
        }
        @JavascriptInterface
        public void lockBioOff() { Lock.bioOff(MainActivity.this); }
        /** Fingerprint on the lock screen → FKNativeCallback(cb, {ok, msg = "" | "cancelled" | "off" | "changed" | "blocked" | error}) */
        @JavascriptInterface
        public void lockBioUnlock(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                authRunning = true;
                Lock.bioUnlock(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) {
                    authRunning = false;
                    if (ok) setLocked(false);
                    callback(cb, ok, msg);
                }});
            }});
        }

        // ---------- compass (sighting bearing) ----------
        /** Starts the compass; RCCompass(azimuth, pitch, accuracy 0..3, upright) about 8 times a second. false = no compass. */
        @JavascriptInterface
        public boolean compassStart() {
            return Sensors.compassStart(MainActivity.this, new Sensors.Heading() {
                @Override public void heading(double az, double pitch, int acc, boolean upright) {
                    final String js = "window.RCCompass && RCCompass(" + Math.round(az * 10) / 10.0 + "," + Math.round(pitch) + "," + acc + "," + upright + ")";
                    runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(js, null); } });
                }
            });
        }
        @JavascriptInterface
        public void compassStop() { Sensors.compassStop(MainActivity.this); }

        // ---------- camera ----------
        /** Opens the phone's camera app (no camera permission needed: the camera app takes the photo). The photo comes
         *  back as /capture/<id> for the page to stamp; photoSave then encrypts it. → FKNativeCallback(cb, {ok, msg=id}) */
        @JavascriptInterface
        public void takePhoto(final String id, final String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                File f = captureFile(id);
                if (f == null) { callback(cb, false, "bad id"); return; }
                f.getParentFile().mkdirs();
                Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                i.putExtra(MediaStore.EXTRA_OUTPUT, SharedFileProvider.uriFor(f));
                i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                photoCb = cb; photoId = id;
                outsideAt = System.currentTimeMillis();
                try { startActivityForResult(i, REQ_PHOTO); }
                catch (Exception e) { outsideAt = 0; photoCb = null; photoId = null; callback(cb, false, "No camera app on this phone."); }
            }});
        }
        /** The stamped photo (JPEG, base64) → files/photos/<id>.enc, encrypted; the camera's copy is deleted. */
        @JavascriptInterface
        public boolean photoSave(String id, String b64) {
            File f = photoFile(id);
            if (f == null) return false;
            try {
                f.getParentFile().mkdirs();
                File tmp = new File(f.getPath() + ".tmp");
                writeFile(tmp, Crypt.encrypt(Base64.decode(b64, Base64.DEFAULT)));
                if (!tmp.renameTo(f)) return false;
                File c = captureFile(id); if (c != null) c.delete();
                return true;
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface
        public boolean photoDelete(String id) {
            File f = photoFile(id), c = captureFile(id);
            if (c != null) c.delete();
            return f != null && (!f.exists() || f.delete());
        }
        /** Shares a photo: a decrypted copy in cache/shared (deleted on lock and on the next start). */
        @JavascriptInterface
        public void photoShare(final String id, final String name) {
            runOnUiThread(new Runnable() { @Override public void run() {
                try {
                    byte[] b = photoBytes(id, false);
                    if (b == null) return;
                    File dir = new File(getCacheDir(), "shared"); dir.mkdirs();
                    File f = new File(dir, (name == null ? id : name).replaceAll("[^\\w.\\-]+", "_") + ".jpg");
                    writeFile(f, b);
                    share(f, "image/jpeg", f.getName(), null);
                } catch (Exception ignored) { }
            }});
        }

        // ---------- saving and sharing ----------
        /** Let the user pick where to save (Downloads, Drive, …). */
        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String base64, final String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                pendingCb = cb;
                pendingBytes = Base64.decode(base64, Base64.DEFAULT);
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                outsideAt = System.currentTimeMillis();
                try { startActivityForResult(i, REQ_CREATE); } catch (Exception e) { outsideAt = 0; callback(cb, false, e.getMessage()); }
            }});
        }
        /** Text through the phone's share menu (a sighting card or SALUTE report when SR_Comms can't take it yet). */
        @JavascriptInterface
        public void shareText(final String text, final String subject) {
            runOnUiThread(new Runnable() { @Override public void run() { try { share(null, "text/plain", subject, text); } catch (Exception ignored) { } } });
        }
        @JavascriptInterface
        public void vibrate(int ms) {
            try { ((android.os.Vibrator) getSystemService(Context.VIBRATOR_SERVICE)).vibrate(Math.max(10, Math.min(400, ms))); } catch (Exception ignored) { }
        }

        // ---------- links to SR Field Kit and SR_Comms (recon/LINK-CONTRACT.md) ----------
        /** {fieldkit:{installed, version}, comms:{installed, version}} – reads nothing from them. */
        @JavascriptInterface
        public String movedInfo() { return PhoneMove.info(MainActivity.this); }
        @JavascriptInterface
        public void movedSeen() { PhoneMove.seen(MainActivity.this); }

        @JavascriptInterface
        public String linkApps() { return Links.apps(MainActivity.this).toString(); }
        /** One call to a linked app's provider; only the methods of the contract. Errors come back as {"error": …}. */
        @JavascriptInterface
        public String linkCall(String app, String method, String arg) { return Links.call(MainActivity.this, app, method, arg); }
        /** One map store (LINK-CONTRACT §4): who may read Recon's maps, and the catalog the provider hands out. */
        @JavascriptInterface
        public String mapShareState() { return MapProvider.shareState(MainActivity.this); }
        @JavascriptInterface
        public void mapShareSet(String app, boolean on) { if ("fieldkit".equals(app) || "comms".equals(app)) MapProvider.setAllowed(MainActivity.this, app, on); }
        @JavascriptInterface
        public boolean mapCatalogSet(String json) { return MapProvider.setCatalog(MainActivity.this, json); }
        /** Takes over SR Field Kit's Nextcloud login (the page never sees the password). */
        @JavascriptInterface
        public boolean linkAdoptStorage() { return Links.adoptStorage(MainActivity.this); }
        /** Copies one map file from SR Field Kit (provider openFile) into files/maps. → FKMapProgress-like callback cb */
        @JavascriptInterface
        public void linkCopyMap(final String name, final String cb) {
            new Thread(new Runnable() { @Override public void run() {
                String err = Links.copyMap(MainActivity.this, name);
                callback(cb, err == null, err == null ? name : err);
            } }).start();
        }
        /** Hands a sighting card to SR_Comms (it shows its green-only chat picker; the user sends). false = not possible. */
        @JavascriptInterface
        public boolean linkSendSighting(final String json) {
            final boolean[] ok = { false };
            try {
                Intent i = Links.sightingIntent(MainActivity.this, json);
                if (i == null) return false;
                ok[0] = true;
                runOnUiThread(new Runnable() { @Override public void run() { try { startActivity(i); } catch (Exception ignored) { } } });
            } catch (Exception e) { return false; }
            return ok[0];
        }
    }
}
