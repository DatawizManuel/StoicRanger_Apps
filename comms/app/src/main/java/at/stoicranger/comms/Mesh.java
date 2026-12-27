package at.stoicranger.comms;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * SR_Comms 0.4.0 (REMARKS #37): Bluetooth link to a Meshtastic radio.
 *
 * Java only carries bytes. It speaks Meshtastic's documented phone protocol over Bluetooth LE
 * (service 6ba1b218…, ToRadio / FromRadio / FromNum, https://meshtastic.org/docs/development/device/client-api/):
 * the page writes ToRadio frames (protobuf, base64) and gets every FromRadio frame back through
 * SRMeshIn(b64). The page does the protobuf, the SR encryption and everything else, so the radio never sees
 * plain text and this class never sees keys.
 *
 * GATT allows one operation at a time, so all operations go through one queue on the main thread.
 * Pairing with the radio's PIN is Android's own dialog: it appears when the radio first asks for an encrypted link.
 */
final class Mesh {
    static final UUID SERVICE = UUID.fromString("6ba1b218-15a8-461f-9fa8-5dcae273eafd");
    static final UUID TO_RADIO = UUID.fromString("f75c76d2-129e-4dad-a1dd-7866124401e7");
    static final UUID FROM_RADIO = UUID.fromString("2c55e69e-4993-11ed-b878-0242ac120002");
    static final UUID FROM_NUM = UUID.fromString("ed9da18c-a800-4f66-a670-aa7547e34453");
    static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");

    private static final Handler ui = new Handler(Looper.getMainLooper());
    private static final LinkedList<Runnable> ops = new LinkedList<Runnable>();
    private static boolean opBusy;
    private static Context app;
    private static BluetoothGatt gatt;
    private static BluetoothGattCharacteristic toRadio, fromRadio, fromNum;
    private static String state = "off", addr = "", name = "", lastError = "";
    private static boolean reading, wantRead, closing;
    private static int retries;

    private Mesh() { }

    /** {state, addr, name, error}: state = off | connecting | pairing | ready | lost | nobt */
    static synchronized String info() {
        try { return new JSONObject().put("state", state).put("addr", addr).put("name", name).put("error", lastError).toString(); }
        catch (Exception e) { return "{}"; }
    }

    private static void setState(String s, String err) {
        state = s; lastError = err == null ? "" : err;
        MainActivity.js("window.SRMeshState && SRMeshState(" + JSONObject.quote(info()) + ")");
    }

    private static BluetoothAdapter adapter(Context c) {
        BluetoothManager m = (BluetoothManager) c.getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    // ---------- scanning ----------
    /** Scans 6 s for radios that offer the Meshtastic service. → done.result(JSON array [{addr, name, rssi}]) */
    interface Result { void result(String json); }

    static void scan(Context c, final Result done) {
        final BluetoothAdapter a = adapter(c);
        if (a == null || !a.isEnabled()) { done.result("{\"ok\":false,\"msg\":\"bluetooth\"}"); return; }
        final BluetoothLeScanner sc = a.getBluetoothLeScanner();
        if (sc == null) { done.result("{\"ok\":false,\"msg\":\"bluetooth\"}"); return; }
        final Map<String, JSONObject> found = new LinkedHashMap<String, JSONObject>();
        final ScanCallback cb = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult r) {
                try {
                    BluetoothDevice d = r.getDevice();
                    String n = d.getName();
                    found.put(d.getAddress(), new JSONObject().put("addr", d.getAddress()).put("name", n == null ? "" : n).put("rssi", r.getRssi()));
                } catch (Exception e) { /* ignore one bad result */ }
            }
            @Override public void onScanFailed(int code) { lastError = "scan " + code; }
        };
        List<ScanFilter> f = new ArrayList<ScanFilter>();
        f.add(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SERVICE)).build());
        try { sc.startScan(f, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), cb); }
        catch (SecurityException e) { done.result("{\"ok\":false,\"msg\":\"permission\"}"); return; }
        ui.postDelayed(new Runnable() { @Override public void run() {
            try { sc.stopScan(cb); } catch (Exception e) { /* already stopped */ }
            JSONArray arr = new JSONArray();
            for (JSONObject o : found.values()) arr.put(o);
            try { done.result(new JSONObject().put("ok", true).put("list", arr).toString()); } catch (Exception e) { done.result("{\"ok\":false}"); }
        }}, 6000);
    }

    // ---------- connection ----------
    static void connect(final Context c, final String address) {
        ui.post(new Runnable() { @Override public void run() {
            app = c.getApplicationContext();
            closeNow();
            BluetoothAdapter a = adapter(app);
            if (a == null || !a.isEnabled()) { setState("nobt", "Bluetooth ist aus."); return; }
            try {
                BluetoothDevice d = a.getRemoteDevice(address);
                addr = address; String n = d.getName(); name = n == null ? "" : n;
                closing = false; retries = 0;
                setState("connecting", null);
                gatt = d.connectGatt(app, false, callback, BluetoothDevice.TRANSPORT_LE);
            } catch (SecurityException e) { setState("off", "Keine Bluetooth-Erlaubnis."); }
            catch (Exception e) { setState("off", String.valueOf(e.getMessage())); }
        }});
    }

    static void disconnect() {
        ui.post(new Runnable() { @Override public void run() { closing = true; closeNow(); addr = ""; name = ""; setState("off", null); } });
    }

    private static void closeNow() {
        synchronized (ops) { ops.clear(); opBusy = false; }
        reading = false; wantRead = false;
        toRadio = fromRadio = fromNum = null;
        if (gatt != null) { try { gatt.disconnect(); gatt.close(); } catch (Exception e) { /* gone */ } gatt = null; }
    }

    /** One ToRadio frame (protobuf bytes, base64) from the page. */
    static void send(final String b64) {
        final byte[] b;
        try { b = Base64.decode(b64, Base64.NO_WRAP); } catch (Exception e) { return; }
        queue(new Runnable() { @Override public void run() {
            if (gatt == null || toRadio == null) { done(); return; }
            toRadio.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
            toRadio.setValue(b);
            try { if (!gatt.writeCharacteristic(toRadio)) done(); } catch (SecurityException e) { done(); }
        }});
    }

    private static void queue(final Runnable r) {
        ui.post(new Runnable() { @Override public void run() {
            synchronized (ops) { ops.add(r); }
            next();
        }});
    }
    private static void next() {
        Runnable r;
        synchronized (ops) { if (opBusy || ops.isEmpty()) return; opBusy = true; r = ops.removeFirst(); }
        r.run();
    }
    private static void done() {
        ui.post(new Runnable() { @Override public void run() { synchronized (ops) { opBusy = false; } next(); } });
    }

    /** Reads FromRadio until the radio answers with an empty value. */
    private static void readMore() {
        if (reading) { wantRead = true; return; }
        reading = true; wantRead = false;
        queue(new Runnable() { @Override public void run() {
            if (gatt == null || fromRadio == null) { reading = false; done(); return; }
            try { if (!gatt.readCharacteristic(fromRadio)) { reading = false; done(); } } catch (SecurityException e) { reading = false; done(); }
        }});
    }

    private static final BluetoothGattCallback callback = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(final BluetoothGatt g, final int status, final int newState) {
            ui.post(new Runnable() { @Override public void run() {
                if (g != gatt) return;
                if (newState == BluetoothGatt.STATE_CONNECTED) {
                    try { if (!g.requestMtu(512)) g.discoverServices(); } catch (SecurityException e) { setState("off", "Keine Bluetooth-Erlaubnis."); }
                } else if (newState == BluetoothGatt.STATE_DISCONNECTED) {
                    closeNow();
                    if (closing) return;
                    setState("lost", "Verbindung zum Funkgerät verloren.");
                    if (retries++ < 20 && addr.length() > 0) {
                        final String a = addr;
                        ui.postDelayed(new Runnable() { @Override public void run() { if (!closing && gatt == null && a.equals(addr) && app != null) connect(app, a); } }, Math.min(60000, 3000L * retries));
                    }
                }
            }});
        }
        @Override public void onMtuChanged(final BluetoothGatt g, int mtu, int status) {
            ui.post(new Runnable() { @Override public void run() { try { g.discoverServices(); } catch (SecurityException e) { setState("off", "Keine Bluetooth-Erlaubnis."); } } });
        }
        @Override public void onServicesDiscovered(final BluetoothGatt g, int status) {
            ui.post(new Runnable() { @Override public void run() {
                BluetoothGattService s = g.getService(SERVICE);
                if (s == null) { setState("off", "Das Gerät ist kein Meshtastic-Funkgerät."); closeNow(); return; }
                toRadio = s.getCharacteristic(TO_RADIO); fromRadio = s.getCharacteristic(FROM_RADIO); fromNum = s.getCharacteristic(FROM_NUM);
                if (toRadio == null || fromRadio == null || fromNum == null) { setState("off", "Funkgerät-Firmware nicht unterstützt."); closeNow(); return; }
                queue(new Runnable() { @Override public void run() {
                    try {
                        g.setCharacteristicNotification(fromNum, true);
                        BluetoothGattDescriptor d = fromNum.getDescriptor(CCCD);
                        if (d == null) { done(); return; }
                        d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                        if (!g.writeDescriptor(d)) done();
                    } catch (SecurityException e) { done(); }
                }});
                retries = 0;
                setState("ready", null);
            }});
        }
        @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            if (status == 5 || status == 15) setState("pairing", "Bitte am Handy mit der PIN des Funkgeräts koppeln.");
            done();
        }
        @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
            if (status == 5 || status == 15) setState("pairing", "Bitte am Handy mit der PIN des Funkgeräts koppeln.");
            done();
            ui.post(new Runnable() { @Override public void run() { readMore(); } });
        }
        @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic ch, final int status) {
            final byte[] v = ch.getValue();
            ui.post(new Runnable() { @Override public void run() {
                reading = false;
                done();
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    if (status == 5 || status == 15) setState("pairing", "Bitte am Handy mit der PIN des Funkgeräts koppeln.");
                    return;
                }
                if (v != null && v.length > 0) {
                    if ("pairing".equals(state)) setState("ready", null);
                    MainActivity.js("window.SRMeshIn && SRMeshIn(" + JSONObject.quote(Base64.encodeToString(v, Base64.NO_WRAP)) + ")");
                    readMore();
                } else if (wantRead) readMore();
            }});
        }
        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch) {
            ui.post(new Runnable() { @Override public void run() { readMore(); } });
        }
    };
}
