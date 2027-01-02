package at.stoicranger.recon;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.File;
import java.security.KeyStore;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Runs first in MainActivity.onCreate (0.1.2). Recon's data, photos, app lock and Nextcloud password are encrypted
 * with keys that live only in this phone's Android Keystore. If files arrive without their keys (a phone move, a
 * device-to-device copy or a restore that ignored the backup rules), nothing may lock the user out and nothing
 * unreadable may be overwritten:
 *  - lock settings without their key are dropped (otherwise the app would stay locked, even with the recovery key);
 *  - a Nextcloud password without its key is dropped (the login itself stays, the password must be typed again);
 *  - the data file, its previous copy, backups and photos without their key are moved, unchanged, into
 *    files/unreadable-<time>/ and Recon starts empty. The page says so (bridge movedInfo).
 * Only when the key is missing, never because a read failed (a damaged file with the key present stays where it is
 * and opens read-only, as before). No lambdas (the cloud build cannot run them on Android).
 */
final class PhoneMove {
    private PhoneMove() { }
    static final String PREFS = "rc-moved";

    static boolean hasKey(String alias) {
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); return ks.containsAlias(alias); }
        catch (Exception e) { return true; }       // can't tell: change nothing
    }

    static void check(Context c) {
        StringBuilder what = new StringBuilder();
        SharedPreferences lock = c.getSharedPreferences("rc-lock", Context.MODE_PRIVATE);
        if (lock.contains("pc") && !hasKey("rc-lock-ks")) {
            lock.edit().clear().commit();
            Bio.forget(c, Bio.LOCK);
            what.append("lock,");
        }
        SharedPreferences sync = c.getSharedPreferences("rc-sync", Context.MODE_PRIVATE);
        if (sync.getString("pw", "").length() > 0 && !hasKey("rc-nextcloud")) {
            sync.edit().putString("pw", "").commit();
            what.append("ncpw,");
        }
        File dir = c.getFilesDir(), db = new File(dir, "db.enc"), bak = new File(dir, "db.bak.enc");
        File photos = new File(dir, "photos"), backups = new File(dir, "backups");
        if ((db.exists() || bak.exists() || nonEmpty(photos) || nonEmpty(backups)) && !hasKey("rc-data-ks")) {
            File to = new File(dir, "unreadable-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()));
            if (to.mkdirs()) {
                boolean ok = true;
                for (File f : new File[]{db, bak, photos, backups}) if (f.exists()) ok &= f.renameTo(new File(to, f.getName()));
                if (ok) what.append("data,");
            }
        }
        if (what.length() > 0) c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("what", what.toString()).putLong("at", System.currentTimeMillis()).commit();
    }
    private static boolean nonEmpty(File d) { String[] l = d.list(); return l != null && l.length > 0; }

    /** {what:"lock,ncpw,data,", at} once after it happened; "" when nothing. The page clears it with movedSeen(). */
    static String info(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String w = p.getString("what", "");
        if (w.isEmpty()) return "";
        return "{\"what\":\"" + w + "\",\"at\":" + p.getLong("at", 0) + "}";
    }
    static void seen(Context c) { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().commit(); }
}
