package com.vfitting.app;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Display;
import android.view.Surface;
import android.webkit.WebView;

/** Relative screen tilt, sampled only while the viewer requests it in the foreground. */
final class LiveTilt implements SensorEventListener {
    private static final int[] SOURCES = {
            Sensor.TYPE_GAME_ROTATION_VECTOR, Sensor.TYPE_ROTATION_VECTOR,
            Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR, Sensor.TYPE_GRAVITY, Sensor.TYPE_ACCELEROMETER
    };
    private static final long FRAME_NS = 33_333_334L;
    private static final double DEAD_ZONE = Math.toRadians(.8);
    private static final double LIMIT = Math.toRadians(15);

    private final SensorManager sensors;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final WebView web;
    private final float[] reference = new float[9], rotation = new float[9];
    private Sensor active;
    private boolean requested, resumed, delivering;
    private int displayRotation = -1;
    private double baseX, baseY, filteredX, filteredY;
    private int lastX, lastY;
    private long lastSample, lastDispatch;

    LiveTilt(Context context, WebView web) {
        sensors = context.getSystemService(SensorManager.class);
        this.web = web;
    }

    // WebView calls the JS bridge on a worker. Sensor callbacks and the Activity
    // lifecycle run on the main looper. Never wait for the UI from the bridge.
    synchronized boolean start() {
        if (sensors == null) return false;
        if (active != null) return true;
        for (int type : SOURCES) {
            try {
                Sensor source = sensors.getDefaultSensor(type);
                if (source == null) continue;
                if (resumed) {
                    if (!sensors.registerListener(this, source, SensorManager.SENSOR_DELAY_GAME, main)) continue;
                    active = source;
                }
                requested = true;
                return true;
            } catch (SecurityException ignored) {
                // Some Android variants restrict individual sensor types.
            }
        }
        requested = false;
        return false;
    }

    synchronized void stop() {
        requested = false;
        release();
    }

    synchronized void resume() {
        resumed = true;
        if (requested) start();
    }

    synchronized void pause() {
        resumed = false;
        release();
    }

    private void release() {
        if (active != null) sensors.unregisterListener(this);
        active = null;
        displayRotation = -1;
        delivering = false;
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override public synchronized void onSensorChanged(SensorEvent event) {
        if (active == null || event.sensor != active) return;
        Display display = web.getDisplay();
        int turn = display == null ? Surface.ROTATION_0 : display.getRotation();
        boolean calibrate = turn != displayRotation;
        double x, y, z;
        if (active.getType() == Sensor.TYPE_GRAVITY || active.getType() == Sensor.TYPE_ACCELEROMETER) {
            // Devices without an orientation sensor can still respond to gravity.
            x = -event.values[0];
            y = -event.values[1];
            z = event.values[2];
            double magnitude = Math.sqrt(x*x + y*y + z*z);
            if (!(magnitude > 7 && magnitude < 13)) return;
        } else {
            // Current screen normal in the initial device frame: R0^T * R * (0,0,1).
            // This avoids compass wraparound and works with the phone held upright.
            SensorManager.getRotationMatrixFromVector(rotation, event.values);
            if (calibrate) System.arraycopy(rotation, 0, reference, 0, 9);
            x = project(0);
            y = project(1);
            z = project(2);
        }
        // Sensor axes stay in the device's natural orientation even in landscape.
        double naturalX = x;
        switch (turn) {
            case Surface.ROTATION_90:  x = -y; y = naturalX; break;
            case Surface.ROTATION_180: x = -x; y = -y; break;
            case Surface.ROTATION_270: x = y; y = -naturalX; break;
        }
        double horizontal = Math.atan2(x, Math.hypot(y, z));
        double vertical = Math.atan2(-y, z); // screen Y grows down
        if (!Double.isFinite(horizontal) || !Double.isFinite(vertical)) return;
        if (calibrate) {
            displayRotation = turn;
            baseX = horizontal;
            baseY = vertical;
            filteredX = filteredY = 0;
            lastX = lastY = Integer.MIN_VALUE;
        } else {
            if (event.timestamp <= lastSample) return;
            double weight = 1 - Math.exp(-(event.timestamp - lastSample) / 80_000_000.0);
            filteredX += weight * (horizontal - baseX - filteredX);
            filteredY += weight * (Math.IEEEremainder(vertical - baseY, 2 * Math.PI) - filteredY);
        }
        lastSample = event.timestamp;
        int dx = scale(filteredX), dy = scale(filteredY);
        long now = SystemClock.elapsedRealtimeNanos();
        if (delivering || now - lastDispatch < FRAME_NS || (dx == lastX && dy == lastY)) return;
        lastDispatch = now;
        lastX = dx;
        lastY = dy;
        delivering = true;
        web.evaluateJavascript("window.vfLiveTilt?.(" + dx / 1000.0 + "," + dy / 1000.0 + ")", ignored -> {
            synchronized (this) {
                if (lastDispatch == now) delivering = false;
            }
        });
    }

    private double project(int column) {
        return reference[column] * rotation[2] + reference[column + 3] * rotation[5]
                + reference[column + 6] * rotation[8];
    }

    private static int scale(double angle) {
        double t = Math.min(1, Math.max(0, (Math.abs(angle) - DEAD_ZONE) / (LIMIT - DEAD_ZONE)));
        return (int) Math.round(Math.copySign(1000 * t*t * (3 - 2*t), angle));
    }
}
