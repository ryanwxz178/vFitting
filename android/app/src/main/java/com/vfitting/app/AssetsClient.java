package com.vfitting.app;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Only the bundled page may own a frame with access to VFNative. */
final class AssetsClient extends WebViewClient {
    static final String HOST = "appassets.androidplatform.net";
    static final String HOME = "https://" + HOST + "/";
    private static final String POLICY =
            "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; "
            + "manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
    private final AssetManager assets;

    AssetsClient(AssetManager assets) {
        this.assets = assets;
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        // This is a single-page app. No link, redirect or intent URI replaces it.
        return true;
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getAuthority())) {
            return request.isForMainFrame() ? missing() : null;
        }
        String path = uri.getPath();
        if (!"GET".equals(request.getMethod()) || path == null || !path.startsWith("/")
                || path.contains("/mobile/") || path.contains("..") || path.contains("\\") || path.indexOf(0) >= 0) {
            return missing();
        }
        String file = path.equals("/") ? "index.html" : path.substring(1);
        try {
            InputStream stream = assets.open(file, AssetManager.ACCESS_STREAMING);
            String mime = mimeFor(file);
            Map<String, String> headers = new HashMap<>();
            headers.put("Content-Security-Policy", POLICY);
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            boolean binary = mime.startsWith("image/") || mime.equals("application/wasm")
                    || mime.equals("application/octet-stream");
            return new WebResourceResponse(mime, binary ? null : "UTF-8", 200,
                    "OK", headers, stream);
        } catch (IOException error) {
            return missing(); // Never fetch a missing bundled file over the network.
        }
    }

    private static String mimeFor(String file) {
        String ext = file.substring(file.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "js": case "mjs": return "application/javascript";
            case "wasm": return "application/wasm";
            case "task": case "onnx": return "application/octet-stream";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "css": return "text/css";
            case "html": return "text/html";
            case "webp": return "image/webp";
            case "svg": return "image/svg+xml";
            case "woff2": return "font/woff2";
            default:
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                return type == null ? "application/octet-stream" : type;
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null,
                new ByteArrayInputStream(new byte[0]));
    }

    @Override public void onPageFinished(WebView view, String url) {
        // Android reports only a capture boolean. Preserve the input's chosen facing mode.
        if (HOME.equals(url)) {
            view.evaluateJavascript("document.addEventListener('click',e=>{"
                    + "if (e.target.matches('input[type=file][capture]')) "
                    + "window.vfCamera=e.target.getAttribute('capture')},true)", null);
        }
    }
}
