package com.bytenotes.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Locale;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends AppCompatActivity {
    private static byte[] readStreamLimited(java.io.InputStream in, int max) throws java.io.IOException {
        if (in == null) return new byte[0];
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        try {
            int n;
            while (bo.size() < max && (n = in.read(buf, 0, Math.min(buf.length, max - bo.size()))) > 0) bo.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Exception ignored) {}
        }
        return bo.toByteArray();
    }



    private static final String OAUTH_PREFS = "bn_oauth_private";
    private static final String UI_PREFS = "bn_ui_prefs";
    private static final int PREFERRED_OAUTH_PORT = 51823;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingAudioPermissionRequest;
    private volatile boolean webAppReady = false;
    private volatile String pendingWidgetAction = "";
    private static volatile String pendingOAuthResultJson = "";
    private volatile ServerSocket activeOAuthServer = null;
    private volatile String activeOAuthReqId = "";
    private final Object resumeLock = new Object();
    private volatile boolean activityResumed = false;
    private final ExecutorService httpPool = Executors.newCachedThreadPool();
    private volatile int safeInsetTopCss = 0;
    private volatile int safeInsetBottomCss = 0;
    private volatile int safeInsetLeftCss = 0;
    private volatile int safeInsetRightCss = 0;
    private volatile Boolean lastAppliedDarkStatusBar = null;

    private final ActivityResultLauncher<Intent> filePickerLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] results = null;
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            });

    // ---- Attachment sources: camera (photo or video), location, contact ----
    private File pendingCameraPhotoFile, pendingCameraVideoFile;
    private Uri pendingCameraPhotoUri, pendingCameraVideoUri;
    private volatile String pendingLocationReqId = "";
    private volatile String pendingContactReqId = "";

    // The system camera app (all its modes) writes the photo / video into our cache; the page gets it as a file
    private final ActivityResultLauncher<Intent> cameraLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri picked = null;
                if (result.getResultCode() == RESULT_OK) {
                    if (result.getData() != null && result.getData().getData() != null) picked = result.getData().getData();
                    if (picked == null && pendingCameraVideoFile != null && pendingCameraVideoFile.length() > 0) picked = pendingCameraVideoUri;
                    if (picked == null && pendingCameraPhotoFile != null && pendingCameraPhotoFile.length() > 0) picked = pendingCameraPhotoUri;
                }
                filePathCallback.onReceiveValue(picked != null ? new Uri[]{picked} : null);
                filePathCallback = null;
            });

    // The system contact picker grants access to the one contact the user picks (no contacts permission needed)
    private final ActivityResultLauncher<Intent> contactPickerLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                String reqId = pendingContactReqId;
                pendingContactReqId = "";
                JSONObject o = new JSONObject();
                try {
                    o.put("reqId", reqId);
                    Uri uri = (result.getResultCode() == RESULT_OK && result.getData() != null) ? result.getData().getData() : null;
                    if (uri == null) {
                        o.put("ok", false);
                        o.put("error", "cancelled");
                    } else {
                        String name = "", phone = "";
                        try (android.database.Cursor c = getContentResolver().query(uri, new String[]{
                                android.provider.ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                                android.provider.ContactsContract.CommonDataKinds.Phone.NUMBER}, null, null, null)) {
                            if (c != null && c.moveToFirst()) {
                                name = c.getString(0);
                                phone = c.getString(1);
                            }
                        }
                        o.put("ok", true);
                        o.put("name", name == null ? "" : name);
                        o.put("phone", phone == null ? "" : phone);
                    }
                } catch (Exception e) {
                    try { o.put("ok", false); o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) {}
                }
                dispatchToWeb("androidContact", o);
            });

    // ---- Contact number actions: call, SMS, WhatsApp / Signal message or call ----
    private volatile String pendingPhoneReqId = "", pendingPhoneKind = "", pendingPhoneNumber = "";

    private void sendPhoneResult(String reqId, boolean ok, String fallbackReason) {
        JSONObject o = new JSONObject();
        boolean fb = fallbackReason != null && !fallbackReason.isEmpty();
        try { o.put("reqId", reqId == null ? "" : reqId); o.put("ok", ok); o.put("fallback", fb); o.put("reason", fb ? fallbackReason : ""); } catch (Exception ignored) {}
        dispatchToWeb("androidPhoneResult", o);
    }

    private boolean startSafely(Intent i) {
        try { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); return true; } catch (Exception e) { return false; }
    }

    /**
     * Contacts row that WhatsApp (or WhatsApp Business) / Signal add for a voice call with this number: the contact is
     * found by its number first (newer WhatsApp rows hold an id without the number), then that contact's call row.
     * Returns {rowId, mimeType, package} or null. Needs the contacts permission.
     */
    private String[] findMessengerCallRow(boolean wa, String digits) {
        String[][] apps = wa
                ? new String[][]{{"vnd.android.cursor.item/vnd.com.whatsapp.voip.call", "com.whatsapp"},
                                 {"vnd.android.cursor.item/vnd.com.whatsapp.w4b.voip.call", "com.whatsapp.w4b"}}
                : new String[][]{{"vnd.android.cursor.item/vnd.org.thoughtcrime.securesms.call", "org.thoughtcrime.securesms"}};
        java.util.LinkedHashSet<Long> contactIds = new java.util.LinkedHashSet<>();
        String national = digits.length() > 10 ? "0" + digits.substring(digits.length() - 10) : digits;
        for (String q : new String[]{"+" + digits, national, digits}) {
            Uri lookup = Uri.withAppendedPath(android.provider.ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(q));
            try (android.database.Cursor c = getContentResolver().query(lookup, new String[]{android.provider.ContactsContract.PhoneLookup._ID}, null, null, null)) {
                while (c != null && c.moveToNext()) contactIds.add(c.getLong(0));
            } catch (Exception ignored) {}
        }
        String tail = digits.length() > 9 ? digits.substring(digits.length() - 9) : digits;
        for (String[] app : apps) {
            // 1. a call row of a contact with this number
            for (Long cid : contactIds) {
                try (android.database.Cursor c = getContentResolver().query(android.provider.ContactsContract.Data.CONTENT_URI,
                        new String[]{android.provider.ContactsContract.Data._ID},
                        android.provider.ContactsContract.Data.CONTACT_ID + "=? AND " + android.provider.ContactsContract.Data.MIMETYPE + "=?",
                        new String[]{String.valueOf(cid), app[0]}, null)) {
                    if (c != null && c.moveToFirst()) return new String[]{String.valueOf(c.getLong(0)), app[0], app[1]};
                } catch (Exception ignored) {}
            }
            // 2. older WhatsApp / Signal rows that hold the number themselves
            try (android.database.Cursor c = getContentResolver().query(android.provider.ContactsContract.Data.CONTENT_URI,
                    new String[]{android.provider.ContactsContract.Data._ID, android.provider.ContactsContract.Data.DATA1, android.provider.ContactsContract.Data.DATA3},
                    android.provider.ContactsContract.Data.MIMETYPE + "=?", new String[]{app[0]}, null)) {
                while (c != null && c.moveToNext()) {
                    String d1 = c.getString(1) == null ? "" : c.getString(1).replaceAll("[^0-9]", "");
                    String d3 = c.getString(2) == null ? "" : c.getString(2).replaceAll("[^0-9]", "");
                    if ((d1.length() >= 7 && d1.endsWith(tail)) || (d3.length() >= 7 && d3.endsWith(tail)))
                        return new String[]{String.valueOf(c.getLong(0)), app[0], app[1]};
                }
            } catch (Exception ignored) {}
        }
        return null;
    }

    private void runPhoneAction(String reqId, String kind, String digits) {
        boolean ok;
        String reason = "";
        switch (kind) {
            case "call":
                ok = startSafely(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:+" + digits)));
                break;
            case "sms":
                ok = startSafely(new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:+" + digits)));
                break;
            case "wa_msg":
                ok = startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + digits)));
                break;
            case "signal_msg":
                ok = startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse("https://signal.me/#p/+" + digits)));
                break;
            case "wa_call":
            case "signal_call": {
                boolean wa = "wa_call".equals(kind);
                boolean allowed = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
                String[] row = allowed ? findMessengerCallRow(wa, digits) : null;
                ok = false;
                if (row != null) {
                    Intent call = new Intent(Intent.ACTION_VIEW);
                    call.setDataAndType(Uri.withAppendedPath(android.provider.ContactsContract.Data.CONTENT_URI, row[0]), row[1]);
                    call.setPackage(row[2]);
                    ok = startSafely(call);
                }
                if (!ok) {
                    // no contacts permission, or the number is not a WhatsApp / Signal contact on this phone: open the chat
                    reason = !allowed ? "permission" : "notfound";
                    ok = startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse(wa ? "https://wa.me/" + digits : "https://signal.me/#p/+" + digits)));
                }
                break;
            }
            default:
                ok = false;
        }
        sendPhoneResult(reqId, ok, reason);
    }

    private void dispatchToWeb(String event, JSONObject data) {
        final String js = "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH(" + JSONObject.quote(event) + ", " + escapeJsPayload(data.toString()) + ");";
        if (webView != null) webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private boolean launchCamera(boolean photo, boolean video) {
        try {
            File dir = new File(getCacheDir(), "camera");
            if (!dir.exists() && !dir.mkdirs()) return false;
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 6L * 3600000L) f.delete();
            String stamp = new java.text.SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new java.util.Date());
            String authority = getPackageName() + ".files";
            java.util.List<Intent> intents = new java.util.ArrayList<>();
            pendingCameraPhotoFile = null; pendingCameraVideoFile = null; pendingCameraPhotoUri = null; pendingCameraVideoUri = null;
            if (photo) {
                pendingCameraPhotoFile = new File(dir, "IMG_" + stamp + ".jpg");
                pendingCameraPhotoUri = androidx.core.content.FileProvider.getUriForFile(this, authority, pendingCameraPhotoFile);
                Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                i.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraPhotoUri);
                i.setClipData(android.content.ClipData.newRawUri("", pendingCameraPhotoUri));
                i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                intents.add(i);
            }
            if (video) {
                pendingCameraVideoFile = new File(dir, "VID_" + stamp + ".mp4");
                pendingCameraVideoUri = androidx.core.content.FileProvider.getUriForFile(this, authority, pendingCameraVideoFile);
                Intent v = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
                v.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraVideoUri);
                v.setClipData(android.content.ClipData.newRawUri("", pendingCameraVideoUri));
                v.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                intents.add(v);
            }
            if (intents.isEmpty()) return false;
            boolean tr = "tr".equals(Locale.getDefault().getLanguage());
            Intent first = intents.remove(0);
            Intent chooser = Intent.createChooser(first, tr ? "Fotoğraf veya Video Çek" : "Take Photo or Video");
            if (!intents.isEmpty()) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, intents.toArray(new Intent[0]));
            cameraLauncher.launch(chooser);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void fetchLocation() {
        final String reqId = pendingLocationReqId;
        final android.location.LocationManager lm = (android.location.LocationManager) getSystemService(LOCATION_SERVICE);
        if (lm == null) { sendLocation(reqId, null, "unavailable"); return; }
        android.location.Location best = null;
        try {
            for (String p : lm.getProviders(true)) {
                android.location.Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
        } catch (SecurityException ignored) {}
        if (best != null && System.currentTimeMillis() - best.getTime() < 120000L) { sendLocation(reqId, best, null); return; }
        final android.location.Location fallback = best;
        final java.util.List<String> providers = new java.util.ArrayList<>();
        try {
            if (lm.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER)) providers.add(android.location.LocationManager.GPS_PROVIDER);
            if (lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER)) providers.add(android.location.LocationManager.NETWORK_PROVIDER);
        } catch (Exception ignored) {}
        if (providers.isEmpty()) { sendLocation(reqId, fallback, fallback == null ? "off" : null); return; }
        final boolean[] done = {false};
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        final android.location.LocationListener[] holder = new android.location.LocationListener[1];
        final Runnable timeout = () -> {
            if (done[0]) return;
            done[0] = true;
            try { if (holder[0] != null) lm.removeUpdates(holder[0]); } catch (Exception ignored) {}
            sendLocation(reqId, fallback, fallback == null ? "timeout" : null);
        };
        holder[0] = new android.location.LocationListener() {
            @Override public void onLocationChanged(android.location.Location loc) {
                if (done[0]) return;
                done[0] = true;
                h.removeCallbacks(timeout);
                try { lm.removeUpdates(this); } catch (Exception ignored) {}
                sendLocation(reqId, loc, null);
            }
            @Override public void onProviderEnabled(String p) {}
            @Override public void onProviderDisabled(String p) {}
            @SuppressWarnings("deprecation")
            @Override public void onStatusChanged(String p, int s, Bundle b) {}
        };
        try {
            for (String p : providers) lm.requestLocationUpdates(p, 0L, 0f, holder[0], android.os.Looper.getMainLooper());
            h.postDelayed(timeout, 20000L);
        } catch (SecurityException e) {
            sendLocation(reqId, fallback, fallback == null ? "denied" : null);
        }
    }

    private void sendLocation(String reqId, android.location.Location loc, String err) {
        JSONObject o = new JSONObject();
        try {
            o.put("reqId", reqId == null ? "" : reqId);
            o.put("ok", loc != null);
            if (loc != null) {
                o.put("lat", loc.getLatitude());
                o.put("lng", loc.getLongitude());
                o.put("acc", loc.hasAccuracy() ? (double) loc.getAccuracy() : 0d);
            } else {
                o.put("error", err == null ? "unavailable" : err);
            }
        } catch (Exception ignored) {}
        dispatchToWeb("androidLocation", o);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

        SharedPreferences uiSp = getApplicationContext().getSharedPreferences(UI_PREFS, MODE_PRIVATE);
        boolean sysDark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        boolean initialDark = uiSp.contains("lastDarkTheme") ? uiSp.getBoolean("lastDarkTheme", sysDark) : sysDark;
        int initialBg = initialDark ? 0xFF141920 : 0xFFEEF2F7;

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(initialBg);
        webView = new WebView(this);
        webView.setBackgroundColor(initialBg);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        final Runnable[] recomputeBottomInset = new Runnable[1];
        final int[] lastRawSysBottomPx = new int[]{0};
        final int[] lastImeBottomPx = new int[]{0};
        recomputeBottomInset[0] = () -> {
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            int bottomCss = 0;
            if (lastImeBottomPx[0] == 0 && lastRawSysBottomPx[0] > 0) {
                int effectiveBottomPx = lastRawSysBottomPx[0];
                int decorH = getWindow().getDecorView().getHeight();
                int rootH = root.getHeight();
                if (decorH > 0 && rootH > 0) {
                    int[] loc = new int[2];
                    root.getLocationOnScreen(loc);
                    int[] decorLoc = new int[2];
                    getWindow().getDecorView().getLocationOnScreen(decorLoc);
                    int alreadyClearedBottom = Math.max(0, (decorLoc[1] + decorH) - (loc[1] + rootH));
                    effectiveBottomPx = Math.max(0, lastRawSysBottomPx[0] - alreadyClearedBottom);
                }
                bottomCss = Math.round(effectiveBottomPx / density);
            }
            if (bottomCss != safeInsetBottomCss) {
                safeInsetBottomCss = bottomCss;
                pushSafeInsetsToWeb();
            }
        };
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if ((b - t) != (ob - ot)) recomputeBottomInset[0].run();
        });

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(0, 0, 0, ime.bottom);

            lastRawSysBottomPx[0] = sys.bottom;
            lastImeBottomPx[0] = ime.bottom;
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            int topCss = Math.round(sys.top / density);
            int leftCss = Math.round(sys.left / density);
            int rightCss = Math.round(sys.right / density);
            boolean changed = (topCss != safeInsetTopCss || leftCss != safeInsetLeftCss || rightCss != safeInsetRightCss);
            safeInsetTopCss = topCss;
            safeInsetLeftCss = leftCss;
            safeInsetRightCss = rightCss;
            recomputeBottomInset[0].run();
            if (changed) {
                pushSafeInsetsToWeb();
            }
            return insets;
        });
        ViewCompat.requestApplyInsets(root);

        // Let a swipe that starts at the left screen edge reach the page (it opens the sidebar) instead of
        // Android's back gesture, in a 200dp band around the middle of the screen (the system maximum).
        if (Build.VERSION.SDK_INT >= 29) {
            webView.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
                float d = Math.max(1f, getResources().getDisplayMetrics().density);
                int band = Math.round(200 * d), w = Math.round(28 * d), h = b - t;
                int top = Math.max(0, h / 2 - band / 2);
                java.util.List<android.graphics.Rect> rects = new java.util.ArrayList<>();
                rects.add(new android.graphics.Rect(0, top, w, Math.min(h, top + band)));
                v.setSystemGestureExclusionRects(rects);
            });
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        // The phone's font-size setting would boost text unevenly (the note text but not the measured
        // line rules / numbers / run buttons); the app has its own font size setting instead.
        settings.setTextZoom(100);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new AndroidBridge(), "ByteNotesAndroid");
        webView.setWebViewClient(new WebViewClient() {
            // The web view only ever shows the app itself: a link must never load a web page inside it
            // (that page would reach the ByteNotesAndroid bridge). Web and mail links go to the browser / mail app.
            private boolean keepOrOpenOutside(String url) {
                if (url == null) return true;
                if (url.startsWith("file:///android_asset/")) return false;
                if (url.matches("(?i)^(https?:|mailto:).+")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
                }
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request == null || !request.isForMainFrame()) return false;
                return keepOrOpenOutside(request.getUrl() == null ? null : request.getUrl().toString());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return keepOrOpenOutside(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                webAppReady = true;
                pushSafeInsetsToWeb();
                deliverPendingOAuthResult();
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    String[] res = request.getResources();
                    boolean wantsAudio = false;
                    if (res != null) {
                        for (String r : res) {
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                                wantsAudio = true;
                                break;
                            }
                        }
                    }
                    if (!wantsAudio) {
                        request.deny();
                        return;
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingAudioPermissionRequest = request;
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.RECORD_AUDIO}, 1002);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCb,
                    FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = filePathCb;
                boolean wantsImage = false;
                boolean wantsVideo = false;
                boolean allowMultiple = true;
                boolean capture = false;
                if (params != null) {
                    allowMultiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                    capture = params.isCaptureEnabled();
                    String[] accepts = params.getAcceptTypes();
                    if (accepts != null) {
                        for (String a : accepts) {
                            if (a == null) continue;
                            for (String part : a.split(",")) {
                                String t = part.trim().toLowerCase(Locale.ROOT);
                                if (t.startsWith("image/") || t.endsWith(".jpg") || t.endsWith(".png") || t.endsWith(".heic") || t.endsWith(".jxl")) wantsImage = true;
                                if (t.startsWith("video/")) wantsVideo = true;
                            }
                        }
                    }
                }
                // "capture": the camera (photo and / or video) instead of a file picker
                if (capture && (wantsImage || wantsVideo) && launchCamera(wantsImage, wantsVideo)) return true;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                if (wantsImage && wantsVideo) {
                    // gallery: photos and videos
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                } else if (wantsVideo) {
                    intent.setType("video/*");
                } else if (wantsImage) {
                    intent.setType("image/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "application/octet-stream"});
                } else {
                    intent.setType("*/*");
                }
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple);
                filePickerLauncher.launch(Intent.createChooser(intent, wantsImage ? "Select Image" : "Import Notes"));
                return true;
            }
        });

        // Sidebar swipe backup: watch every finger gesture (without consuming it) and tell the page about a
        // clear sideways swipe once the finger lifts. Some WebViews keep a swipe over the sidebar's note rows
        // for their own scrolling, so the page never sees it; the page ignores this when it already handled it.
        webView.setOnTouchListener(new View.OnTouchListener() {
            private float downX, downY, minX, minXY, maxX, maxXY;
            private long downT;
            private boolean multi;

            @Override
            public boolean onTouch(View v, MotionEvent ev) {
                switch (ev.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = ev.getX(); downY = ev.getY(); downT = ev.getEventTime(); multi = false;
                        minX = maxX = downX; minXY = maxXY = downY;
                        break;
                    case MotionEvent.ACTION_POINTER_DOWN:
                        multi = true;
                        break;
                    case MotionEvent.ACTION_MOVE:
                        // where the finger turned: a thumb often first nudges down or the other way, then swipes
                        if (ev.getX() < minX) { minX = ev.getX(); minXY = ev.getY(); }
                        if (ev.getX() > maxX) { maxX = ev.getX(); maxXY = ev.getY(); }
                        break;
                    case MotionEvent.ACTION_UP: {
                        if (multi) break;
                        float d = Math.max(1f, getResources().getDisplayMetrics().density);
                        // measured from the turning point (furthest right for a left swipe, furthest left for a right one)
                        float lx = (ev.getX() - maxX) / d, ly = (ev.getY() - maxXY) / d;
                        float rx = (ev.getX() - minX) / d, ry = (ev.getY() - minXY) / d;
                        boolean left = -lx > rx;
                        float dx = left ? lx : rx, dy = left ? ly : ry;
                        long dt = ev.getEventTime() - downT;
                        if (Math.abs(dx) >= 56f && Math.abs(dx) > Math.abs(dy) * 1.3f && dt < 1500) {
                            final String js = "window.BN_NATIVE_SWIPE&&window.BN_NATIVE_SWIPE(" + (dx > 0 ? 1 : -1) + ","
                                    + Math.round(downX / d) + "," + Math.round(downY / d) + ")";
                            // after the page has had the touch end, so a swipe it already handled is not done twice
                            v.postDelayed(() -> webView.evaluateJavascript(js, null), 140);
                        }
                        break;
                    }
                    default:
                        break;
                }
                return false; // the WebView still gets every event
            }
        });

        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    startActivity(i);
                } catch (Exception ignored) {
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                webView.evaluateJavascript("window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('androidBack', {});", null);
            }
        });

        setStatusBarAppearance(initialDark);
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !uiSp.getBoolean("notifPermAsked", false)) {
            uiSp.edit().putBoolean("notifPermAsked", true).apply();
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
        }
        webView.loadUrl("file:///android_asset/index.html");
        handleOAuthIntent(getIntent());
        handleWidgetIntent(getIntent());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 1002 && pendingAudioPermissionRequest != null) {
            PermissionRequest req = pendingAudioPermissionRequest;
            pendingAudioPermissionRequest = null;
            boolean granted = grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else req.deny();
        }
        if (requestCode == 1004) {
            String reqId = pendingPhoneReqId, kind = pendingPhoneKind, num = pendingPhoneNumber;
            pendingPhoneReqId = ""; pendingPhoneKind = ""; pendingPhoneNumber = "";
            if (!kind.isEmpty()) runPhoneAction(reqId, kind, num);
        }
        if (requestCode == 1003) {
            boolean any = false;
            if (grantResults != null) for (int g : grantResults) if (g == PackageManager.PERMISSION_GRANTED) { any = true; break; }
            if (any) fetchLocation();
            else sendLocation(pendingLocationReqId, null, "denied");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        synchronized (resumeLock) {
            activityResumed = true;
            resumeLock.notifyAll();
        }
        deliverPendingOAuthResult();
    }

    @Override
    protected void onPause() {
        synchronized (resumeLock) {
            activityResumed = false;
        }
        super.onPause();
    }

    private void waitForForeground(long maxMs) {
        long deadline = System.currentTimeMillis() + maxMs;
        synchronized (resumeLock) {
            while (!activityResumed) {
                long rem = deadline - System.currentTimeMillis();
                if (rem <= 0) break;
                try {
                    resumeLock.wait(rem);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
    }

    private HttpURLConnection openNetworkConnection(URL url) throws IOException {
        try {
            ConnectivityManager cm = (ConnectivityManager) getApplicationContext().getSystemService(CONNECTIVITY_SERVICE);
            if (cm != null && Build.VERSION.SDK_INT >= 23) {
                Network active = cm.getActiveNetwork();
                if (active != null) {
                    return (HttpURLConnection) active.openConnection(url);
                }
            }
        } catch (Exception ignored) {
        }
        return (HttpURLConnection) url.openConnection();
    }

    private static final class FormHttpResult {
        final int code;
        final String body;
        FormHttpResult(int code, String body) { this.code = code; this.body = body; }
    }

    /**
     * Posts a form payload with retry/backoff on transient DNS/network errors (e.g. Android blocking
     * background UID DNS right as the app resumes from the system browser during OAuth).
     */
    private FormHttpResult postFormWithRetry(String urlStr, byte[] bodyBytes, int maxAttempts) throws IOException {
        final long[] delaysMs = new long[]{300L, 500L, 800L, 1200L, 1500L, 2000L, 2500L};
        IOException lastIo = null;
        for (int attempt = 0; attempt < Math.max(1, maxAttempts); attempt++) {
            HttpURLConnection conn = null;
            try {
                conn = openNetworkConnection(new URL(urlStr));
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bodyBytes);
                }
                int respCode = conn.getResponseCode();
                String respText = readStreamAll(respCode >= 200 && respCode < 300 ? conn.getInputStream() : conn.getErrorStream());
                return new FormHttpResult(respCode, respText);
            } catch (IOException ioEx) {
                lastIo = ioEx;
                if (attempt + 1 >= maxAttempts) break;
                long waitMs = delaysMs[Math.min(attempt, delaysMs.length - 1)];
                try {
                    Thread.sleep(waitMs);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
        }
        throw lastIo != null ? lastIo : new IOException("Network request failed.");
    }

    @Override
    protected void onDestroy() {
        closeQuietly(activeOAuthServer);
        activeOAuthServer = null;
        httpPool.shutdownNow();
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOAuthIntent(intent);
        handleWidgetIntent(intent);
    }

    private static String widgetEventName(String type) {
        if ("open".equals(type)) return "widgetOpenNote";
        if ("phone".equals(type)) return "widgetPhoneAction";
        return "widgetPickNote";
    }

    /** Home-screen widget taps: open the bound note, or let the user pick a note for an empty widget. */
    private void handleWidgetIntent(Intent intent) {
        if (intent == null) return;
        // A location line tapped in the widget: the map app, without opening the note
        if (intent.hasExtra(NoteWidgetProvider.EXTRA_GEO)) {
            String g = intent.getStringExtra(NoteWidgetProvider.EXTRA_GEO);
            intent.removeExtra(NoteWidgetProvider.EXTRA_GEO);
            intent.removeExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE);
            try {
                String[] parts = (g == null ? "" : g).split("\n", 2);
                String[] ll = parts[0].split(",");
                double lat = Double.parseDouble(ll[0].trim()), lng = Double.parseDouble(ll[1].trim());
                if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
                    boolean wasHidden = !webAppReady;
                    String pos = String.format(Locale.US, "%.6f,%.6f", lat, lng);
                    String label = parts.length > 1 ? parts[1].trim() : "";
                    boolean ok = startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + pos + "?q=" + pos + (label.isEmpty() ? "" : "(" + Uri.encode(label) + ")"))));
                    if (!ok) ok = startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/search/?api=1&query=" + pos)));
                    if (ok && wasHidden) moveTaskToBack(true);
                }
            } catch (Exception ignored) {}
            return;
        }
        // A link line tapped in the home-screen widget: open it in the browser (only http/https addresses)
        if (intent.hasExtra(NoteWidgetProvider.EXTRA_OPEN_URL)) {
            String url = intent.getStringExtra(NoteWidgetProvider.EXTRA_OPEN_URL);
            intent.removeExtra(NoteWidgetProvider.EXTRA_OPEN_URL);
            intent.removeExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE);
            if (url != null && url.matches("(?i)^https?://.+")) {
                boolean wasHidden = !webAppReady;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    if (wasHidden) moveTaskToBack(true);
                } catch (Exception ignored) {}
            }
            return;
        }
        try {
            JSONObject action = null;
            if (intent.hasExtra(NoteWidgetProvider.EXTRA_PHONE)) {
                // a contact number tapped in the widget: the app asks call / SMS / WhatsApp / Signal
                String[] parts = String.valueOf(intent.getStringExtra(NoteWidgetProvider.EXTRA_PHONE)).split("\n", 2);
                action = new JSONObject().put("type", "phone").put("phone", parts[0]).put("name", parts.length > 1 ? parts[1] : "");
                intent.removeExtra(NoteWidgetProvider.EXTRA_PHONE);
                intent.removeExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE);
            } else if (intent.hasExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE)) {
                action = new JSONObject().put("type", "open").put("noteId", intent.getStringExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE));
                intent.removeExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE);
            } else if (intent.hasExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET)) {
                action = new JSONObject().put("type", "pick").put("widgetId", intent.getIntExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET, -1));
                intent.removeExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET);
            }
            if (action == null) return;
            if (!webAppReady) { pendingWidgetAction = action.toString(); return; }
            String evt = widgetEventName(action.optString("type"));
            String js = "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('" + evt + "', " + action.toString() + ");";
            webView.post(() -> webView.evaluateJavascript(js, null));
        } catch (Exception ignored) {
        }
    }

    private void handleOAuthIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri data = intent.getData();
        if ("bytenotes".equals(data.getScheme())) {
            if ("1".equals(data.getQueryParameter("done"))) {
                deliverPendingOAuthResult();
                return;
            }
            // JSON-quoted (escapes \ " and control characters): a crafted bytenotes:// link cannot break out of the string
            final String quoted = escapeJsPayload(org.json.JSONObject.quote(data.toString()));
            webView.post(() -> webView.evaluateJavascript(
                    "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('oauthCallback', {url:" + quoted + "});",
                    null
            ));
        }
    }

    private static void closeQuietly(ServerSocket s) {
        if (s != null) {
            try { s.close(); } catch (Exception ignored) {}
        }
    }

    private static void closeQuietly(Socket s) {
        if (s != null) {
            try { s.close(); } catch (Exception ignored) {}
        }
    }

    private static ServerSocket bindLoopbackServer() throws IOException {
        InetAddress lo = InetAddress.getByName("127.0.0.1");
        try {
            ServerSocket s = new ServerSocket();
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(lo, PREFERRED_OAUTH_PORT), 8);
            return s;
        } catch (IOException busy) {
            ServerSocket s = new ServerSocket();
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(lo, 0), 8);
            return s;
        }
    }

    private static String base64Url(byte[] raw) {
        return Base64.encodeToString(raw, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static String randomHex(int numBytes) {
        byte[] b = new byte[numBytes];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder(numBytes * 2);
        for (byte v : b) sb.append(String.format("%02x", v & 0xff));
        return sb.toString();
    }

    private static Map<String, String> parseQueryParams(String query) {
        Map<String, String> map = new HashMap<>();
        if (query == null || query.isEmpty()) return map;
        for (String pair : query.split("&")) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            try {
                String k = URLDecoder.decode(eq >= 0 ? pair.substring(0, eq) : pair, "UTF-8");
                String v = eq >= 0 ? URLDecoder.decode(pair.substring(eq + 1), "UTF-8") : "";
                map.put(k, v);
            } catch (Exception ignored) {}
        }
        return map;
    }

    private static byte[] readStreamAllBytes(InputStream is) throws IOException {
        if (is == null) return new byte[0];
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
        return bos.toByteArray();
    }

    private static String readStreamAll(InputStream is) throws IOException {
        return new String(readStreamAllBytes(is), StandardCharsets.UTF_8);
    }

    private static String escapeHtml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&#39;");
    }

    private static String escapeJsPayload(String json) {
        if (json == null) return "{}";
        return json.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private static void writeHttpResponse(OutputStream out, int code, String statusText, String contentType, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        String headers = "HTTP/1.1 " + code + " " + statusText + "\r\n" +
                "Content-Type: " + contentType + "\r\n" +
                "Content-Length: " + bytes.length + "\r\n" +
                "Cache-Control: no-store\r\n" +
                "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        if (bytes.length > 0) out.write(bytes);
        out.flush();
    }

    private void deliverPendingOAuthResult() {
        String payload = pendingOAuthResultJson;
        if (payload == null || payload.isEmpty() || webView == null || !webAppReady) return;
        pendingOAuthResultJson = "";
        String safePayload = escapeJsPayload(payload);
        webView.post(() -> webView.evaluateJavascript(
                "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('androidOAuthResult', " + safePayload + ");",
                null
        ));
    }

    private void dispatchOAuthResult(String reqId, boolean ok, String accessToken, long expiresIn, String error) {
        if (!reqId.equals(activeOAuthReqId)) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("reqId", reqId);
            obj.put("ok", ok);
            if (ok) {
                obj.put("access_token", accessToken != null ? accessToken : "");
                obj.put("expires_in", expiresIn > 0 ? expiresIn : 3500L);
            } else {
                obj.put("error", error != null ? error : "Google OAuth failed");
            }
            pendingOAuthResultJson = obj.toString();
            runOnUiThread(this::deliverPendingOAuthResult);
        } catch (Exception ignored) {}
    }

    private static String normalizeOAuthCredential(String raw, boolean lowercase) {
        if (raw == null || raw.isEmpty()) return "";
        String cleaned = raw.replaceAll("[\\s\\u200B-\\u200D\\uFEFF\\u2060]+", "");
        cleaned = cleaned.replaceAll("^['\"\\u201C\\u201D\\u2018\\u2019]+|['\"\\u201C\\u201D\\u2018\\u2019]+$", "");
        if (lowercase) {
            cleaned = cleaned.replaceFirst("(?i)^(?:https?:)?//", "").replaceFirst("/+$", "");
        }
        return lowercase ? cleaned.toLowerCase(Locale.ROOT) : cleaned;
    }

    private void showAuthSuccessNotification() {
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return;
            }
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            String chId = "bytenotes_auth";
            SharedPreferences uiSp = getApplicationContext().getSharedPreferences(UI_PREFS, MODE_PRIVATE);
            String appLang = uiSp.getString("appLang", "");
            boolean isTr = "tr".equalsIgnoreCase(appLang) || (appLang.isEmpty() && "tr".equalsIgnoreCase(Locale.getDefault().getLanguage()));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                        chId,
                        isTr ? "Byte Notes Giriş" : "Byte Notes Sign-In",
                        NotificationManager.IMPORTANCE_HIGH
                );
                nm.createNotificationChannel(ch);
            }
            Intent tapIntent = new Intent(this, MainActivity.class);
            tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, 2001, tapIntent, piFlags);
            NotificationCompat.Builder b = new NotificationCompat.Builder(this, chId)
                    .setSmallIcon(R.drawable.ic_stat_bytenotes)
                    .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
                    .setColor(0xFF2563EB)
                    .setContentTitle("Byte Notes")
                    .setContentText(isTr ? "Giriş başarılı — Uygulamaya dönmek için dokunun." : "Sign-in successful — Tap to return to Byte Notes.")
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setContentIntent(pi)
                    .setAutoCancel(true);
            nm.notify(2001, b.build());
        } catch (Exception ignored) {
        }
    }

    private void startAndroidOAuthLoopback(String reqId, String clientId, String scopes, String clientSecret) {
        activeOAuthReqId = reqId != null ? reqId : "";
        closeQuietly(activeOAuthServer);
        activeOAuthServer = null;

        final String cleanClientId = normalizeOAuthCredential(clientId, true);
        final String cleanSecret = BuiltinGoogle.secretFor(cleanClientId, normalizeOAuthCredential(clientSecret, false));
        if (cleanClientId.startsWith("gocspx-") || cleanSecret.toLowerCase(Locale.ROOT).endsWith(".apps.googleusercontent.com")) {
            dispatchOAuthResult(activeOAuthReqId, false, "", 0, "Client ID and Client Secret appear to be swapped.");
            return;
        }
        if (cleanClientId.isEmpty() || !cleanClientId.endsWith(".apps.googleusercontent.com") || cleanClientId.length() <= ".apps.googleusercontent.com".length()) {
            dispatchOAuthResult(activeOAuthReqId, false, "", 0, "Invalid Google OAuth Client ID format. It must end with .apps.googleusercontent.com.");
            return;
        }

        Thread t = new Thread(() -> {
            ServerSocket srv = null;
            try {
                srv = bindLoopbackServer();
                activeOAuthServer = srv;
                srv.setSoTimeout(180_000);
                int port = srv.getLocalPort();
                String redirectUri = "http://127.0.0.1:" + port + "/callback";

                byte[] verifierRaw = new byte[32];
                new SecureRandom().nextBytes(verifierRaw);
                String codeVerifier = base64Url(verifierRaw);
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(codeVerifier.getBytes(StandardCharsets.US_ASCII));
                String codeChallenge = base64Url(digest);
                String expectedState = randomHex(16);

                String authUrl = "https://accounts.google.com/o/oauth2/v2/auth" +
                        "?client_id=" + URLEncoder.encode(cleanClientId, "UTF-8") +
                        "&redirect_uri=" + URLEncoder.encode(redirectUri, "UTF-8") +
                        "&response_type=code" +
                        "&scope=" + URLEncoder.encode(scopes != null ? scopes : "", "UTF-8") +
                        "&state=" + URLEncoder.encode(expectedState, "UTF-8") +
                        "&code_challenge=" + URLEncoder.encode(codeChallenge, "UTF-8") +
                        "&code_challenge_method=S256" +
                        "&access_type=offline&prompt=" + URLEncoder.encode("select_account consent", "UTF-8");

                runOnUiThread(() -> {
                    try {
                        Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
                        startActivity(browser);
                    } catch (Exception firstEx) {
                        try {
                            Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(authUrl));
                            browser.addCategory(Intent.CATEGORY_BROWSABLE);
                            startActivity(browser);
                        } catch (Exception ex) {
                            closeQuietly(activeOAuthServer);
                            dispatchOAuthResult(activeOAuthReqId, false, "", 0, "Could not open system browser: " + ex.getMessage());
                        }
                    }
                });

                long deadline = System.currentTimeMillis() + 180_000L;
                Map<String, String> cbParams = null;
                Socket callbackClient = null;

                while (System.currentTimeMillis() < deadline) {
                    Socket client = srv.accept();
                    try {
                        client.setSoTimeout(5000);
                        BufferedReader br = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.US_ASCII));
                        String reqLine = br.readLine();
                        String hdr;
                        while ((hdr = br.readLine()) != null && !hdr.isEmpty()) {}
                        if (reqLine == null || reqLine.trim().isEmpty()) {
                            closeQuietly(client);
                            continue;
                        }
                        String[] parts = reqLine.split(" ");
                        String rawTarget = parts.length >= 2 ? parts[1] : "/";
                        int qIdx = rawTarget.indexOf('?');
                        String path = qIdx >= 0 ? rawTarget.substring(0, qIdx) : rawTarget;
                        if (!"/callback".equals(path)) {
                            writeHttpResponse(client.getOutputStream(), 404, "Not Found", "text/plain; charset=utf-8", "");
                            closeQuietly(client);
                            continue;
                        }
                        String query = qIdx >= 0 ? rawTarget.substring(qIdx + 1) : "";
                        cbParams = parseQueryParams(query);
                        callbackClient = client;
                        break;
                    } catch (Exception perSock) {
                        closeQuietly(client);
                    }
                }

                if (cbParams == null || callbackClient == null) {
                    dispatchOAuthResult(activeOAuthReqId, false, "", 0, "Google sign-in timed out.");
                    return;
                }

                String returnedState = cbParams.getOrDefault("state", "");
                String oauthErr = cbParams.getOrDefault("error", "");
                String code = cbParams.getOrDefault("code", "");
                boolean stateValid = !returnedState.isEmpty() && expectedState.equals(returnedState);

                String token = "";
                long expiresIn = 3500L;
                String failMsg = "";
                String returnIntentUri = "intent://oauth/callback?done=1#Intent;scheme=bytenotes;package=com.bytenotes.app;end";

                if (!stateValid) {
                    failMsg = "OAuth state mismatch (CSRF protection triggered).";
                } else if (code.isEmpty()) {
                    failMsg = "Google OAuth failed: " + (oauthErr.isEmpty() ? "no authorization code returned." : oauthErr);
                }

                // Respond to the browser FIRST so it immediately hands focus back to Byte Notes via bytenotes://.
                // On modern Android, backgrounded apps have DNS/network restricted; exchanging the OAuth code
                // before returning to foreground frequently triggers UnknownHostException for oauth2.googleapis.com.
                String htmlHead = "<!doctype html><html lang='tr'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Byte Notes</title></head>";
                String html = failMsg.isEmpty()
                        ? htmlHead + "<body style='font-family:sans-serif;background:#141920;color:#eef2f7;padding:32px;text-align:center;'>"
                          + "<h3>Byte Notes</h3><p>Google ile giri&#351; tamamland&#305; / Signed in! Uygulamaya d&ouml;n&uuml;l&uuml;yor...</p>"
                          + "<p><a href='" + returnIntentUri + "' style='display:inline-block;margin-top:12px;padding:12px 20px;border-radius:10px;background:#3b82f6;color:#fff;text-decoration:none;font-weight:600;'>Byte Notes&#39;a D&ouml;n / Return</a></p>"
                          + "<p><a href='bytenotes://oauth/callback?done=1' style='color:#93c5fd;font-size:13px;'>bytenotes://oauth/callback?done=1</a></p>"
                          + "<script>setTimeout(function(){location.href='bytenotes://oauth/callback?done=1';},80);</script></body></html>"
                        : htmlHead + "<body style='font-family:sans-serif;background:#141920;color:#fca5a5;padding:32px;text-align:center;'>"
                          + "<h3>Google OAuth</h3><p>" + escapeHtml(failMsg) + "</p>"
                          + "<p style='color:#9aa4b2;font-size:12px;'>redirect_uri: " + escapeHtml(redirectUri) + "</p>"
                          + "<p><a href='" + returnIntentUri + "' style='display:inline-block;margin-top:12px;padding:12px 20px;border-radius:10px;background:#374151;color:#fff;text-decoration:none;'>Byte Notes&#39;a D&ouml;n / Return</a></p>"
                          + "</body></html>";
                try {
                    writeHttpResponse(callbackClient.getOutputStream(), 200, "OK", "text/html; charset=utf-8", html);
                } finally {
                    closeQuietly(callbackClient);
                }

                if (failMsg.isEmpty()) {
                    // Wait briefly for MainActivity to come back to foreground so Android lifts background DNS blocks.
                    waitForForeground(3000L);

                    StringBuilder form = new StringBuilder();
                    form.append("client_id=").append(URLEncoder.encode(cleanClientId, "UTF-8"));
                    form.append("&code=").append(URLEncoder.encode(code, "UTF-8"));
                    form.append("&code_verifier=").append(URLEncoder.encode(codeVerifier, "UTF-8"));
                    form.append("&redirect_uri=").append(URLEncoder.encode(redirectUri, "UTF-8"));
                    form.append("&grant_type=authorization_code");
                    if (!cleanSecret.isEmpty()) {
                        form.append("&client_secret=").append(URLEncoder.encode(cleanSecret, "UTF-8"));
                    }

                    byte[] bodyBytes = form.toString().getBytes(StandardCharsets.UTF_8);
                    FormHttpResult res = postFormWithRetry("https://oauth2.googleapis.com/token", bodyBytes, 8);
                    int respCode = res.code;
                    String respText = res.body;
                    if (respCode >= 200 && respCode < 300) {
                        JSONObject tj = new JSONObject(respText);
                        token = tj.optString("access_token", "");
                        expiresIn = tj.optLong("expires_in", 3500L);
                        if (token.isEmpty()) {
                            failMsg = "Token response missing access_token.";
                        } else {
                            long expMs = System.currentTimeMillis() + (expiresIn > 0 ? expiresIn : 3500L) * 1000L;
                            SharedPreferences.Editor ed = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE)
                                    .edit()
                                    .putString("accessToken", token)
                                    .putLong("tokenExpiry", expMs)
                                    .putString("clientId", cleanClientId);
                            // the built-in client's secret is never stored (it is filled in again for every request)
                            if (BuiltinGoogle.isBuiltin(cleanClientId)) ed.remove("clientSecret");
                            else if (!cleanSecret.isEmpty()) ed.putString("clientSecret", cleanSecret);
                            // Offline access: keep the refresh token (app-private, never given to the WebView) so the
                            // 1-hour access token is renewed silently instead of the session ending with 401
                            String refresh = tj.optString("refresh_token", "");
                            if (!refresh.isEmpty()) ed.putString("refreshToken", refresh).putString("refreshClientId", cleanClientId);
                            ed.commit();
                            showAuthSuccessNotification();
                        }
                    } else {
                        failMsg = "Token exchange failed (" + respCode + "): " + respText + " (redirect_uri: " + redirectUri + ")";
                    }
                }

                if (failMsg.isEmpty()) {
                    dispatchOAuthResult(reqId != null ? reqId : "", true, token, expiresIn, "");
                } else {
                    dispatchOAuthResult(reqId != null ? reqId : "", false, "", 0, failMsg);
                }
            } catch (SocketTimeoutException te) {
                dispatchOAuthResult(reqId != null ? reqId : "", false, "", 0, "Google sign-in timed out after 3 minutes.");
            } catch (Exception ex) {
                if (reqId != null && reqId.equals(activeOAuthReqId)) {
                    dispatchOAuthResult(reqId, false, "", 0, ex.getMessage() != null ? ex.getMessage() : "Google OAuth failed.");
                }
            } finally {
                closeQuietly(srv);
                if (activeOAuthServer == srv) activeOAuthServer = null;
            }
        }, "bn-android-oauth");
        t.setDaemon(true);
        t.start();
    }

    private void pushSafeInsetsToWeb() {
        if (!webAppReady || webView == null) return;
        final String js = "window.BN_SET_SAFE_INSETS && window.BN_SET_SAFE_INSETS("
                + safeInsetTopCss + "," + safeInsetBottomCss + "," + safeInsetLeftCss + "," + safeInsetRightCss + ");";
        webView.post(() -> {
            try { webView.evaluateJavascript(js, null); } catch (Exception ignored) {}
        });
    }

    private void setStatusBarAppearance(boolean dark) {
        if (lastAppliedDarkStatusBar != null && lastAppliedDarkStatusBar == dark) return;
        lastAppliedDarkStatusBar = dark;
        try {
            getApplicationContext().getSharedPreferences(UI_PREFS, MODE_PRIVATE)
                    .edit().putBoolean("lastDarkTheme", dark).apply();
        } catch (Exception ignored) {}
        runOnUiThread(() -> {
            if (webView != null) {
                int bg = dark ? 0xFF141920 : 0xFFEEF2F7;
                webView.setBackgroundColor(bg);
                if (webView.getParent() instanceof View) ((View) webView.getParent()).setBackgroundColor(bg);
            }
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(!dark);
                controller.setAppearanceLightNavigationBars(!dark);
            }
        });
    }

    private class AndroidBridge {
        // Attachment menu > Location: the answer comes back as an "androidLocation" event with this request id
        @JavascriptInterface
        public void requestLocation(String reqId) {
            runOnUiThread(() -> {
                pendingLocationReqId = reqId == null ? "" : reqId;
                boolean fine = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                boolean coarse = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
                if (fine || coarse) fetchLocation();
                else ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 1003);
            });
        }

        // A tapped contact number: kind = call | sms | wa_msg | wa_call | signal_msg | signal_call, number = international digits
        @JavascriptInterface
        public void phoneAction(String reqId, String kind, String number) {
            final String digits = number == null ? "" : number.replaceAll("[^0-9]", "");
            final String k = kind == null ? "" : kind;
            runOnUiThread(() -> {
                if (digits.length() < 5) { sendPhoneResult(reqId, false, ""); return; }
                boolean needsContacts = ("wa_call".equals(k) || "signal_call".equals(k))
                        && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED;
                if (needsContacts) {
                    pendingPhoneReqId = reqId == null ? "" : reqId; pendingPhoneKind = k; pendingPhoneNumber = digits;
                    ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.READ_CONTACTS}, 1004);
                    return;
                }
                runPhoneAction(reqId, k, digits);
            });
        }

        // A tapped location line: Google Maps or another installed map app (the phone asks which one when there are several)
        @JavascriptInterface
        public void openGeo(double lat, double lng, String label) {
            runOnUiThread(() -> {
                String ll = String.format(Locale.US, "%.6f,%.6f", lat, lng);
                String q = ll + (label == null || label.trim().isEmpty() ? "" : "(" + Uri.encode(label.trim()) + ")");
                if (!startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + ll + "?q=" + q))))
                    startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/search/?api=1&query=" + ll)));
            });
        }

        // Attachment menu > Contact: the system contact picker; the answer comes back as an "androidContact" event
        @JavascriptInterface
        public void pickContact(String reqId) {
            runOnUiThread(() -> {
                pendingContactReqId = reqId == null ? "" : reqId;
                try {
                    contactPickerLauncher.launch(new Intent(Intent.ACTION_PICK, android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI));
                } catch (Exception e) {
                    JSONObject o = new JSONObject();
                    try { o.put("reqId", pendingContactReqId); o.put("ok", false); o.put("error", "unavailable"); } catch (Exception ignored) {}
                    pendingContactReqId = "";
                    dispatchToWeb("androidContact", o);
                }
            });
        }

        // Very light touch feedback: "tick" for buttons and slider steps, "grab" when a slider or card is picked up
        @JavascriptInterface
        public void haptic(String kind) {
            try {
                android.os.Vibrator vib;
                if (Build.VERSION.SDK_INT >= 31) {
                    android.os.VibratorManager vm = (android.os.VibratorManager) getSystemService(VIBRATOR_MANAGER_SERVICE);
                    vib = vm == null ? null : vm.getDefaultVibrator();
                } else {
                    vib = (android.os.Vibrator) getSystemService(VIBRATOR_SERVICE);
                }
                if (vib == null || !vib.hasVibrator()) return;
                boolean grab = "grab".equals(kind);
                if (Build.VERSION.SDK_INT >= 30 && vib.areAllPrimitivesSupported(android.os.VibrationEffect.Composition.PRIMITIVE_TICK)) {
                    vib.vibrate(android.os.VibrationEffect.startComposition()
                            .addPrimitive(android.os.VibrationEffect.Composition.PRIMITIVE_TICK, grab ? 0.45f : 0.2f).compose());
                } else if (Build.VERSION.SDK_INT >= 29) {
                    vib.vibrate(android.os.VibrationEffect.createPredefined(android.os.VibrationEffect.EFFECT_TICK));
                } else if (Build.VERSION.SDK_INT >= 26) {
                    int amp = vib.hasAmplitudeControl() ? (grab ? 60 : 30) : android.os.VibrationEffect.DEFAULT_AMPLITUDE;
                    vib.vibrate(android.os.VibrationEffect.createOneShot(grab ? 8 : 4, amp));
                } else {
                    vib.vibrate(grab ? 8 : 4);
                }
            } catch (Exception ignored) { }
        }

        // Clipboard for the to-do list's Copy / Paste buttons (the WebView's clipboard API cannot read on Android)
        @JavascriptInterface
        public String readClipboardText() {
            final String[] out = { "" };
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(() -> {
                try {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) {
                        CharSequence cs = cm.getPrimaryClip().getItemAt(0).coerceToText(MainActivity.this);
                        out[0] = cs == null ? "" : cs.toString();
                    }
                } catch (Exception ignored) { }
                latch.countDown();
            });
            try { latch.await(2, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            return out[0];
        }

        @JavascriptInterface
        public boolean writeClipboardText(String text) {
            runOnUiThread(() -> {
                try {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("Byte Notes", text == null ? "" : text));
                } catch (Exception ignored) { }
            });
            return true;
        }

        @JavascriptInterface
        public String getWidgetNoteIds() {
            return NoteWidgetProvider.boundNoteIdsJson(MainActivity.this);
        }

        @JavascriptInterface
        public void updateWidgets(String json) {
            NoteWidgetProvider.saveSync(getApplicationContext(), json != null ? json : "{}");
        }

        @JavascriptInterface
        public void setWidgetNote(int widgetId, String noteId) {
            if (widgetId >= 0 && noteId != null && !noteId.isEmpty()) NoteWidgetProvider.setWidgetNote(getApplicationContext(), widgetId, noteId);
        }

        @JavascriptInterface
        public boolean requestPinWidget(String noteId) {
            if (noteId == null || noteId.isEmpty()) return false;
            try {
                return NoteWidgetProvider.requestPin(MainActivity.this, noteId);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean removeWidgetForNote(String noteId) {
            if (noteId == null || noteId.isEmpty()) return false;
            try {
                return NoteWidgetProvider.removeWidgetsForNote(getApplicationContext(), noteId);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String takePendingWidgetAction() {
            webAppReady = true;
            String a = pendingWidgetAction;
            pendingWidgetAction = "";
            deliverPendingOAuthResult();
            return a;
        }

        @JavascriptInterface
        public String getBuiltinGoogleClientId() {
            return BuiltinGoogle.clientId();
        }

        @JavascriptInterface
        public void startGoogleOAuth(String reqId, String clientId, String scopes, String clientSecret) {
            startAndroidOAuthLoopback(reqId, clientId != null ? clientId : "", scopes != null ? scopes : "", clientSecret != null ? clientSecret : "");
        }

        @JavascriptInterface
        public String consumePendingOAuthResult() {
            String payload = pendingOAuthResultJson;
            pendingOAuthResultJson = "";
            return payload != null ? payload : "";
        }

        @JavascriptInterface
        public void httpFetch(String reqId, String reqJson) {
            final String safeId = reqId != null ? reqId : "";
            httpPool.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    out.put("reqId", safeId);
                    JSONObject req = new JSONObject(reqJson != null ? reqJson : "{}");
                    String url = req.optString("url", "");
                    String method = req.optString("method", "GET").toUpperCase();
                    String responseType = req.optString("responseType", "text");

                    int status = 0;
                    byte[] rawBytes = new byte[0];
                    for (int attempt = 0; attempt < 3; attempt++) {
                        HttpURLConnection conn = null;
                        try {
                            conn = openNetworkConnection(new URL(url));
                            conn.setRequestMethod(method);
                            conn.setConnectTimeout(20000);
                            conn.setReadTimeout(45000);
                            conn.setInstanceFollowRedirects(true);

                            JSONObject hdrs = req.optJSONObject("headers");
                            if (hdrs != null) {
                                Iterator<String> it = hdrs.keys();
                                while (it.hasNext()) {
                                    String k = it.next();
                                    conn.setRequestProperty(k, hdrs.optString(k, ""));
                                }
                            }

                            if ("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method)) {
                                conn.setDoOutput(true);
                                byte[] outBytes;
                                if (!req.isNull("bodyBase64")) {
                                    String b64 = req.optString("bodyBase64", "");
                                    outBytes = b64.isEmpty() ? new byte[0] : Base64.decode(b64, Base64.DEFAULT);
                                } else if (!req.isNull("body")) {
                                    outBytes = req.optString("body", "").getBytes(StandardCharsets.UTF_8);
                                } else {
                                    outBytes = new byte[0];
                                }
                                conn.setFixedLengthStreamingMode(outBytes.length);
                                try (OutputStream os = conn.getOutputStream()) {
                                    if (outBytes.length > 0) os.write(outBytes);
                                }
                            }

                            status = conn.getResponseCode();
                            int maxBytes = req.optInt("maxBytes", 0);
                            java.io.InputStream rs = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
                            // link previews only need the start of a page (title, icon)
                            rawBytes = maxBytes > 0 ? readStreamLimited(rs, maxBytes) : readStreamAllBytes(rs);
                            break;
                        } catch (UnknownHostException uhe) {
                            if (attempt >= 2) throw uhe;
                            try { Thread.sleep(400L * (attempt + 1)); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); throw uhe; }
                        } finally {
                            if (conn != null) {
                                try { conn.disconnect(); } catch (Exception ignored) {}
                            }
                        }
                    }
                    String body = "base64".equals(responseType)
                            ? Base64.encodeToString(rawBytes, Base64.NO_WRAP)
                            : new String(rawBytes, StandardCharsets.UTF_8);
                    out.put("status", status);
                    out.put("ok", status >= 200 && status < 300);
                    out.put("body", body);
                } catch (Exception ex) {
                    try {
                        out.put("status", 0);
                        out.put("ok", false);
                        String msg = ex.getMessage() != null ? ex.getMessage() : "Android HTTP fetch failed";
                        out.put("error", msg);
                        out.put("body", msg);
                    } catch (Exception ignored) {}
                }
                String safePayload = escapeJsPayload(out.toString());
                if (webView != null) {
                    webView.post(() -> webView.evaluateJavascript(
                            "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('androidHttpResult', " + safePayload + ");",
                            null
                    ));
                }
            });
        }

        // Renews the Google access token with the stored refresh token; answers through androidOAuthResult
        @JavascriptInterface
        public void refreshGoogleToken(String reqId, String clientId, String clientSecret) {
            final String safeId = reqId != null ? reqId : "";
            httpPool.execute(() -> {
                JSONObject out = new JSONObject();
                try {
                    out.put("reqId", safeId);
                    SharedPreferences sp = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE);
                    String refresh = sp.getString("refreshToken", "");
                    String savedClient = sp.getString("refreshClientId", "");
                    String cid = normalizeOAuthCredential(clientId, true);
                    if (cid.isEmpty()) cid = normalizeOAuthCredential(!savedClient.isEmpty() ? savedClient : sp.getString("clientId", ""), true);
                    String secret = normalizeOAuthCredential(clientSecret, false);
                    if (secret.isEmpty()) secret = normalizeOAuthCredential(sp.getString("clientSecret", ""), false);
                    secret = BuiltinGoogle.secretFor(cid, secret);
                    if (refresh.isEmpty() || cid.isEmpty() || (!savedClient.isEmpty() && !savedClient.equals(cid))) {
                        out.put("ok", false);
                        out.put("error", "no_refresh_token");
                    } else {
                        StringBuilder form = new StringBuilder();
                        form.append("client_id=").append(URLEncoder.encode(cid, "UTF-8"));
                        form.append("&refresh_token=").append(URLEncoder.encode(refresh, "UTF-8"));
                        form.append("&grant_type=refresh_token");
                        if (!secret.isEmpty()) form.append("&client_secret=").append(URLEncoder.encode(secret, "UTF-8"));
                        FormHttpResult res = postFormWithRetry("https://oauth2.googleapis.com/token", form.toString().getBytes(StandardCharsets.UTF_8), 5);
                        int code = res.code;
                        String text = res.body;
                        if (code >= 200 && code < 300) {
                            JSONObject tj = new JSONObject(text);
                            String token = tj.optString("access_token", "");
                            long expiresIn = tj.optLong("expires_in", 3500L);
                            if (token.isEmpty()) {
                                out.put("ok", false);
                                out.put("error", "Token refresh returned no access_token.");
                            } else {
                                SharedPreferences.Editor ed = sp.edit().putString("accessToken", token)
                                        .putLong("tokenExpiry", System.currentTimeMillis() + (expiresIn > 0 ? expiresIn : 3500L) * 1000L);
                                String newRefresh = tj.optString("refresh_token", "");
                                if (!newRefresh.isEmpty()) ed.putString("refreshToken", newRefresh);
                                ed.commit();
                                out.put("ok", true);
                                out.put("access_token", token);
                                out.put("expires_in", expiresIn > 0 ? expiresIn : 3500L);
                            }
                        } else {
                            // invalid_grant: revoked or expired (OAuth app in "Testing" -> 7 days): sign in again
                            if (text != null && text.contains("invalid_grant")) sp.edit().remove("refreshToken").remove("refreshClientId").commit();
                            out.put("ok", false);
                            out.put("error", "Token refresh failed (" + code + "): " + text);
                        }
                    }
                } catch (Exception ex) {
                    try {
                        out.put("ok", false);
                        out.put("error", ex.getMessage() != null ? ex.getMessage() : "Token refresh failed");
                    } catch (Exception ignored) {}
                }
                String safePayload = escapeJsPayload(out.toString());
                if (webView != null) {
                    webView.post(() -> webView.evaluateJavascript(
                            "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('androidOAuthResult', " + safePayload + ");",
                            null
                    ));
                }
            });
        }

        @JavascriptInterface
        public void clearGoogleRefresh() {
            try {
                getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE).edit()
                        .remove("refreshToken").remove("refreshClientId").commit();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String loadOAuthSession() {
            try {
                SharedPreferences sp = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE);
                JSONObject o = new JSONObject();
                o.put("accessToken", sp.getString("accessToken", ""));
                o.put("tokenExpiry", sp.getLong("tokenExpiry", 0L));
                o.put("clientSecret", sp.getString("clientSecret", ""));
                String savedCid = sp.getString("clientId", "");
                if (savedCid.isEmpty()) savedCid = sp.getString("refreshClientId", "");
                o.put("clientId", savedCid);
                o.put("hasRefreshToken", !sp.getString("refreshToken", "").isEmpty());
                o.put("name", sp.getString("name", ""));
                o.put("email", sp.getString("email", ""));
                o.put("picture", sp.getString("picture", ""));
                o.put("spreadsheetId", sp.getString("spreadsheetId", ""));
                o.put("folderId", sp.getString("folderId", ""));
                return o.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void saveOAuthSession(String accessToken, long tokenExpiry) {
            try {
                if (accessToken == null || accessToken.isEmpty()) return;
                getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE).edit()
                        .putString("accessToken", accessToken)
                        .putLong("tokenExpiry", tokenExpiry)
                        .commit();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void clearOAuthSession() {
            try {
                getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE).edit()
                        .remove("accessToken")
                        .remove("tokenExpiry")
                        .remove("name")
                        .remove("email")
                        .remove("picture")
                        .remove("spreadsheetId")
                        .remove("folderId")
                        .commit();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void saveOAuthMeta(String metaJson) {
            try {
                if (metaJson == null || metaJson.isEmpty()) return;
                JSONObject m = new JSONObject(metaJson);
                SharedPreferences.Editor ed = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE).edit();
                String cid = m.optString("clientId", "");
                if (!cid.isEmpty()) ed.putString("clientId", cid);
                String name = m.optString("name", "");
                if (!name.isEmpty()) ed.putString("name", name);
                String email = m.optString("email", "");
                if (!email.isEmpty()) ed.putString("email", email);
                String picture = m.optString("picture", "");
                if (!picture.isEmpty()) ed.putString("picture", picture);
                String sheetId = m.optString("spreadsheetId", "");
                if (!sheetId.isEmpty()) ed.putString("spreadsheetId", sheetId);
                String folderId = m.optString("folderId", "");
                if (!folderId.isEmpty()) ed.putString("folderId", folderId);
                ed.commit();
                String lang = m.optString("lang", "");
                if (!lang.isEmpty()) {
                    getApplicationContext().getSharedPreferences(UI_PREFS, MODE_PRIVATE).edit()
                            .putString("appLang", lang).apply();
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void saveOAuthSecret(String clientSecret) {
            try {
                SharedPreferences.Editor ed = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE).edit();
                if (clientSecret == null || clientSecret.isEmpty()) {
                    ed.remove("clientSecret");
                } else {
                    ed.putString("clientSecret", clientSecret);
                }
                ed.commit();
            } catch (Exception ignored) {}
        }
        @JavascriptInterface
        public String getSafeInsets() {
            try {
                JSONObject o = new JSONObject();
                o.put("top", safeInsetTopCss);
                o.put("bottom", safeInsetBottomCss);
                o.put("left", safeInsetLeftCss);
                o.put("right", safeInsetRightCss);
                return o.toString();
            } catch (Exception e) {
                return "{\"top\":0,\"bottom\":0,\"left\":0,\"right\":0}";
            }
        }

        @JavascriptInterface
        public void setStatusBarTheme(boolean dark) {
            setStatusBarAppearance(dark);
        }

        @JavascriptInterface
        public void shareNote(String title, String text) {
            runOnUiThread(() -> {
                try {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "Byte Notes");
                    sendIntent.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                    startActivity(Intent.createChooser(sendIntent, title != null ? title : "Share Note"));
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void printNote(String title) {
            runOnUiThread(() -> {
                try {
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    if (pm == null || webView == null) return;
                    String jobName = (title != null && !title.trim().isEmpty()) ? title.trim() : "Byte Notes";
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
                    pm.print(jobName, adapter, new PrintAttributes.Builder().build());
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public String decodeImageToPng(String base64, String ext) {
            if (base64 == null || base64.isEmpty()) return "";
            try {
                byte[] raw = Base64.decode(base64, Base64.DEFAULT);
                Bitmap bmp = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    try {
                        ImageDecoder.Source src = ImageDecoder.createSource(java.nio.ByteBuffer.wrap(raw));
                        bmp = ImageDecoder.decodeBitmap(src);
                    } catch (Throwable ignored) {}
                }
                if (bmp == null) {
                    bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                }
                if (bmp == null) return "";
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
                bmp.recycle();
                return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Throwable ignored) {
                return "";
            }
        }

        // Same as saveDownloadFile, but with ready bytes (text in a chosen encoding such as Windows-1254 / OEM 857, or binary)
        @JavascriptInterface
        public boolean saveDownloadFileBase64(String filename, String base64, String mimeType) {
            try {
                String safeName = (filename == null || filename.trim().isEmpty()) ? "export.txt" : filename.replaceAll("[\\\\/:*?\"<>|]", "_");
                String safeMime = (mimeType == null || mimeType.trim().isEmpty()) ? "application/octet-stream" : mimeType;
                byte[] bytes = Base64.decode(base64 != null ? base64 : "", Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                            if (os != null) { os.write(bytes); os.flush(); return true; }
                        }
                    }
                    return false;
                }
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (dir != null && (dir.exists() || dir.mkdirs())) {
                    try (FileOutputStream fos = new FileOutputStream(new File(dir, safeName))) { fos.write(bytes); fos.flush(); return true; }
                }
                return false;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveDownloadFile(String filename, String content, String mimeType) {
            try {
                String safeName = (filename == null || filename.trim().isEmpty()) ? "export.txt" : filename.replaceAll("[\\\\/:*?\"<>|]", "_");
                String safeMime = (mimeType == null || mimeType.trim().isEmpty()) ? "text/plain" : mimeType;
                byte[] bytes = (content != null ? content : "").getBytes(StandardCharsets.UTF_8);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                            if (os != null) { os.write(bytes); os.flush(); return true; }
                        }
                    }
                }
                shareNote(safeName, content != null ? content : "");
                return true;
            } catch (Exception e) {
                try { shareNote(filename, content); return true; } catch (Exception ignored) { return false; }
            }
        }

        @JavascriptInterface
        public void showNotification(String title, String body) {
            runOnUiThread(() -> ReminderReceiver.postNotification(MainActivity.this, title, body, false, "", ""));
        }

        @JavascriptInterface
        public void syncReminders(String json) {
            try {
                ReminderReceiver.syncFromJson(getApplicationContext(), json);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public String getFiredReminders() {
            try {
                return ReminderReceiver.getFiredMapJson(getApplicationContext());
            } catch (Exception ignored) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33
                            && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void configureBackgroundSync(boolean enabled, int intervalHours, String spreadsheetId, String lang) {
            try {
                BackgroundSyncJobService.configure(getApplicationContext(), enabled, intervalHours, spreadsheetId, lang);
            } catch (Exception ignored) {
            }
        }
    }
}
