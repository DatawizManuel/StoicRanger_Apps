package at.stoicranger.dailythoughts;

import java.util.Arrays;

/** JVM test of the passcode lock logic (LockCore). Run by tools/test-lock.sh. */
public final class LockCoreTest {
    static int fails = 0;
    static void ok(boolean c, String m) { System.out.println((c ? "ok   " : "FAIL ") + m); if (!c) fails++; }
    static final class P implements LockCore.Prefs {
        int f; boolean wipe; String blob;
        public int fails() { return f; } public void setFails(int n) { f = n; } public boolean wipeArmed() { return wipe; } public String pcBlob() { return blob; }
    }
    public static void main(String[] a) throws Exception {
        byte[] k = LockCore.newKey(), rk = LockCore.random(32);
        ok(LockCore.checkNewPasscode("12345") != null, "passcode shorter than 6 refused");
        ok(LockCore.checkNewPasscode("001234") != null, "passcode starting with 00 refused");
        ok(LockCore.checkNewPasscode("246810") == null, "passcode 246810 accepted");
        long t = System.currentTimeMillis();
        String blob = LockCore.wrapPasscode(k, "246810");
        ok(LockCore.field(blob, "i").equals("600000"), "PBKDF2 with 600,000 rounds (" + (System.currentTimeMillis() - t) + " ms on this machine)");
        ok(Arrays.equals(LockCore.unwrapPasscode(blob, "246810"), k), "right passcode gives the master key back");
        ok(LockCore.unwrapPasscode(blob, "246811") == null, "wrong passcode gives nothing");
        ok(!blob.equals(LockCore.wrapPasscode(k, "246810")), "new salt and IV each time");
        String rb = LockCore.wrapRecovery(k, rk);
        ok(Arrays.equals(LockCore.unwrapRecovery(rb, rk), k), "recovery key gives the master key back");
        byte[] rk2 = rk.clone(); rk2[0] ^= 1;
        ok(LockCore.unwrapRecovery(rb, rk2) == null, "other recovery key gives nothing");
        String s = LockCore.seal(k, "{\"token\":\"abc\"}");
        ok(s.startsWith("k1:") && !s.contains("abc"), "sealed state does not show the plain text");
        ok("{\"token\":\"abc\"}".equals(LockCore.open(k, s)), "sealed state opens with the master key");
        ok(LockCore.open(LockCore.newKey(), s) == null, "sealed state does not open with another key");

        P p = new P(); p.blob = blob;
        LockCore.Result r = LockCore.attempt(p, "111111");
        ok(r.code == LockCore.WRONG && p.f == 1, "1st wrong attempt counted");
        r = LockCore.attempt(p, "246810");
        ok(r.code == LockCore.OK && p.f == 0 && Arrays.equals(r.key, k), "right passcode opens and resets the counter");
        LockCore.attempt(p, "1"); LockCore.attempt(p, "2"); r = LockCore.attempt(p, "3");
        ok(r.code == LockCore.BLOCKED && p.f == 3, "3 wrong attempts in a row block the passcode");
        r = LockCore.attempt(p, "246810");
        ok(r.code == LockCore.BLOCKED && r.key == null, "after the block even the right passcode does not open (recovery key needed)");

        P q = new P(); q.blob = blob;
        r = LockCore.attempt(q, "00246810");
        ok(r.code == LockCore.WRONG && q.f == 1, "\"00\" + passcode with the wipe switched off = a wrong attempt");
        q.wipe = true;
        r = LockCore.attempt(q, "00111111");
        ok(r.code == LockCore.WRONG, "\"00\" + wrong passcode does not wipe");
        r = LockCore.attempt(q, "00246810");
        ok(r.code == LockCore.WIPE, "\"00\" + right passcode wipes (switch on)");
        q.f = 0; r = LockCore.attempt(q, "246810");
        ok(r.code == LockCore.OK, "the passcode itself still opens with the switch on");
        q.f = 2; r = LockCore.attempt(q, "00246810");
        ok(r.code == LockCore.WIPE, "\"00\" + passcode also works as the last attempt before the block");
        byte[] rb1 = LockCore.recoveryBytes("abcd-efgh jklm-npqr-stuv-wxyz"), rb2 = LockCore.recoveryBytes("ABCDEFGHJKLMNPQRSTUVWXYZ");
        ok(rb1 != null && Arrays.equals(rb1, rb2), "recovery key read the same with dashes, spaces and lower case");
        ok(LockCore.recoveryBytes("ABCD-EFGH") == null, "too short recovery key refused");
        String rb3 = LockCore.wrapRecovery(k, rb2);
        ok(Arrays.equals(LockCore.unwrapRecovery(rb3, rb1), k), "24-character recovery key gives the master key back");
        System.out.println(fails == 0 ? "\nALL PASSED" : "\n" + fails + " FAILED");
        System.exit(fails == 0 ? 0 : 1);
    }
}
