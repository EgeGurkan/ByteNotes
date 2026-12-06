package com.bytenotes.app;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import androidx.core.app.NotificationCompat;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONObject;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private volatile boolean webAppReady = false;
    private volatile String pendingWidgetAction = "";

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
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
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
            String escaped = data.toString().replace("'", "\\'");
            webView.post(() -> webView.evaluateJavascript(
                    "window.BN_BRIDGE_DISPATCH && window.BN_BRIDGE_DISPATCH('oauthCallback', {url:'" + escaped + "'});",
                    null
            ));
        }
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
            return a;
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
