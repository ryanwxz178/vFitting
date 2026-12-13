package com.vfitting.app;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.ContextWrapper;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.WebSettings;
import android.webkit.WebView;

import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.KeyStore;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Opt-in only. Install this runner in the temporary androidTest APK, never the app. */
public final class TryOnLive extends Instrumentation {
    private WebView web;
    private boolean connectionOnly;
    private NativeBridge bridge;
    private String state = "start";

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        connectionOnly = args != null && "connection".equals(args.getString("VFITTING_LIVE"));
        if (!connectionOnly && (args == null || !"yes".equals(args.getString("VFITTING_LIVE")))) {
            finish(Activity.RESULT_CANCELED, message("skipped: VFITTING_LIVE not enabled"));
            return;
        }
        start();
    }

    private static Bundle message(String text) {
        Bundle b = new Bundle();
        b.putString("stream", "\n" + text + "\n");
        return b;
    }

    private void init() {
        WebView.setDataDirectorySuffix("vf_live_test");
        Context target = getTargetContext();
        Handler main = new Handler(Looper.getMainLooper());
        web = new WebView(target) {
            // A detached View normally queues post() until its first window attach.
            @Override public boolean post(Runnable work) { return main.post(work); }
        };
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new AssetsClient(target.getAssets()));
        Context isolated = new ContextWrapper(target) {
            @Override public Context getApplicationContext() { return this; }
            @Override public boolean deleteSharedPreferences(String name) { return false; }
        };
        bridge = new NativeBridge(isolated, web);
        web.addJavascriptInterface(bridge, "VFNative");
        web.loadUrl(AssetsClient.HOME);
    }

    private String eval(String js) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] result = new String[1];
        runOnMainSync(() -> web.evaluateJavascript(js, raw -> {
            result[0] = raw;
            done.countDown();
        }));
        if (!done.await(15, TimeUnit.SECONDS)) throw new IllegalStateException();
        Object parsed = new JSONTokener(result[0]).nextValue();
        return parsed instanceof String ? (String) parsed : "";
    }

    private String save(int count) throws Exception {
        if (count <= 0 || count > 12 * 1024 * 1024 || count % 4 != 0) throw new IllegalArgumentException();
        ByteArrayOutputStream image = new ByteArrayOutputStream(count * 3 / 4);
        for (int i = 0; i < count; i += 65536) {
            int end = Math.min(count, i + 65536);
            String part = eval("window.vfLiveImage.slice(" + i + "," + end + ")");
            if (part.length() != end - i) throw new IllegalStateException();
            image.write(Base64.decode(part, Base64.NO_WRAP));
        }
        byte[] bytes = image.toByteArray();
        BitmapFactory.Options size = new BitmapFactory.Options();
        size.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, size);
        if (!"image/jpeg".equals(size.outMimeType) || Math.min(size.outWidth, size.outHeight) < 512)
            throw new IllegalStateException();
        try (FileOutputStream output = new FileOutputStream(new File(getTargetContext().getCacheDir(), "vf-live.jpg"))) {
            output.write(bytes);
        }
        return "PASS cache/vf-live.jpg " + size.outWidth + "x" + size.outHeight + " " + bytes.length + " bytes";
    }

    private String test() throws Exception {
        // The production bridge removes one obsolete Keystore entry at startup.
        // Do not instantiate it on a device where that entry still exists.
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias("vfitting.service")) return "failed: legacy key exists";
        String script;
        try (InputStream in = getContext().getAssets().open("live.js")) {
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) data.write(buf, 0, n);
            script = data.toString("UTF-8");
        }
        Throwable[] initError = new Throwable[1];
        runOnMainSync(() -> {
            try { init(); } catch (Throwable failure) { initError[0] = failure; }
        });
        if (initError[0] != null) return "failed: WebView " + initError[0].getClass().getSimpleName();
        long deadline = SystemClock.elapsedRealtime() + 60000;
        state = "mount";
        if (connectionOnly) {
            while (SystemClock.elapsedRealtime() < deadline) {
                if ("connected".equals(eval("document.querySelector('.connection.ready') ? 'connected' : 'waiting'")))
                    return "PASS paired TLS connection and WebView teardown";
                SystemClock.sleep(200);
            }
            return "failed: USB connection";
        }
        boolean installed = false;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (!installed) {
                if ("mounted".equals(eval("document.querySelector('.generate') ? 'mounted' : 'waiting'"))) {
                    if (!"ready".equals(eval(script))) return "failed: live.js";
                    installed = true;
                }
            } else {
                String next = eval("window.vfLiveTick()");
                if (next.startsWith("done:")) return save(Integer.parseInt(next.substring(5)));
                if (next.startsWith("failed:")) return next;
                if (!next.equals(state)) {
                    state = next;
                    if ("running".equals(state)) deadline = SystemClock.elapsedRealtime() + 900000;
                    sendStatus(1, message(state));
                }
            }
            SystemClock.sleep(state.startsWith("running") ? 800 : 200);
        }
        return "failed: timeout " + state;
    }

    @Override public void onStart() {
        String result;
        try { result = test(); }
        catch (Throwable e) { result = "failed: " + state + " " + e.getClass().getSimpleName(); }
        finally {
            runOnMainSync(() -> {
                if (bridge != null) bridge.close();
                if (web != null) { web.removeJavascriptInterface("VFNative"); web.destroy(); }
            });
        }
        SystemClock.sleep(600);
        finish(result.startsWith("PASS") ? Activity.RESULT_OK : Activity.RESULT_CANCELED, message(result));
    }
}
