package com.bytenotes.app;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.text.SpannableStringBuilder;
import android.util.TypedValue;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * RemoteViewsService that powers vertical scrolling inside the Android home-screen note widget
 * while preserving rich text formatting (bold, italic, underline, strike-through, colours, sizes, font family).
 */
public class NoteWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new NoteRemoteViewsFactory(getApplicationContext(), intent);
    }

    // Same web-address rule as the app (web/js/editor.js): http(s)://…, www.…, or a bare domain with a known ending
    private static final String TLDS =
            "com|net|org|store|shop|online|tech|dev|app|co|io|ai|website|blog|me|in|tr|de|es|fr|us|ca|uk|eu|info|biz|" +
            "xyz|site|club|live|tv|gg|nl|it|ru|pl|be|ch|at|se|no|dk|fi|pt|gr|cz|ro|hu|ie|jp|cn|kr|au|nz|br|mx|ar|cl|za|ua|az|" +
            "kz|il|ae|sa|qa|eg|ma|sg|hk|tw|vn|th|ph|pk|bd|lk|space|cloud|studio|design|agency|digital|news|edu|gov|mil|" +
            "academy|software|solutions|services|company|global|ly|fm|gl|ms|xn--[a-z0-9-]+";
    private static final java.util.regex.Pattern LINK_LINE = java.util.regex.Pattern.compile(
            "^[ \\t]*(https?://[^\\s<>\"']*[^\\s<>\"'.,;:!?)\\]}]|(?:www\\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:" + sortedTlds() +
            ")(?::\\d{2,5})?(?![\\w-])(?:[/?#][^\\s<>\"']*[^\\s<>\"'.,;:!?)\\]}])?)/?[ \\t]*$",
            java.util.regex.Pattern.CASE_INSENSITIVE);

    private static String sortedTlds() {
        List<String> list = new ArrayList<>();
        for (String s : TLDS.split("\\|")) if (!list.contains(s)) list.add(s);
        java.util.Collections.sort(list, (a, b) -> b.length() - a.length());
        return android.text.TextUtils.join("|", list);
    }

    // Lines added from the app's attachment menu: "👤 Name · +90 555 …" and "📍 Place: 41.0, 28.9"
    private static final java.util.regex.Pattern PHONE_LINE = java.util.regex.Pattern.compile(
            "^([ \\t\\u00A0]*\\x{1F464}[ \\t\\u00A0]*(?:(.*?)[ \\t\\u00A0]\u00B7[ \\t\\u00A0]*)?)(\\+?\\d[\\d \\t().\\-]{4,}\\d)[ \\t\\u00A0]*$");
    private static final java.util.regex.Pattern GEO_LINE = java.util.regex.Pattern.compile(
            "^([ \\t\\u00A0]*\\x{1F4CD}[ \\t\\u00A0]*)((.*?):[ \\t\\u00A0]*(-?\\d{1,2}(?:\\.\\d+)?),[ \\t\\u00A0]*(-?\\d{1,3}(?:\\.\\d+)?))[ \\t\\u00A0]*$");

    static String linkHref(String raw) {
        String low = raw.toLowerCase(java.util.Locale.ROOT);
        return (low.startsWith("http://") || low.startsWith("https://")) ? raw : "https://" + raw;
    }

    private static final class NoteRemoteViewsFactory implements RemoteViewsFactory {
        private final Context ctx;
        private final int widgetId;
        private final List<CharSequence> lines = new ArrayList<>();
        private final java.util.Map<Integer, String> urls = new java.util.HashMap<>();
        private final java.util.Map<Integer, String> phones = new java.util.HashMap<>();
        private final java.util.Map<Integer, String> geos = new java.util.HashMap<>();
        private int textColor = Color.parseColor("#D4D4D4");
        private float fontSizeSp = 15f;
        private String noteId = "";
        private boolean pickMode = false;

        NoteRemoteViewsFactory(Context ctx, Intent intent) {
            this.ctx = ctx;
            this.widgetId = intent != null
                    ? intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
                    : AppWidgetManager.INVALID_APPWIDGET_ID;
        }

        @Override
        public void onCreate() {
            loadData();
        }

        @Override
        public void onDataSetChanged() {
            loadData();
        }

        private void loadData() {
            lines.clear();
            urls.clear();
            phones.clear();
            geos.clear();
            SharedPreferences p = NoteWidgetProvider.prefs(ctx);
            noteId = p.getString("w_" + widgetId, "");
            JSONObject theme, labels, note = null;
            try { theme = new JSONObject(p.getString("theme", "{}")); } catch (Exception e) { theme = new JSONObject(); }
            try { labels = new JSONObject(p.getString("labels", "{}")); } catch (Exception e) { labels = new JSONObject(); }
            if (!noteId.isEmpty()) {
                try { note = new JSONObject(p.getString("n_" + noteId, "")); } catch (Exception ignored) { note = null; }
            }

            boolean dark = theme.optBoolean("dark", true);
            int fg = NoteWidgetProvider.parseColorSafe(theme, "fg", dark ? Color.parseColor("#D4D4D4") : Color.parseColor("#37352F"));
            int muted = NoteWidgetProvider.parseColorSafe(theme, "muted", dark ? Color.parseColor("#9AA4B2") : Color.parseColor("#5B6470"));
            fontSizeSp = (float) Math.max(10, Math.min(24, theme.optDouble("fontSize", 15)));

            if (noteId.isEmpty() || note == null) {
                pickMode = noteId.isEmpty();
                textColor = muted;
                String pick = labels.optString("pick", ctx.getString(R.string.widget_tap_to_pick));
                lines.add(noteId.isEmpty() ? pick : "…");
                return;
            }

            boolean missing = note.optBoolean("missing", false);
            pickMode = missing;
            if (missing) {
                textColor = muted;
                lines.add(labels.optString("missing", "This note is not available."));
                return;
            }

            textColor = fg;
            JSONArray atts = note.optJSONArray("attachments");
            if (atts != null && atts.length() > 0) {
                SpannableStringBuilder attLine = new SpannableStringBuilder();
                for (int i = 0; i < atts.length(); i++) {
                    JSONObject a = atts.optJSONObject(i);
                    if (a == null) continue;
                    String name = a.optString("name", "").trim();
                    if (name.isEmpty()) continue;
                    String kind = a.optString("kind", "file");
                    if (attLine.length() > 0) attLine.append("   ");
                    attLine.append("media".equals(kind) ? "\uD83D\uDDBC " : "\uD83D\uDCCE ");
                    attLine.append(name.length() > 26 ? name.substring(0, 23) + "…" : name);
                }
                if (attLine.length() > 0) {
                    attLine.setSpan(new android.text.style.ForegroundColorSpan(muted), 0, attLine.length(), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    attLine.setSpan(new android.text.style.RelativeSizeSpan(0.86f), 0, attLine.length(), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    lines.add(attLine);
                }
            }
            CharSequence formatted = NoteWidgetProvider.coloredContent(note);
            if (formatted == null || formatted.length() == 0) {
                if (lines.isEmpty()) lines.add("");
                return;
            }

            // Split into lines while preserving all Spannable spans on each line
            int linkColor = dark ? Color.parseColor("#93C5FD") : Color.parseColor("#2563EB");
            int len = formatted.length();
            int start = 0;
            for (int i = 0; i <= len; i++) {
                if (i == len || formatted.charAt(i) == '\n') {
                    CharSequence seg = formatted.subSequence(start, i);
                    // A web address alone on its line (https://…, www.… or a bare domain such as google.com):
                    // shown like the app's link card ("🔗 site name"), and a tap opens it in the browser
                    java.util.regex.Matcher lm = LINK_LINE.matcher(seg.toString());
                    java.util.regex.Matcher pm = PHONE_LINE.matcher(seg.toString());
                    java.util.regex.Matcher gm = GEO_LINE.matcher(seg.toString());
                    if (pm.matches() || gm.matches()) {
                        // the number / place looks like a link; a tap asks what to do (phone) or opens a map app (place)
                        SpannableStringBuilder sb = new SpannableStringBuilder(seg);
                        int s0 = pm.matches() ? pm.start(3) : gm.start(2), e0 = pm.matches() ? pm.end(3) : gm.end(2);
                        sb.setSpan(new android.text.style.ForegroundColorSpan(linkColor), s0, e0, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                        sb.setSpan(new android.text.style.UnderlineSpan(), s0, e0, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                        if (pm.matches()) phones.put(lines.size(), pm.group(3).trim() + "\n" + (pm.group(2) == null ? "" : pm.group(2).trim()));
                        else geos.put(lines.size(), gm.group(4) + "," + gm.group(5) + "\n" + gm.group(3).trim());
                        lines.add(sb);
                    } else if (lm.matches()) {
                        String href = linkHref(lm.group(1));
                        String host = href;
                        try { host = android.net.Uri.parse(href).getHost(); if (host == null) host = href; host = host.replaceFirst("^www\\.", ""); } catch (Exception ignored) {}
                        SpannableStringBuilder card = new SpannableStringBuilder("🔗 " + host);
                        card.setSpan(new android.text.style.ForegroundColorSpan(linkColor), 0, card.length(), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                        card.setSpan(new android.text.style.UnderlineSpan(), 3, card.length(), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                        urls.put(lines.size(), href);
                        lines.add(card);
                    } else {
                        lines.add(seg.length() == 0 ? " " : new SpannableStringBuilder(seg));
                    }
                    start = i + 1;
                }
            }
            if (lines.isEmpty()) lines.add(" ");
        }

        @Override
        public void onDestroy() {
            lines.clear();
        }

        @Override
        public int getCount() {
            return lines.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_note_item);
            CharSequence text = (position >= 0 && position < lines.size()) ? lines.get(position) : "";
            rv.setTextViewText(R.id.widget_item_text, text);
            rv.setTextColor(R.id.widget_item_text, textColor);
            rv.setTextViewTextSize(R.id.widget_item_text, TypedValue.COMPLEX_UNIT_SP, fontSizeSp);

            Intent fillIn = new Intent();
            String url = urls.get(position);
            String phone = phones.get(position), geo = geos.get(position);
            if (url != null && !pickMode) fillIn.putExtra(NoteWidgetProvider.EXTRA_OPEN_URL, url);
            else if (phone != null && !pickMode) fillIn.putExtra(NoteWidgetProvider.EXTRA_PHONE, phone);
            else if (geo != null && !pickMode) fillIn.putExtra(NoteWidgetProvider.EXTRA_GEO, geo);
            else if (pickMode) fillIn.putExtra(NoteWidgetProvider.EXTRA_PICK_WIDGET, widgetId);
            else if (!noteId.isEmpty()) fillIn.putExtra(NoteWidgetProvider.EXTRA_OPEN_NOTE, noteId);
            rv.setOnClickFillInIntent(R.id.widget_item_root, fillIn);
            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
