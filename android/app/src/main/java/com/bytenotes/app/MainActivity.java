package com.bytenotes.app;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends AppCompatActivity {

    private static final String OAUTH_PREFS = "bn_oauth_private";
    private static final int PREFERRED_OAUTH_PORT = 51823;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private volatile boolean webAppReady = false;
    private volatile String pendingWidgetAction = "";
    private volatile String pendingOAuthResultJson = "";
    private volatile ServerSocket activeOAuthServer = null;
    private volatile String activeOAuthReqId = "";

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

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new AndroidBridge(), "ByteNotesAndroid");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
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
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                filePickerLauncher.launch(Intent.createChooser(intent, "Import Notes"));
                return true;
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

        setStatusBarAppearance(true);
        webView.loadUrl("file:///android_asset/index.html");
        handleOAuthIntent(getIntent());
        handleWidgetIntent(getIntent());
    }

    @Override
    protected void onResume() {
        super.onResume();
        deliverPendingOAuthResult();
    }

    @Override
    protected void onDestroy() {
        closeQuietly(activeOAuthServer);
        activeOAuthServer = null;
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOAuthIntent(intent);
        handleWidgetIntent(intent);
    }

    /** Home-screen widget taps: open the bound note, or let the user pick a note for an empty widget. */
    private void handleWidgetIntent(Intent intent) {
        if (intent == null) return;
        try {
            JSONObject action = null;
            if (intent.hasExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE)) {
                action = new JSONObject().put("type", "open").put("noteId", intent.getStringExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE));
                intent.removeExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE);
            } else if (intent.hasExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET)) {
                action = new JSONObject().put("type", "pick").put("widgetId", intent.getIntExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET, -1));
                intent.removeExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET);
            }
            if (action == null) return;
            if (!webAppReady) { pendingWidgetAction = action.toString(); return; }
            String evt = "open".equals(action.optString("type")) ? "widgetOpenNote" : "widgetPickNote";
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
            String escaped = data.toString().replace("'", "\\'");
            webView.post(() -> webView.evaluateJavascript(
                    "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('oauthCallback', {url:'" + escaped + "'});",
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
            return new ServerSocket(PREFERRED_OAUTH_PORT, 8, lo);
        } catch (IOException busy) {
            return new ServerSocket(0, 8, lo);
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

    private static String readStreamAll(InputStream is) throws IOException {
        if (is == null) return "";
        BufferedReader r = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        char[] buf = new char[2048];
        int n;
        while ((n = r.read(buf)) != -1) sb.append(buf, 0, n);
        return sb.toString();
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
        webView.post(() -> webView.evaluateJavascript(
                "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('androidOAuthResult', " + payload + ");",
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

    private void startAndroidOAuthLoopback(String reqId, String clientId, String scopes, String clientSecret) {
        activeOAuthReqId = reqId != null ? reqId : "";
        closeQuietly(activeOAuthServer);
        activeOAuthServer = null;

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
                        "?client_id=" + URLEncoder.encode(clientId, "UTF-8") +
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
                        browser.addCategory(Intent.CATEGORY_BROWSABLE);
                        startActivity(browser);
                    } catch (Exception ex) {
                        closeQuietly(activeOAuthServer);
                        dispatchOAuthResult(activeOAuthReqId, false, "", 0, "Could not open system browser: " + ex.getMessage());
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

                if (!stateValid) {
                    failMsg = "OAuth state mismatch (CSRF protection triggered).";
                } else if (code.isEmpty()) {
                    failMsg = "Google OAuth failed: " + (oauthErr.isEmpty() ? "no authorization code returned." : oauthErr);
                } else {
                    StringBuilder form = new StringBuilder();
                    form.append("client_id=").append(URLEncoder.encode(clientId, "UTF-8"));
                    form.append("&code=").append(URLEncoder.encode(code, "UTF-8"));
                    form.append("&code_verifier=").append(URLEncoder.encode(codeVerifier, "UTF-8"));
                    form.append("&redirect_uri=").append(URLEncoder.encode(redirectUri, "UTF-8"));
                    form.append("&grant_type=authorization_code");
                    if (clientSecret != null && !clientSecret.trim().isEmpty()) {
                        form.append("&client_secret=").append(URLEncoder.encode(clientSecret.trim(), "UTF-8"));
                    }

                    HttpURLConnection conn = (HttpURLConnection) new URL("https://oauth2.googleapis.com/token").openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(20000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                    byte[] bodyBytes = form.toString().getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bodyBytes);
                    }
                    int respCode = conn.getResponseCode();
                    String respText = readStreamAll(respCode >= 200 && respCode < 300 ? conn.getInputStream() : conn.getErrorStream());
                    if (respCode >= 200 && respCode < 300) {
                        JSONObject tj = new JSONObject(respText);
                        token = tj.optString("access_token", "");
                        expiresIn = tj.optLong("expires_in", 3500L);
                        if (token.isEmpty()) failMsg = "Token response missing access_token.";
                    } else {
                        failMsg = "Token exchange failed (" + respCode + "): " + respText;
                    }
                }

                String html = failMsg.isEmpty()
                        ? "<!doctype html><html><body style='font-family:sans-serif;background:#141920;color:#eef2f7;padding:32px;text-align:center;'>"
                          + "<h3>Byte Notes</h3><p>Google ile giris tamamlandi / Signed in! Uygulamaya donuluyor...</p>"
                          + "<p><a href='bytenotes://oauth/callback?done=1' style='display:inline-block;margin-top:12px;padding:12px 20px;border-radius:10px;background:#3b82f6;color:#fff;text-decoration:none;font-weight:600;'>Byte Notes'a Don / Return</a></p>"
                          + "<script>setTimeout(function(){location.href='bytenotes://oauth/callback?done=1';},150);</script></body></html>"
                        : "<!doctype html><html><body style='font-family:sans-serif;background:#141920;color:#fca5a5;padding:32px;text-align:center;'>"
                          + "<h3>Google OAuth</h3><p>Giris tamamlanamadi. Byte Notes'a donebilirsiniz.</p>"
                          + "<p><a href='bytenotes://oauth/callback?done=1' style='display:inline-block;margin-top:12px;padding:12px 20px;border-radius:10px;background:#374151;color:#fff;text-decoration:none;'>Byte Notes'a Don / Return</a></p>"
                          + "</body></html>";
                try {
                    writeHttpResponse(callbackClient.getOutputStream(), 200, "OK", "text/html; charset=utf-8", html);
                } finally {
                    closeQuietly(callbackClient);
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

    private void setStatusBarAppearance(boolean dark) {
        runOnUiThread(() -> {
            getWindow().setStatusBarColor(dark ? Color.parseColor("#141920") : Color.parseColor("#E9EDF3"));
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(!dark);
            }
        });
    }

    private class AndroidBridge {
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
        public String takePendingWidgetAction() {
            webAppReady = true;
            String a = pendingWidgetAction;
            pendingWidgetAction = "";
            deliverPendingOAuthResult();
            return a;
        }

        @JavascriptInterface
        public void startGoogleOAuth(String reqId, String clientId, String scopes, String clientSecret) {
            startAndroidOAuthLoopback(reqId, clientId != null ? clientId : "", scopes != null ? scopes : "", clientSecret != null ? clientSecret : "");
        }

        @JavascriptInterface
        public String loadOAuthSession() {
            try {
                SharedPreferences sp = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE);
                JSONObject o = new JSONObject();
                o.put("accessToken", sp.getString("accessToken", ""));
                o.put("tokenExpiry", sp.getLong("tokenExpiry", 0L));
                return o.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void saveOAuthSession(String accessToken, long tokenExpiry) {
            try {
                SharedPreferences.Editor ed = getApplicationContext().getSharedPreferences(OAUTH_PREFS, MODE_PRIVATE).edit();
                if (accessToken == null || accessToken.isEmpty()) {
                    ed.remove("accessToken").remove("tokenExpiry");
                } else {
                    ed.putString("accessToken", accessToken).putLong("tokenExpiry", tokenExpiry);
                }
                ed.apply();
            } catch (Exception ignored) {}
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
        public void showNotification(String title, String body) {
            runOnUiThread(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    String chId = "bytenotes_reminders";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        NotificationChannel ch = new NotificationChannel(chId, "Byte Notes Reminders", NotificationManager.IMPORTANCE_HIGH);
                        nm.createNotificationChannel(ch);
                    }
                    NotificationCompat.Builder b = new NotificationCompat.Builder(MainActivity.this, chId)
                            .setSmallIcon(R.mipmap.ic_launcher)
                            .setContentTitle(title != null ? title : "Byte Notes")
                            .setContentText(body != null ? body : "")
                            .setPriority(NotificationCompat.PRIORITY_HIGH)
                            .setAutoCancel(true);
                    nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), b.build());
                } catch (Exception ignored) {
                }
            });
        }
    }
}
