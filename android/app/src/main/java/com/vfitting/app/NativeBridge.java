package com.vfitting.app;

import android.content.Context;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InterruptedIOException;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

public final class NativeBridge {
    private static final String ARK = "https://ark.cn-beijing.volces.com/api/v3/images/generations";
    private static final Pattern GEMINI = Pattern.compile(
            "https://generativelanguage\\.googleapis\\.com/v1beta/models/[a-zA-Z0-9._-]+:generateContent");
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final long MAX_REPLY = 24L * 1024 * 1024;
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
    private final KeyVault vault;
    private volatile boolean closed;

    NativeBridge(Context context, WebView web) {
        this.web = web;
        this.context = context.getApplicationContext();
        this.vault = new KeyVault(this.context);
    }

    @JavascriptInterface public boolean setKey(String value) {
        return vault.set(value);
    }

    @JavascriptInterface public String getKey() {
        return vault.get();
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

    @JavascriptInterface public void post(String id, String url, String headersJson, String body) {
        if (closed || id == null) return;
        if (url == null || !(ARK.equals(url) || GEMINI.matcher(url).matches())) {
            reply(id, 0, "不支持此生成服务地址");
            return;
        }
        Call call;
        try {
            Request.Builder builder = new Request.Builder().url(url).post(RequestBody.create(body, JSON));
            JSONObject headers = new JSONObject(headersJson);
            String auth = ARK.equals(url) ? "Authorization" : "x-goog-api-key";
            for (Iterator<String> keys = headers.keys(); keys.hasNext();) {
                String name = keys.next();
                if (name.equalsIgnoreCase(auth)) builder.header(auth, headers.getString(name));
            }
            call = client.newCall(builder.build());
        } catch (JSONException | RuntimeException error) {
            reply(id, 0, "无法准备请求，请检查服务设置");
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
                        if (pending.remove(id, call)) reply(id, 0, "返回的图片过大，请减小分辨率");
                        return;
                    }
                    String result = payload == null ? "" : payload.string();
                    if (pending.remove(id, call)) reply(id, received.code(), result);
                } catch (IOException e) {
                    if (pending.remove(id, call)) reply(id, 0, "接收图片时连接中断，请稍后重试");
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
