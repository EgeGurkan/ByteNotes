package com.bytenotes.app;

import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Reconfigure dialog for the Android home-screen note widget.
 * Long-press the widget -> Settings to adjust its background opacity (0% - 100%)
 * while keeping the note text 100% opaque.
 */
public class NoteWidgetConfigActivity extends AppCompatActivity {

    private int appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setResult(RESULT_CANCELED);

        Intent intent = getIntent();
        if (intent != null) {
            appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }

        SharedPreferences prefs = NoteWidgetProvider.prefs(this);
        JSONObject theme;
        try {
            theme = new JSONObject(prefs.getString("theme", "{}"));
        } catch (Exception e) {
            theme = new JSONObject();
        }
        String lang = theme.optString("lang", "");
        boolean tr = "tr".equalsIgnoreCase(lang)
                || (lang.isEmpty() && "tr".equalsIgnoreCase(Locale.getDefault().getLanguage()));

        setTitle(tr ? "Widget Opaklığı" : "Widget Opacity");

        float savedOp = prefs.getFloat("w_op_" + appWidgetId, -1f);
        double defaultOp = Math.max(0.0, Math.min(1.0, theme.optDouble("opacity", 0.85)));
        int initialPct = (int) Math.round((savedOp >= 0f ? Math.max(0.0, Math.min(1.0, savedOp)) : defaultOp) * 100.0);

        int pad = dp(20);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, dp(14), pad, dp(16));

        TextView desc = new TextView(this);
        desc.setText(tr
                ? "Yalnızca widget arka planı saydamlaşır, yazılar net kalır."
                : "Only the widget background becomes transparent; text stays clear.");
        desc.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        desc.setAlpha(0.75f);
        root.addView(desc);

        TextView pctLabel = new TextView(this);
        pctLabel.setText(formatPct(initialPct, tr));
        pctLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        pctLabel.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams lpPct = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lpPct.topMargin = dp(14);
        lpPct.bottomMargin = dp(6);
        root.addView(pctLabel, lpPct);

        SeekBar seek = new SeekBar(this);
        seek.setMax(100);
        seek.setProgress(initialPct);
        seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                pctLabel.setText(formatPct(progress, tr));
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {}
        });
        LinearLayout.LayoutParams lpSeek = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lpSeek.bottomMargin = dp(18);
        root.addView(seek, lpSeek);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.END);

        Button btnReset = new Button(this, null, android.R.attr.borderlessButtonStyle);
        btnReset.setText(tr ? "Sıfırla" : "Reset");
        btnReset.setOnClickListener(v -> {
            prefs.edit().remove("w_op_" + appWidgetId).apply();
            finishWithSuccess();
        });
        btnRow.addView(btnReset);

        Button btnCancel = new Button(this, null, android.R.attr.borderlessButtonStyle);
        btnCancel.setText(tr ? "İptal" : "Cancel");
        btnCancel.setOnClickListener(v -> finish());
        btnRow.addView(btnCancel);

        Button btnSave = new Button(this, null, android.R.attr.borderlessButtonStyle);
        btnSave.setText(tr ? "Kaydet" : "Save");
        btnSave.setOnClickListener(v -> {
            float op = seek.getProgress() / 100f;
            prefs.edit().putFloat("w_op_" + appWidgetId, op).apply();
            finishWithSuccess();
        });
        btnRow.addView(btnSave);

        root.addView(btnRow);
        setContentView(root);
    }

    private void finishWithSuccess() {
        NoteWidgetProvider.render(this, AppWidgetManager.getInstance(this), appWidgetId);
        Intent result = new Intent();
        result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        setResult(RESULT_OK, result);
        finish();
    }

    private static String formatPct(int pct, boolean tr) {
        return tr ? ("%" + pct) : (pct + "%");
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }
}
