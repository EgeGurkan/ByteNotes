package com.bytenotes.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.PersistableBundle;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Periodic native background sync for Android (runs even when the app is completely closed).
 * Uses Android JobScheduler with network constraint and reboot persistence to refresh the OAuth
 * token, check if the ByteNotes Google Sheet changed, and sync calendar/note reminders directly
 * into ReminderReceiver (AlarmManager).
 */
public class BackgroundSyncJobService extends JobService {

    static final int JOB_ID = 7301;
    private static final int JOB_SOON_ID = 7302;
    private static final int JOB_CONFIRM_ID = 7303;
    private static final String PREFS = "bn_bg_sync";
    private static final String OAUTH_PREFS = "bn_oauth_private";
    private static final String CALENDAR_NOTE_ID = "bn_calendar";

    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_INTERVAL_HOURS = "interval_hours";
    private static final String KEY_SPREADSHEET_ID = "spreadsheet_id";
    private static final String KEY_LANG = "lang";
    private static final String KEY_LAST_MODIFIED = "last_modified_time";
    private static final String KEY_LAST_SYNC_AT = "last_sync_at";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Called from MainActivity.AndroidBridge when settings, auth, or spreadsheetId changes. */
    public static synchronized void configure(Context ctx, boolean enabled, int intervalHours, String spreadsheetId, String lang) {
        Context appCtx = ctx.getApplicationContext();
        int clampedHours = sanitizeHours(intervalHours);
        String cleanSheet = spreadsheetId != null ? spreadsheetId.trim() : "";
        String cleanLang = "tr".equalsIgnoreCase(lang) ? "tr" : "en";

        SharedPreferences sp = prefs(appCtx);
        String prevSheet = sp.getString(KEY_SPREADSHEET_ID, "");
        SharedPreferences.Editor ed = sp.edit()
                .putBoolean(KEY_ENABLED, enabled && clampedHours > 0)
                .putInt(KEY_INTERVAL_HOURS, clampedHours)
                .putString(KEY_SPREADSHEET_ID, cleanSheet)
                .putString(KEY_LANG, cleanLang);
        if (!cleanSheet.equals(prevSheet)) {
            ed.remove(KEY_LAST_MODIFIED);
        }
        ed.apply();

        applySchedule(appCtx, false);
    }

    /** Called after device boot / package replace to ensure the periodic job is registered. */
    public static synchronized void ensureScheduled(Context ctx) {
        applySchedule(ctx.getApplicationContext(), true);
    }

    /** One run as soon as there is a connection: a reminder was removed or tapped here. */
    static void syncSoon(Context ctx) {
        runOnce(ctx, JOB_SOON_ID, 1500); // several removed at once go up together
    }

    /** Looks a little later whether the marks are really in the cloud: an app writing its table at the same moment can wipe the added row. */
    private static void confirmSoon(Context ctx) {
        runOnce(ctx, JOB_CONFIRM_ID, 90_000);
    }

