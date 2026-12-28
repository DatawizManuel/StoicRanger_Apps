package at.stoicranger.hunting;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.ConsoleMessage;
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
 * SR_Hunting (Jagdprüfung Vorarlberg): single-activity shell, the same design as SR Recon. The UI is the offline web
 * app in assets/www, served from https://appassets.androidplatform.net/. Native code only does what a page can't:
 * the encrypted data file (Crypt), own photos (Tafelbilder, plant photos) encrypted at rest, saving and opening files
 * (Excel export/import), the app lock with fingerprint. The page never goes online. No lambdas or method references
 * (cloud build, Stoic Ranger standard): anonymous classes only.
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int REQ_CREATE = 12, REQ_OPEN = 15, REQ_PHOTO = 16;

    private WebView web;
    private String pendingCb;
    private byte[] pendingBytes;
    private String openCb, photoCb, photoId;
    private boolean locked = false, authRunning = false;
    private long stoppedAt = 0, outsideAt = 0;   // outsideAt: the camera or a file picker of ours is open
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        PhoneMove.check(this);       // files without their Keystore keys (phone move) never lock out or get overwritten
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        clearShared();
        web.addJavascriptInterface(new Bridge(), "FKNative");
        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                android.util.Log.d("SRHunting", m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });
        locked = Lock.isSet(this) && !Lock.open();     // a new process always starts locked
        if (state != null) web.restoreState(state);
        else web.loadUrl(ORIGIN + "/www/index.html");
    }

    // ---------- app lock ----------
    @Override
    protected void onStart() {
        super.onStart();
        long now = System.currentTimeMillis();
        boolean outsideLong = outsideAt > 0 && now - outsideAt > 5 * 60 * 1000L;
        if (!authRunning && Lock.isSet(this) && (locked || !Lock.open() || outsideLong
                || (outsideAt == 0 && stoppedAt > 0 && now - stoppedAt >= Lock.afterSec(this) * 1000L))) setLocked(true);
        stoppedAt = 0; outsideAt = 0;
    }
    @Override
    protected void onStop() {
        super.onStop();
        if (!authRunning && outsideAt == 0) stoppedAt = System.currentTimeMillis();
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

    /** Phone Back, the Stoic Ranger standard (as in SR Daily Thoughts): the page decides (FK.back in js/app.js):
     *  close what is open, then the previous page, then home; on home a second Back within 2 s closes.
     *  Only a plain false closes the app. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.FK && FK.back) ? FK.back() : false", new android.webkit.ValueCallback<String>() { @Override public void onReceiveValue(String value) {
            logBack(value);
            if ("false".equals(value)) finish();
        }});
    }

    private void logBack(String value) {
        try {
            File f = new File(getFilesDir(), "back-log.txt");
            String old = "";
            if (f.exists()) try (FileInputStream is = new FileInputStream(f)) { old = new String(readAll(is), StandardCharsets.UTF_8); }
            String line = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.ROOT).format(new java.util.Date()) + " back → " + value + "\n";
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
            final String cb = openCb;
            openCb = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled"); return; }
            final Uri u = data.getData();
            new Thread(new Runnable() { @Override public void run() { readPicked(u, cb); } }).start();
        }
        if (req == REQ_PHOTO) {
            String cb = photoCb, id = photoId; photoCb = null; photoId = null;
            File f = captureFile(id);
            if (res != RESULT_OK || f == null || !f.exists() || f.length() == 0) { if (f != null) f.delete(); callback(cb, false, "cancelled"); return; }
            callback(cb, true, id);
        }
    }

    /** A file the user picked (Excel import or a photo from the gallery): comes back as {name, b64}, at most 20 MB. */
    private void readPicked(Uri u, String cb) {
        String name = displayName(u);
        try (InputStream is = getContentResolver().openInputStream(u)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[65536]; int n; long tot = 0;
            while ((n = is.read(buf)) > 0) { tot += n; if (tot > 20L * 1024 * 1024) throw new IOException("Die Datei ist größer als 20 MB."); bo.write(buf, 0, n); }
            JSONObject o = new JSONObject().put("name", name == null ? "Datei" : name).put("b64", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
            callback(cb, true, o.toString());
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

    // ---------- own photos: files/photos/<id>.enc (encrypted); the camera writes into cache/shared/cap-<id>.jpg first ----------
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
    private static WebResourceResponse notFound() { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null); }

    /* ---------- assets served from a https origin ---------- */
    private class AssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!"appassets.androidplatform.net".equals(u.getHost())) {      // the page stays offline
                String sc = u.getScheme();
                if ("http".equals(sc) || "https".equals(sc)) return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null);
                return null;
            }
            String path = u.getPath();
            if (path != null && path.startsWith("/photos/")) {
                byte[] b = photoBytes(path.substring(8), false);
                return b == null ? notFound() : noStore(new WebResourceResponse("image/jpeg", null, new java.io.ByteArrayInputStream(b)));
            }
            if (path != null && path.startsWith("/capture/")) {
                byte[] b = photoBytes(path.substring(9), true);
                return b == null ? notFound() : noStore(new WebResourceResponse("image/jpeg", null, new java.io.ByteArrayInputStream(b)));
            }
            if (path == null || !path.startsWith("/www/") || path.contains("..")) return null;
            try {
                InputStream is = getAssets().open(path.substring(1));
                String m = mime(path);
                WebResourceResponse resp = new WebResourceResponse(m, m.startsWith("text") || path.endsWith(".js") ? "utf-8" : null, is);
                java.util.Map<String, String> h = new java.util.HashMap<>();
                h.put("Cache-Control", "no-cache");
                resp.setResponseHeaders(h);
                return resp;
            } catch (IOException e) {
                return notFound();
            }
        }

        /** Links leave the app (RIS, sources): they open in the browser. (No @Override: API 24 method.) */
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

        /** Copy of the data file (still encrypted) into files/backups/ before a migration or an import; newest 10 kept. */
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

        @JavascriptInterface
        public String backLog() {
            String t = "";
            try (FileInputStream is = new FileInputStream(new File(getFilesDir(), "back-log.txt"))) { t = new String(readAll(is), StandardCharsets.UTF_8); }
            catch (Exception ignored) { }
            return "Android " + Build.VERSION.RELEASE + " · " + Build.MANUFACTURER + " " + Build.MODEL + "\n" + t;
        }

        /** Let the user pick a file (Excel import, a photo from the gallery) → FKNativeCallback(cb, {ok, msg = {name, b64}}) */
        @JavascriptInterface
        public void pickFile(final String kind, final String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                openCb = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("image".equals(kind) ? "image/*" : "*/*");
                outsideAt = System.currentTimeMillis();
                try { startActivityForResult(i, REQ_OPEN); } catch (Exception e) { outsideAt = 0; callback(cb, false, e.getMessage()); }
            }});
        }

        // ---------- app lock (as SR Recon / SR Field Kit) ----------
        @JavascriptInterface
        public String lockInfo() { try { return new JSONObject(Lock.info(MainActivity.this)).put("locked", locked).toString(); } catch (Exception e) { return "{}"; } }
        @JavascriptInterface
        public void lockNow() { ui.post(new Runnable() { @Override public void run() { if (Lock.isSet(MainActivity.this)) setLocked(true); } }); }
        @JavascriptInterface
        public void lockSetup(final String cb, final String pc, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.setup(MainActivity.this, pc, rk);
                ui.post(new Runnable() { @Override public void run() { if (r.contains("\"ok\":true")) locked = false; callback(cb, r.contains("\"ok\":true"), r); } });
            }}, "lock").start();
        }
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

        // ---------- camera: Tafelbilder (Kurs), own plant photos ----------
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
                catch (Exception e) { outsideAt = 0; photoCb = null; photoId = null; callback(cb, false, "Keine Kamera-App auf diesem Handy."); }
            }});
        }
        /** The (downscaled) photo, JPEG base64 → files/photos/<id>.enc, encrypted; the camera's copy is deleted. */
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

        // ---------- saving ----------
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
        @JavascriptInterface
        public void vibrate(int ms) {
            try { ((android.os.Vibrator) getSystemService(Context.VIBRATOR_SERVICE)).vibrate(Math.max(10, Math.min(400, ms))); } catch (Exception ignored) { }
        }
        @JavascriptInterface
        public String movedInfo() { return PhoneMove.info(MainActivity.this); }
        @JavascriptInterface
        public void movedSeen() { PhoneMove.seen(MainActivity.this); }
    }
}
