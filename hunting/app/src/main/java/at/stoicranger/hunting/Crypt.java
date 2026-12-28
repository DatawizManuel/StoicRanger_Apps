package at.stoicranger.hunting;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * SR_Hunting 0.1.0: the data file (db.enc) and the photos (files/photos/*.enc) are encrypted at rest with AES-256-GCM.
 * The key lives in the Android Keystore ("hu-data-ks"), never leaves the phone's secure hardware and cannot be
 * exported, so a copy of the files (backup, cable, a rooted phone's file dump) is unreadable anywhere else.
 * Someone holding the unlocked phone with the app open can read the app: that is what the app lock is for.
 * File format: "RC1" + 12-byte IV + ciphertext with 16-byte tag. No lambdas (the cloud build cannot run them).
 */
final class Crypt {
    private static final String KS = "hu-data-ks";
    private static final byte[] MAGIC = "RC1".getBytes(StandardCharsets.US_ASCII);
    private Crypt() { }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(KS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }

    static byte[] encrypt(byte[] plain) throws Exception {
        Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
        ci.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = ci.getIV(), ct = ci.doFinal(plain);
        byte[] out = new byte[MAGIC.length + iv.length + ct.length];
        System.arraycopy(MAGIC, 0, out, 0, MAGIC.length);
        System.arraycopy(iv, 0, out, MAGIC.length, iv.length);
        System.arraycopy(ct, 0, out, MAGIC.length + iv.length, ct.length);
        return out;
    }

    static boolean isEncrypted(byte[] b) { return b != null && b.length > 31 && b[0] == MAGIC[0] && b[1] == MAGIC[1] && b[2] == MAGIC[2]; }

    static byte[] decrypt(byte[] enc) throws Exception {
        if (!isEncrypted(enc)) throw new Exception("not an SR_Hunting file");
        Cipher ci = Cipher.getInstance("AES/GCM/NoPadding");
        ci.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Arrays.copyOfRange(enc, 3, 15)));
        return ci.doFinal(enc, 15, enc.length - 15);
    }

    /** Emergency wipe: without the key, any copy of the files left anywhere stays unreadable. */
    static void forgetKey() {
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(KS); } catch (Exception ignored) { }
    }
}
