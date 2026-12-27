package at.stoicranger.comms;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.os.Vibrator;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONTokener;

/**
 * SR_Comms Android shell (same design as the other Stoic Ranger apps): one WebView with the app in assets/www,
 * served from https://appassets.androidplatform.net/ (a secure origin, needed for WebCrypto, IndexedDB and WASM).
 * The page talks only to the group's own Matrix server (the address the user entered, over Tailscale); every other
 * web address is blocked. Native code does only what a page can't, and what security needs:
 *  - FLAG_SECURE always (no screenshots, content hidden in the recent-apps view)
 *  - own passcode (Lock, 0.3.0) on start and after 30 s in the background; fingerprint optional and switchable;
 *    3 wrong passcodes → recovery key; optional "00" emergency wipe
 *  - small state encrypted with an Android Keystore key (Store); no Android backup (allowBackup=false)
 *  - keyboard without learning (incognito), clipboard entries marked sensitive and cleared after 60 s
 *  - camera only for scanning QR codes, location only when the user shares it, both asked at that moment
 *  - files: pick, save, open with another app (temporary copy, wiped on lock and start)
 *  - Nextcloud for Vault packages and maps (WebDAV in Java; the app password never reaches the page)
 *  - push through UnifiedPush/ntfy (Push), offline maps in the Field Kit format (MapFiles, MapDl)
 *  - Back button: the page decides (SRC.back in js/app.js); only a plain false closes the app.
 * No Java lambdas or method references anywhere: the cloud build (dx) turns them into LambdaMetafactory calls that
 * Android does not have, so the app would crash (tools/build-debug.sh stops the build if one slips in).
 */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    static final String FIELD_KIT = "at.stoicranger.fieldkit";
    static final String LINK = "at.stoicranger.permission.LINK";
    static final String FIELD_KIT_LINK = "content://at.stoicranger.fieldkit.link";
    private static final int REQ_CAMERA = 21, REQ_LOCATION = 22, REQ_NOTIFY = 23, REQ_BT = 24, REQ_PICK = 31, REQ_SAVE = 32;
    private static final long LOCK_AFTER_MS = 30000, CLIP_CLEAR_MS = 60000;
    private static final long PICK_MAX = 100L * 1024 * 1024;

    static volatile boolean inForeground;
    private static WeakReference<MainActivity> current = new WeakReference<MainActivity>(null);

    private SrWebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile String serverHost = "";
    private volatile boolean locked = false;
    private boolean authRunning = false;
    private volatile long stoppedAt = 0;
    private String camCb, locCb, pickCb, saveCb;
    private String btCb;
    private long pickMax = PICK_MAX;
    private volatile byte[] picked;
    private final ByteArrayOutputStream tx = new ByteArrayOutputStream();
    private final Map<String, byte[]> rx = new HashMap<String, byte[]>();
    private byte[] saveBytes;
    private PermissionRequest pendingCam;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;
    private String pendingInvite;
    private String pendingSighting;            // SR Recon sighting card (0.5.0, #40): waits for the unlocked page
    static final String ACTION_SIGHTING = "at.stoicranger.comms.action.SIGHTING";

    /** Runs JavaScript in the page if the app is open (used by Push). */
    static void js(final String code) {
        final MainActivity a = current.get();
        if (a == null) return;
        a.ui.post(new Runnable() { @Override public void run() { if (a.web != null) a.web.evaluateJavascript(code, null); } });
    }

    /** SR Recon link (0.5.0): true only while this window is open and unlocked. */
    static boolean linkOpen() {
        MainActivity a = current.get();
        if (a == null || a.web == null || a.locked || a.isDestroyed()) return false;
        if (!Lock.isSet(a)) return true;
        // 30 s in the background count as locked, as SR_Comms does when the user comes back (LOCK_AFTER_MS)
        boolean timedOut = !inForeground && a.stoppedAt > 0 && System.currentTimeMillis() - a.stoppedAt > LOCK_AFTER_MS;
        return Lock.open() && !timedOut;
    }
    /** 0.6.0 (#44): the page runs with its keys in memory (unlocked once since start), even if the lock screen is up. */
    static boolean pageLive() {
        MainActivity a = current.get();
        return a != null && a.web != null && !a.isDestroyed() && (!Lock.isSet(a) || Lock.open());
    }
    /** Asks the page (js/link.js SRC.link) and waits for its answer on this binder thread; null = no answer. */
    static String askPage(String method, String arg, boolean unlocked, long ms) {
        final MainActivity a = current.get();
        if (a == null) return null;
        final String[] out = new String[1];
        final CountDownLatch done = new CountDownLatch(1);
        final String code = "(window.SRC && SRC.link) ? SRC.link(" + JSONObject.quote(method) + "," + JSONObject.quote(arg) + "," + unlocked + ") : null";
        a.ui.post(new Runnable() { @Override public void run() {
            if (a.web == null) { done.countDown(); return; }
            a.web.evaluateJavascript(code, new ValueCallback<String>() { @Override public void onReceiveValue(String v) { out[0] = v; done.countDown(); } });
        }});
        try { if (!done.await(ms, TimeUnit.MILLISECONDS)) return null; } catch (InterruptedException e) { return null; }
        if (out[0] == null || "null".equals(out[0])) return null;
        try { Object o = new JSONTokener(out[0]).nextValue(); return o instanceof String ? (String) o : null; } catch (Exception e) { return null; }
    }

    /** WebView whose keyboard does not learn words (incognito keyboard, switchable). */
    static final class SrWebView extends WebView {
        boolean incognito = true;
        SrWebView(Context c) { super(c); }
        @Override public InputConnection onCreateInputConnection(EditorInfo out) {
            InputConnection ic = super.onCreateInputConnection(out);
            if (incognito && out != null) out.imeOptions |= 0x01000000;   // EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING (API 26)
            return ic;
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        current = new WeakReference<MainActivity>(this);
        wipeShared();
        if (Store.dropOrphans(this)) getSharedPreferences("src-shell", MODE_PRIVATE).edit().remove("host").commit();   // copied without its key: unreadable
        serverHost = getSharedPreferences("src-shell", MODE_PRIVATE).getString("host", "");
        web = new SrWebView(this);
        web.incognito = getSharedPreferences("src-shell", MODE_PRIVATE).getBoolean("incognito", true);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSaveFormData(false);
        s.setTextZoom(100);
        boolean debug = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debug);
        web.addJavascriptInterface(new Bridge(), "SRNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome(debug));
        takeIntent(getIntent());
        locked = Lock.isSet(this);          // a new window always starts locked
        finishWipeLater();
        web.loadUrl(ORIGIN + "/www/index.html");
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i); setIntent(i);
        if (takeSighting(i)) js("window.SRC && SRC.takeSighting && SRC.takeSighting()");
        else if (takeIntent(i)) js("window.SRC && SRC.takeInvite && SRC.takeInvite()");
    }

    /** SR Recon "send in SR_Comms" (0.5.0, #40): card JSON + plain text. Nothing is sent here: the page shows its own
        picker with green chats only, after the lock screen, and the user sends. */
    private boolean takeSighting(Intent i) {
        if (i == null || !ACTION_SIGHTING.equals(i.getAction())) return false;
        String card = i.getStringExtra("card"), text = i.getStringExtra(Intent.EXTRA_TEXT);
        if (card == null && text == null) return false;
        if ((card != null && card.length() > 32768) || (text != null && text.length() > 8192)) return false;
        try {
            JSONObject o = new JSONObject().put("text", text == null ? "" : text);
            if (card != null) { JSONObject c = new JSONObject(card); if ("sr-sighting".equals(c.optString("type"))) o.put("card", c); }
            pendingSighting = o.toString();
        } catch (Exception e) { return false; }
        i.setAction(Intent.ACTION_MAIN);      // taken once, not again after a rotation
        return true;
    }

    /** srcomms://invite?s=<server>&c=<code> from the invite link or QR. */
    private boolean takeIntent(Intent i) {
        if (takeSighting(i)) return false;
        if (i == null || i.getData() == null || !"srcomms".equals(i.getData().getScheme())) return false;
        Uri u = i.getData();
        String sv = u.getQueryParameter("s"), code = u.getQueryParameter("c");
        if (sv == null || code == null || !sv.startsWith("https://") || code.length() > 200) return false;
        try { pendingInvite = new JSONObject().put("server", sv).put("code", code).toString(); } catch (Exception e) { return false; }
        return true;
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (!authRunning && Lock.isSet(this) && (locked || (stoppedAt > 0 && System.currentTimeMillis() - stoppedAt > LOCK_AFTER_MS))) setLocked(true);
    }
    @Override protected void onResume() { super.onResume(); inForeground = true; js("window.SRC && SRC.resume && SRC.resume()"); }
    @Override protected void onPause() { super.onPause(); inForeground = false; }
    @Override
    protected void onStop() {
        super.onStop();
        if (!authRunning) stoppedAt = System.currentTimeMillis();
    }
    @Override protected void onDestroy() { super.onDestroy(); wipeShared(); ReconMaps.closeAll(); }

    /** Logs a wiped device out on the Pi (only if a wipe left its marker behind). */
    private void finishWipeLater() {
        final Context c = getApplicationContext();
        new Thread(new Runnable() { @Override public void run() { Lock.finishWipe(c); } }, "wipe").start();
    }
    /** "00" + passcode (#30): wipe, then start again like a fresh install. */
    private void wipeNow() {
        locked = false;
        web.loadUrl("about:blank");
        Lock.wipe(this);
        LinkProvider.clear(this);
        web.clearCache(true);
        web.clearHistory();
        wipeShared();
        serverHost = "";
        finishWipeLater();
        ui.postDelayed(new Runnable() { @Override public void run() { web.loadUrl(ORIGIN + "/www/index.html"); } }, 400);
    }
    private void setLocked(boolean on) {
        if (!on && Lock.isSet(this) && !Lock.open()) on = true;      // only the passcode, recovery key or fingerprint open
        locked = on;
        if (on) wipeShared();
        js(on ? "window.SRC && SRC.locked && SRC.locked()" : "window.SRC && SRC.unlocked && SRC.unlocked()");
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.SRC && SRC.back) ? SRC.back() : false", new ValueCallback<String>() { @Override public void onReceiveValue(String v) {
            if ("false".equals(v)) finish();      // only a plain false closes the app
        }});
    }

    // ---------- permissions and results ----------
    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_CAMERA) {
            boolean ok = has(Manifest.permission.CAMERA);
            if (pendingCam != null) { if (ok) pendingCam.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else pendingCam.deny(); pendingCam = null; }
            if (camCb != null) { answer(camCb, okJson(ok, ok ? "" : "denied")); camCb = null; }
        } else if (req == REQ_LOCATION) {
            boolean ok = hasLocation();
            if (geoCallback != null) { geoCallback.invoke(geoOrigin, ok, false); geoCallback = null; geoOrigin = null; }
            if (locCb != null) { answer(locCb, okJson(ok, ok ? "" : "denied")); locCb = null; }
        } else if (req == REQ_BT) {
            if (btCb != null) { boolean ok = hasBt(); answer(btCb, okJson(ok, ok ? "" : "denied")); btCb = null; }
        } else if (req == REQ_NOTIFY) {
            Push.register(this);
        }
    }
    private boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    /** Bluetooth for the Meshtastic radio (0.4.0): Android 12+ asks for "nearby devices", older Android for location. */
    private String[] btPerms() {
        if (Build.VERSION.SDK_INT >= 31) return new String[]{"android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_CONNECT", Manifest.permission.ACCESS_FINE_LOCATION};
        return new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
    }
    private boolean hasBt() { for (String p : btPerms()) if (!has(p)) return false; return true; }
    private boolean hasLocation() { return has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION); }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_PICK) {
            authRunning = false;
            final String cb = pickCb; pickCb = null;
            if (res != RESULT_OK || data == null || data.getData() == null) { answer(cb, okJson(false, "cancelled")); return; }
            final Uri u = data.getData();
            new Thread(new Runnable() { @Override public void run() { readPicked(u, cb); } }, "pick").start();
            return;
        }
        if (req == REQ_SAVE) {
            authRunning = false;
            final String cb = saveCb; final byte[] b = saveBytes; saveCb = null; saveBytes = null;
            if (res != RESULT_OK || data == null || data.getData() == null || b == null) { answer(cb, okJson(false, "cancelled")); return; }
            try (OutputStream os = getContentResolver().openOutputStream(data.getData(), "wt")) { os.write(b); answer(cb, okJson(true, "")); }
            catch (Exception e) { answer(cb, okJson(false, String.valueOf(e.getMessage()))); }
        }
    }

    private void readPicked(Uri u, String cb) {
        try (InputStream is = getContentResolver().openInputStream(u)) {
            String name = displayName(u);
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[131072]; int n; long tot = 0;
            while ((n = is.read(buf)) > 0) { tot += n; if (tot > pickMax) throw new IOException("Die Datei ist zu groß (höchstens " + (pickMax / 1048576) + " MB)."); bo.write(buf, 0, n); }
            picked = bo.toByteArray();
            String type = getContentResolver().getType(u);
            answer(cb, new JSONObject().put("ok", true).put("name", name == null ? "datei" : name).put("type", type == null ? mime(name == null ? "" : name) : type).put("size", picked.length).toString());
        } catch (Exception e) { answer(cb, okJson(false, String.valueOf(e.getMessage()))); }
    }
    private String displayName(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) { }
        return u.getLastPathSegment();
    }

    // ---------- page callbacks ----------
    private void answer(String cb, String json) {
        if (cb == null) return;
        js("window.SRCallback && SRCallback(" + JSONObject.quote(cb) + "," + JSONObject.quote(json) + ")");
    }
    private static String okJson(boolean ok, String msg) {
        try { return new JSONObject().put("ok", ok).put("msg", msg == null ? "" : msg).toString(); } catch (Exception e) { return "{\"ok\":false}"; }
    }
    private void wipeShared() {
        File d = new File(getCacheDir(), "shared");
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) f.delete();
    }
    private synchronized String keepRx(byte[] b) {
        String id = "r" + System.nanoTime();
        rx.put(id, b);
        return id;
    }

    // ---------- the page's view of the phone (window.SRNative, see js/native.js) ----------
    private final class Bridge {
        @JavascriptInterface public String appInfo() {
            try {
                String v = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                return new JSONObject().put("version", v).put("sdk", Build.VERSION.SDK_INT).put("device", Build.MODEL).toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public String stateGet(String name) { return Store.get(MainActivity.this, name); }
        @JavascriptInterface public boolean stateSet(String name, String value) {
            if ("session".equals(name) && (value == null || value.isEmpty())) { Push.unregister(MainActivity.this); }
            return Store.set(MainActivity.this, name, value);
        }
        /** The only web host the page may reach besides its own assets: the group's Matrix server. */
        @JavascriptInterface public void setServer(String url) {
            try {
                Uri u = Uri.parse(url);
                if (!"https".equals(u.getScheme()) || u.getHost() == null) return;
                serverHost = u.getHost();
                getSharedPreferences("src-shell", MODE_PRIVATE).edit().putString("host", serverHost).apply();
            } catch (Exception ignored) { }
        }
        // ---------- own passcode (0.3.0, REMARKS #29-#32; Lock / LockCore / Bio) ----------
        @JavascriptInterface public String lockInfo() { try { return new JSONObject(Lock.info(MainActivity.this)).put("locked", locked).toString(); } catch (Exception e) { return "{}"; } }
        @JavascriptInterface public void lockNow() { ui.post(new Runnable() { @Override public void run() { if (Lock.isSet(MainActivity.this)) setLocked(true); } }); }
        @JavascriptInterface public boolean isLocked() { return locked; }
        @JavascriptInterface public String lockSetup(String pc, String rk) {
            String r = Lock.setup(MainActivity.this, pc, rk);
            if (r.contains("\"ok\":true")) ui.post(new Runnable() { @Override public void run() { locked = false; } });
            return r;
        }
        /** Unlock with the passcode (wipe = 1: "00" + passcode wipes when switched on). → SRCallback(cb, {ok, wipe, fails, blocked}) */
        @JavascriptInterface public void lockTry(final String cb, final String input, final int wipe) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.attempt(MainActivity.this, input, wipe == 1);
                ui.post(new Runnable() { @Override public void run() {
                    if (r.contains("\"wipe\":true")) { wipeNow(); return; }
                    if (r.contains("\"ok\":true") && wipe == 1) setLocked(false);
                    else if (r.contains("\"blocked\":true")) setLocked(true);
                    answer(cb, r);
                }});
            }}, "lock").start();
        }
        @JavascriptInterface public void lockRecover(final String cb, final String rk) {
            new Thread(new Runnable() { @Override public void run() {
                final String r = Lock.recover(MainActivity.this, rk);
                ui.post(new Runnable() { @Override public void run() { if (r.contains("\"ok\":true")) setLocked(false); answer(cb, r); } });
            }}, "lock").start();
        }
        @JavascriptInterface public void lockChange(final String cb, final String pc) {
            new Thread(new Runnable() { @Override public void run() { answer(cb, Lock.change(MainActivity.this, pc)); } }, "lock").start();
        }
        @JavascriptInterface public String lockSetRecovery(String rk) { return Lock.setRecovery(MainActivity.this, rk); }
        @JavascriptInterface public void lockWipeArm(boolean on) { Lock.setWipe(MainActivity.this, on); }
        @JavascriptInterface public void lockReset() { Lock.reset(MainActivity.this); LinkProvider.clear(MainActivity.this); ui.post(new Runnable() { @Override public void run() { locked = false; } }); }
        @JavascriptInterface public void bioOn(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                authRunning = true;
                Lock.bioOn(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) { authRunning = false; answer(cb, okJson(ok, msg)); } });
            }});
        }
        @JavascriptInterface public void bioOff() { Lock.bioOff(MainActivity.this); }
        @JavascriptInterface public void bioUnlock(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                if (authRunning) { answer(cb, okJson(false, "busy")); return; }
                authRunning = true;
                Lock.bioUnlock(MainActivity.this, new Bio.Done() { @Override public void done(boolean ok, String msg) {
                    authRunning = false;
                    if (ok) setLocked(false);
                    answer(cb, okJson(ok, msg));
                }});
            }});
        }
        @JavascriptInterface public void setIncognitoKeyboard(final boolean on) {
            ui.post(new Runnable() { @Override public void run() {
                web.incognito = on;
                getSharedPreferences("src-shell", MODE_PRIVATE).edit().putBoolean("incognito", on).apply();
            }});
        }
        /** Clipboard entry marked as sensitive (Android 13+ shows no preview), removed again after 60 s. */
        @JavascriptInterface public boolean copySensitive(final String text) {
            ui.post(new Runnable() { @Override public void run() {
                final ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) return;
                ClipData clip = ClipData.newPlainText("SR_Comms", text);
                if (Build.VERSION.SDK_INT >= 24) {
                    try {
                        PersistableBundle ex = new PersistableBundle();
                        ex.putBoolean("android.content.extra.IS_SENSITIVE", true);
                        ClipDescription.class.getMethod("setExtras", PersistableBundle.class).invoke(clip.getDescription(), ex);
                    } catch (Exception ignored) { }
                }
                cm.setPrimaryClip(clip);
                ui.postDelayed(new Runnable() { @Override public void run() {
                    try {
                        ClipData now = cm.getPrimaryClip();
                        if (now == null || now.getItemCount() == 0 || now.getItemAt(0).getText() == null || !text.contentEquals(now.getItemAt(0).getText())) return;
                        if (Build.VERSION.SDK_INT >= 28) ClipboardManager.class.getMethod("clearPrimaryClip").invoke(cm);
                        else cm.setPrimaryClip(ClipData.newPlainText("", ""));
                    } catch (Exception ignored) { }
                }}, CLIP_CLEAR_MS);
            }});
            return true;
        }
        @JavascriptInterface public void openGeo(double lat, double lon, String label) {
            String q = lat + "," + lon;
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + q + "?q=" + q + (label == null || label.isEmpty() ? "" : "(" + Uri.encode(label) + ")")));
            try { startActivity(i); } catch (Exception e) { js("window.SRC && SRC.toast && SRC.toast('Keine Karten-App gefunden. Position kopieren und in einem Kartendienst suchen.')"); }
        }
        @JavascriptInterface public void openUrl(String u) {
            if (u == null || !u.startsWith("https://")) return;
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); } catch (Exception ignored) { }
        }
        @SuppressWarnings("deprecation")
        @JavascriptInterface public void vibrate(int ms) {
            try { Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE); if (v != null) v.vibrate(Math.max(10, Math.min(ms, 500))); } catch (Exception ignored) { }
        }
        @JavascriptInterface public void notify(String title, String text, String tag) { if (!inForeground) Push.notify(MainActivity.this, title, text, tag); }
        @JavascriptInterface public boolean hasCamera() { return getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY); }
        @JavascriptInterface public void askCamera(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                if (has(Manifest.permission.CAMERA)) { answer(cb, okJson(true, "")); return; }
                camCb = cb; requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
            }});
        }
        // ---- Meshtastic radio (0.4.0, Mesh.java): bytes only, the page does protobuf and encryption ----
        @JavascriptInterface public String meshInfo() { return Mesh.info(); }
        @JavascriptInterface public void meshPerms(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                if (hasBt()) { answer(cb, okJson(true, "")); return; }
                btCb = cb; requestPermissions(btPerms(), REQ_BT);
            }});
        }
        @JavascriptInterface public void meshScan(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                if (!hasBt()) { answer(cb, okJson(false, "permission")); return; }
                Mesh.scan(MainActivity.this, new Mesh.Result() { @Override public void result(String json) { answer(cb, json); } });
            }});
        }
        @JavascriptInterface public void meshConnect(String addr) { if (hasBt() && addr != null && addr.matches("[0-9A-Fa-f:]{17}")) Mesh.connect(MainActivity.this, addr); }
        @JavascriptInterface public void meshDisconnect() { Mesh.disconnect(); }
        @JavascriptInterface public void meshSend(String b64) { if (b64 != null && b64.length() < 2048) Mesh.send(b64); }
        @JavascriptInterface public void askLocation(final String cb) {
            ui.post(new Runnable() { @Override public void run() {
                if (hasLocation()) { answer(cb, okJson(true, "")); return; }
                locCb = cb; requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
            }});
        }
        // files
        @JavascriptInterface public void pickFile(final String cb, final double max) {
            ui.post(new Runnable() { @Override public void run() {
                picked = null; pickCb = cb; pickMax = max > 0 ? (long) max : PICK_MAX;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { authRunning = true; startActivityForResult(i, REQ_PICK); } catch (Exception e) { authRunning = false; answer(cb, okJson(false, "Keine Dateiauswahl verfügbar")); }
            }});
        }
        @JavascriptInterface public int pickedSize() { byte[] p = picked; return p == null ? 0 : p.length; }
        @JavascriptInterface public String pickedRead(int off, int len) {
            byte[] p = picked; if (p == null || off < 0 || off >= p.length) return "";
            return Base64.encodeToString(p, off, Math.min(len, p.length - off), Base64.NO_WRAP);
        }
        @JavascriptInterface public void pickedClear() { picked = null; }
        @JavascriptInterface public void blobStart() { synchronized (tx) { tx.reset(); } }
        @JavascriptInterface public void blobAppend(String b64) { byte[] b = Base64.decode(b64, Base64.NO_WRAP); synchronized (tx) { tx.write(b, 0, b.length); } }
        private byte[] takeTx() { synchronized (tx) { byte[] b = tx.toByteArray(); tx.reset(); return b; } }
        @JavascriptInterface public void saveBlob(final String cb, final String name, final String type) {
            final byte[] b = takeTx();
            ui.post(new Runnable() { @Override public void run() {
                saveCb = cb; saveBytes = b;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type == null || type.isEmpty() ? "application/octet-stream" : type).putExtra(Intent.EXTRA_TITLE, safeName(name));
                try { authRunning = true; startActivityForResult(i, REQ_SAVE); } catch (Exception e) { authRunning = false; answer(cb, okJson(false, "Speichern nicht möglich")); }
            }});
        }
        /** Opens a received file with another app: a temporary copy in cache/shared, wiped on lock and on start. */
        @JavascriptInterface public void openBlob(final String cb, final String name, final String type) {
            final byte[] b = takeTx();
            ui.post(new Runnable() { @Override public void run() {
                try {
                    File d = new File(getCacheDir(), "shared"); d.mkdirs();
                    File f = new File(d, safeName(name));
                    try (FileOutputStream os = new FileOutputStream(f)) { os.write(b); }
                    Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(SharedFileProvider.uriFor(f), type == null || type.isEmpty() ? mime(f.getName()) : type)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, "Öffnen mit"));
                    answer(cb, okJson(true, ""));
                } catch (Exception e) { answer(cb, okJson(false, "Keine App zum Öffnen gefunden")); }
            }});
        }
        @JavascriptInterface public String blobRead(String id, int off, int len) {
            byte[] b; synchronized (MainActivity.this) { b = rx.get(id); }
            if (b == null || off < 0 || off >= b.length) return "";
            return Base64.encodeToString(b, off, Math.min(len, b.length - off), Base64.NO_WRAP);
        }
        @JavascriptInterface public void blobClear(String id) { synchronized (MainActivity.this) { rx.remove(id); } }
        // Nextcloud (Vault packages, maps): the password stays on the Java side
        @JavascriptInterface public String ncGet() { return Store.ncConfig(MainActivity.this, false).toString(); }
        @JavascriptInterface public boolean ncSet(String cfg, String password) {
            try { return Store.ncSet(MainActivity.this, new JSONObject(cfg), password); } catch (Exception e) { return false; }
        }
        /** Takes over SR Field Kit's Nextcloud login (same signing key only: signature permission LINK, declared by Field Kit). */
        @JavascriptInterface public String ncFromFieldKit() {
            if (!Push.installed(MainActivity.this, FIELD_KIT)) return "{\"ok\":false,\"reason\":\"missing\"}";
            if (checkSelfPermission(LINK) != PackageManager.PERMISSION_GRANTED) return "{\"ok\":false,\"reason\":\"nolink\"}";
            try {
                Bundle b = getContentResolver().call(Uri.parse(FIELD_KIT_LINK), "storage", null, null);
                JSONObject fk = new JSONObject(b == null ? "{}" : b.getString("json", "{}"));
                if (fk.has("error")) return "{\"ok\":false,\"reason\":\"fkerror\"}";
                if (!fk.optString("url").startsWith("https://") || fk.optString("password").isEmpty()) return "{\"ok\":false,\"reason\":\"nonc\"}";
                // Vault folder (#28): Field Kit's own vault folder when its link shares it ("vaultFolder"), else the default
                // <data folder>/vault/; a vault moved in Field Kit is then found through moved.json (page: vaultFolder()).
                String vf = fk.optString("vaultFolder", "");
                JSONObject cfg = new JSONObject().put("url", fk.optString("url")).put("user", fk.optString("user"))
                    .put("folder", vf.isEmpty() ? Store.folder(fk.optString("folder", "/Stoic Ranger/")) + "vault/" : Store.folder(vf));
                Store.ncSet(MainActivity.this, cfg, fk.optString("password"));
                return "{\"ok\":true}";
            } catch (SecurityException e) {
                return "{\"ok\":false,\"reason\":\"nolink\"}";
            } catch (IllegalArgumentException e) {
                return "{\"ok\":false,\"reason\":\"fkold\"}";
            } catch (Exception e) { return "{\"ok\":false,\"reason\":\"fkerror\"}"; }
        }
        /** WebDAV / OCS request: → SRCallback(cb, {status, bodySize, rx, error}); body bytes from blobStart/blobAppend. */
        @JavascriptInterface public void ncRequest(final String cb, final String method, final String path, final int hasBody, final String headers) {
            final byte[] body = hasBody == 1 ? takeTx() : null;
            new Thread(new Runnable() { @Override public void run() {
                JSONObject out = new JSONObject();
                try {
                    JSONObject cfg = Store.ncConfig(MainActivity.this, true);
                    JSONObject h = new JSONObject(headers == null || headers.isEmpty() ? "{}" : headers);
                    byte[] data = new byte[0];
                    if ("OCS-SHARE".equals(method)) {
                        JSONObject r = NcClient.share(cfg, path, h.optString("expireDate", ""));
                        out.put("status", r.optInt("status")).put("error", r.optString("error", ""));
                        data = r.optString("text", "").getBytes(StandardCharsets.UTF_8);
                    } else {
                        if (!method.matches("GET|PUT|MKCOL|PROPFIND|DELETE")) throw new Exception("method");
                        JSONObject r = NcClient.request(cfg, method, path, body, h.optString("ifMatch", null), h.optString("depth", null));
                        out.put("status", r.optInt("status")).put("error", r.optString("error", "")).put("etag", r.optString("etag", ""));
                        String b64 = r.optString("body", "");
                        if (!b64.isEmpty()) data = Base64.decode(b64, Base64.NO_WRAP);
                    }
                    out.put("bodySize", data.length);
                    if (data.length > 0) out.put("rx", keepRx(data));
                } catch (Exception e) {
                    try { out.put("status", 0).put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
                }
                answer(cb, out.toString());
            }}, "nc").start();
        }
        /** Downloads a public Nextcloud link (a received Vault package). */
        @JavascriptInterface public void ncPublic(final String cb, final String url, final String token) {
            new Thread(new Runnable() { @Override public void run() {
                byte[][] holder = new byte[1][];
                JSONObject r = NcClient.publicGet(url, token, PICK_MAX + 64, holder);
                try {
                    if (holder[0] != null) r.put("bodySize", holder[0].length).put("rx", keepRx(holder[0]));
                    else r.put("bodySize", 0);
                } catch (Exception ignored) { }
                answer(cb, r.toString());
            }}, "ncpub").start();
        }
        // push (UnifiedPush through the ntfy app)
        @JavascriptInterface public void pushRegister() {
            ui.post(new Runnable() { @Override public void run() {
                if (Build.VERSION.SDK_INT >= 33 && !has("android.permission.POST_NOTIFICATIONS")) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIFY);
                else Push.register(MainActivity.this);
            }});
        }
        @JavascriptInterface public void pushUnregister() { Push.unregister(MainActivity.this); }
        @JavascriptInterface public String pushState() { return Push.state(MainActivity.this); }
        @JavascriptInterface public void openNtfy() {
            Intent i = getPackageManager().getLaunchIntentForPackage("io.heckel.ntfy");
            try { if (i != null) startActivity(i); } catch (Exception ignored) { }
        }
        // offline maps (Field Kit format)
        @JavascriptInterface public String mapList() { return maps(); }
        @JavascriptInterface public String mapRead(String name, double off, int len) {
            try {
                byte[] b = ReconMaps.has(name) ? ReconMaps.read(MainActivity.this, name, (long) off, len) : MapFiles.read(MainActivity.this, name, (long) off, len);
                return Base64.encodeToString(b, Base64.NO_WRAP);
            } catch (Exception e) { return null; }
        }
        /** Where maps come from (0.5.0): ok = SR Recon shares its maps, no-consent, missing, error. */
        @JavascriptInterface public String mapSource() { return ReconMaps.state; }
        @JavascriptInterface public boolean openReconMaps() { return ReconMaps.openMaps(MainActivity.this); }
        /** Deletes own copies of maps that SR Recon has too (same size and SHA-256), in the background. */
        @JavascriptInterface public void mapDedupe(final String cb) {
            final Context c = getApplicationContext();
            new Thread(new Runnable() { @Override public void run() { answer(cb, ReconMaps.dedupe(c)); } }, "map-dedupe").start();
        }
        // ---- SR Recon link (0.5.0, #40) ----
        @JavascriptInterface public String linkInfo() { return LinkProvider.info(MainActivity.this); }
        @JavascriptInterface public void linkSet(boolean on) { LinkProvider.set(MainActivity.this, on); }
        @JavascriptInterface public void linkAskSeen() { LinkProvider.clearAsked(MainActivity.this); }
        @JavascriptInterface public void linkSetWhileLocked(boolean on) { LinkProvider.setWhileLocked(MainActivity.this, on); }
        @JavascriptInterface public void linkCacheGroups(String json) { LinkProvider.cacheGroups(MainActivity.this, json); }
        @JavascriptInterface public String linkTakeStops() { return LinkProvider.takeStops(MainActivity.this); }
        @JavascriptInterface public String takeSighting() { String s = pendingSighting; pendingSighting = null; return s == null ? "" : s; }
        @JavascriptInterface public boolean mapDelete(String id) {
            boolean ok = true;
            for (String f : new String[]{id + ".pmtiles", id + "-terrain.pmtiles"}) ok &= MapFiles.delete(MainActivity.this, f);
            return ok;
        }
        @JavascriptInterface public String mapDownload(String job) { return MapDl.start(MainActivity.this, job).toString(); }
        @JavascriptInterface public String mapJob() { return MapDl.state(MainActivity.this); }
        @JavascriptInterface public void mapJobCancel() { MapDl.cancel(MainActivity.this); }
        /** SR Field Kit does not share its map files with other apps yet (its link offers only status and storage). */
        @JavascriptInterface public String fieldKitMaps() { return Push.installed(MainActivity.this, FIELD_KIT) ? "{\"ok\":false,\"reason\":\"fieldkit-old\"}" : "{\"ok\":false,\"reason\":\"missing\"}"; }
        @JavascriptInterface public String takeInvite() { String s = pendingInvite; pendingInvite = null; return s == null ? "" : s; }
        @JavascriptInterface public void exitApp() { ui.post(new Runnable() { @Override public void run() { finish(); } }); }
    }

    /** Map regions: SR Recon's (source "recon", when it shares them) and the own files grouped into regions:
        <id>.pmtiles (map) and <id>-terrain.pmtiles (terrain). An own region whose files Recon has too is marked "dupe"
        and not used for drawing (Recon's copy is). */
    private String maps() {
        try {
            JSONArray out = new JSONArray();
            JSONObject rc = ReconMaps.list(this);
            if (rc != null) {
                JSONArray cat = rc.optJSONArray("maps");
                if (cat != null) for (int i = 0; i < cat.length(); i++) {
                    JSONObject m = cat.getJSONObject(i);
                    JSONObject b = m.optJSONObject("base"), t = m.optJSONObject("terrain");
                    String bf = b == null ? null : b.optString("file", null), tf = t == null ? null : t.optString("file", null);
                    if (bf != null && !ReconMaps.has(bf)) bf = null;
                    if (tf != null && !ReconMaps.has(tf)) tf = null;
                    if (bf == null && tf == null) continue;
                    JSONObject r = new JSONObject().put("id", "recon:" + m.optString("id", bf != null ? bf : tf)).put("name", m.optString("name", m.optString("id")))
                        .put("bytes", (bf != null ? ReconMaps.bytes(bf) : 0) + (tf != null ? ReconMaps.bytes(tf) : 0)).put("source", "recon");
                    if (bf != null) r.put("base", bf);
                    if (tf != null) r.put("terrain", tf);
                    out.put(r);
                }
            }
            for (JSONObject r : ownRegions()) {
                boolean dupe = rc != null && (!r.has("base") || ReconMaps.has(r.getString("base"))) && (!r.has("terrain") || ReconMaps.has(r.getString("terrain")));
                out.put(r.put("dupe", dupe));
            }
            return out.toString();
        } catch (Exception e) { return "[]"; }
    }
    private java.util.Collection<JSONObject> ownRegions() {
        try {
            JSONArray files = new JSONArray(MapFiles.list(this));
            Map<String, JSONObject> regions = new HashMap<String, JSONObject>();
            android.content.SharedPreferences names = getSharedPreferences("src-mapnames", MODE_PRIVATE);
            for (int i = 0; i < files.length(); i++) {
                JSONObject f = files.getJSONObject(i);
                String n = f.getString("name");
                boolean terr = n.matches("(?i).*-terrain\\.pmtiles");
                String id = n.replaceAll("(?i)(-terrain)?\\.pmtiles$", "");
                JSONObject r = regions.get(id);
                if (r == null) { r = new JSONObject().put("id", id).put("name", names.getString(id, id)).put("bytes", 0L).put("source", "own"); regions.put(id, r); }
                r.put(terr ? "terrain" : "base", n).put("bytes", r.getLong("bytes") + f.getLong("bytes"));
            }
            return regions.values();
        } catch (Exception e) { return new java.util.ArrayList<JSONObject>(); }
    }

    // ---------- the page: assets, the group's server, nothing else ----------
    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String host = u.getHost(), sc = u.getScheme();
            if ("appassets.androidplatform.net".equals(host)) {
                String path = u.getPath();
                if (path == null || !path.startsWith("/www/") || path.contains("..")) return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
                try {
                    InputStream is = getAssets().open(path.substring(1));
                    String m = mime(path);
                    WebResourceResponse resp = new WebResourceResponse(m, m.startsWith("text") || m.endsWith("javascript") ? "utf-8" : null, is);
                    Map<String, String> h = new HashMap<String, String>();
                    h.put("Cache-Control", "no-cache");
                    resp.setResponseHeaders(h);
                    return resp;
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
                }
            }
            // only https to the group's Matrix server (the page names it with setServer before it connects)
            if ("https".equals(sc) && host != null && !serverHost.isEmpty() && host.equals(serverHost)) return null;
            if ("http".equals(sc) || "https".equals(sc)) return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, null);
            return null;
        }
        /** The page never navigates away; links go to the browser. (No @Override: API 24 method, cloud build uses API 23.) */
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if ("appassets.androidplatform.net".equals(u.getHost())) return false;
            if ("https".equals(u.getScheme())) { try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { } }
            return true;
        }
        @SuppressWarnings("deprecation")
        @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
            if (url.startsWith(ORIGIN)) return false;
            if (url.startsWith("https://")) { try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { } }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        private final boolean debug;
        Chrome(boolean debug) { this.debug = debug; }
        /** The Matrix library logs room and user ids: nothing goes to the phone's log in release builds. */
        @Override public boolean onConsoleMessage(ConsoleMessage m) {
            if (debug) android.util.Log.d("SRComms", m.message());
            return true;
        }
        /** Camera for QR scanning only, from our own page, after Android asked the user. */
        @Override public void onPermissionRequest(final PermissionRequest req) {
            ui.post(new Runnable() { @Override public void run() {
                boolean ours = req.getOrigin() != null && ORIGIN.startsWith(req.getOrigin().toString().replaceAll("/$", ""));
                boolean video = false;
                for (String res : req.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) video = true;
                if (!ours || !video) { req.deny(); return; }
                if (has(Manifest.permission.CAMERA)) { req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); return; }
                pendingCam = req; requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
            }});
        }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            if (!ORIGIN.startsWith(origin.replaceAll("/$", ""))) { cb.invoke(origin, false, false); return; }
            if (hasLocation()) { cb.invoke(origin, true, false); return; }
            geoOrigin = origin; geoCallback = cb;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
        }
    }

    static String safeName(String n) {
        n = n == null ? "" : n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]+", "_").trim();
        if (n.isEmpty() || n.startsWith(".")) n = "datei" + n;
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }

    static String mime(String p) {
        p = p.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".txt") || p.endsWith(".md")) return "text/plain";
        if (p.endsWith(".pdf")) return "application/pdf";
        if (p.endsWith(".gpx")) return "application/gpx+xml";
        if (p.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (p.endsWith(".zip")) return "application/zip";
        return "application/octet-stream";
    }
}
