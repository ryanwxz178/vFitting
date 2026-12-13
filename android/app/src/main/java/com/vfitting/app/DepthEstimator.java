package com.vfitting.app;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;

import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.channels.FileChannel;
import java.util.Base64;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;

/** One CPU session per viewer host. Neither the JPEG nor the depth map leaves memory. */
final class DepthEstimator {
    private static final String MODEL = "models/depth-v2-small-int8.onnx";
    private static final String JPEG = "data:image/jpeg;base64,";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AssetManager assets;
    private final Reply reply;
    // Session and options belong exclusively to the worker.
    private OrtSession session;
    private OrtSession.SessionOptions options;
    // Guarded by this monitor. Never hold it while loading or running the model.
    private Job active;

    interface Reply {
        void send(String id, int status, String body);
    }

    private static final class Job {
        final String id;
        OrtSession.RunOptions run;
        Job(String id) { this.id = id; }
    }

    DepthEstimator(AssetManager assets, Reply reply) {
        this.assets = assets;
        this.reply = reply;
    }

    synchronized void submit(String id, String input) {
        if (active != null) {
            reply.send(id, 409, "正在估算另一张照片的景深");
            return;
        }
        if (input == null || !input.startsWith(JPEG) || input.length() > 512 * 1024) {
            reply.send(id, 400, "景深图片格式或大小无效");
            return;
        }
        Job job = new Job(id);
        active = job;
        worker.execute(() -> estimate(job, input));
    }

    synchronized boolean cancel(String id) {
        if (active == null || !active.id.equals(id)) return false;
        if (active.run != null) {
            try { active.run.setTerminate(true); } catch (OrtException ignored) { }
        }
        active = null;
        return true;
    }

    private synchronized void finish(Job job, int status, String body) {
        if (active != job) return;
        active = null;
        reply.send(job.id, status, body);
    }

    private void estimate(Job job, String input) {
        try {
            synchronized (this) { if (active != job) return; }
            byte[] jpeg = Base64.getDecoder().decode(input.substring(JPEG.length()));
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length, bounds);
            int w = bounds.outWidth, h = bounds.outHeight;
            if (!"image/jpeg".equals(bounds.outMimeType) || Math.max(w, h) != 336
                    || Math.min(w, h) < 56 || w % 14 != 0 || h % 14 != 0) {
                throw new IllegalArgumentException();
            }
            Bitmap image = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length);
            if (image == null) throw new IllegalArgumentException();
            int[] pixels = new int[w * h];
            try {
                image.getPixels(pixels, 0, w, 0, 0, w, h);
            } finally {
                image.recycle();
            }

            OrtEnvironment env = OrtEnvironment.getEnvironment();
            if (session == null) load(env);
            try (OrtSession.RunOptions run = new OrtSession.RunOptions()) {
                synchronized (this) {
                    if (active != job) return;
                    job.run = run;
                }
                try {
                    finish(job, 200, predict(env, session, run, pixels, w, h));
                } finally {
                    // Serialize termination and disposal of the native run handle.
                    synchronized (this) { job.run = null; }
                }
            }
        } catch (IllegalArgumentException invalid) {
            finish(job, 400, "景深图片格式或大小无效");
        } catch (OrtException | IOException | RuntimeException | LinkageError error) {
            finish(job, 503, "暂时无法在本机估算景深");
        }
    }

    private void load(OrtEnvironment env) throws IOException, OrtException {
        try (AssetFileDescriptor fd = assets.openFd(MODEL);
             FileInputStream stream = new FileInputStream(fd.getFileDescriptor())) {
            ByteBuffer model = stream.getChannel().map(FileChannel.MapMode.READ_ONLY,
                    fd.getStartOffset(), fd.getLength());
            options = new OrtSession.SessionOptions();
            try {
                options.setIntraOpNumThreads(2);
                options.setInterOpNumThreads(1);
                options.addConfigEntry("session.intra_op.allow_spinning", "0");
                options.setCPUArenaAllocator(false);
                options.setMemoryPatternOptimization(false);
                session = env.createSession(model, options);
            } finally {
                if (session == null) options.close();
            }
        }
    }

    private static String predict(OrtEnvironment env, OrtSession session, OrtSession.RunOptions run,
                                  int[] pixels, int w, int h) throws OrtException {
        int size = w * h;
        FloatBuffer rgb = ByteBuffer.allocateDirect(size * 3 * Float.BYTES)
                .order(ByteOrder.nativeOrder()).asFloatBuffer();
        // DPT expects RGB in planar NCHW order with ImageNet normalization.
        for (int i = 0; i < size; i++) {
            int p = pixels[i];
            rgb.put(i, (((p >>> 16) & 255) / 255f - .485f) / .229f);
            rgb.put(i + size, (((p >>> 8) & 255) / 255f - .456f) / .224f);
            rgb.put(i + size * 2, ((p & 255) / 255f - .406f) / .225f);
        }
        try (OnnxTensor tensor = OnnxTensor.createTensor(env, rgb, new long[]{1, 3, h, w});
             OrtSession.Result result = session.run(Collections.singletonMap("pixel_values", tensor), run)) {
            FloatBuffer values = ((OnnxTensor) result.get(0)).getFloatBuffer();
            if (values.remaining() != size) throw new IllegalStateException();
            float min = Float.POSITIVE_INFINITY, max = Float.NEGATIVE_INFINITY;
            for (int i = 0; i < size; i++) {
                float v = values.get(i);
                min = Math.min(min, v);
                max = Math.max(max, v);
            }
            float range = max - min;
            if (!(range > 0) || !Float.isFinite(range)) throw new IllegalStateException();
            byte[] map = new byte[size];
            for (int i = 0; i < size; i++) {
                map[i] = (byte) Math.round(255f * (values.get(i) - min) / range);
            }
            return Base64.getEncoder().encodeToString(map);
        }
    }

    synchronized void close() {
        if (active != null) cancel(active.id);
        worker.execute(() -> {
            if (session == null) return;
            try { session.close(); } catch (OrtException ignored) { }
            finally { options.close(); }
        });
        worker.shutdown();
    }
}
