package at.stoicranger.fitness;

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
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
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
 * Single-activity shell (same design as the other Stoic Ranger apps). The whole UI is the offline web app in
 * assets/www, served from https://appassets.androidplatform.net/ so it gets a normal secure origin. Native code
 * only does what a web page can't: durable storage, saving and opening files, sharing and printing.
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int REQ_CREATE = 12, REQ_OPEN = 13;

    private WebView web;
    private String pendingCb;
    private byte[] pendingBytes;
    private WebView printView;   // kept alive until the print job has been laid out
    private static MainActivity current;   // for a storage setting pushed by a linked app while the app is open
    private boolean locked = false, authRunning = false;   // app lock (0.7.0, remark #7)
    private long stoppedAt = 0;
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());

    /** A linked Stoic Ranger app pushed a newer storage setting (LinkProvider): tell the page. */
    static void storageChangedElsewhere() {
        final MainActivity a = current;
        if (a == null || a.web == null) return;
        a.runOnUiThread(new Runnable() { @Override public void run() {
            a.web.evaluateJavascript("window.PF && PF.sync && PF.sync.storageChanged && PF.sync.storageChanged()", null);
        }});
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        web.addJavascriptInterface(new Bridge(), "PFNative");
        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                android.util.Log.d("SRFitness", m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });
        locked = Lock.isSet(this) && !Lock.open();     // a new process always starts locked
        if (state != null) web.restoreState(state);
        else web.loadUrl(ORIGIN + "/www/index.html" + ("dashboard".equals(getIntent().getStringExtra("open")) ? "#dashboard" : ""));
        new Thread(new Runnable() { @Override public void run() { DrinkReminder.schedule(MainActivity.this); } }).start();
    }

    // ---------- app lock (0.7.0, remark #7; same as SR Field Kit 0.10.0) ----------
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
        if (on) { Lock.close(); stopVoice(); }
        locked = on;
        if (web != null) web.evaluateJavascript(on ? "window.PF && PF.locked && PF.locked()" : "window.PF && PF.unlocked && PF.unlocked()", null);
    }
    /** "00" + passcode: wipe, then start again like a fresh install. */
    private void wipeNow() {
        locked = false;
        stopVoice();
        web.loadUrl("about:blank");
        Lock.wipe(this);
        web.clearCache(true);
        web.clearHistory();
        ui.postDelayed(new Runnable() { @Override public void run() { web.loadUrl(ORIGIN + "/www/index.html"); } }, 400);
    }
    private void lockCb(String cb, boolean ok, String msg) { callback(cb, ok, msg, null); }

    /** A drinking reminder was tapped while the app was open: show the Dashboard (drinks). */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (web != null && "dashboard".equals(intent.getStringExtra("open"))) web.evaluateJavascript("location.hash = '#dashboard'", null);
    }

    static final String POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
    private boolean notificationsAllowed() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission(POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        stopVoice();
        super.onDestroy();
    }

    /** Pushes this phone's storage setting (with the password) to every linked app that is installed, in the background. */
    private void pushStorage() {
        new Thread(new Runnable() { @Override public void run() {
            Storage st = new Storage(MainActivity.this);
            String json = st.toJson(true).toString();
            for (String pkg : st.linked()) callPeer(pkg, "setStorage", json);
        }}).start();
    }

    /** call() on another Stoic Ranger app's link provider; null when it is not installed or has no such link. */
    private JSONObject callPeer(String pkg, String method, String arg) {
        try {
            Bundle b = getContentResolver().call(Uri.parse("content://" + pkg + ".link"), method, arg, null);
            return b == null ? null : new JSONObject(b.getString("json", "{}"));
        } catch (Exception e) { return null; }
    }

    /* ---------- voice start for the interval timer (0.6.0) ---------- */
    private android.speech.SpeechRecognizer recog;
    private boolean voiceWanted;
    private void voiceToPage(String fn, String arg) {
        if (web == null) return;
        web.evaluateJavascript("window.PF && PF.timer && PF.timer." + fn + "(" + JSONObject.quote(arg) + ")", null);
    }
    private void startVoice() {
        voiceWanted = true;
        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { android.Manifest.permission.RECORD_AUDIO }, 22);
            return;
        }
        if (!android.speech.SpeechRecognizer.isRecognitionAvailable(this)) { web.evaluateJavascript("window.PF && PF.timer && PF.timer.voiceState('unavailable')", null); return; }
        if (recog == null) {
            recog = android.speech.SpeechRecognizer.createSpeechRecognizer(this);
            recog.setRecognitionListener(new android.speech.RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle b) { web.evaluateJavascript("window.PF && PF.timer && PF.timer.voiceState('listening')", null); }
                @Override public void onBeginningOfSpeech() { }
                @Override public void onRmsChanged(float v) { }
                @Override public void onBufferReceived(byte[] b) { }
                @Override public void onEndOfSpeech() { }
                @Override public void onError(int e) { again(); }
                @Override public void onResults(Bundle b) { heard(b); again(); }
                @Override public void onPartialResults(Bundle b) { heard(b); }
                @Override public void onEvent(int t, Bundle b) { }
                private void heard(Bundle b) {
                    java.util.ArrayList<String> l = b == null ? null : b.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION);
                    if (l != null && !l.isEmpty()) voiceToPage("heard", android.text.TextUtils.join(" ", l));
                }
                private void again() {
                    if (!voiceWanted) return;
                    web.postDelayed(new Runnable() { @Override public void run() { if (voiceWanted) listenOnce(); } }, 250);
                }
            });
        }
        listenOnce();
    }
    private void listenOnce() {
        if (recog == null) return;
        Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, 5);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        try { recog.cancel(); recog.startListening(i); } catch (Exception e) { android.util.Log.w("SRFitness", "voice: " + e); }
    }
    private void stopVoice() {
        voiceWanted = false;
        if (recog != null) { try { recog.cancel(); recog.destroy(); } catch (Exception e) { } recog = null; }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == 22 && web != null) {
            if (res.length > 0 && res[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) { if (voiceWanted) startVoice(); }
            else { voiceWanted = false; web.evaluateJavascript("window.PF && PF.timer && PF.timer.voiceState('denied')", null); }
        }
        if (req == 21 && web != null) web.evaluateJavascript("window.PF && PF.body && PF.body.remindChanged && PF.body.remindChanged()", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        stopVoice();
        web.evaluateJavascript("window.PF && PF.flush && PF.flush()", null);
    }

    /** The WebView's prefers-color-scheme does not follow the phone reliably: tell the page directly. */
    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }
    private void pushNight() {
        web.evaluateJavascript("window.PF && PF.setSysDark && PF.setSysDark(" + isNight() + ")", null);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (web != null) {
            pushNight();
            web.evaluateJavascript("window.PF && PF.timer && PF.timer.resumeVoice && PF.timer.resumeVoice()", null);
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.PF && PF.back) ? PF.back() : false", new android.webkit.ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                if ("false".equals(value)) finish();      // only a plain false closes the app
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
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_CREATE) {
            String cb = pendingCb; byte[] bytes = pendingBytes;
            pendingCb = null; pendingBytes = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled", null); return; }
            try (OutputStream os = getContentResolver().openOutputStream(data.getData(), "wt")) {
                os.write(bytes);
                callback(cb, true, displayName(data.getData()), null);
            } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
        } else if (req == REQ_OPEN) {
            String cb = pendingCb; pendingCb = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { callback(cb, false, "cancelled", null); return; }
            try (InputStream is = getContentResolver().openInputStream(data.getData())) {
                byte[] b = readAll(is);
                callback(cb, true, displayName(data.getData()), Base64.encodeToString(b, Base64.NO_WRAP));
            } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
        }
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
            final String js = "window.PFNativeCallback && PFNativeCallback(" + JSONObject.quote(cb) + "," + o.toString() + ")";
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

        /** Links leave the app: phone numbers open the dialer, e-mail the mail app, websites the browser.
         *  (No @Override: the cloud build compiles against an API 23 android.jar that lacks this API 24 method;
         *  it still overrides WebViewClient at run time on every supported Android version, 8.0+.) */
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if ("appassets.androidplatform.net".equals(u.getHost())) return false;
            String sc = u.getScheme() == null ? "" : u.getScheme();
            Intent i = "tel".equals(sc) ? new Intent(Intent.ACTION_DIAL, u)
                    : "mailto".equals(sc) ? new Intent(Intent.ACTION_SENDTO, u)
                    : new Intent(Intent.ACTION_VIEW, u);
            try { startActivity(i); } catch (Exception ignored) { }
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
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".txt") || p.endsWith(".md")) return "text/plain";
        if (p.endsWith(".csv")) return "text/csv";
        if (p.endsWith(".pdf")) return "application/pdf";
        return "application/octet-stream";
    }

    /* ---------- JS bridge ---------- */
    private class Bridge {
        private File dbFile() { return new File(getFilesDir(), "db.json"); }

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
            // keep the newest 10 of this kind (db-schema…, db-before-import…, db-before-sync…), so frequent sync
            // backups never push out the copy made before a migration
            final String kind = name.replaceAll("[-_]?\\d.*$", "");
            File[] all = dir.listFiles(new java.io.FileFilter() { @Override public boolean accept(File f) { return f.getName().replaceAll("[-_]?\\d.*$", "").equals(kind); } });
            if (all != null && all.length > 10) {
                java.util.Arrays.sort(all, new java.util.Comparator<File>() {
                    @Override public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
                });
                for (int i = 10; i < all.length; i++) all[i].delete();
            }
            return true;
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

        @JavascriptInterface
        public boolean isNight() { return MainActivity.this.isNight(); }

        /** Drinking reminders (0.4.0): set the next alarm from db.json; {next: millis or 0, allowed: notifications allowed} */
        @JavascriptInterface
        public String remindSchedule() {
            try {
                JSONObject o = new JSONObject();
                o.put("next", DrinkReminder.schedule(MainActivity.this));
                o.put("allowed", notificationsAllowed());
                return o.toString();
            } catch (Exception e) { return "{}"; }
        }

        /** Interval timer (0.6.0): keep the screen on while it runs */
        // ---------- app lock (0.7.0, remark #7): the page shows the lock screen, Java checks the passcode ----------
        /** {set, open, locked, fails, blocked, max, wipe, newpc, after, bioAvail, bioOn, bioNow} – nothing secret. */
        @JavascriptInterface
        public String lockInfo() { try { return new JSONObject(Lock.info(MainActivity.this)).put("locked", locked).toString(); } catch (Exception e) { return "{}"; } }
        @JavascriptInterface
        public void lockNow() { ui.post(new Runnable() { @Override public void run() { if (Lock.isSet(MainActivity.this)) setLocked(true); } }); }
        /** Turn the lock on. → PFNativeCallback(cb, {ok, msg}) */
        @JavascriptInterface
        public void lockSetup(final String cb, final String pc, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.setup(MainActivity.this, pc, rk);
                ui.post(new Runnable() { @Override public void run() { if (r.contains("\"ok\":true")) locked = false; lockCb(cb, r.contains("\"ok\":true"), r); } });
            }}, "lock").start();
        }
        /** One passcode attempt (wipe = 1 on the lock screen: "00" + passcode wipes when switched on).
         *  → PFNativeCallback(cb, {ok, msg = {ok, wipe, fails, blocked, max}}); a wipe answers nothing: the app restarts. */
        @JavascriptInterface
        public void lockTry(final String cb, final String input, final int wipe) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.attempt(MainActivity.this, input, wipe == 1);
                ui.post(new Runnable() { @Override public void run() {
                    if (r.contains("\"wipe\":true")) { wipeNow(); return; }
                    if (r.contains("\"ok\":true")) { if (wipe == 1) setLocked(false); }
                    else if (r.contains("\"blocked\":true")) setLocked(true);
                    lockCb(cb, true, r);
                }});
            }}, "lock").start();
        }
        @JavascriptInterface
        public void lockRecover(final String cb, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.recover(MainActivity.this, rk);
                ui.post(new Runnable() { @Override public void run() { lockCb(cb, r.contains("\"ok\":true"), r); } });
            }}, "lock").start();
        }
        /** New passcode (open only, also after the recovery key). Unlocks the screen when it was waiting for it. */
        @JavascriptInterface
        public void lockChange(final String cb, final String pc) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.change(MainActivity.this, pc);
                ui.post(new Runnable() { @Override public void run() { boolean ok = r.contains("\"ok\":true"); if (ok && locked) setLocked(false); lockCb(cb, ok, r); } });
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
                Lock.bioOn(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) { authRunning = false; lockCb(cb, ok, msg); } });
            }});
        }
        @JavascriptInterface
        public void lockBioOff() { Lock.bioOff(MainActivity.this); }
        /** 0.8.0 (remark #8): the user answered "Use fingerprint from now on?" (or it was switched on/off). */
        @JavascriptInterface
        public void lockBioAsked(boolean asked) { Lock.setBioAsked(MainActivity.this, asked); }
        /** Fingerprint on the lock screen → PFNativeCallback(cb, {ok, msg = "" | "cancelled" | "off" | "changed" | "blocked" | error}) */
        @JavascriptInterface
        public void lockBioUnlock(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                authRunning = true;
                Lock.bioUnlock(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) {
                    authRunning = false;
                    if (ok) setLocked(false);
                    lockCb(cb, ok, msg);
                }});
            }});
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }});
        }

        /** Interval timer: listen for "go" with the phone's speech recognition until voiceStop (asks for the microphone once) */
        @JavascriptInterface
        public void voiceListen() { runOnUiThread(new Runnable() { @Override public void run() { startVoice(); } }); }

        @JavascriptInterface
        public void voiceStop() { runOnUiThread(new Runnable() { @Override public void run() { stopVoice(); } }); }

        /** Android 13+: ask for the notification permission (the system dialog; asked only while reminders are on) */
        @JavascriptInterface
        public boolean remindPermission() {
            if (notificationsAllowed()) return true;
            runOnUiThread(new Runnable() { @Override public void run() { requestPermissions(new String[] { POST_NOTIFICATIONS }, 21); } });
            return false;
        }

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

        /** Share plain text (a quote) through the Android share sheet. */
        @JavascriptInterface
        public void shareText(String subject, String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                if (subject != null && !subject.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, subject);
                i.putExtra(Intent.EXTRA_TEXT, text);
                try { startActivity(Intent.createChooser(i, "Share")); } catch (Exception ignored) { }
            }});
        }

        /* ---------- storage setting, links and Nextcloud (0.2.0, shared contract v1, 00_docs/SHARED-DB-CONTRACT.md) ---------- */

        /** The setting without the password, the link consent and which Stoic Ranger apps are installed. */
        @JavascriptInterface
        public String storageGet() {
            Storage st = new Storage(MainActivity.this);
            JSONObject o = st.toJson(false);
            try {
                org.json.JSONArray peers = new org.json.JSONArray();
                for (String pkg : Storage.PEERS) {
                    JSONObject x = new JSONObject();
                    x.put("pkg", pkg); x.put("linked", st.isLinked(pkg));
                    try {
                        android.content.pm.ApplicationInfo ai = getPackageManager().getApplicationInfo(pkg, 0);
                        x.put("installed", true); x.put("name", String.valueOf(getPackageManager().getApplicationLabel(ai)));
                    } catch (Exception e) { x.put("installed", false); x.put("name", ""); }
                    peers.put(x);
                }
                o.put("peers", peers);
            } catch (Exception ignored) { }
            return o.toString();
        }

        /** The user changed the setting here: save it (password "" keeps the stored one) and push it to linked apps. */
        @JavascriptInterface
        public String storageSet(String json, String password) {
            try {
                Storage st = new Storage(MainActivity.this);
                if (!st.apply(new JSONObject(json), password, null, false)) return "{\"error\":\"not saved\"}";
                pushStorage();
            } catch (Exception e) { return "{\"error\":\"not saved\"}"; }
            return storageGet();
        }

        /** Consent for one Stoic Ranger app (standing rule 6). A new link also gets this phone's setting pushed. */
        @JavascriptInterface
        public String linkSet(String pkg, boolean on) {
            new Storage(MainActivity.this).setLinked(pkg, on);
            if (on) pushStorage();
            return storageGet();
        }

        /** On start: ask the linked apps for their setting and take a newer one. Returns true if it changed. */
        @JavascriptInterface
        public boolean storageRefresh() {
            Storage st = new Storage(MainActivity.this);
            boolean took = false;
            for (String pkg : st.linked()) {
                JSONObject o = callPeer(pkg, "storage", null);
                if (o == null || o.has("error") || o.optString("changed", "").isEmpty()) continue;
                if (st.apply(o, o.optString("password", ""), o.optString("changed"), true)) took = true;
            }
            return took;
        }

        @JavascriptInterface
        public void ncTest(final String cb) { nc(cb, 0, null, null); }
        @JavascriptInterface
        public void ncDownload(final String cb) { nc(cb, 1, null, null); }
        @JavascriptInterface
        public void ncUpload(final String base64, final String etag, final String cb) { nc(cb, 2, base64, etag); }

        /** Network off the UI thread; answers {ok, msg, data: JSON {status, etag, error, b64}}. */
        private void nc(final String cb, final int op, final String base64, final String etag) {
            new Thread(new Runnable() { @Override public void run() {
                Storage st = new Storage(MainActivity.this);
                WebDav.Res r;
                if (!"nextcloud".equals(st.mode()) || st.url().isEmpty() || st.user().isEmpty()) {
                    r = new WebDav.Res(); r.status = 0; r.error = "Nextcloud is not set up";
                } else if (!st.url().startsWith("https://")) {
                    r = new WebDav.Res(); r.status = 0; r.error = "The address must start with https://";
                } else {
                    NcFile f = new NcFile(new WebDav(st.url(), st.user(), st.password()), st.folder(), st.file());
                    r = op == 0 ? f.test() : op == 1 ? f.download()
                            : f.upload(Base64.decode(base64, Base64.DEFAULT), etag, NcFile.stamp(new java.util.Date()));
                }
                try {
                    JSONObject o = new JSONObject();
                    o.put("status", r.status); o.put("etag", r.etag); o.put("error", r.error);
                    if (op == 1 && r.status == 200) o.put("b64", Base64.encodeToString(r.body, Base64.NO_WRAP));
                    callback(cb, r.ok(), r.error, o.toString());
                } catch (Exception e) { callback(cb, false, e.getMessage(), null); }
            }}).start();
        }

        /** Print (or "Save as PDF") an HTML document rendered by the web app; A4 portrait. */
        @JavascriptInterface
        public void print(String html, String jobName) {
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
                                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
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
