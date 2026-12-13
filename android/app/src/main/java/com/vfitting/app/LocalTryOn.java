package com.vfitting.app;

import android.content.res.AssetManager;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

import okhttp3.Call;
import okhttp3.CertificatePinner;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;

/** Isolated TLS trust and pairing for the Mac reached via USB port forwarding. */
final class LocalTryOn {
    private static final String BASE = "https://127.0.0.1:43991/v1/";
    private static final String STATUS = BASE + "status";
    private static final String GENERATE = BASE + "try-on";
    private final OkHttpClient client;
    private final String pair;

    static boolean accepts(String url) {
        return STATUS.equals(url) || GENERATE.equals(url);
    }

    static LocalTryOn load(AssetManager assets) throws IOException, GeneralSecurityException {
        try (InputStream pem = assets.open("mobile/vf-server.pem");
             BufferedReader reader = new BufferedReader(new InputStreamReader(
                     assets.open("mobile/vf-pair.txt"), StandardCharsets.US_ASCII))) {
            String pair = reader.readLine();
            if (pair == null || !pair.matches("[!-~]{1,512}") || reader.readLine() != null) {
                throw new IOException("Invalid pairing file");
            }
            X509Certificate certificate = (X509Certificate) CertificateFactory.getInstance("X.509")
                    .generateCertificate(pem);
            return new LocalTryOn(certificate, pair);
        }
    }

    private LocalTryOn(X509Certificate certificate, String pair) throws IOException, GeneralSecurityException {
        this.pair = pair;
        certificate.checkValidity();
        KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
        store.load(null);
        store.setCertificateEntry("vf-local", certificate);
        TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        factory.init(store);
        X509TrustManager trust = (X509TrustManager) factory.getTrustManagers()[0];
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, new X509TrustManager[] { trust }, null);

        // Retain OkHttp's hostname verification of the certificate's 127.0.0.1 SAN.
        client = new OkHttpClient.Builder()
                .sslSocketFactory(tls.getSocketFactory(), trust)
                .certificatePinner(new CertificatePinner.Builder()
                        .add("127.0.0.1", CertificatePinner.pin(certificate)).build())
                .proxy(Proxy.NO_PROXY)
                .followRedirects(false)
                .followSslRedirects(false)
                .retryOnConnectionFailure(false)
                .connectTimeout(5, TimeUnit.SECONDS)
                .writeTimeout(120, TimeUnit.SECONDS)
                .readTimeout(600, TimeUnit.SECONDS)
                .callTimeout(600, TimeUnit.SECONDS)
                .build();
    }

    Call newCall(String url, RequestBody body) {
        if (!accepts(url)) throw new IllegalArgumentException();
        Call call = client.newCall(new Request.Builder().url(url)
                .header("X-VF-Pair", pair).post(body).build());
        if (STATUS.equals(url)) call.timeout().timeout(5, TimeUnit.SECONDS);
        return call;
    }

    void close() {
        client.dispatcher().cancelAll();
        client.connectionPool().evictAll();
    }
}
