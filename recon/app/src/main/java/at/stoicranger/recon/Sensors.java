package at.stoicranger.recon;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

/**
 * Phone sensors for SR Recon: the compass (rotation vector, only while a bearing is being taken), plus the barometer
 * reader and the flashlight helpers taken over from SR Field Kit. Nothing is logged or stored here.
 */
final class Sensors {
    private Sensors() { }

    interface Done { void done(JSONObject result); }
    interface Heading { void heading(double azimuth, double pitch, int accuracy, boolean upright); }

    private static SensorEventListener compassL;
    /** Compass: magnetic azimuth (0..360) of where the phone points, about 8 times a second, until compassStop.
     *  Phone flat: the direction of its top edge. Phone held upright (camera towards the object): the direction the
     *  back camera looks, so you can sight over the phone or through the camera. Rotation vector sensor (gyro +
     *  magnetometer + accelerometer); a phone without it falls back to the geomagnetic rotation vector. */
    static boolean compassStart(Context c, final Heading h) {
        compassStop(c);
        final SensorManager sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
        if (sm == null) return false;
        Sensor s = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (s == null) s = sm.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
        if (s == null) return false;
        final float[] rm = new float[9], rr = new float[9], o = new float[3];
        final long[] last = { 0 };
        final int[] acc = { 3 };
        compassL = new SensorEventListener() {
            @Override public void onSensorChanged(SensorEvent e) {
                long now = System.currentTimeMillis();
                if (now - last[0] < 120) return;
                last[0] = now;
                SensorManager.getRotationMatrixFromVector(rm, e.values);
                // rm[8] = z component of gravity direction in device coords: near 1 = flat, near 0 = upright
                boolean upright = Math.abs(rm[8]) < 0.7f;
                if (upright) SensorManager.remapCoordinateSystem(rm, SensorManager.AXIS_X, SensorManager.AXIS_Z, rr);
                else System.arraycopy(rm, 0, rr, 0, 9);
                SensorManager.getOrientation(rr, o);
                double az = (Math.toDegrees(o[0]) + 360.0) % 360.0, pitch = Math.toDegrees(o[1]);
                h.heading(az, pitch, acc[0], upright);
            }
            @Override public void onAccuracyChanged(Sensor x, int a) { acc[0] = a; }
        };
        return sm.registerListener(compassL, s, SensorManager.SENSOR_DELAY_UI);
    }
    static void compassStop(Context c) {
        SensorManager sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
        if (sm != null && compassL != null) sm.unregisterListener(compassL);
        compassL = null;
    }

    /** Reads one value from the barometer and the temperature sensor (where the phone has them), at most 3 s. */
    static void read(Context c, final Done done) {
        final SensorManager sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
        final JSONObject out = new JSONObject();
        final Sensor p = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_PRESSURE);
        final Sensor t = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_AMBIENT_TEMPERATURE);
        try { out.put("hasPressure", p != null).put("hasTemp", t != null); } catch (Exception ignored) { }
        if (p == null && t == null) { done.done(out); return; }
        final Handler h = new Handler(Looper.getMainLooper());
        final boolean[] finished = { false };
        final SensorEventListener l = new SensorEventListener() {
            @Override public void onSensorChanged(SensorEvent e) {
                try {
                    if (e.sensor.getType() == Sensor.TYPE_PRESSURE && !out.has("pressure")) out.put("pressure", (double) e.values[0]);
                    if (e.sensor.getType() == Sensor.TYPE_AMBIENT_TEMPERATURE && !out.has("temp")) out.put("temp", (double) e.values[0]);
                } catch (Exception ignored) { }
                if ((p == null || out.has("pressure")) && (t == null || out.has("temp"))) finish();
            }
            @Override public void onAccuracyChanged(Sensor s, int a) { }
            void finish() {
                if (finished[0]) return;
                finished[0] = true;
                sm.unregisterListener(this);
                done.done(out);
            }
        };
        h.post(new Runnable() { @Override public void run() {
            if (p != null) sm.registerListener(l, p, SensorManager.SENSOR_DELAY_NORMAL);
            if (t != null) sm.registerListener(l, t, SensorManager.SENSOR_DELAY_NORMAL);
        }});
        h.postDelayed(new Runnable() { @Override public void run() {
            if (finished[0]) return;
            finished[0] = true;
            sm.unregisterListener(l);
            done.done(out);
        }}, 3000);
    }

    private static volatile String torchCache; private static volatile boolean torchLooked;
    /** The camera with a flash, looked up once (asking the camera service on every blink was slow, remark #11). */
    static String torchId(Context c) {
        if (torchLooked) return torchCache;
        torchCache = findTorch(c); torchLooked = true;
        return torchCache;
    }
    private static String findTorch(Context c) {
        try {
            CameraManager cm = (CameraManager) c.getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) {
                Boolean f = cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (f != null && f) return id;
            }
        } catch (Exception ignored) { }
        return null;
    }

    static boolean hasTorch(Context c) { return torchId(c) != null; }

    /** Flashlight on/off (no camera permission needed for this). */
    static boolean torch(Context c, boolean on) {
        String id = torchId(c);
        if (id == null) return false;
        try { ((CameraManager) c.getSystemService(Context.CAMERA_SERVICE)).setTorchMode(id, on); return true; }
        catch (Exception e) {
            if (!on) {   // switching off must never fail silently: try once more after a short wait
                try { Thread.sleep(50); ((CameraManager) c.getSystemService(Context.CAMERA_SERVICE)).setTorchMode(id, false); return true; } catch (Exception ignored) { }
            }
            return false;
        }
    }
}
