package com.vfitting.app;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.ContextWrapper;
import android.database.Cursor;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.FileUtils;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.MediaStore.Images.Media;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.security.KeyStore;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Opt-in only. Install this runner in the temporary androidTest APK, never the app. */
public final class TryOnLive extends Instrumentation {
    private WebView web;
    private boolean connectionOnly;
    private boolean albumOnly;
    private boolean useDefaults;
    private boolean posesOnly;
    private volatile boolean unexpectedRequest;
    private NativeBridge bridge;
    private String state = "start";

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        String mode = args == null ? null : args.getString("VFITTING_LIVE");
        connectionOnly = "connection".equals(mode);
        albumOnly = "album".equals(mode);
        useDefaults = "defaults".equals(mode);
        posesOnly = "poses".equals(mode);
        if (!connectionOnly && !albumOnly && !useDefaults && !posesOnly && !"yes".equals(mode)) {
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

    // Run without WebView, camera, profiles, or a network connection. Only use
    // the item URI returned by this insert, never a collection or name lookup.
    private String testAlbum() throws Exception {
        state = "album fixture";
        Context target = getTargetContext();
        ContentResolver resolver = target.getContentResolver();
        String asset = "images/tryon.jpg";
        File capture = File.createTempFile("vf-album-", ".jpg", target.getCacheDir());
        try {
            long size;
            try (InputStream input = target.getAssets().open(asset);
                 FileOutputStream output = new FileOutputStream(capture)) {
                size = FileUtils.copy(input, output);
            }
            if (size == 0) throw new IllegalStateException();
            state = "album saveCapture";
            Uri item = null;
            try {
                try (FileInputStream photo = new FileInputStream(capture)) {
                    Uri inserted = Album.saveCapture(resolver, photo);
                    long id = ContentUris.parseId(inserted);
                    Uri collection = Media.getContentUri(MediaStore.getVolumeName(inserted));
                    if (id <= 0 || !ContentUris.withAppendedId(collection, id).equals(inserted))
                        throw new IllegalStateException();
                    item = inserted;
                }
                state = "album path and publication";
                String path = Environment.DIRECTORY_PICTURES + "/vFitting";
                String[] fields = { Media.RELATIVE_PATH, Media.IS_PENDING, Media.MIME_TYPE };
                try (Cursor row = resolver.query(item, fields, null, null, null)) {
                    if (row == null || row.getCount() != 1 || !row.moveToFirst())
                        throw new IllegalStateException();
                    String actual = row.getString(0);
                    if ((!path.equals(actual) && !(path + "/").equals(actual)) ||
                            row.getInt(1) != 0 || !"image/jpeg".equals(row.getString(2)))
                        throw new IllegalStateException();
                }
                state = "album original bytes";
                try (InputStream expected = new BufferedInputStream(target.getAssets().open(asset));
                     InputStream actual = new BufferedInputStream(resolver.openInputStream(item))) {
                    for (long i = 0; i < size; i++) {
                        int b = expected.read();
                        if (b < 0 || b != actual.read()) throw new IllegalStateException();
                    }
                    if (expected.read() != -1 || actual.read() != -1) throw new IllegalStateException();
                }
                return "PASS album " + path + " " + size + " bytes identical, test item removed";
            } finally {
                if (item != null) {
                    String step = state;
                    state = "album MediaStore cleanup";
                    if (resolver.delete(item, null, null) != 1) throw new IllegalStateException();
                    state = step;
                }
            }
        } finally {
            if (!capture.delete()) {
                state = "album fixture cleanup";
                throw new IllegalStateException();
            }
        }
    }

    // Pose ordering must work without the Mac or PAX. Resolve the startup probe
    // as offline and fail the test on any attempted model call.
    public final class OfflineBridge {
        @JavascriptInterface public void post(String id, String url, String headers, String body) {
            if (!"https://127.0.0.1:43991/v1/status".equals(url)) unexpectedRequest = true;
            web.post(() -> web.evaluateJavascript("window.vfReply(" + JSONObject.quote(id) + ",0,'')", null));
        }
        @JavascriptInterface public void cancel(String id) {}
    }

    private void init() {
        WebView.setDataDirectorySuffix(posesOnly ? "vf_pose_test" : "vf_live_test");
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
        if (posesOnly) web.addJavascriptInterface(new OfflineBridge(), "VFNative");
        else {
            bridge = new NativeBridge(isolated, web);
            web.addJavascriptInterface(bridge, "VFNative");
        }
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
        if (albumOnly) return testAlbum();
        // The production bridge removes one obsolete Keystore entry at startup.
        // Do not instantiate it on a device where that entry still exists.
        if (!posesOnly) {
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
            keys.load(null);
            if (keys.containsAlias("vfitting.service")) return "failed: legacy key exists";
        }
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
                    if (!"ready".equals(eval("window.vfUseDefaults = " + useDefaults
                            + "; window.vfPosesOnly = " + posesOnly + ";\n" + script))) return "failed: live.js";
                    installed = true;
                }
            } else {
                String next = eval("window.vfLiveTick()");
                if (posesOnly && unexpectedRequest) return "failed: unexpected model request in offline mode";
                if (posesOnly && "poses:done".equals(next)) return "PASS offline pose priority upper then full, strip and library";
                if (!posesOnly && next.startsWith("done:")) return save(Integer.parseInt(next.substring(5)));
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
