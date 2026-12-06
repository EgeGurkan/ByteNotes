package com.bytenotes.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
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
    static final String EXTRA_OPEN_NOTE = "bn_open_note";
    static final String EXTRA_PICK_WIDGET = "bn_widget_pick";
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
            JSONArray notes = o.optJSONArray("notes");
            if (notes != null) {
                for (int i = 0; i < notes.length(); i++) {
                    JSONObject n = notes.getJSONObject(i);
                    String id = n.optString("id", "");
                    if (id.isEmpty() || !bound.contains(id)) continue;
                    JSONObject slim = new JSONObject();
                    slim.put("title", n.optString("title", ""));
                    slim.put("content", n.optString("content", ""));
                    slim.put("missing", n.optBoolean("missing", false));
                    ed.putString("n_" + id, slim.toString());
                }
            }
            ed.apply();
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

    private static int parseColor(JSONObject o, String key, int fallback) {
        try {
            return Color.parseColor(o.optString(key, ""));
        } catch (Exception e) {
            return fallback;
        }
    }

    static void render(Context ctx, AppWidgetManager mgr, int widgetId) {
        SharedPreferences p = prefs(ctx);
        String noteId = p.getString("w_" + widgetId, "");
        JSONObject theme, labels, note = null;
        try { theme = new JSONObject(p.getString("theme", "{}")); } catch (Exception e) { theme = new JSONObject(); }
        try { labels = new JSONObject(p.getString("labels", "{}")); } catch (Exception e) { labels = new JSONObject(); }
        if (!noteId.isEmpty()) {
            try { note = new JSONObject(p.getString("n_" + noteId, "")); } catch (Exception ignored) { note = null; }
        }

        boolean dark = theme.optBoolean("dark", true);
        int bg = parseColor(theme, "bg", dark ? Color.parseColor("#1E2229") : Color.parseColor("#F7F8FA"));
        int fg = parseColor(theme, "fg", dark ? Color.parseColor("#E8EDF3") : Color.parseColor("#1B1F24"));
        int muted = parseColor(theme, "muted", dark ? Color.parseColor("#9AA4B2") : Color.parseColor("#5B6470"));
        int border = parseColor(theme, "border", dark ? Color.parseColor("#343A44") : Color.parseColor("#D9DDE3"));
        double opacity = Math.max(0.4, Math.min(1.0, theme.optDouble("opacity", 0.96)));
        float fontSize = (float) Math.max(10, Math.min(24, theme.optDouble("fontSize", 14)));
        boolean showTitle = theme.optBoolean("showTitle", true);

        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_note);
        rv.setInt(R.id.widget_bg, "setColorFilter", bg);
        rv.setInt(R.id.widget_bg, "setImageAlpha", (int) Math.round(opacity * 255));
        rv.setInt(R.id.widget_divider, "setBackgroundColor", border);
        rv.setTextColor(R.id.widget_title, fg);
        rv.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP, fontSize + 2);
        rv.setTextViewTextSize(R.id.widget_content, TypedValue.COMPLEX_UNIT_SP, fontSize);

        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setAction("com.bytenotes.app.WIDGET_" + widgetId);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        if (noteId.isEmpty() || note == null) {
            String pick = labels.optString("pick", ctx.getString(R.string.widget_tap_to_pick));
            rv.setTextViewText(R.id.widget_title, "Byte Notes");
            rv.setTextViewText(R.id.widget_content, noteId.isEmpty() ? pick : "…");
            rv.setTextColor(R.id.widget_content, muted);
            rv.setViewVisibility(R.id.widget_title, View.VISIBLE);
            rv.setViewVisibility(R.id.widget_divider, View.VISIBLE);
            if (noteId.isEmpty()) intent.putExtra(EXTRA_PICK_WIDGET, widgetId);
            else intent.putExtra(EXTRA_OPEN_NOTE, noteId);
        } else {
            boolean missing = note.optBoolean("missing", false);
            String title = note.optString("title", "");
            if (title.trim().isEmpty()) title = labels.optString("untitled", "Untitled");
            rv.setTextViewText(R.id.widget_title, title);
            rv.setTextViewText(R.id.widget_content, missing ? labels.optString("missing", "This note is not available.") : note.optString("content", ""));
            rv.setTextColor(R.id.widget_content, missing ? muted : fg);
            rv.setViewVisibility(R.id.widget_title, showTitle ? View.VISIBLE : View.GONE);
            rv.setViewVisibility(R.id.widget_divider, showTitle ? View.VISIBLE : View.GONE);
            if (missing) intent.putExtra(EXTRA_PICK_WIDGET, widgetId);
            else intent.putExtra(EXTRA_OPEN_NOTE, noteId);
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(ctx, widgetId, intent, flags);
        rv.setOnClickPendingIntent(R.id.widget_root, pi);
        mgr.updateAppWidget(widgetId, rv);
    }

    /** Asks the launcher to pin a new widget that shows noteId (Android 8+ launchers that support it). */
    static boolean requestPin(Context ctx, String noteId) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        AppWidgetManager mgr = ctx.getSystemService(AppWidgetManager.class);
        if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) return false;
        prefs(ctx).edit().putString("pending_pin_note", noteId).putLong("pending_pin_at", System.currentTimeMillis()).apply();
        Intent cb = new Intent(ctx, NoteWidgetProvider.class).setAction(ACTION_PINNED);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        PendingIntent success = PendingIntent.getBroadcast(ctx, 7301, cb, flags);
        return mgr.requestPinAppWidget(new ComponentName(ctx, NoteWidgetProvider.class), null, success);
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
