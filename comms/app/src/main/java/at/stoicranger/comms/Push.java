package at.stoicranger.comms;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;

import org.json.JSONObject;

import java.util.List;
import java.util.UUID;

/**
 * Push without Google (#8): the UnifiedPush protocol with the ntfy app as distributor. ntfy runs on the Pi (behind
 * Tailscale); Synapse sends it only "there is something new" (format event_id_only, no content, no sender), and the
 * ntfy app on the phone wakes SR_Comms through these broadcasts. The notification says only "Neue Nachricht".
 *
 * Protocol (unifiedpush.org, Android): REGISTER/UNREGISTER broadcasts to the distributor's package with our token and
 * package name; the distributor answers with NEW_ENDPOINT (endpoint URL = the Matrix pusher key), MESSAGE,
 * UNREGISTERED or REGISTRATION_FAILED, each carrying our token, which is checked. Implemented here without the
 * Kotlin connector library. No lambdas (the cloud build cannot run them on Android).
 */
final class Push {
    static final String DIST_REGISTER = "org.unifiedpush.android.distributor.REGISTER";
    static final String DIST_UNREGISTER = "org.unifiedpush.android.distributor.UNREGISTER";
    static final String NEW_ENDPOINT = "org.unifiedpush.android.connector.NEW_ENDPOINT";
    static final String MESSAGE = "org.unifiedpush.android.connector.MESSAGE";
    static final String UNREGISTERED = "org.unifiedpush.android.connector.UNREGISTERED";
    static final String FAILED = "org.unifiedpush.android.connector.REGISTRATION_FAILED";
    static final String CHANNEL = "messages";
    private static final String PREFS = "src-push";

    private Push() { }

    private static SharedPreferences p(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Installed distributors (normally only ntfy). */
    static String distributor(Context c) {
        String saved = p(c).getString("distributor", "");
        List<ResolveInfo> l = c.getPackageManager().queryBroadcastReceivers(new Intent(DIST_REGISTER), 0);
        String first = "";
        for (ResolveInfo r : l) {
            String pkg = r.activityInfo.packageName;
            if (pkg.equals(c.getPackageName())) continue;
            if (pkg.equals(saved)) return saved;
            if (first.isEmpty()) first = pkg;
        }
        return first;
    }

    /** {distributor, endpoint} for the page. */
    static String state(Context c) {
        try {
            String d = distributor(c);
            return new JSONObject().put("distributor", d.isEmpty() ? JSONObject.NULL : d)
                .put("endpoint", p(c).getString("endpoint", "").isEmpty() ? JSONObject.NULL : p(c).getString("endpoint", "")).toString();
        } catch (Exception e) { return "{}"; }
    }

    static void register(Context c) {
        String d = distributor(c);
        if (d.isEmpty()) return;
        String token = p(c).getString("token", "");
        if (token.isEmpty()) { token = UUID.randomUUID().toString(); p(c).edit().putString("token", token).apply(); }
        p(c).edit().putString("distributor", d).apply();
        Intent i = new Intent(DIST_REGISTER);
        i.setPackage(d);
        i.putExtra("token", token);
        i.putExtra("application", c.getPackageName());
        i.putExtra("message", "SR_Comms");
        // newer distributors check who is asking through this PendingIntent (UnifiedPush AND_3)
        i.putExtra("pi", PendingIntent.getBroadcast(c, 0, new Intent("at.stoicranger.comms.PUSH_ID").setPackage(c.getPackageName()), PendingIntent.FLAG_IMMUTABLE));
        c.sendBroadcast(i);
    }

    static void unregister(Context c) {
        String d = p(c).getString("distributor", ""), token = p(c).getString("token", "");
        if (!d.isEmpty() && !token.isEmpty()) {
            Intent i = new Intent(DIST_UNREGISTER);
            i.setPackage(d);
            i.putExtra("token", token);
            i.putExtra("application", c.getPackageName());
            c.sendBroadcast(i);
        }
        p(c).edit().clear().apply();
    }

    /** Notification without content. tag groups per chat (room id) without showing it. */
    static void notify(Context c, String title, String text, String tag) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                // NotificationChannel is API 26: made by reflection, because the cloud build compiles against API 23
                Class<?> ch = Class.forName("android.app.NotificationChannel");
                Object channel = ch.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "Nachrichten", 4 /* IMPORTANCE_HIGH */);
                ch.getMethod("setLockscreenVisibility", int.class).invoke(channel, Notification.VISIBILITY_PRIVATE);
                NotificationManager.class.getMethod("createNotificationChannel", ch).invoke(nm, channel);
                b = (Notification.Builder) Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(c, CHANNEL);
            } else {
                b = new Notification.Builder(c);
                b.setPriority(Notification.PRIORITY_HIGH);
                b.setDefaults(Notification.DEFAULT_ALL);
            }
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            b.setSmallIcon(R.drawable.ic_notify)
             .setContentTitle(title == null || title.isEmpty() ? "SR_Comms" : title)
             .setContentText(text == null || text.isEmpty() ? "Neue Nachricht" : text)
             .setAutoCancel(true)
             .setVisibility(Notification.VISIBILITY_PRIVATE)
             .setCategory(Notification.CATEGORY_MESSAGE)
             .setContentIntent(PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            nm.notify("msg", 1, b.build());   // one notification for all chats: nothing about who or where
        } catch (Exception ignored) { }
    }

    /** Broadcasts from the distributor (ntfy). */
    public static final class Receiver extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            String a = i.getAction(), token = i.getStringExtra("token");
            if (a == null || token == null || !token.equals(p(c).getString("token", ""))) return;
            if (NEW_ENDPOINT.equals(a)) {
                String ep = i.getStringExtra("endpoint");
                if (ep == null || !ep.startsWith("https://")) return;
                p(c).edit().putString("endpoint", ep).apply();
                MainActivity.js("window.SRC && SRC.pushEndpoint && SRC.pushEndpoint(" + JSONObject.quote(ep) + ")");
            } else if (MESSAGE.equals(a)) {
                // content-free by design: only wake up and tell the user; the app fetches and decrypts when opened
                if (!MainActivity.inForeground) Push.notify(c, "SR_Comms", "Neue Nachricht", "");
                MainActivity.js("window.SRC && SRC.resume && SRC.resume()");
            } else if (UNREGISTERED.equals(a) || FAILED.equals(a)) {
                String old = p(c).getString("endpoint", "");
                p(c).edit().remove("endpoint").apply();
                if (!old.isEmpty()) MainActivity.js("window.SRC && SRC.pushRemoved && SRC.pushRemoved(" + JSONObject.quote(old) + ")");
            }
        }
    }

    static boolean installed(Context c, String pkg) {
        try { c.getPackageManager().getPackageInfo(pkg, 0); return true; } catch (PackageManager.NameNotFoundException e) { return false; }
    }
}
