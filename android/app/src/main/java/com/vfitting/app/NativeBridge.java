package com.vfitting.app;

import android.content.Context;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InterruptedIOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLException;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.BufferedSink;

public final class NativeBridge {
    private static final String PAX = "https://pax.azeapi.cn/model/mobile/chat/completions";
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final int MIB = 1024 * 1024;
    private static final int PART_CHARS = 64 * 1024;
    private LocalTryOn mac;
    private final OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(120, TimeUnit.SECONDS)
            .readTimeout(210, TimeUnit.SECONDS)
            .callTimeout(210, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .followRedirects(false)
            .build();
    private final ConcurrentHashMap<String, Call> pending = new ConcurrentHashMap<>();
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private final WebView web;
    private final Context context;
    private final LiveTilt tilt;
    private final DepthEstimator depth;
    private volatile boolean closed;

    NativeBridge(Context context, WebView web) {
        this.web = web;
        this.context = context.getApplicationContext();
        this.tilt = new LiveTilt(this.context, web);
        this.depth = new DepthEstimator(this.context.getAssets(), this::reply);
        files.execute(this::clearLegacyService);
    }

    @JavascriptInterface public synchronized void depth(String id, String inputJpegDataUrl) {
        if (!closed && id != null) depth.submit(id, inputJpegDataUrl);
    }

    @JavascriptInterface public synchronized boolean startLiveTilt() {
        return !closed && tilt.start();
    }

    @JavascriptInterface public void stopLiveTilt() {
        tilt.stop();
    }

    void resume() {
        tilt.resume();
    }

    void pause() {
        tilt.pause();
    }

    private void clearLegacyService() {
        // v1.0.0 kept the service credential separate from WebView measurements and history.
        context.deleteSharedPreferences("service");
        try {
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
            keys.load(null);
            if (keys.containsAlias("vfitting.service")) keys.deleteEntry("vfitting.service");
        } catch (GeneralSecurityException | IOException ignored) {
            // Retry on next launch if the system keystore is not yet available.
        }
    }

    @JavascriptInterface public synchronized void save(String id, String dataUrl) {
        if (closed) return;
        files.execute(() -> {
            try {
                Album.save(context.getContentResolver(), dataUrl);
                reply(id, 200, "");
            } catch (IOException | RuntimeException e) {
                reply(id, 0, "无法保存图片，请检查图片格式和手机剩余空间");
            }
        });
    }

    private static RequestBody jsonRequest(String body, int limit) {
        // JSON includes inline images. Bound both allocation and the final UTF-8 wire size.
        if (body == null || body.isEmpty() || body.length() > limit) throw new IllegalArgumentException();
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > limit) throw new IllegalArgumentException();
        return new RequestBody() {
            @Override public MediaType contentType() { return JSON; }
            @Override public long contentLength() { return bytes.length; }
            @Override public void writeTo(BufferedSink sink) throws IOException { sink.write(bytes); }
            @Override public boolean isOneShot() { return true; }
        };
    }

    @JavascriptInterface public synchronized void post(String id, String url, String headersJson, String body) {
        if (closed || id == null) return;
        boolean local = LocalTryOn.accepts(url);
        if (!local && !PAX.equals(url)) {
            reply(id, 0, "不支持此生成服务地址");
            return;
        }
        Call call;
        try {
            // Only the native client for the two loopback URLs may add the pairing header.
            if (local) {
                if (mac == null) mac = LocalTryOn.load(context.getAssets());
                call = mac.newCall(url, jsonRequest(body, 9 * MIB));
            } else {
                call = client.newCall(new Request.Builder().url(PAX).post(jsonRequest(body, 3 * MIB)).build());
            }
        } catch (GeneralSecurityException | IOException error) {
            reply(id, 503, "请安装与这台电脑配对的 vFitting");
            return;
        } catch (IllegalArgumentException error) {
            reply(id, 413, "请求内容无效或过大，请换用较小的图片");
            return;
        }
        if (pending.putIfAbsent(id, call) != null) return;
        call.enqueue(new Callback() {
            @Override public void onFailure(Call call, IOException error) {
                if (!pending.remove(id, call)) return;
                String reason;
                if (local && error instanceof SSLException) reason = "电脑配对验证失败，请检查配对版本";
                else if (error instanceof InterruptedIOException) reason = "生成服务响应超时，请稍后重试";
                else reason = local ? "请检查 USB 连接和电脑上的试穿服务" : "连接分析服务失败，请检查网络";
                reply(id, error instanceof InterruptedIOException ? 504 : 0, reason);
            }

            @Override public void onResponse(Call call, Response response) {
                try (Response received = response) {
                    ResponseBody payload = received.body();
                    long limit = local ? 12L * MIB : MIB;
                    if (payload != null && (payload.contentLength() > limit || payload.source().request(limit + 1))) {
                        if (pending.remove(id, call)) reply(id, 0, "返回的内容过长，请稍后重试");
                        return;
                    }
                    String result = payload == null ? "" : payload.string();
                    sendPart(id, call, received.code(), result, 0);
                } catch (IOException e) {
                    if (pending.remove(id, call)) reply(id, 0, "接收结果时连接中断，请稍后重试");
                }
            }
        });
    }

    // Send one part per WebView acknowledgement. This bounds each JavaScript evaluation
    // and lets cancel() stop delivery even after the HTTP response has been read.
    private void sendPart(String id, Call call, int status, String body, int start) {
        if (closed || pending.get(id) != call) return;
        int cut = Math.min(start + PART_CHARS, body.length());
        if (cut < body.length() && Character.isHighSurrogate(body.charAt(cut - 1))) cut--;
        final int end = cut;
        boolean more = end < body.length();
        String script = callback(id, status, body.substring(start, end), more);
        web.post(() -> {
            if (closed || pending.get(id) != call) return;
            if (more) {
                web.evaluateJavascript(script, ignored -> sendPart(id, call, status, body, end));
            } else if (pending.remove(id, call)) {
                web.evaluateJavascript(script, null);
            }
        });
    }

    @JavascriptInterface public void cancel(String id) {
        if (id == null) return;
        if (depth.cancel(id)) {
            reply(id, 0, "已取消");
            return;
        }
        Call call = pending.remove(id);
        if (call != null) {
            call.cancel();
            reply(id, 0, "已取消");
        }
    }

    private static String callback(String id, int status, String body, boolean more) {
        // Never interpolate provider output or a JS-supplied identifier as executable code.
        return "window.vfReply?.(" + JSONObject.quote(id) + "," + status + ","
                + JSONObject.quote(body) + "," + more + ")";
    }

    private void reply(String id, int status, String body) {
        if (closed) return;
        String call = callback(id, status, body, false);
        web.post(() -> {
            if (!closed) web.evaluateJavascript(call, null);
        });
    }

    synchronized void close() {
        if (closed) return;
        closed = true;
        tilt.stop();
        depth.close();
        pending.clear();
        // TLS shutdown can write a close_notify record. Activity teardown runs
        // on the UI thread, so release both network clients on the worker.
        files.execute(() -> {
            client.dispatcher().cancelAll();
            client.connectionPool().evictAll();
            if (mac != null) mac.close();
        });
        files.shutdown();
    }
}
