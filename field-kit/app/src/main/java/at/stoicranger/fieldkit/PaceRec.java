package at.stoicranger.fieldkit;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * 0.13.0 (remark #38): GPS recording for Pace count. A foreground service (type location), so the recording keeps
 * running with the screen off or another app in front; Android shows a notification while it runs. Only raw GPS fixes
 * from the satellite receiver (GPS_PROVIDER, every second) are written, one line each, to files/pace-track.csv
 * ("t,lat,lon,acc,alt,speed"); the page filters and measures them (js/pace.js). The file survives the app being
 * closed; the page clears it after the run was saved or discarded. Nothing leaves the phone. No lambdas.
 */
public final class PaceRec extends Service {
    static final String CH = "fk-pace", P = "fk-pace";
    static final int NOTE = 1701;
    private LocationManager lm;
    private LocationListener ll;

    static File file(Context c) { return new File(c.getFilesDir(), "pace-track.csv"); }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(P, Context.MODE_PRIVATE); }
    static boolean running(Context c) { return prefs(c).getBoolean("rec", false); }

    /** → "" when started, else "gps-off" / an error message. The caller checked the location permission. */
    static String start(Context c, String tempo) {
        LocationManager m = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        if (m == null || !m.isProviderEnabled(LocationManager.GPS_PROVIDER)) return "gps-off";
        file(c).delete();
        prefs(c).edit().putBoolean("rec", true).putLong("started", System.currentTimeMillis()).putLong("ended", 0)
            .putString("tempo", tempo == null ? "march" : tempo).commit();
        Intent i = new Intent(c, PaceRec.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { prefs(c).edit().putBoolean("rec", false).commit(); return String.valueOf(e.getMessage()); }
        return "";
    }
    static void stop(Context c) {
        if (running(c)) prefs(c).edit().putBoolean("rec", false).putLong("ended", System.currentTimeMillis()).commit();
        c.stopService(new Intent(c, PaceRec.class));
    }
    static void clear(Context c) {
        stop(c);
        file(c).delete();
        prefs(c).edit().remove("rec").remove("started").remove("ended").remove("tempo").commit();
    }

    /** {rec, tempo, started, ended, fixes: [[t, lat, lon, acc, alt, speed], …]} from index `from` on. */
    static String track(Context c, int from) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        JSONArray fx = new JSONArray();
        try {
            o.put("rec", p.getBoolean("rec", false)).put("tempo", p.getString("tempo", "march"))
             .put("started", p.getLong("started", 0)).put("ended", p.getLong("ended", 0));
            File f = file(c);
            if (f.isFile()) {
                try (BufferedReader r = new BufferedReader(new FileReader(f))) {
                    String line; int n = 0;
                    while ((line = r.readLine()) != null) {
                        if (n++ < from) continue;
                        String[] a = line.split(",");
                        if (a.length < 6) continue;
                        JSONArray x = new JSONArray();
                        x.put(Long.parseLong(a[0]));
                        for (int k = 1; k < 6; k++) x.put(Double.parseDouble(a[k]));
                        fx.put(x);
                    }
                }
            }
            o.put("from", from).put("fixes", fx);
        } catch (Exception e) { try { o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { } }
        return o.toString();
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "Pace count recording", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Shown while SR Field Kit records a pace run with GPS");
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        Notification n = b.setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("Recording a pace run")
            .setContentText("SR Field Kit is recording your track with GPS. Tap to open.").setContentIntent(pi).setOngoing(true).build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTE, n);
        } catch (Exception e) { prefs(this).edit().putBoolean("rec", false).commit(); stopSelf(); return START_NOT_STICKY; }
        if (!running(this)) { stopSelf(); return START_NOT_STICKY; }
        listen();
        return START_STICKY;      // restarted by Android after a kill: keeps appending to the same file
    }

    private void listen() {
        if (ll != null) return;
        lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        final File f = file(this);
        ll = new LocationListener() {
            @Override public void onLocationChanged(Location l) {
                if (!running(PaceRec.this)) return;
                String line = String.format(Locale.ROOT, "%d,%.7f,%.7f,%.1f,%.1f,%.2f\n", l.getTime(), l.getLatitude(), l.getLongitude(),
                    l.hasAccuracy() ? l.getAccuracy() : 99.0, l.hasAltitude() ? l.getAltitude() : 0.0, l.hasSpeed() ? l.getSpeed() : -1.0);
                try (FileOutputStream os = new FileOutputStream(f, true)) { os.write(line.getBytes(StandardCharsets.US_ASCII)); }
                catch (Exception ignored) { }
            }
            // abstract before Android 11: implement all, or older phones crash
            @Override public void onStatusChanged(String p, int s, Bundle e) { }
            @Override public void onProviderEnabled(String p) { }
            @Override public void onProviderDisabled(String p) { }
        };
        try { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, ll, Looper.getMainLooper()); }
        catch (SecurityException e) { prefs(this).edit().putBoolean("rec", false).commit(); stopSelf(); }
    }

    @Override
    public void onDestroy() {
        if (lm != null && ll != null) try { lm.removeUpdates(ll); } catch (Exception ignored) { }
        ll = null;
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        super.onDestroy();
    }
}
