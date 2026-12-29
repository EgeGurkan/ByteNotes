package com.bytenotes.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Installs a downloaded and signature-checked newer version over this app. Android 12+ lets an app replace itself
 * without its question screen; where a phone still wants one, it says so and the question is shown.
 */
public class UpdateInstaller extends BroadcastReceiver {
    private static final String PREFS = "bn_update_install";
    private static final String KEY_STARTED = "started";

    /** Xiaomi lets only its own installer do it, with a question. */
    static boolean quiet() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !"Xiaomi".equalsIgnoreCase(Build.MANUFACTURER);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void install(Context ctx, File apk) throws Exception {
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("app", 0, apk.length())) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                session.fsync(out);
            }
            prefs(ctx).edit().putString(KEY_STARTED, apk.getAbsolutePath()).commit();
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(ctx, id, new Intent(ctx, UpdateInstaller.class), flags).getIntentSender());
        } catch (Exception e) {
            prefs(ctx).edit().remove(KEY_STARTED).commit();
            try { installer.abandonSession(id); } catch (Exception ignored) {}
            throw e;
        }
    }

    /** How the installation goes on. A finished one ends this app, so mostly questions and failures arrive here. */
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_SUCCESS) return;
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent question = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (question != null) {
                try { context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) {}
            }
            MainActivity.updateInstallEnded();
            return;
        }
        String path = prefs(context).getString(KEY_STARTED, "");
        prefs(context).edit().remove(KEY_STARTED).commit();
        String message = String.valueOf(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        // A maker that forbids the quiet way: Android's own install screen instead (not after the user said no)
        if (status != PackageInstaller.STATUS_FAILURE_ABORTED || message.contains("Permission denied")) {
            try {
                Uri uri = androidx.core.content.FileProvider.getUriForFile(context, context.getPackageName() + ".files", new File(path));
                context.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (Exception ignored) {}
        }
        MainActivity.updateInstallEnded();
    }

    /** The new version is in place. Android ended the app and does not let it open itself: a notification does. */
    static void onReplaced(Context ctx) {
        if (!prefs(ctx).contains(KEY_STARTED)) return;
        prefs(ctx).edit().remove(KEY_STARTED).commit();
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            String lang = ctx.getApplicationContext().getSharedPreferences("bn_ui_prefs", Context.MODE_PRIVATE).getString("appLang", "");
            boolean tr = "tr".equalsIgnoreCase(lang.isEmpty() ? Locale.getDefault().getLanguage() : lang);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                nm.createNotificationChannel(new NotificationChannel("bytenotes_update", tr ? "Güncelleme" : "Update", NotificationManager.IMPORTANCE_DEFAULT));
            }
            Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            nm.notify(2002, new NotificationCompat.Builder(ctx, "bytenotes_update")
                    .setSmallIcon(R.drawable.ic_stat_bytenotes)
                    .setColor(0xFF2563EB)
                    .setContentTitle("Byte Notes")
                    .setContentText(tr ? "Güncellendi. Açmak için dokunun." : "Updated. Tap to open.")
                    .setContentIntent(PendingIntent.getActivity(ctx, 2002, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                    .setAutoCancel(true)
                    .build());
        } catch (Exception ignored) {}
    }
}
