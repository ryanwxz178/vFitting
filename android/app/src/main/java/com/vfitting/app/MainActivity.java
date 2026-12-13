package com.vfitting.app;

import android.app.Activity;
import android.content.ClipData;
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
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final int PICK = 1, CAPTURE = 2;
    private WebView web;
    private NativeBridge bridge;
    private ValueCallback<Uri[]> pendingPhoto;
    private File cameraDir;
    private File captureFile;
    private Uri output;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        cameraDir = new File(getCacheDir(), "camera");
        clearCaptures();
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
                if (pendingPhoto != null) pendingPhoto.onReceiveValue(null);
                pendingPhoto = callback;
                if (params.isCaptureEnabled()) {
                    view.evaluateJavascript("window.vfCamera !== 'environment'", front -> {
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
            photoError("无法打开相机，请从相册选择照片");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (pendingPhoto == null || (code != PICK && code != CAPTURE)) return;
        Uri photo = null;
        if (code == CAPTURE && output != null) {
            revokeUriPermission(output, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if (result == RESULT_OK && captureFile.length() > 0) photo = output;
            else clearCaptures();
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

    @Override protected void onDestroy() {
        replyPhoto(null);
        clearCaptures();
        bridge.close();
        web.removeJavascriptInterface("VFNative");
        web.destroy();
        super.onDestroy();
    }
}
