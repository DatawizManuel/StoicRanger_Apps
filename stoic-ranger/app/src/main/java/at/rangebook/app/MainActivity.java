package at.rangebook.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.database.Cursor;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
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
 * Single-activity shell. The whole app UI is the offline web app in assets/www, served from
 * https://appassets.androidplatform.net/ so it gets a normal secure origin. Native code only does
 * what a web page can't: durable storage, camera/gallery, saving and opening files, sharing and printing.
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int REQ_CHOOSER = 11, REQ_CREATE = 12, REQ_OPEN = 13, REQ_LOCATION = 14, REQ_LINK_CREATE = 15, REQ_LINK_OPEN = 16;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private String pendingCb;
    private byte[] pendingBytes;
    private WebView printView;   // kept alive until the print job has been laid out
    private android.webkit.GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private boolean locked = false, authRunning = false;   // app lock (1.7.0, remark #30)
    private long stoppedAt = 0;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        Window w = getWindow();
        w.getDecorView().setSystemUiVisibility(0);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(100);
        s.setGeolocationEnabled(true);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        web.addJavascriptInterface(new Bridge(), "SRNative");
        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                openChooser(p.isCaptureEnabled());
                return true;
            }
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, android.webkit.GeolocationPermissions.Callback cb) {
                if (!origin.startsWith(ORIGIN)) { cb.invoke(origin, false, false); return; }
                if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    cb.invoke(origin, true, false); return;
                }
                geoCallback = cb; geoOrigin = origin;
                requestPermissions(new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
            }
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                android.util.Log.d("StoicRanger", m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });
        locked = Lock.isSet(this) && !Lock.open();     // a new process always starts locked
        if (state != null) web.restoreState(state);
        else web.loadUrl(ORIGIN + "/www/index.html");
    }

    // ---------- app lock (1.7.0, remark #30; same as SR Field Kit 0.10.0) ----------
    @Override
    protected void onStart() {
        super.onStart();
        if (!authRunning && Lock.isSet(this) && (locked || !Lock.open()
                || (stoppedAt > 0 && System.currentTimeMillis() - stoppedAt >= Lock.afterSec(this) * 1000L))) setLocked(true);
        stoppedAt = 0;
    }
    @Override
    protected void onStop() {
        super.onStop();
        if (!authRunning) stoppedAt = System.currentTimeMillis();
    }
    private void setLocked(boolean on) {
        if (!on && Lock.isSet(this) && !Lock.open()) on = true;      // only the passcode, recovery key or fingerprint open
        if (on) Lock.close();
        locked = on;
        if (web != null) web.evaluateJavascript(on ? "window.SR && SR.locked && SR.locked()" : "window.SR && SR.unlocked && SR.unlocked()", null);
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

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.evaluateJavascript("window.SR && SR.flush && SR.flush()", null);
    }

    /** The WebView's prefers-color-scheme does not follow the phone reliably: tell the page directly. */
    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    private void pushNight() {
        web.evaluateJavascript("window.SR && SR.onResume && SR.onResume()", null);   // theme follows the phone, links refresh
    }

    @Override
    public void onResume() {
        super.onResume();
        if (web != null) pushNight();
    }

    /** Newest file first (backups list, keeps the last few). */
    private static final java.util.Comparator<File> NEWEST_FIRST = new java.util.Comparator<File>() {
        @Override public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
    };

    @Override
    public void onBackPressed() {
        // no lambdas anywhere in the Java code: the cloud build's dx turns them into LambdaMetafactory calls, which
        // Android does not have, so the first lambda crashed the app (Back looked like "closes the app", 1.2.1)
        web.evaluateJavascript("(window.SR && SR.back) ? SR.back() : false", new android.webkit.ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                // only a plain "false" closes the app (1.0.x closed it when the page navigated away mid-call)
                if ("false".equals(value)) finish();
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        web.evaluateJavascript("window.dispatchEvent(new Event('resize'))", null);
        pushNight();
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        if (req != REQ_LOCATION || geoCallback == null) return;
        boolean ok = false;
        for (int r : res) ok |= r == android.content.pm.PackageManager.PERMISSION_GRANTED;
        geoCallback.invoke(geoOrigin, ok, false);
        geoCallback = null;
    }

    /* ---------- camera / gallery for <input type=file> ---------- */
    private void openChooser(boolean captureFirst) {
        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        pick.setType("image/*");
        Intent cam = null;
        try {
            File dir = new File(getCacheDir(), "shared");
            dir.mkdirs();
            File f = new File(dir, "photo_" + System.currentTimeMillis() + ".jpg");
            cameraUri = SharedFileProvider.uriFor(f);
            cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (cam.resolveActivity(getPackageManager()) == null) cam = null;
        } catch (Exception e) { cam = null; }
        // capture attribute -> straight to the camera; otherwise the system picker (gallery, files, Drive)
        Intent chooser = (captureFirst && cam != null) ? cam : pick;
        try {
            startActivityForResult(chooser, REQ_CHOOSER);
        } catch (ActivityNotFoundException e) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_CHOOSER) {
            if (fileCallback == null) return;
            Uri[] out = null;
            if (res == RESULT_OK) {
                if (data != null && data.getData() != null) out = new Uri[]{data.getData()};
                else if (cameraUri != null && new File(new File(getCacheDir(), "shared"), cameraUri.getLastPathSegment()).length() > 0) out = new Uri[]{cameraUri};
            }
            fileCallback.onReceiveValue(out);
            fileCallback = null;
        } else if (req == REQ_CREATE) {
            String cb = pendingCb; byte[] bytes = pendingBytes;
            pendingCb = null; pendingBytes = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled", null); return; }
            try (OutputStream os = getContentResolver().openOutputStream(data.getData(), "wt")) {
                os.write(bytes);
                callback(cb, true, displayName(data.getData()), null);
            } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
        } else if (req == REQ_LINK_CREATE || req == REQ_LINK_OPEN) {
            String cb = pendingCb; pendingCb = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled", null); return; }
            Uri u = data.getData();
            try {
                getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception e) { callback(cb, false, "No lasting access to this file: " + e.getMessage(), null); return; }
            Uri old = linkedXlsx();
            if (old != null && !old.equals(u)) releaseXlsx(old);
            xlsxPrefs().edit().putString("uri", u.toString()).apply();
            callback(cb, true, displayName(u), null);
        } else if (req == REQ_OPEN) {
            String cb = pendingCb; pendingCb = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled", null); return; }
            try (InputStream is = getContentResolver().openInputStream(data.getData())) {
                byte[] b = readAll(is);
                callback(cb, true, displayName(data.getData()), Base64.encodeToString(b, Base64.NO_WRAP));
            } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
        }
    }

    /* ---------- the linked database.xlsx (1.1.0) ---------- */
    private SharedPreferences xlsxPrefs() { return getSharedPreferences("xlsx", Context.MODE_PRIVATE); }
    private Uri linkedXlsx() {
        String s = xlsxPrefs().getString("uri", "");
        return s.isEmpty() ? null : Uri.parse(s);
    }
    private void releaseXlsx(Uri u) {
        try { getContentResolver().releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { }
    }

    private String displayName(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) { }
        return u.getLastPathSegment();
    }

    private void callback(String cb, boolean ok, String msg, String data) {
        if (cb == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("ok", ok); o.put("msg", msg == null ? "" : msg);
            if (data != null) o.put("data", data);
            final String js = "window.SRNativeCallback && SRNativeCallback(" + JSONObject.quote(cb) + "," + o.toString() + ")";
            runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
        } catch (Exception ignored) { }
    }

    static byte[] readAll(InputStream is) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[65536]; int n;
        while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toByteArray();
    }

    /* ---------- assets served from a https origin ---------- */
    private class AssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!"appassets.androidplatform.net".equals(u.getHost())) return null;
            String path = u.getPath();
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

        @Override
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
        if (p.endsWith(".pdf")) return "application/pdf";
        if (p.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        return "application/octet-stream";
    }

    /* ---------- JS bridge ---------- */
    private class Bridge {
        private File dbFile() { return new File(getFilesDir(), "db.json"); }

        // ---------- app lock (1.7.0, remark #30): the page shows the lock screen, Java checks the passcode ----------
        // Answers go to SRNativeCallback(cb, {ok, msg}); msg is the JSON from Lock (same calls as SR Field Kit 0.10.0).
        /** {set, open, locked, fails, blocked, max, wipe, newpc, after, bioAvail, bioOn, bioNow} – nothing secret. */
        @JavascriptInterface
        public String lockInfo() { try { return new JSONObject(Lock.info(MainActivity.this)).put("locked", locked).toString(); } catch (Exception e) { return "{}"; } }
        @JavascriptInterface
        public void lockNow() { ui.post(new Runnable() { @Override public void run() { if (Lock.isSet(MainActivity.this)) setLocked(true); } }); }
        @JavascriptInterface
        public void lockSetup(final String cb, final String pc, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.setup(MainActivity.this, pc, rk);
                ui.post(new Runnable() { @Override public void run() { if (r.contains("\"ok\":true")) locked = false; callback(cb, r.contains("\"ok\":true"), r, null); } });
            }}, "lock").start();
        }
        /** One passcode attempt (wipe = 1 on the lock screen: "00" + passcode wipes when switched on). A wipe answers nothing. */
        @JavascriptInterface
        public void lockTry(final String cb, final String input, final int wipe) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.attempt(MainActivity.this, input, wipe == 1);
                ui.post(new Runnable() { @Override public void run() {
                    if (r.contains("\"wipe\":true")) { wipeNow(); return; }
                    if (r.contains("\"ok\":true")) { if (wipe == 1) setLocked(false); }
                    else if (r.contains("\"blocked\":true")) setLocked(true);
                    callback(cb, true, r, null);
                }});
            }}, "lock").start();
        }
        @JavascriptInterface
        public void lockRecover(final String cb, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.recover(MainActivity.this, rk);
                ui.post(new Runnable() { @Override public void run() { callback(cb, r.contains("\"ok\":true"), r, null); } });
            }}, "lock").start();
        }
        /** New passcode (open only, also after the recovery key). Unlocks the screen when it was waiting for it. */
        @JavascriptInterface
        public void lockChange(final String cb, final String pc) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.change(MainActivity.this, pc);
                ui.post(new Runnable() { @Override public void run() { boolean ok = r.contains("\"ok\":true"); if (ok && locked) setLocked(false); callback(cb, ok, r, null); } });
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
                Lock.bioOn(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) { authRunning = false; callback(cb, ok, msg, null); } });
            }});
        }
        @JavascriptInterface
        public void lockBioOff() { Lock.bioOff(MainActivity.this); }
        /** Fingerprint on the lock screen → {ok, msg = "" | "cancelled" | "off" | "changed" | "blocked" | error} */
        @JavascriptInterface
        public void lockBioUnlock(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                authRunning = true;
                Lock.bioUnlock(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) {
                    authRunning = false;
                    if (ok) { setLocked(false); msg = ""; }       // never hand the key to the page
                    callback(cb, ok, msg, null);
                }});
            }});
        }

        @JavascriptInterface
        public String loadDb() {
            File f = dbFile();
            if (!f.exists()) f = new File(getFilesDir(), "db.bak.json");
            if (!f.exists()) return "";
            try (FileInputStream is = new FileInputStream(f)) {
                return new String(readAll(is), StandardCharsets.UTF_8);
            } catch (IOException e) { return ""; }
        }

        /** Atomic write: temp file, keep the previous version as db.bak.json, then rename. */
        @JavascriptInterface
        public boolean saveDb(String json) {
            File dir = getFilesDir(), tmp = new File(dir, "db.tmp"), f = dbFile(), bak = new File(dir, "db.bak.json");
            try (FileOutputStream os = new FileOutputStream(tmp)) {
                os.write(json.getBytes(StandardCharsets.UTF_8));
                os.getFD().sync();
            } catch (IOException e) { return false; }
            if (f.exists()) { bak.delete(); f.renameTo(bak); }
            return tmp.renameTo(f);
        }

        /** Copy of db.json into files/backups/ before a schema migration (or of a damaged file); keeps the newest 10. */
        @JavascriptInterface
        public boolean backupDb(String name) {
            File src = dbFile();
            if (!src.exists() || name == null || name.contains("/") || name.contains("..")) return false;
            File dir = new File(getFilesDir(), "backups");
            dir.mkdirs();
            try (FileInputStream is = new FileInputStream(src); FileOutputStream os = new FileOutputStream(new File(dir, name))) {
                os.write(readAll(is));
                os.getFD().sync();
            } catch (IOException e) { return false; }
            File[] all = dir.listFiles();
            if (all != null && all.length > 10) {
                java.util.Arrays.sort(all, NEWEST_FIRST);
                for (int i = 10; i < all.length; i++) all[i].delete();
            }
            return true;
        }

        /* Files of their own next to db.json (1.0.1: "thoughts" = Daily Thoughts). Same rules as db.json: atomic
           write with a .bak copy, read falls back to the .bak, backups (newest 10) in files/backups-<name>/. */
        private boolean dataName(String n) { return "thoughts".equals(n) || "xlsxbase".equals(n); }

        @JavascriptInterface
        public String loadData(String n) {
            if (!dataName(n)) return "";
            File f = new File(getFilesDir(), n + ".json");
            if (!f.exists()) f = new File(getFilesDir(), n + ".bak.json");
            if (!f.exists()) return "";
            try (FileInputStream is = new FileInputStream(f)) {
                return new String(readAll(is), StandardCharsets.UTF_8);
            } catch (IOException e) { return ""; }
        }

        @JavascriptInterface
        public boolean saveData(String n, String json) {
            if (!dataName(n)) return false;
            File dir = getFilesDir(), tmp = new File(dir, n + ".tmp"), f = new File(dir, n + ".json"), bak = new File(dir, n + ".bak.json");
            try (FileOutputStream os = new FileOutputStream(tmp)) {
                os.write(json.getBytes(StandardCharsets.UTF_8));
                os.getFD().sync();
            } catch (IOException e) { return false; }
            if (f.exists()) { bak.delete(); f.renameTo(bak); }
            return tmp.renameTo(f);
        }

        @JavascriptInterface
        public boolean backupData(String n, String name) {
            if (!dataName(n)) return false;
            File src = new File(getFilesDir(), n + ".json");
            if (!src.exists() || name == null || name.contains("/") || name.contains("..")) return false;
            File dir = new File(getFilesDir(), "backups-" + n);
            dir.mkdirs();
            try (FileInputStream is = new FileInputStream(src); FileOutputStream os = new FileOutputStream(new File(dir, name))) {
                os.write(readAll(is));
                os.getFD().sync();
            } catch (IOException e) { return false; }
            File[] all = dir.listFiles();
            if (all != null && all.length > 10) {
                java.util.Arrays.sort(all, NEWEST_FIRST);
                for (int i = 10; i < all.length; i++) all[i].delete();
            }
            return true;
        }

        @JavascriptInterface
        public String loadDataBackup(String n) {
            if (!dataName(n)) return "";
            File f = new File(getFilesDir(), n + ".bak.json");
            if (!f.exists()) return "";
            try (FileInputStream is = new FileInputStream(f)) {
                return new String(readAll(is), StandardCharsets.UTF_8);
            } catch (IOException e) { return ""; }
        }

        /** The previous version of db.json (written by saveDb). */
        @JavascriptInterface
        public String loadDbBackup() {
            File f = new File(getFilesDir(), "db.bak.json");
            if (!f.exists()) return "";
            try (FileInputStream is = new FileInputStream(f)) {
                return new String(readAll(is), StandardCharsets.UTF_8);
            } catch (IOException e) { return ""; }
        }

        /* The database.xlsx the user linked (Storage Access Framework, lasting permission): read, write, link, unlink. */
        @JavascriptInterface
        public String xlsxInfo() {
            JSONObject o = new JSONObject();
            try {
                Uri u = linkedXlsx();
                o.put("linked", u != null);
                if (u == null) return o.toString();
                try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE,
                        android.provider.DocumentsContract.Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        o.put("name", c.getString(0));
                        if (!c.isNull(1)) o.put("size", c.getLong(1));
                        if (!c.isNull(2)) o.put("mtime", c.getLong(2));
                    }
                } catch (Exception e) { o.put("error", String.valueOf(e.getMessage())); }
            } catch (Exception ignored) { }
            return o.toString();
        }

        @JavascriptInterface
        public String xlsxRead() {
            Uri u = linkedXlsx();
            if (u == null) return "";
            try (InputStream is = getContentResolver().openInputStream(u)) {
                return Base64.encodeToString(readAll(is), Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }

        /** Writes the file; the previous bytes go to files/backups-xlsx/ first (newest 10 kept). */
        @JavascriptInterface
        public String xlsxWrite(String base64) {
            JSONObject o = new JSONObject();
            try {
                Uri u = linkedXlsx();
                if (u == null) { o.put("ok", false); o.put("msg", "no file linked"); return o.toString(); }
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                try (InputStream is = getContentResolver().openInputStream(u)) {
                    byte[] prev = readAll(is);
                    if (prev.length > 0) {
                        File dir = new File(getFilesDir(), "backups-xlsx");
                        dir.mkdirs();
                        try (FileOutputStream os = new FileOutputStream(new File(dir, "database-" + System.currentTimeMillis() + ".xlsx"))) { os.write(prev); }
                        File[] all = dir.listFiles();
                        if (all != null && all.length > 10) {
                            java.util.Arrays.sort(all, NEWEST_FIRST);
                            for (int i = 10; i < all.length; i++) all[i].delete();
                        }
                    }
                } catch (Exception ignored) { }
                try (OutputStream os = getContentResolver().openOutputStream(u, "wt")) {
                    os.write(bytes);
                }
                JSONObject i = new JSONObject(xlsxInfo());
                o.put("ok", true); o.put("size", i.optLong("size", bytes.length)); o.put("mtime", i.optLong("mtime", 0));
            } catch (Exception e) {
                try { o.put("ok", false); o.put("msg", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
            }
            return o.toString();
        }

        /** "create": a new database.xlsx where the user says (the picker never overwrites; it adds " (1)"). "open": an existing one. */
        @JavascriptInterface
        public void xlsxLink(String mode, String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                pendingCb = cb;
                boolean create = "create".equals(mode);
                Intent i = new Intent(create ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                if (create) {
                    i.setType(mime(".xlsx"));
                    i.putExtra(Intent.EXTRA_TITLE, "database.xlsx");
                } else {
                    i.setType("*/*");
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{mime(".xlsx"), "application/octet-stream"});
                }
                try { startActivityForResult(i, create ? REQ_LINK_CREATE : REQ_LINK_OPEN); } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
            }});
        }

        @JavascriptInterface
        public void xlsxUnlink() {
            Uri u = linkedXlsx();
            if (u != null) releaseXlsx(u);
            xlsxPrefs().edit().remove("uri").apply();
        }

        /* ---------- where the data lives: this phone or Nextcloud (1.3.0, see Nextcloud.java) ---------- */
        @JavascriptInterface
        public String ncState() { return Nextcloud.state(MainActivity.this).toString(); }

        /** Stores the setting (password empty = keep the stored one). */
        @JavascriptInterface
        public boolean ncSet(String json, String password) {
            try { Nextcloud.set(MainActivity.this, new JSONObject(json), password); return true; } catch (Exception e) { return false; }
        }

        /** One WebDAV request in the stored folder (runs on the bridge thread, not the UI thread). */
        @JavascriptInterface
        public String ncRequest(String method, String name, String headers, String bodyB64) {
            return Nextcloud.request(MainActivity.this, method, name, headers, bodyB64, null);
        }

        /** The same with a setting that is not stored yet (the "Connect" check). */
        @JavascriptInterface
        public String ncTry(String json, String password, String method, String name, String headers) {
            try {
                JSONObject o = new JSONObject(json);
                o.put("password", password == null ? "" : password);
                return Nextcloud.request(MainActivity.this, method, name, headers, "", o);
            } catch (Exception e) { return "{\"status\":0,\"error\":\"bad setting\"}"; }
        }

        /** The storage setting of the other Stoic Ranger apps on this phone (only apps signed with the same key answer). */
        @JavascriptInterface
        public String linkStorage() {
            org.json.JSONArray out = new org.json.JSONArray();
            for (String pkg : LinkProvider.APPS) {
                try {
                    Bundle b = getContentResolver().call(Uri.parse("content://" + pkg + ".link"), "storage", null, null);
                    if (b == null || b.getString("json") == null) continue;
                    JSONObject o = new JSONObject(b.getString("json"));
                    if (o.has("error")) continue;
                    o.remove("password");                       // the page never sees a password
                    o.put("app", pkg);
                    out.put(o);
                } catch (Exception ignored) { }
            }
            return out.toString();
        }

        /** Barrel changes SR GunSafe queued through the link (LinkProvider.putBarrels). Read once: the file is kept as link-inbox-<time>.done. */
        @JavascriptInterface
        public String takeLinkInbox() {
            File f = new File(getFilesDir(), "link-inbox.json");
            if (!f.exists()) return "";
            try (FileInputStream is = new FileInputStream(f)) {
                String t = new String(readAll(is), StandardCharsets.UTF_8);
                f.renameTo(new File(getFilesDir(), "link-inbox-" + System.currentTimeMillis() + ".done"));
                return t;
            } catch (Exception e) { return ""; }
        }

        /** Takes over a newer setting from a linked app (with its password, which stays encrypted on this phone). */
        @JavascriptInterface
        public boolean linkAdopt(String pkg) {
            try {
                Bundle b = getContentResolver().call(Uri.parse("content://" + pkg + ".link"), "storage", null, null);
                JSONObject o = new JSONObject(b.getString("json"));
                o.remove("share");
                Nextcloud.set(MainActivity.this, o, o.optString("password", ""));
                return true;
            } catch (Exception e) { return false; }
        }

        /** Pushes this app's setting (password included) to the linked apps; each decides by its own consent. */
        @JavascriptInterface
        public String linkPush() {
            org.json.JSONArray done = new org.json.JSONArray();
            String json = Nextcloud.stateWithPassword(MainActivity.this).toString();
            for (String pkg : LinkProvider.APPS) {
                try {
                    Bundle b = getContentResolver().call(Uri.parse("content://" + pkg + ".link"), "setStorage", json, null);
                    if (b != null && b.getString("json") != null && !b.getString("json").contains("error")) done.put(pkg);
                } catch (Exception ignored) { }
            }
            return done.toString();
        }

        @JavascriptInterface
        public boolean isNight() { return MainActivity.this.isNight(); }

        @JavascriptInterface
        public String getSecret(String key) {
            return prefs().getString(key, "");
        }

        @JavascriptInterface
        public void setSecret(String key, String value) {
            prefs().edit().putString(key, value).apply();
        }

        private SharedPreferences prefs() { return getSharedPreferences("secrets", Context.MODE_PRIVATE); }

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

        /** Let the user pick where to save (Downloads, Drive, …). */
        @JavascriptInterface
        public void saveFile(String name, String mime, String base64, String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                pendingCb = cb;
                pendingBytes = Base64.decode(base64, Base64.DEFAULT);
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, REQ_CREATE); } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
            }});
        }

        @JavascriptInterface
        public void openFile(String mimes, String cb) {
            runOnUiThread(new Runnable() { @Override public void run() {
                pendingCb = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                if (mimes != null && !mimes.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.split(","));
                try { startActivityForResult(i, REQ_OPEN); } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
            }});
        }

        @JavascriptInterface
        public void shareFile(String name, String mime, String base64, String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                try {
                    File dir = new File(getCacheDir(), "shared");
                    dir.mkdirs();
                    File f = new File(dir, name.replaceAll("[^\\w.\\-]+", "_"));
                    try (FileOutputStream os = new FileOutputStream(f)) { os.write(Base64.decode(base64, Base64.DEFAULT)); }
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(mime);
                    i.putExtra(Intent.EXTRA_STREAM, SharedFileProvider.uriFor(f));
                    if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, "Share"));
                } catch (Exception ignored) { }
            }});
        }

        /** Plain text to the share sheet (Daily Thoughts: share a quote). */
        @JavascriptInterface
        public void shareText(String subject, String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    if (subject != null && !subject.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, subject);
                    i.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                    startActivity(Intent.createChooser(i, "Share"));
                } catch (Exception ignored) { }
            }});
        }

        /** Print (or "Save as PDF") an HTML document rendered by the web app; A4 portrait. */
        @JavascriptInterface
        public void print(String html, String jobName) { printSized(html, jobName, "A4"); }

        /** Same with a preselected paper size: "A4", "A5" or "A6" (dope cards). The print dialog can still change it. */
        @JavascriptInterface
        public void printSized(String html, String jobName, String size) {
            final PrintAttributes.MediaSize media = "A6".equals(size) ? PrintAttributes.MediaSize.ISO_A6
                    : "A5".equals(size) ? PrintAttributes.MediaSize.ISO_A5 : PrintAttributes.MediaSize.ISO_A4;
            runOnUiThread(new Runnable() { @Override public void run() {
                printView = new WebView(MainActivity.this);
                printView.getSettings().setJavaScriptEnabled(false);
                printView.setWebViewClient(new WebViewClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                        return new AssetClient().shouldInterceptRequest(v, r);
                    }
                    @Override
                    public void onPageFinished(WebView v, String url) {
                        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                        PrintDocumentAdapter ad = v.createPrintDocumentAdapter(jobName);
                        PrintAttributes attrs = new PrintAttributes.Builder()
                                .setMediaSize(media)
                                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                .setColorMode(PrintAttributes.COLOR_MODE_COLOR).build();
                        pm.print(jobName, ad, attrs);
                    }
                });
                printView.loadDataWithBaseURL(ORIGIN + "/www/", html, "text/html", "utf-8", null);
            }});
        }
    }
}
