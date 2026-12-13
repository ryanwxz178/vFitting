package com.vfitting.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Environment;
import android.os.FileUtils;
import android.provider.MediaStore.Images.Media;
import android.util.Base64;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class Album {
    private static final Pattern DATA = Pattern.compile("^data:image/(jpeg|jpg|png|webp);base64,", Pattern.CASE_INSENSITIVE);

    static void save(ContentResolver resolver, String url) throws IOException {
        Matcher match = DATA.matcher(url);
        if (!match.find() || url.length() > 32 * 1024 * 1024) throw new IOException();
        byte[] bytes = Base64.decode(url.substring(match.end()), Base64.DEFAULT);
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        publish(resolver, new ByteArrayInputStream(bytes), bytes.length, bounds);
    }

    static Uri saveCapture(ContentResolver resolver, FileInputStream photo) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFileDescriptor(photo.getFD(), null, bounds);
        // Copy the original file, including its orientation and other EXIF data.
        photo.getChannel().position(0);
        return publish(resolver, photo, photo.getChannel().size(), bounds);
    }

    private static Uri publish(ContentResolver resolver, InputStream image, long expectedBytes,
                               BitmapFactory.Options bounds) throws IOException {
        if (expectedBytes <= 0 || bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outMimeType == null)
            throw new IOException();
        String ext;
        switch (bounds.outMimeType) {
            case "image/jpeg": ext = ".jpg"; break;
            case "image/webp": ext = ".webp"; break;
            case "image/png": ext = ".png"; break;
            case "image/heic": ext = ".heic"; break;
            case "image/heif": ext = ".heif"; break;
            case "image/avif": ext = ".avif"; break;
            default: throw new IOException();
        }
        ContentValues row = new ContentValues();
        row.put(Media.DISPLAY_NAME, "vFitting_" + System.currentTimeMillis() + ext);
        row.put(Media.MIME_TYPE, bounds.outMimeType);
        row.put(Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/vFitting");
        row.put(Media.IS_PENDING, 1);
        Uri uri = resolver.insert(Media.EXTERNAL_CONTENT_URI, row);
        if (uri == null) throw new IOException();

        try {
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException();
                if (FileUtils.copy(image, out) != expectedBytes) throw new IOException();
            }
            row.clear();
            row.put(Media.IS_PENDING, 0);
            if (resolver.update(uri, row, null, null) != 1) throw new IOException();
            return uri;
        } catch (IOException | RuntimeException e) {
            resolver.delete(uri, null, null);
            throw e;
        }
    }
}
