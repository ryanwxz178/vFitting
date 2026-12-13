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
    private static final String ENDPOINT = "https://pax.azeapi.cn/model/mobile/chat/completions";
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final int MAX_REQUEST = 3 * 1024 * 1024;
    private static final long MAX_REPLY = 1024L * 1024;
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
    private volatile boolean closed;

    NativeBridge(Context context, WebView web) {
        this.web = web;
        this.context = context.getApplicationContext();
        files.execute(this::clearLegacyService);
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

    @JavascriptInterface public void save(String id, String dataUrl) {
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

    private static RequestBody chatRequest(String body) {
        // JSON includes inline images. Bound both allocation and the final UTF-8 wire size.
        if (body == null || body.isEmpty() || body.length() > MAX_REQUEST) throw new IllegalArgumentException();
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_REQUEST) throw new IllegalArgumentException();
        return new RequestBody() {
            @Override public MediaType contentType() { return JSON; }
            @Override public long contentLength() { return bytes.length; }
            @Override public void writeTo(BufferedSink sink) throws IOException { sink.write(bytes); }
            @Override public boolean isOneShot() { return true; }
        };
    }

    @JavascriptInterface public void post(String id, String url, String headersJson, String body) {
        if (closed || id == null) return;
        if (!ENDPOINT.equals(url)) {
            reply(id, 0, "不支持此生成服务地址");
            return;
        }
        Call call;
        try {
            // Keep the four-argument JS contract but never forward caller-supplied headers.
            call = client.newCall(new Request.Builder().url(ENDPOINT).post(chatRequest(body)).build());
        } catch (IllegalArgumentException error) {
            reply(id, 0, "请求内容无效或过大，请换用较小的图片");
            return;
        }
        if (pending.putIfAbsent(id, call) != null) return;
        call.enqueue(new Callback() {
            @Override public void onFailure(Call call, IOException error) {
                if (pending.remove(id, call)) reply(id, 0, error instanceof InterruptedIOException
                        ? "生成超时，请稍后重试" : "连接生成服务失败，请检查网络");
            }

            @Override public void onResponse(Call call, Response response) {
                try (Response received = response) {
                    ResponseBody payload = received.body();
                    if (payload != null && payload.source().request(MAX_REPLY + 1)) {
                        if (pending.remove(id, call)) reply(id, 0, "返回的内容过长，请稍后重试");
                        return;
                    }
                    String result = payload == null ? "" : payload.string();
                    if (pending.remove(id, call)) reply(id, received.code(), result);
                } catch (IOException e) {
                    if (pending.remove(id, call)) reply(id, 0, "接收结果时连接中断，请稍后重试");
                }
            }
        });
    }

    @JavascriptInterface public void cancel(String id) {
        if (id == null) return;
        Call call = pending.remove(id);
        if (call != null) {
            call.cancel();
            reply(id, 0, "已取消");
        }
    }

    private void reply(String id, int status, String body) {
        if (closed) return;
        // Never interpolate provider output or a JS-supplied identifier as executable code.
        String call = "window.vfReply?.(" + JSONObject.quote(id) + "," + status + ","
                + JSONObject.quote(body) + ")";
        web.post(() -> {
            if (!closed) web.evaluateJavascript(call, null);
        });
    }

    void close() {
        closed = true;
        pending.clear();
        client.dispatcher().cancelAll();
        files.shutdown();
    }
}
