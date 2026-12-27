package at.stoicranger.fitness;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * SR Physical Fitness app lock (0.7.0, remark #7), the part without Android. Same design and code as SR Field Kit 0.10.0 and SR_Comms 0.3.0
 * (LockCore there), so both apps behave the same. Plain Java, so tools/test-lock.sh checks it on the JVM.
 *
 * A master key K (32 random bytes) is kept twice, each copy encrypted with AES-256-GCM:
 *  - with a key from the passcode: PBKDF2-HMAC-SHA256, 600,000 rounds, random salt;
 *  - with a key from the recovery key: HMAC-SHA256(recovery key, "SR Physical Fitness app lock recovery v1") (the recovery
 *    key is 24 random characters from a 32-letter alphabet, 120 bits, so no slow derivation is needed).
 * On the phone both copies are additionally encrypted with an Android Keystore key (Lock), so they can't be guessed
 * offline on another computer. In 0.10.0 the lock only guards the app (Manuel's choice open to change): K encrypts
 * nothing yet, but having it means data encryption can be added later without a new passcode.
 *
 * Attempts: counted before the check (killing the app in the middle does not help), reset by a correct unlock;
 * after 3 wrong passcodes in a row only the recovery key opens the app.
 * Emergency wipe: when switched on, "00" + the correct passcode wipes instead of opening. New passcodes may not
 * start with "00", so "00..." is never a passcode of its own. No lambdas (the cloud build cannot run them on Android).
 */
final class LockCore {
    static final int ITER = 600000, MAX_FAILS = 3, MIN_LEN = 6;
    static final String SEAL = "k1:";
    private static final byte[] RK_INFO = "SR Physical Fitness app lock recovery v1".getBytes(StandardCharsets.UTF_8);
    private static final SecureRandom RNG = new SecureRandom();

    private LockCore() { }

    /** Storage of the counter, the switch and the passcode copy of K (SharedPreferences on Android, a map in tests). */
    interface Prefs {
        int fails();
        void setFails(int n);
        boolean wipeArmed();
        String pcBlob();
    }

    static final int OK = 0, WRONG = 1, BLOCKED = 2, WIPE = 3;
    static final class Result {
        final int code; final int fails; final byte[] key;
        Result(int code, int fails, byte[] key) { this.code = code; this.fails = fails; this.key = key; }
    }

    static byte[] random(int n) { byte[] b = new byte[n]; RNG.nextBytes(b); return b; }
    static byte[] newKey() { return random(32); }

    /** null = fine, else the reason (shown as is). */
    static String checkNewPasscode(String pc) {
        if (pc == null || pc.length() < MIN_LEN) return "The passcode needs at least " + MIN_LEN + " characters.";
        if (pc.startsWith("00")) return "The passcode can't start with 00 (that is kept for the emergency wipe).";
        if (pc.length() > 64) return "The passcode is too long (at most 64 characters).";
        return null;
    }

    // ---------- K under the passcode ----------
    static String wrapPasscode(byte[] k, String pc) throws Exception {
        byte[] salt = random(16);
        byte[] kek = pbkdf2(pc, salt, ITER);
        try {
            return "{\"v\":1,\"s\":\"" + b64(salt) + "\",\"i\":" + ITER + ",\"w\":\"" + b64(gcm(true, kek, k)) + "\"}";
        } finally { Arrays.fill(kek, (byte) 0); }
    }
    /** K, or null when the passcode is wrong. */
    static byte[] unwrapPasscode(String blob, String pc) {
        try {
            String s = field(blob, "s"), w = field(blob, "w"); int it = Integer.parseInt(field(blob, "i"));
            if (s == null || w == null || it < 100000) return null;
            byte[] kek = pbkdf2(pc, unb64(s), it);
            try { return gcm(false, kek, unb64(w)); } finally { Arrays.fill(kek, (byte) 0); }
        } catch (Exception e) { return null; }
    }

    // ---------- K under the recovery key ----------
    static String wrapRecovery(byte[] k, byte[] rk) throws Exception {
        byte[] kek = hmac(rk, RK_INFO);
        try { return "{\"v\":1,\"w\":\"" + b64(gcm(true, kek, k)) + "\"}"; } finally { Arrays.fill(kek, (byte) 0); }
    }
    static byte[] unwrapRecovery(String blob, byte[] rk) {
        try {
            String w = field(blob, "w"); if (w == null || rk == null || rk.length < 16) return null;
            byte[] kek = hmac(rk, RK_INFO);
            try { return gcm(false, kek, unb64(w)); } finally { Arrays.fill(kek, (byte) 0); }
        } catch (Exception e) { return null; }
    }

    // ---------- one unlock attempt ----------
    static Result attempt(Prefs p, String input) {
        int f = p.fails();
        if (f >= MAX_FAILS) return new Result(BLOCKED, f, null);
        p.setFails(++f);                                   // counted first
        if (input == null) input = "";
        if (p.wipeArmed() && input.length() > 2 && input.startsWith("00")) {
            byte[] k = unwrapPasscode(p.pcBlob(), input.substring(2));
            if (k != null) return new Result(WIPE, f, k);
        }
        byte[] k = unwrapPasscode(p.pcBlob(), input);
        if (k != null) { p.setFails(0); return new Result(OK, 0, k); }
        return new Result(f >= MAX_FAILS ? BLOCKED : WRONG, f, null);
    }

    /** The recovery key as typed: letters and digits only, upper case (dashes and spaces ignored). */
    static byte[] recoveryBytes(String typed) {
        String t = typed == null ? "" : typed.toUpperCase(java.util.Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        return t.length() == 24 ? t.getBytes(StandardCharsets.UTF_8) : null;
    }

    // ---------- second layer for the secret part of the state ----------
    static String seal(byte[] k, String plain) throws Exception { return SEAL + b64(gcm(true, k, plain.getBytes(StandardCharsets.UTF_8))); }
    static String open(byte[] k, String sealed) {
        if (sealed == null || !sealed.startsWith(SEAL)) return null;
        try { return new String(gcm(false, k, unb64(sealed.substring(SEAL.length()))), StandardCharsets.UTF_8); } catch (Exception e) { return null; }
    }

    // ---------- primitives ----------
    static byte[] pbkdf2(String pc, byte[] salt, int iter) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(pc.toCharArray(), salt, iter, 256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); } finally { spec.clearPassword(); }
    }
    static byte[] hmac(byte[] key, byte[] data) throws Exception {
        Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(data);
    }
    /** AES-256-GCM; output/input = 12-byte IV followed by ciphertext with tag. */
    static byte[] gcm(boolean enc, byte[] key, byte[] in) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        if (enc) {
            byte[] iv = random(12);
            c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
            byte[] ct = c.doFinal(in), out = new byte[12 + ct.length];
            System.arraycopy(iv, 0, out, 0, 12); System.arraycopy(ct, 0, out, 12, ct.length);
            return out;
        }
        if (in.length < 28) throw new Exception("short");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, in, 0, 12));
        return c.doFinal(in, 12, in.length - 12);
    }
    static String b64(byte[] b) { return Base64.getEncoder().encodeToString(b); }
    static byte[] unb64(String s) { return Base64.getDecoder().decode(s); }
    /** Tiny reader for our own flat JSON ({"s":"..","i":600000,"w":".."}): no org.json, so it runs on the JVM too. */
    static String field(String json, String name) {
        if (json == null) return null;
        String k = "\"" + name + "\":";
        int i = json.indexOf(k); if (i < 0) return null;
        i += k.length();
        if (i < json.length() && json.charAt(i) == '"') { int e = json.indexOf('"', i + 1); return e < 0 ? null : json.substring(i + 1, e); }
        int e = i; while (e < json.length() && (Character.isDigit(json.charAt(e)) || json.charAt(e) == '-')) e++;
        return e > i ? json.substring(i, e) : null;
    }
}
