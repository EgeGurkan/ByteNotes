package com.bytenotes.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Build;
import android.util.Base64;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * Home-screen widget that shows one chosen note.
 * Storage (SharedPreferences "bn_widgets"): only widget→note bindings, the widget theme and the
 * text of notes that are actually bound to a widget (needed to draw the widget while the app is closed).
 */
public class NoteWidgetProvider extends AppWidgetProvider {

    static final String PREFS = "bn_widgets";
    static final String ACTION_PINNED = "com.bytenotes.app.WIDGET_PINNED";
    static final String ACTION_RELOCK_EXPIRED = "com.bytenotes.app.WIDGET_RELOCK_EXPIRED";
    static final String EXTRA_OPEN_NOTE = "bn_open_note";
    static final String EXTRA_PICK_WIDGET = "bn_widget_pick";
    static final String EXTRA_OPEN_URL = "bn_open_url";
    private static final long PIN_WINDOW_MS = 3 * 60 * 1000L;

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent != null && ACTION_PINNED.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id != AppWidgetManager.INVALID_APPWIDGET_ID) {
                assignPendingPin(context, id, true);
                render(context, AppWidgetManager.getInstance(context), id);
            }
            return;
        }
        if (intent != null && ACTION_RELOCK_EXPIRED.equals(intent.getAction())) {
            updateAll(context);
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            assignPendingPin(context, id, false);
            render(context, manager, id);
        }
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        SharedPreferences.Editor ed = prefs(context).edit();
        for (int id : appWidgetIds) ed.remove("w_" + id);
        ed.apply();
        pruneNoteCache(context);
    }

    /** A widget pinned from inside the app gets the note that was requested just before. */
    private static void assignPendingPin(Context ctx, int widgetId, boolean force) {
        SharedPreferences p = prefs(ctx);
        if (!p.getString("w_" + widgetId, "").isEmpty()) return;
        String pending = p.getString("pending_pin_note", "");
        long at = p.getLong("pending_pin_at", 0L);
        if (pending.isEmpty()) return;
        if (!force && System.currentTimeMillis() - at > PIN_WINDOW_MS) return;
        p.edit().putString("w_" + widgetId, pending).remove("pending_pin_note").remove("pending_pin_at").apply();
    }

    static Set<String> boundNoteIds(Context ctx) {
        Set<String> out = new LinkedHashSet<>();
        for (Map.Entry<String, ?> e : prefs(ctx).getAll().entrySet()) {
            if (e.getKey().startsWith("w_") && e.getValue() instanceof String && !((String) e.getValue()).isEmpty()) {
                out.add((String) e.getValue());
            }
        }
        String pending = prefs(ctx).getString("pending_pin_note", "");
        if (!pending.isEmpty()) out.add(pending);
        return out;
    }

    static void pruneNoteCache(Context ctx) {
        Set<String> bound = boundNoteIds(ctx);
        SharedPreferences.Editor ed = prefs(ctx).edit();
        for (String key : prefs(ctx).getAll().keySet()) {
            if (key.startsWith("n_") && !bound.contains(key.substring(2))) ed.remove(key);
        }
        ed.apply();
    }

    /** Saves theme, labels and the text of bound notes pushed from the web layer, then redraws. */
    static void saveSync(Context ctx, String json) {
        try {
            JSONObject o = new JSONObject(json);
            Set<String> bound = boundNoteIds(ctx);
            SharedPreferences.Editor ed = prefs(ctx).edit();
            if (o.has("theme")) ed.putString("theme", o.getJSONObject("theme").toString());
            if (o.has("labels")) ed.putString("labels", o.getJSONObject("labels").toString());
            long nextExpireAt = 0L;
            long now = System.currentTimeMillis();
            JSONArray notes = o.optJSONArray("notes");
            if (notes != null) {
                for (int i = 0; i < notes.length(); i++) {
                    JSONObject n = notes.getJSONObject(i);
                    String id = n.optString("id", "");
                    if (id.isEmpty() || !bound.contains(id)) continue;
                    long exp = n.optLong("unlockExpiresAtMs", 0L);
                    if (exp > now && (nextExpireAt == 0L || exp < nextExpireAt)) nextExpireAt = exp;
                    JSONObject slim = new JSONObject();
                    slim.put("title", n.optString("title", ""));
                    slim.put("content", n.optString("content", ""));
                    slim.put("missing", n.optBoolean("missing", false));
                    slim.put("locked", n.optBoolean("locked", false));
                    slim.put("unlockExpiresAtMs", exp);
                    slim.put("useCustomBg", n.optBoolean("useCustomBg", false));
                    slim.put("color", n.optString("color", ""));
                    JSONArray runs = n.optJSONArray("runs");
                    if (runs != null) slim.put("runs", runs);
                    JSONArray styles = n.optJSONArray("styles");
                    if (styles != null) slim.put("styles", styles);
                    JSONArray fontFamilies = n.optJSONArray("fontFamilies");
                    if (fontFamilies != null) slim.put("fontFamilies", fontFamilies);
                    if (n.has("fontScale")) slim.put("fontScale", n.optDouble("fontScale", 1.0));
                    JSONArray attachments = n.optJSONArray("attachments");
                    if (attachments != null && attachments.length() > 0) slim.put("attachments", attachments);
                    ed.putString("n_" + id, slim.toString());
                }
            }
            ed.apply();
            scheduleRelockAlarm(ctx, nextExpireAt);
        } catch (Exception ignored) {
        }
        pruneNoteCache(ctx);
        updateAll(ctx);
    }

    static void updateAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, NoteWidgetProvider.class));
        for (int id : ids) render(ctx, mgr, id);
    }

    private static void scheduleRelockAlarm(Context ctx, long triggerAtMs) {
        try {
            android.app.AlarmManager am = (android.app.AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(ctx, NoteWidgetProvider.class);
            intent.setAction(ACTION_RELOCK_EXPIRED);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 7731, intent, flags);
            am.cancel(pi);
            if (triggerAtMs > System.currentTimeMillis()) {
                am.set(android.app.AlarmManager.RTC_WAKEUP, triggerAtMs + 500L, pi);
            }
        } catch (Exception ignored) {}
    }

    /** Generic family for the note's font list (widgets can only use the system families). */
    private static String genericFamily(JSONObject note) {
        JSONArray fams = note.optJSONArray("fontFamilies");
        if (fams == null) return null;
        for (int i = 0; i < fams.length(); i++) {
            String f = fams.optString(i, "").toLowerCase(java.util.Locale.ROOT);
            if (f.isEmpty()) continue;
            if (f.equals("monospace") || f.contains("mono") || f.contains("consolas") || f.contains("courier") || f.contains("menlo")) return "monospace";
            if (f.equals("serif") || f.contains("georgia") || f.contains("times") || f.contains("cambria") || f.contains("garamond") || f.contains("merriweather") || f.contains("serif pro")) return "serif";
            if (f.contains("sans") || f.contains("segoe") || f.contains("inter") || f.contains("aptos") || f.contains("roboto") || f.contains("arial") || f.contains("helvetica") || f.contains("system")) return null;
        }
        return null;
    }

    /** Note text as it looks in the app: colours (runs = [start, length, "#rrggbb"]), bold / italic / underline /
     *  strike-through and sizes (styles = [start, length, flags, em]), its font family and size. */
    static CharSequence coloredContent(JSONObject note) {
        String text = note.optString("content", "");
        JSONArray runs = note.optJSONArray("runs");
        JSONArray styles = note.optJSONArray("styles");
        String family = genericFamily(note);
        double scale = note.optDouble("fontScale", 1.0);
        boolean scaled = !Double.isNaN(scale) && Math.abs(scale - 1.0) > 0.01;
        if ((runs == null || runs.length() == 0) && (styles == null || styles.length() == 0) && family == null && !scaled) return text;
        android.text.SpannableString sp = new android.text.SpannableString(text);
        int all = android.text.Spanned.SPAN_INCLUSIVE_INCLUSIVE;
        if (text.length() > 0) {
            if (family != null) sp.setSpan(new android.text.style.TypefaceSpan(family), 0, text.length(), all);
            if (scaled) sp.setSpan(new android.text.style.RelativeSizeSpan((float) Math.max(0.5, Math.min(3.0, scale))), 0, text.length(), all);
        }
        if (styles != null) {
            for (int i = 0; i < styles.length(); i++) {
                JSONArray r = styles.optJSONArray(i);
                if (r == null || r.length() < 4) continue;
                int s = r.optInt(0, -1), l = r.optInt(1, 0), f = r.optInt(2, 0);
                double em = r.optDouble(3, 1.0);
                if (s < 0 || l <= 0 || s >= text.length()) continue;
                int e = Math.min(text.length(), s + l), x = android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE;
                int tf = ((f & 1) != 0 ? android.graphics.Typeface.BOLD : 0) | ((f & 2) != 0 ? android.graphics.Typeface.ITALIC : 0);
                if (tf != 0) sp.setSpan(new android.text.style.StyleSpan(tf), s, e, x);
                if ((f & 4) != 0) sp.setSpan(new android.text.style.UnderlineSpan(), s, e, x);
                if ((f & 8) != 0) sp.setSpan(new android.text.style.StrikethroughSpan(), s, e, x);
                if (!Double.isNaN(em) && Math.abs(em - 1.0) > 0.01) sp.setSpan(new android.text.style.RelativeSizeSpan((float) Math.max(0.6, Math.min(3.0, em))), s, e, x);
            }
        }
        if (runs != null) {
            for (int i = 0; i < runs.length(); i++) {
                JSONArray r = runs.optJSONArray(i);
                if (r == null || r.length() < 3) continue;
                int s = r.optInt(0, -1), l = r.optInt(1, 0);
                if (s < 0 || l <= 0 || s >= text.length()) continue;
                try {
                    int c = Color.parseColor(r.optString(2, ""));
                    sp.setSpan(new android.text.style.ForegroundColorSpan(c), s, Math.min(text.length(), s + l), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                } catch (Exception ignored) {}
            }
        }
        return sp;
    }

    static int parseColorSafe(JSONObject o, String key, int fallback) {
        return parseColor(o, key, fallback);
    }

    private static int parseColor(JSONObject o, String key, int fallback) {
        try {
            return Color.parseColor(o.optString(key, ""));
        } catch (Exception e) {
            return fallback;
        }
    }

    static void render(Context ctx, AppWidgetManager mgr, int widgetId) {
        try {
            renderInternal(ctx, mgr, widgetId);
        } catch (Throwable ignored) {}
    }

    private static void renderInternal(Context ctx, AppWidgetManager mgr, int widgetId) {
        SharedPreferences p = prefs(ctx);
        String noteId = p.getString("w_" + widgetId, "");
        JSONObject theme, labels, note = null;
        try { theme = new JSONObject(p.getString("theme", "{}")); } catch (Exception e) { theme = new JSONObject(); }
        try { labels = new JSONObject(p.getString("labels", "{}")); } catch (Exception e) { labels = new JSONObject(); }
        if (!noteId.isEmpty()) {
            try { note = new JSONObject(p.getString("n_" + noteId, "")); } catch (Exception ignored) { note = null; }
        }

        boolean dark = theme.optBoolean("dark", true);
        int bg = parseColor(theme, "bg", dark ? Color.parseColor("#191919") : Color.parseColor("#FFFFFF"));
        int fg = parseColor(theme, "fg", dark ? Color.parseColor("#D4D4D4") : Color.parseColor("#37352F"));
        int muted = parseColor(theme, "muted", dark ? Color.parseColor("#9AA4B2") : Color.parseColor("#5B6470"));
        int border = parseColor(theme, "border", dark ? Color.parseColor("#343A44") : Color.parseColor("#D9DDE3"));
        int accent = parseColor(theme, "accent", dark ? Color.parseColor("#63B3FF") : Color.parseColor("#2563EB"));
        // A coloured note tints its widget, like the coloured rows in the app
        String tintHex = note != null && !note.optBoolean("missing", false) ? note.optString("color", "") : "";
        if (tintHex.matches("#[0-9a-fA-F]{6}")) {
            int tint = Color.parseColor(tintHex);
            bg = mixColor(bg, tint, dark ? 0.24f : 0.20f);
            border = mixColor(border, tint, 0.55f);
        }
        double opacity = Math.max(0.4, Math.min(1.0, theme.optDouble("opacity", 0.85)));
        float fontSize = (float) Math.max(10, Math.min(24, theme.optDouble("fontSize", 15)));
        boolean showTitle = theme.optBoolean("showTitle", true);
        String customBgB64 = theme.optString("customBgBase64", "");
        double customBgOp = Math.max(0.05, Math.min(1.0, theme.optDouble("customBgOpacity", 0.45)));
        boolean noteUsesCustomBg = "custom".equals(theme.optString("bgStyle", "")) || (note != null && note.optBoolean("useCustomBg", false));

        long unlockExp = note != null ? note.optLong("unlockExpiresAtMs", 0L) : 0L;
        boolean expiredLock = unlockExp > 0L && System.currentTimeMillis() >= unlockExp;
        if (expiredLock && note != null && !noteId.isEmpty()) {
            try {
                note.put("locked", true);
                note.put("title", "");
                note.put("content", "");
                note.remove("runs");
                note.remove("styles");
                note.put("unlockExpiresAtMs", 0L);
                p.edit().putString("n_" + noteId, note.toString()).apply();
            } catch (Exception ignored) {}
        }
        boolean isLockedNote = note != null && !note.optBoolean("missing", false) && (note.optBoolean("locked", false) || expiredLock);
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_note);
        Bitmap customBmp = null;
        if (isLockedNote) {
            customBmp = buildLockedBlurBgBitmap(ctx, noteUsesCustomBg ? customBgB64 : "", bg, accent, fg, dark, customBgOp, opacity);
        } else if (noteUsesCustomBg && !customBgB64.isEmpty()) {
            customBmp = buildCustomBgBitmap(ctx, customBgB64, bg, customBgOp, opacity);
        }
        if (customBmp != null) {
            rv.setImageViewBitmap(R.id.widget_bg, customBmp);
            rv.setInt(R.id.widget_bg, "setColorFilter", 0);
            rv.setInt(R.id.widget_bg, "setImageAlpha", 255);
        } else {
            rv.setImageViewResource(R.id.widget_bg, R.drawable.widget_bg);
            rv.setInt(R.id.widget_bg, "setColorFilter", bg);
            rv.setInt(R.id.widget_bg, "setImageAlpha", (int) Math.round(opacity * 255));
        }
        rv.setInt(R.id.widget_divider, "setBackgroundColor", border);
        rv.setTextColor(R.id.widget_title, fg);
        rv.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, fontSize + 2);
        rv.setTextViewTextSize(R.id.widget_content, TypedValue.COMPLEX_UNIT_SP, fontSize);

        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setAction("com.bytenotes.app.WIDGET_" + widgetId);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        if (isLockedNote) {
            // Locked note: hide title, title divider & body; show blurred backdrop + 5x centered padlock
            rv.setViewVisibility(R.id.widget_title, View.GONE);
            rv.setViewVisibility(R.id.widget_divider, View.GONE);
            rv.setViewVisibility(R.id.widget_content_list, View.GONE);
            rv.setViewVisibility(R.id.widget_content, View.GONE);
            Bitmap lockBmp = buildBigLockBitmap(ctx, accent, fg);
            if (lockBmp != null) rv.setImageViewBitmap(R.id.widget_lock_icon, lockBmp);
            rv.setViewVisibility(R.id.widget_lock_icon, View.VISIBLE);
            intent.putExtra(EXTRA_OPEN_NOTE, noteId);
        } else if (noteId.isEmpty() || note == null) {
            rv.setViewVisibility(R.id.widget_lock_icon, View.GONE);
            rv.setViewVisibility(R.id.widget_content_list, View.VISIBLE);
            String pick = labels.optString("pick", ctx.getString(R.string.widget_tap_to_pick));
            rv.setTextViewText(R.id.widget_title, "Byte Notes");
            rv.setTextViewText(R.id.widget_content, noteId.isEmpty() ? pick : "…");
            rv.setTextColor(R.id.widget_content, muted);
            rv.setViewVisibility(R.id.widget_title, View.VISIBLE);
            rv.setViewVisibility(R.id.widget_divider, View.VISIBLE);
            if (noteId.isEmpty()) intent.putExtra(EXTRA_PICK_WIDGET, widgetId);
            else intent.putExtra(EXTRA_OPEN_NOTE, noteId);
        } else {
            rv.setViewVisibility(R.id.widget_lock_icon, View.GONE);
            rv.setViewVisibility(R.id.widget_content_list, View.VISIBLE);
            boolean missing = note.optBoolean("missing", false);
            String title = note.optString("title", "");
            if (title.trim().isEmpty()) title = labels.optString("untitled", "Untitled");
            rv.setTextViewText(R.id.widget_title, title);
            rv.setTextViewText(R.id.widget_content, missing ? labels.optString("missing", "This note is not available.") : coloredContent(note));
            rv.setTextColor(R.id.widget_content, missing ? muted : fg);
            rv.setViewVisibility(R.id.widget_title, showTitle ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.widget_divider, showTitle ? View.VISIBLE : View.GONE);
            if (missing) intent.putExtra(EXTRA_PICK_WIDGET, widgetId);
            else intent.putExtra(EXTRA_OPEN_NOTE, noteId);
        }

        if (!isLockedNote) {
            Intent svcIntent = new Intent(ctx, NoteWidgetService.class);
            svcIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
            svcIntent.setData(android.net.Uri.parse(svcIntent.toUri(Intent.URI_INTENT_SCHEME)));
            rv.setRemoteAdapter(R.id.widget_content_list, svcIntent);
            rv.setEmptyView(R.id.widget_content_list, R.id.widget_content);
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(ctx, widgetId, intent, flags);
        rv.setOnClickPendingIntent(R.id.widget_root, pi);
        rv.setOnClickPendingIntent(R.id.widget_title, pi);
        rv.setOnClickPendingIntent(R.id.widget_lock_icon, pi);

        int tplFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) tplFlags |= PendingIntent.FLAG_MUTABLE;
        Intent tplIntent = new Intent(ctx, MainActivity.class);
        tplIntent.setAction("com.bytenotes.app.WIDGET_ITEM_" + widgetId);
        tplIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tplPi = PendingIntent.getActivity(ctx, 9000 + widgetId, tplIntent, tplFlags);
        rv.setPendingIntentTemplate(R.id.widget_content_list, tplPi);

        mgr.updateAppWidget(widgetId, rv);
        mgr.notifyAppWidgetViewDataChanged(widgetId, R.id.widget_content_list);
    }

    private static int mixColor(int a, int b, float k) {
        return Color.rgb(
            Math.round(Color.red(a) + (Color.red(b) - Color.red(a)) * k),
            Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * k),
            Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * k));
    }

    private static Bitmap buildLockedBlurBgBitmap(Context ctx, String b64, int baseBg, int accent, int fg, boolean dark, double customOp, double winOp) {
        try {
            int outW = 360, outH = 260;
            Bitmap src = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
            Canvas sc = new Canvas(src);
            sc.drawColor(baseBg);
            if (b64 != null && !b64.isEmpty()) {
                try {
                    byte[] raw = Base64.decode(b64, Base64.DEFAULT);
                    Bitmap img = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                    if (img != null) {
                        float scale = Math.max((float) outW / img.getWidth(), (float) outH / img.getHeight());
                        int sw = Math.round(img.getWidth() * scale);
                        int sh = Math.round(img.getHeight() * scale);
                        Paint ip = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                        ip.setAlpha((int) Math.round(customOp * 255));
                        sc.drawBitmap(img, new Rect(0, 0, img.getWidth(), img.getHeight()),
                            new Rect((outW - sw) / 2, (outH - sh) / 2, (outW + sw) / 2, (outH + sh) / 2), ip);
                        img.recycle();
                    }
                } catch (Exception ignored) {}
            } else {
                Paint blob = new Paint(Paint.ANTI_ALIAS_FLAG);
                blob.setColor(Color.argb(dark ? 62 : 44, Color.red(accent), Color.green(accent), Color.blue(accent)));
                sc.drawCircle(outW * 0.25f, outH * 0.25f, outW * 0.42f, blob);
                blob.setColor(Color.argb(dark ? 40 : 28, Color.red(fg), Color.green(fg), Color.blue(fg)));
                sc.drawCircle(outW * 0.78f, outH * 0.78f, outW * 0.46f, blob);
            }
            // Downsample + upsample frosted blur
            Bitmap tiny = Bitmap.createScaledBitmap(src, 24, 18, true);
            src.recycle();
            Bitmap blurred = Bitmap.createScaledBitmap(tiny, outW, outH, true);
            tiny.recycle();

            Bitmap out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(out);
            float density = ctx.getResources().getDisplayMetrics().density;
            float radius = 16f * density;
            Paint maskPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            maskPaint.setColor(Color.WHITE);
            c.drawRoundRect(new RectF(0, 0, outW, outH), radius, radius, maskPaint);

            Paint bp = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            bp.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            c.drawBitmap(blurred, 0, 0, bp);
            blurred.recycle();

            Paint veil = new Paint(Paint.ANTI_ALIAS_FLAG);
            veil.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_ATOP));
            veil.setColor(Color.argb(dark ? 95 : 115, Color.red(baseBg), Color.green(baseBg), Color.blue(baseBg)));
            c.drawRect(0, 0, outW, outH, veil);

            if (winOp < 0.999) {
                Bitmap alphaOut = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
                Canvas ac = new Canvas(alphaOut);
                Paint ap = new Paint(Paint.ANTI_ALIAS_FLAG);
                ap.setAlpha((int) Math.round(winOp * 255));
                ac.drawBitmap(out, 0, 0, ap);
                out.recycle();
                return alphaOut;
            }
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap buildBigLockBitmap(Context ctx, int accent, int fg) {
        try {
            int size = 256;
            Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas g = new Canvas(bmp);
            float cx = size / 2f, cy = size / 2f;

            Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
            halo.setColor(Color.argb(48, Color.red(accent), Color.green(accent), Color.blue(accent)));
            g.drawCircle(cx, cy, size * 0.44f, halo);

            int lockCol = mixColor(fg, accent, 0.5f);
            float strokeW = 14f;
            float bodyW = 124f, bodyH = 88f;
            float shR = bodyW * 0.30f;
            float shH = shR * 1.65f;
            float totalH = shH + bodyH;
            float topY = cy - totalH / 2f;
            float bodyX = cx - bodyW / 2f, bodyY = topY + shH;

            Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(strokeW);
            stroke.setStrokeCap(Paint.Cap.ROUND);
            stroke.setStrokeJoin(Paint.Join.ROUND);
            stroke.setColor(lockCol);

            RectF arcRect = new RectF(cx - shR, topY, cx + shR, topY + shR * 2f);
            g.drawArc(arcRect, 180f, 180f, false, stroke);
            g.drawLine(cx - shR, topY + shR, cx - shR, bodyY + 4f, stroke);
            g.drawLine(cx + shR, topY + shR, cx + shR, bodyY + 4f, stroke);

            RectF bodyRect = new RectF(bodyX, bodyY, bodyX + bodyW, bodyY + bodyH);
            Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
            fill.setColor(Color.argb(60, Color.red(accent), Color.green(accent), Color.blue(accent)));
            g.drawRoundRect(bodyRect, 22f, 22f, fill);
            g.drawRoundRect(bodyRect, 22f, 22f, stroke);

            Paint kh = new Paint(Paint.ANTI_ALIAS_FLAG);
            kh.setColor(lockCol);
            float khY = bodyY + bodyH * 0.42f;
            g.drawCircle(cx, khY, 10f, kh);
            stroke.setStrokeWidth(10f);
            g.drawLine(cx, khY + 6f, cx, bodyY + bodyH * 0.74f, stroke);
            return bmp;
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap buildCustomBgBitmap(Context ctx, String b64, int baseBg, double customOp, double winOp) {
        try {
            byte[] raw = Base64.decode(b64, Base64.DEFAULT);
            Bitmap src = BitmapFactory.decodeByteArray(raw, 0, raw.length);
            if (src == null) return null;
            int outW = 360, outH = 260;
            Bitmap out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(out);
            float density = ctx.getResources().getDisplayMetrics().density;
            float radius = 16f * density;

            Paint maskPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            maskPaint.setColor(Color.WHITE);
            c.drawRoundRect(new RectF(0, 0, outW, outH), radius, radius, maskPaint);

            Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            bgPaint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            bgPaint.setColor(baseBg);
            c.drawRect(0, 0, outW, outH, bgPaint);

            float scale = Math.max((float) outW / src.getWidth(), (float) outH / src.getHeight());
            int sw = Math.round(src.getWidth() * scale);
            int sh = Math.round(src.getHeight() * scale);
            int left = (outW - sw) / 2;
            int top = (outH - sh) / 2;
            Paint imgPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            imgPaint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_ATOP));
            imgPaint.setAlpha((int) Math.round(customOp * 255));
            c.drawBitmap(src, new Rect(0, 0, src.getWidth(), src.getHeight()), new Rect(left, top, left + sw, top + sh), imgPaint);
            src.recycle();

            if (winOp < 0.999) {
                Bitmap alphaOut = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
                Canvas ac = new Canvas(alphaOut);
                Paint ap = new Paint(Paint.ANTI_ALIAS_FLAG);
                ap.setAlpha((int) Math.round(winOp * 255));
                ac.drawBitmap(out, 0, 0, ap);
                out.recycle();
                return alphaOut;
            }
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    /** Asks the launcher to pin a new widget that shows noteId (Android 8+ launchers that support it). */
    static boolean requestPin(Context ctx, String noteId) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        if (noteId == null || noteId.isEmpty() || boundNoteIds(ctx).contains(noteId)) return false;
        AppWidgetManager mgr = ctx.getSystemService(AppWidgetManager.class);
        if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) return false;
        prefs(ctx).edit().putString("pending_pin_note", noteId).putLong("pending_pin_at", System.currentTimeMillis()).apply();
        Intent cb = new Intent(ctx, NoteWidgetProvider.class).setAction(ACTION_PINNED);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        PendingIntent success = PendingIntent.getBroadcast(ctx, 7301, cb, flags);
        return mgr.requestPinAppWidget(new ComponentName(ctx, NoteWidgetProvider.class), null, success);
    }

    static boolean removeWidgetsForNote(Context ctx, String noteId) {
        if (noteId == null || noteId.isEmpty()) return false;
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, NoteWidgetProvider.class));
        SharedPreferences p = prefs(ctx);
        boolean removed = false;
        for (int wid : ids) {
            if (noteId.equals(p.getString("w_" + wid, ""))) {
                p.edit().remove("w_" + wid).apply();
                render(ctx, mgr, wid);
                removed = true;
            }
        }
        return removed;
    }

    static void setWidgetNote(Context ctx, int widgetId, String noteId) {
        prefs(ctx).edit().putString("w_" + widgetId, noteId).apply();
        render(ctx, AppWidgetManager.getInstance(ctx), widgetId);
    }

    static String boundNoteIdsJson(Context ctx) {
        JSONArray arr = new JSONArray();
        for (String id : boundNoteIds(ctx)) arr.put(id);
        return arr.toString();
    }
}
