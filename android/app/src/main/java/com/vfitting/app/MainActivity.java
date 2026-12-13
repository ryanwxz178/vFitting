package com.vfitting.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int PICK = 1, CAPTURE = 2;
    private static final String CAPTURE_NAME = "captureName";
    private final ExecutorService albumWrites = Executors.newSingleThreadExecutor();
    private WebView web;
    private NativeBridge bridge;
    private ValueCallback<Uri[]> pendingPhoto;
    private File cameraDir;
    private File captureFile;
    private Uri output;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        cameraDir = new File(getCacheDir(), "camera");
        // The system can reclaim this Activity while the camera is in front.
        String name = state == null ? null : state.getString(CAPTURE_NAME);
        if (name != null) {
            captureFile = new File(cameraDir, name);
            output = FileProvider.getUriForFile(this, getPackageName() + ".camera", captureFile);
        } else {
            clearCaptures();
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        web = new WebView(this);
        root.addView(web);
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new AssetsClient(getAssets()));
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                // Keep the outstanding system result associated with its original input.
                if (pendingPhoto != null) {
                    callback.onReceiveValue(null);
                    return true;
                }
                pendingPhoto = callback;
                if (params.isCaptureEnabled()) {
                    // Read the currently open picker even if the page-finished listener hasn't run yet.
                    view.evaluateJavascript("(document.querySelector('dialog[open] input[type=file][capture]')"
                            + "?.getAttribute('capture') || window.vfCamera) !== 'environment'", front -> {
                        if (pendingPhoto == callback) takePhoto("true".equals(front));
                    });
                } else {
                    pickPhoto();
                }
                return true;
            }
        });
        bridge = new NativeBridge(this, web);
        web.addJavascriptInterface(bridge, "VFNative");
        web.loadUrl(AssetsClient.HOME);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    private void pickPhoto() {
        Intent intent = Build.VERSION.SDK_INT >= 33
                ? new Intent(MediaStore.ACTION_PICK_IMAGES)
                : new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(intent.setType("image/*"), PICK);
        } catch (RuntimeException e) {
            try {
                startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
                        .addCategory(Intent.CATEGORY_OPENABLE), PICK);
            } catch (RuntimeException ignored) {
                photoError("当前设备无法打开相册");
            }
        }
    }

    private void takePhoto(boolean front) {
        try {
            clearCaptures();
            if (!cameraDir.isDirectory() && !cameraDir.mkdirs()) throw new IOException();
            captureFile = File.createTempFile("vf-", ".jpg", cameraDir);
            output = FileProvider.getUriForFile(this, getPackageName() + ".camera", captureFile);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, output)
                    .putExtra("android.intent.extras.CAMERA_FACING", front ? 1 : 0)
                    .putExtra("android.intent.extra.USE_FRONT_CAMERA", front)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("vFitting", output));
            startActivityForResult(intent, CAPTURE);
        } catch (IOException | RuntimeException e) {
            if (captureFile != null) captureFile.delete();
            photoError("无法打开相机，请从相册选择照片");
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (captureFile != null) state.putString(CAPTURE_NAME, captureFile.getName());
    }

    private void saveCapture(File file) {
        Context app = getApplicationContext();
        boolean restored = pendingPhoto == null;
        try {
            // Keep the file readable even if the next shot clears the cache before the copy finishes.
            FileInputStream photo = new FileInputStream(file);
            albumWrites.execute(() -> {
                try (photo) {
                    Album.saveCapture(app.getContentResolver(), photo);
                    // An Activity recreated while the system camera was open has no WebView callback.
                    if (restored) app.getMainExecutor().execute(() -> Toast.makeText(app,
                            "原图已保存，请从相册选择这张照片继续试穿", Toast.LENGTH_LONG).show());
                } catch (IOException | RuntimeException e) {
                    app.getMainExecutor().execute(() -> albumError(app));
                }
            });
        } catch (IOException | SecurityException e) {
            albumError(app);
        }
    }

    private static void albumError(Context app) {
        Toast.makeText(app, "原图未能保存到相册，请检查手机剩余空间", Toast.LENGTH_LONG).show();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != CAPTURE && (code != PICK || pendingPhoto == null)) return;
        Uri photo = null;
        if (code == CAPTURE) {
            if (output == null || captureFile == null) return;
            revokeUriPermission(output, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if (result == RESULT_OK && captureFile.length() > 0) {
                saveCapture(captureFile);
                photo = output;
            } else {
                clearCaptures();
            }
        } else if (result == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            if ("content".equals(uri.getScheme()) && !(getPackageName() + ".camera").equals(uri.getAuthority())) {
                try {
                    String type = getContentResolver().getType(uri);
                    if (type != null && type.startsWith("image/")) photo = uri;
                } catch (SecurityException ignored) { /* The picker did not grant access. */ }
            }
        }
        if (result == RESULT_OK && photo == null) photoError("无法读取图片，请重新选择");
        else replyPhoto(photo);
    }

    private void photoError(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
        replyPhoto(null);
    }

    private void replyPhoto(Uri photo) {
        ValueCallback<Uri[]> callback = pendingPhoto;
        pendingPhoto = null;
        output = null;
        captureFile = null;
        if (callback != null) callback.onReceiveValue(photo == null ? null : new Uri[]{photo});
    }

    private void clearCaptures() {
        File[] photos = cameraDir.listFiles();
        if (photos != null) for (File file : photos) file.delete();
    }

    @Override public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        web.evaluateJavascript("typeof window.vfBack === 'function' && window.vfBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onResume() {
        super.onResume();
        bridge.resume();
    }

    @Override protected void onPause() {
        bridge.pause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (captureFile == null || isFinishing()) clearCaptures();
        replyPhoto(null);
        albumWrites.shutdown();
        bridge.close();
        web.removeJavascriptInterface("VFNative");
        web.destroy();
        super.onDestroy();
    }
}