    private static void runOnce(Context ctx, int jobId, long delayMs) {
        try {
            Context appCtx = ctx.getApplicationContext();
            SharedPreferences sp = prefs(appCtx);
            if (sp.getString(KEY_SPREADSHEET_ID, "").isEmpty()) return;
            JobScheduler js = (JobScheduler) appCtx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            js.schedule(new JobInfo.Builder(jobId, new ComponentName(appCtx, BackgroundSyncJobService.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setMinimumLatency(delayMs)
                    .setPersisted(true)
                    .build());
        } catch (Exception ignored) {
        }
    }

    private static int sanitizeHours(int h) {
        if (h <= 0) return 0;
        if (h == 1 || h == 3 || h == 6 || h == 9 || h == 12 || h == 24) return h;
        return Math.max(1, Math.min(24, h));
    }

    private static void applySchedule(Context appCtx, boolean forceReschedule) {
        try {
            JobScheduler js = (JobScheduler) appCtx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;

            SharedPreferences sp = prefs(appCtx);
            boolean enabled = sp.getBoolean(KEY_ENABLED, false);
            int hours = sanitizeHours(sp.getInt(KEY_INTERVAL_HOURS, 1));
            String sheetId = sp.getString(KEY_SPREADSHEET_ID, "");
            SharedPreferences oauthSp = appCtx.getSharedPreferences(OAUTH_PREFS, Context.MODE_PRIVATE);
            boolean hasRefresh = !oauthSp.getString("refreshToken", "").isEmpty();

            if (!enabled || hours <= 0 || sheetId.isEmpty() || !hasRefresh) {
                js.cancel(JOB_ID);
                return;
            }

            long intervalMs = hours * 3600L * 1000L;
            if (!forceReschedule) {
                JobInfo existing = js.getPendingJob(JOB_ID);
                if (existing != null
                        && existing.getIntervalMillis() == intervalMs
                        && existing.isPersisted()) {
                    return; // Already scheduled with the same interval; don't reset timer
                }
            }

            PersistableBundle extras = new PersistableBundle();
            extras.putInt("hours", hours);

            JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(appCtx, BackgroundSyncJobService.class))
                    .setPeriodic(intervalMs)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .setExtras(extras)
                    .build();
            js.schedule(job);
        } catch (Exception ignored) {
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        cancelled = false;
        final Context appCtx = getApplicationContext();
        executor.execute(() -> {
            boolean needsReschedule = false;
            try {
                needsReschedule = performSync(appCtx);
            } catch (Exception ignored) {
            } finally {
                jobFinished(params, needsReschedule);
            }
        });
        return true; // work continues asynchronously
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        cancelled = true;
        return true; // retry when conditions allow
    }

    @Override
    public void onDestroy() {
        cancelled = true;
        try { executor.shutdown(); } catch (Exception ignored) {}
        super.onDestroy();
    }

    private boolean performSync(Context appCtx) {
        SharedPreferences sp = prefs(appCtx);
        JSONObject acks = ReminderReceiver.getAcks(appCtx);
        if (!sp.getBoolean(KEY_ENABLED, false) && acks.length() == 0) return false;
        String spreadsheetId = sp.getString(KEY_SPREADSHEET_ID, "").trim();
        if (spreadsheetId.isEmpty()) return false;

        SharedPreferences oauthSp = appCtx.getSharedPreferences(OAUTH_PREFS, Context.MODE_PRIVATE);
        String refreshToken = oauthSp.getString("refreshToken", "").trim();
        String clientId = oauthSp.getString("refreshClientId", "").trim();
        if (clientId.isEmpty()) clientId = oauthSp.getString("clientId", "").trim();
        String clientSecret = BuiltinGoogle.secretFor(clientId, oauthSp.getString("clientSecret", "").trim());
        if (refreshToken.isEmpty() || clientId.isEmpty()) return false;

        if (cancelled) return true;

        // 1. Exchange refresh_token for a fresh access_token
        String accessToken = refreshAccessToken(oauthSp, refreshToken, clientId, clientSecret);
        if (accessToken == null || accessToken.isEmpty()) return false;
        if (cancelled) return true;

        // 2. Lightweight metadata check: skip sheet download if Drive file has not changed
        String remoteMod = fetchModifiedTime(spreadsheetId, accessToken);
        String lastMod = sp.getString(KEY_LAST_MODIFIED, "");
        if (acks.length() == 0 && remoteMod != null && !remoteMod.isEmpty() && remoteMod.equals(lastMod)) {
            sp.edit().putLong(KEY_LAST_SYNC_AT, System.currentTimeMillis()).apply();
            return false;
        }
        if (cancelled) return true;

        // 3. Fetch Notes!A1:N from Google Sheets to locate the bn_calendar row
        JSONArray row = new JSONArray();
        String calendarContent = fetchCalendarNoteContent(spreadsheetId, accessToken, row);
        if (calendarContent == null) return acks.length() > 0;
        if (cancelled) return true;
        if (acks.length() > 0) {
            String marked = markDone(calendarContent, acks);
            if (marked != null && row.length() > 12) {
                if (!appendCalendarRow(spreadsheetId, accessToken, row, marked)) return true;
                calendarContent = marked;
                remoteMod = ""; // read again next time
                confirmSoon(appCtx); // the marks are only forgotten once a later look finds them in the cloud
            } else {
                ReminderReceiver.acksSynced(appCtx, acks);
            }
        }

        // 4. Parse calendar items and merge into ReminderReceiver (AlarmManager)
        String lang = sp.getString(KEY_LANG, "en");
        JSONArray remoteItems = buildReminderArrayFromCalendarJson(calendarContent, lang);
        ReminderReceiver.mergeRemoteCalendarItems(appCtx, remoteItems);

        SharedPreferences.Editor ed = sp.edit().putLong(KEY_LAST_SYNC_AT, System.currentTimeMillis());
        if (remoteMod != null && !remoteMod.isEmpty()) ed.putString(KEY_LAST_MODIFIED, remoteMod);
        ed.apply();
        return false;
    }

    private String refreshAccessToken(SharedPreferences oauthSp, String refreshToken, String clientId, String clientSecret) {
        HttpURLConnection conn = null;
        try {
            StringBuilder form = new StringBuilder();
            form.append("client_id=").append(URLEncoder.encode(clientId, "UTF-8"));
            if (!clientSecret.isEmpty()) {
                form.append("&client_secret=").append(URLEncoder.encode(clientSecret, "UTF-8"));
            }
            form.append("&refresh_token=").append(URLEncoder.encode(refreshToken, "UTF-8"));
            form.append("&grant_type=refresh_token");
            byte[] body = form.toString().getBytes(StandardCharsets.UTF_8);

            conn = (HttpURLConnection) new URL("https://oauth2.googleapis.com/token").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body);
            }
            int code = conn.getResponseCode();
            String resp = readAll(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
            if (code >= 200 && code < 300) {
                JSONObject o = new JSONObject(resp);
                String token = o.optString("access_token", "");
                String newRefresh = o.optString("refresh_token", "");
                if (!newRefresh.isEmpty()) {
                    oauthSp.edit().putString("refreshToken", newRefresh).apply();
                }
                return token;
            }
            if (resp != null && resp.contains("invalid_grant")) {
                oauthSp.edit().remove("refreshToken").remove("refreshClientId").apply();
                applySchedule(getApplicationContext(), true);
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private String fetchModifiedTime(String spreadsheetId, String accessToken) {
        HttpURLConnection conn = null;
        try {
            String url = "https://www.googleapis.com/drive/v3/files/"
                    + URLEncoder.encode(spreadsheetId, "UTF-8")
                    + "?fields=modifiedTime";
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                JSONObject o = new JSONObject(readAll(conn.getInputStream()));
                return o.optString("modifiedTime", "");
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    /**
     * Several calendar rows (phones add one each, see appendCalendarRow) as one, by the rules of mergeCalendarContent in
     * storage.js: the newer edit of a reminder wins, a delete wins a tie, then the later ring; "seen" / "closed" always stay.
     */
    static String uniteCalendars(java.util.List<String> contents) {
        java.util.LinkedHashMap<String, JSONObject> all = new java.util.LinkedHashMap<>();
        for (String raw : contents) {
            try {
                JSONArray items = new JSONObject(raw).optJSONArray("items");
                for (int i = 0; items != null && i < items.length(); i++) {
                    JSONObject x = items.optJSONObject(i);
                    String id = x == null ? "" : x.optString("id", "");
                    if (id.isEmpty()) continue;
                    JSONObject cur = all.get(id);
                    if (cur == null) { all.put(id, x); continue; }
                    long ux = parseIsoMillis(x.optString("u", "")), uc = parseIsoMillis(cur.optString("u", ""));
                    boolean dx = x.optBoolean("del", false), dc = cur.optBoolean("del", false);
                    boolean newer = ux != uc ? ux > uc : dx != dc ? dx
                            : parseIsoMillis(x.optString("firedU", "")) > parseIsoMillis(cur.optString("firedU", ""));
                    JSONObject win = new JSONObject((newer ? x : cur).toString());
                    if (!win.optBoolean("del", false)) {
                        for (String k : new String[]{"seen", "done"}) {
                            long v = Math.max(parseIsoMillis(x.optString(k, "")), parseIsoMillis(cur.optString(k, "")));
                            if (v > 0L) win.put(k, isoOf(v));
                        }
                    }
                    all.put(id, win);
                }
            } catch (Exception ignored) {
            }
        }
        try {
            return new JSONObject().put("v", 1).put("items", new JSONArray(all.values())).toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** The calendar with "seen" and "closed" set for these reminders; null when it already says so. */
    static String markDone(String raw, JSONObject acks) {
        try {
            JSONObject root = new JSONObject(raw);
            JSONArray items = root.optJSONArray("items");
            boolean changed = false;
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null || it.optBoolean("del", false)) continue;
                long at = acks.optLong(it.optString("id"), 0L);
                if (at <= 0L || at < parseIsoMillis(it.optString("firedU", "")) || at <= parseIsoMillis(it.optString("done", ""))) continue;
                it.put("seen", isoOf(at)).put("done", isoOf(at));
                changed = true;
            }
            return changed ? root.toString() : null;
        } catch (Exception e) {
            return null;
        }
    }

    private static String isoOf(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms));
    }

    /**
     * Adds the changed calendar as one more row instead of overwriting the old one, so a change another device writes
     * at the same moment is not lost: the apps merge both rows into one with their next sync.
     */
    private boolean appendCalendarRow(String spreadsheetId, String accessToken, JSONArray row, String content) {
        HttpURLConnection conn = null;
        try {
            JSONArray out = new JSONArray(row.toString());
            out.put(2, content);
            out.put(12, isoOf(Math.max(System.currentTimeMillis(), parseIsoMillis(row.optString(12, "")) + 1)));
            byte[] body = new JSONObject().put("majorDimension", "ROWS").put("values", new JSONArray().put(out)).toString().getBytes(StandardCharsets.UTF_8);
            conn = (HttpURLConnection) new URL("https://sheets.googleapis.com/v4/spreadsheets/" + URLEncoder.encode(spreadsheetId, "UTF-8")
                    + "/values/Notes!A1:X:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream os = conn.getOutputStream()) { os.write(body); }
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** rowOut receives the whole row the content came from. */
    private String fetchCalendarNoteContent(String spreadsheetId, String accessToken, JSONArray rowOut) {
        HttpURLConnection conn = null;
        try {
            String url = "https://sheets.googleapis.com/v4/spreadsheets/"
                    + URLEncoder.encode(spreadsheetId, "UTF-8")
                    + "/values/Notes!A1:X";
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;

            JSONObject o = new JSONObject(readAll(conn.getInputStream()));
            JSONArray rows = o.optJSONArray("values");
            if (rows == null) return "";

            String bestContent = "";
            long bestUpdated = Long.MIN_VALUE;
            boolean bestDeleted = false;
            JSONArray bestRow = null;
            java.util.List<String> contents = new java.util.ArrayList<>();

            for (int i = 1; i < rows.length(); i++) {
                JSONArray r = rows.optJSONArray(i);
                if (r == null || r.length() < 3) continue;
                String id = r.optString(0, "");
                if (!CALENDAR_NOTE_ID.equals(id)) continue;
                String content = r.optString(2, "");
                long updatedAt = parseIsoMillis(r.length() > 12 ? r.optString(12, "") : "");
                boolean deleted = r.length() > 13 && "true".equalsIgnoreCase(r.optString(13, ""));
                if (!deleted && content.trim().startsWith("{")) contents.add(content);
                if (updatedAt > bestUpdated || (updatedAt == bestUpdated && deleted && !bestDeleted)) {
                    bestUpdated = updatedAt;
                    bestDeleted = deleted;
                    bestContent = content;
                    bestRow = r;
                }
            }
            for (int i = 0; bestRow != null && i < bestRow.length(); i++) rowOut.put(bestRow.optString(i, ""));
            return bestDeleted ? "" : contents.size() > 1 ? uniteCalendars(contents) : bestContent;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private JSONArray buildReminderArrayFromCalendarJson(String raw, String lang) {
        JSONArray out = new JSONArray();
        if (raw == null || raw.trim().isEmpty()) return out;
        try {
            JSONObject root = new JSONObject(raw);
            JSONArray items = root.optJSONArray("items");
            if (items == null) return out;
            boolean isTr = "tr".equalsIgnoreCase(lang);
            String defaultTitle = isTr ? "Takvim" : "Calendar";

            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it != null && it.optBoolean("del", false)) out.put(new JSONObject().put("id", it.optString("id", "")).put("del", true).put("u", parseIsoMillis(it.optString("u", ""))));
                if (it == null || it.optBoolean("del", false)) continue;
                String id = it.optString("id", "").trim();
                if (id.isEmpty()) continue;

                boolean active = it.optBoolean("active", true);
                long rangAt = parseIsoMillis(it.optString("firedU", "")); // the date that rang last, on any device
                if (!active && rangAt <= 0L) continue;

                long nextMs = parseIsoMillis(it.optString("next", ""));
                if (nextMs <= 0L) nextMs = parseIsoMillis(it.optString("start", ""));
                if (nextMs <= 0L) continue;

                String title = it.optString("title", "").trim();
                if (title.isEmpty()) title = defaultTitle;
                String msg = it.optString("msg", "").trim();
                String repeat = it.optString("repeat", "once");
                int every = Math.max(1, it.optInt("every", 1));
                JSONArray days = it.optJSONArray("days");

                JSONObject rem = new JSONObject();
                rem.put("id", id);
                rem.put("kind", "cal");
                rem.put("u", parseIsoMillis(it.optString("u", "")));
                rem.put("key", "cal:" + id + ":" + nextMs);
                rem.put("triggerAt", active ? nextMs : 0L);
                rem.put("rangAt", rangAt);
                rem.put("seenAt", parseIsoMillis(it.optString("seen", "")));
                rem.put("doneAt", parseIsoMillis(it.optString("done", "")));
                rem.put("rangBody", describe(msg, rangAt, repeat, every, isTr));
                rem.put("title", "\uD83D\uDCC5 " + title);
                rem.put("body", msg.isEmpty() ? describe(msg, nextMs, repeat, every, isTr) : msg);
                rem.put("alarm", it.optBoolean("alarm", false));
                rem.put("noteId", it.optString("noteId", ""));
                rem.put("repeat", repeat);
                rem.put("every", every);
                if (days != null) rem.put("days", days);
                rem.put("start", parseIsoMillis(it.optString("start", "")));
                if (it.optBoolean("skipShort", false)) rem.put("skipShort", true);
                if (!it.optString("until", "").isEmpty()) rem.put("until", it.optString("until"));
                out.put(rem);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    /** Text under the title: the reminder's own message; without one its date and how it repeats. */
    private static String describe(String msg, long at, String repeat, int every, boolean tr) {
        String when = new SimpleDateFormat("d MMM HH:mm", tr ? new Locale("tr", "TR") : Locale.US).format(new Date(at));
        if (!msg.isEmpty()) return when + " \u00B7 " + msg;
        String r = "";
        if (every <= 1 || "monthnth".equals(repeat)) {
            switch (repeat) {
                case "daily": r = tr ? "Her G\u00FCn" : "Daily"; break;
                case "weekly": r = tr ? "Her Hafta" : "Weekly"; break;
                case "monthly": case "monthnth": r = tr ? "Her Ay" : "Monthly"; break;
                case "yearly": r = tr ? "Her Y\u0131l" : "Yearly"; break;
                default: break;
            }
        }
        return r.isEmpty() ? when : when + " \u00B7 " + r;
    }

    private static long parseIsoMillis(String iso) {
        if (iso == null || iso.trim().isEmpty()) return 0L;
        String s = iso.trim();
        String[] patterns = new String[]{
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
                "yyyy-MM-dd'T'HH:mm:ss'Z'",
                "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
                "yyyy-MM-dd'T'HH:mm:ssXXX"
        };
        for (String p : patterns) {
            try {
                SimpleDateFormat sdf = new SimpleDateFormat(p, Locale.US);
                sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date d = sdf.parse(s);
                if (d != null) return d.getTime();
            } catch (Exception ignored) {
            }
        }
        return 0L;
    }

    private static String readAll(InputStream is) {
        if (is == null) return "";
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
