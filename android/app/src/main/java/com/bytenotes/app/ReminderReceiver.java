package com.bytenotes.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

/**
 * Native Android reminder & alarm scheduler + BroadcastReceiver.
 * Keeps upcoming reminders persisted in SharedPreferences ("bn_reminders") and scheduled via
 * AlarmManager so notifications fire reliably even when the app is in the background, swiped away,
 * or after a device reboot.
 */
public class ReminderReceiver extends BroadcastReceiver {

    static final String ACTION_REMINDER_FIRE = "com.bytenotes.app.ACTION_REMINDER_FIRE";
    private static final String PREFS = "bn_reminders";
    private static final String KEY_ITEMS = "items_json";
    private static final String KEY_FIRED = "fired_map_json";
    private static final String KEY_REQ_CODES = "req_codes_json";

    static final String CHANNEL_REMINDERS = "bytenotes_reminders";
    static final String CHANNEL_ALARMS = "bytenotes_alarms";

    private static final String EXTRA_ID = "bn_rem_id";
    private static final String EXTRA_KEY = "bn_rem_key";
    private static final String EXTRA_TITLE = "bn_rem_title";
    private static final String EXTRA_BODY = "bn_rem_body";
    private static final String EXTRA_ALARM = "bn_rem_alarm";
    private static final String EXTRA_NOTE_ID = "bn_rem_note_id";
    private static final String EXTRA_TRIGGER_AT = "bn_rem_trigger_at";

    private static final long FIRED_RETENTION_MS = 30L * 86400L * 1000L;
    private static final long MISSED_FIRE_WINDOW_MS = 7L * 86400L * 1000L;
    private static final String KEY_SINCE = "seen_since";
    private static final String KEY_OPEN = "open_json"; // notifications in the tray: id -> what they show
    private static final String KEY_ACKS = "acks_json"; // removed or tapped here: id -> date; waits for the sync
    private static final String GROUP = "bytenotes_reminders";
    private static final int GROUP_ID = 199999;
    static final String ACTION_REMINDER_REMOVED = "com.bytenotes.app.ACTION_REMINDER_REMOVED";
    static final String EXTRA_OPEN_REMINDER = "bn_open_reminder";

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static int requestCodeForId(String id) {
        int h = (id != null ? id.hashCode() : 0) & 0x0FFFFFFF;
        return 100000 + h;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (ACTION_REMINDER_REMOVED.equals(intent.getAction())) {
            acknowledge(context, intent.getStringExtra(EXTRA_ID), intent.getLongExtra(EXTRA_TRIGGER_AT, 0L));
            return;
        }
        if (!ACTION_REMINDER_FIRE.equals(intent.getAction())) return;
        Context appCtx = context.getApplicationContext();
        String id = intent.getStringExtra(EXTRA_ID);
        String key = intent.getStringExtra(EXTRA_KEY);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        boolean alarm = intent.getBooleanExtra(EXTRA_ALARM, false);
        String noteId = intent.getStringExtra(EXTRA_NOTE_ID);
        long triggerAt = intent.getLongExtra(EXTRA_TRIGGER_AT, 0L);

        synchronized (ReminderReceiver.class) {
            if (key != null && !key.isEmpty() && isAlreadyFired(appCtx, key)) {
                advanceOrRemoveStoredItem(appCtx, id, triggerAt); // shown already: only its next date is planned
                return;
            }
            if (key != null && !key.isEmpty()) {
                markFired(appCtx, key, System.currentTimeMillis());
            }

            postNotification(appCtx, title, body, alarm, noteId, id, triggerAt);

            // Advance recurring item or remove one-shot item from native store
            if (id != null && !id.isEmpty()) {
                advanceOrRemoveStoredItem(appCtx, id, triggerAt);
            }
        }
    }

    /** Called from WebView (via MainActivity.AndroidBridge) whenever reminders change. */
    public static synchronized void syncFromJson(Context context, String json) {
        Context appCtx = context.getApplicationContext();
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        SharedPreferences sp = prefs(appCtx);

        // Cancel all previously scheduled PendingIntents first so deleted/edited reminders never fire
        cancelAllScheduled(appCtx, am, sp);

        JSONArray parsed;
        try {
            parsed = new JSONArray(json != null && !json.isEmpty() ? json : "[]");
        } catch (Exception e) {
            parsed = new JSONArray();
        }

        long now = System.currentTimeMillis();
        JSONArray stored = new JSONArray();
        JSONArray reqCodes = new JSONArray();
        Set<String> seenIds = new HashSet<>();

        for (int i = 0; i < parsed.length(); i++) {
            JSONObject raw = parsed.optJSONObject(i);
            if (raw == null) continue;
            String id = raw.optString("id", "").trim();
            if (id.isEmpty() || !seenIds.add(id)) continue;

            long triggerAt = raw.optLong("triggerAt", 0L);
            if (triggerAt <= 0L) continue;

            String kind = raw.optString("kind", "cal");
            String repeat = raw.optString("repeat", "once");
            int every = Math.max(1, raw.optInt("every", 1));
            JSONArray days = raw.optJSONArray("days");
            long until = untilMs(raw);

            // If triggerAt is already in the past, advance recurring items to next future occurrence;
            // one-shot past items are handled immediately by WebView's own tick().
            if (triggerAt <= now) {
                if ("once".equals(repeat) || "timeline".equals(kind)) {
                    continue;
                }
                long next = advanceToFuture(triggerAt, now, repeat, every, days, until, raw);
                if (next <= now) continue;
                triggerAt = next;
            }

            String key = buildKey(kind, id, triggerAt, raw.optString("key", ""));
            if (isAlreadyFired(appCtx, key)) {
                if (!"once".equals(repeat) && !"timeline".equals(kind)) {
                    long next = advanceToFuture(triggerAt, triggerAt + 1000L, repeat, every, days, until, raw);
                    if (next > now) {
                        triggerAt = next;
                        key = buildKey(kind, id, triggerAt, "");
                    } else {
                        continue;
                    }
                } else {
                    continue;
                }
            }

            try {
                JSONObject item = new JSONObject();
                item.put("id", id);
                item.put("kind", kind);
                item.put("key", key);
                item.put("triggerAt", triggerAt);
                item.put("title", raw.optString("title", "Byte Notes"));
                item.put("body", raw.optString("body", ""));
                item.put("alarm", raw.optBoolean("alarm", false));
                item.put("noteId", raw.optString("noteId", ""));
                item.put("repeat", repeat);
                item.put("every", every);
                if (days != null) item.put("days", days);
                if (until > 0) item.put("until", until);
                item.put("u", raw.optLong("u", 0L));
                if (raw.optLong("start", 0L) > 0L) item.put("start", raw.optLong("start", 0L));
                if (raw.optBoolean("skipShort", false)) item.put("skipShort", true);

                stored.put(item);
                int rc = requestCodeForId(id);
                reqCodes.put(rc);
                scheduleSingle(appCtx, am, item, rc);
            } catch (Exception ignored) {
            }
        }

        sp.edit()
                .putString(KEY_ITEMS, stored.toString())
                .putString(KEY_REQ_CODES, reqCodes.toString())
                .apply();
    }

    /**
     * Merges calendar reminders pulled from Google Drive in the background (while the app is closed)
     * with existing non-calendar local items (legacy note reminders & timeline milestones), firing
     * any recently-missed items (within 24h) and scheduling all upcoming alarms.
     */
    public static synchronized void mergeRemoteCalendarItems(Context context, JSONArray remoteCalItems) {
        Context appCtx = context.getApplicationContext();
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        SharedPreferences sp = prefs(appCtx);

        JSONArray existing;
        try {
            existing = new JSONArray(sp.getString(KEY_ITEMS, "[]"));
        } catch (Exception e) {
            existing = new JSONArray();
        }

        cancelAllScheduled(appCtx, am, sp);

        long now = System.currentTimeMillis();
        JSONArray stored = new JSONArray();
        JSONArray reqCodes = new JSONArray();
        Set<String> seenIds = new HashSet<>();

        java.util.HashMap<String, JSONObject> remote = new java.util.HashMap<>();
        for (int i = 0; remoteCalItems != null && i < remoteCalItems.length(); i++) {
            JSONObject r = remoteCalItems.optJSONObject(i);
            if (r != null) remote.put(r.optString("id", "").trim(), r);
        }
        // Keep existing non-calendar items (note reminders & timeline milestones), and calendar reminders made or changed
        // on this phone that are not in the cloud yet: their alarm must not go with an older cloud copy
        for (int i = 0; i < existing.length(); i++) {
            JSONObject item = existing.optJSONObject(i);
            if (item == null) continue;
            if ("cal".equals(item.optString("kind", "cal"))) {
                JSONObject r = remote.get(item.optString("id", "").trim());
                if (r != null && r.optLong("u", 0L) >= item.optLong("u", 0L)) continue;
            }
            String id = item.optString("id", "").trim();
            long triggerAt = item.optLong("triggerAt", 0L);
            if (id.isEmpty() || triggerAt <= now || !seenIds.add(id)) continue;
            stored.put(item);
            int rc = requestCodeForId(id);
            reqCodes.put(rc);
            scheduleSingle(appCtx, am, item, rc);
        }

        // Add/merge remote calendar items
        if (remoteCalItems != null) {
            for (int i = 0; i < remoteCalItems.length(); i++) {
                JSONObject raw = remoteCalItems.optJSONObject(i);
                if (raw == null || raw.optBoolean("del", false)) continue;
                String id = raw.optString("id", "").trim();
                if (id.isEmpty() || !seenIds.add(id)) continue;

                // Another device rang first and moved the reminder on: that date is still shown on this phone
                long rangAt = raw.optLong("rangAt", 0L);
                long doneAt = raw.optLong("doneAt", 0L);
                if (doneAt > 0L) closeNotification(appCtx, id, doneAt);
                // not when it was already seen on another device
                if (rangAt > 0L && raw.optLong("seenAt", 0L) < rangAt && claim(appCtx, "cal:" + id + ":" + rangAt, rangAt, true)) {
                    postNotification(appCtx, raw.optString("title", "Byte Notes"), raw.optString("rangBody", raw.optString("body", "")),
                            raw.optBoolean("alarm", false), raw.optString("noteId", ""), id, rangAt);
                }
                long triggerAt = raw.optLong("triggerAt", 0L);
                if (triggerAt <= 0L) continue;

                String repeat = raw.optString("repeat", "once");
                int every = Math.max(1, raw.optInt("every", 1));
                JSONArray days = raw.optJSONArray("days");
            long until = untilMs(raw);
                String key = buildKey("cal", id, triggerAt, raw.optString("key", ""));

                if (triggerAt <= now) {
                    if (now - triggerAt <= MISSED_FIRE_WINDOW_MS && !isAlreadyFired(appCtx, key)) {
                        markFired(appCtx, key, now);
                        postNotification(
                                appCtx,
                                raw.optString("title", "Byte Notes"),
                                raw.optString("body", ""),
                                raw.optBoolean("alarm", false),
                                raw.optString("noteId", ""),
                                id,
                                triggerAt
                        );
                    }
                    if ("once".equals(repeat)) continue;
                    long next = advanceToFuture(triggerAt, now, repeat, every, days, until, raw);
                    if (next <= now) continue;
                    triggerAt = next;
                    key = buildKey("cal", id, triggerAt, "");
                }

                if (isAlreadyFired(appCtx, key)) {
                    if ("once".equals(repeat)) continue;
                    long next = advanceToFuture(triggerAt, triggerAt + 1000L, repeat, every, days, until, raw);
                    if (next <= now) continue;
                    triggerAt = next;
                    key = buildKey("cal", id, triggerAt, "");
                }

                try {
                    JSONObject item = new JSONObject();
                    item.put("id", id);
                    item.put("kind", "cal");
                    item.put("key", key);
                    item.put("triggerAt", triggerAt);
                    item.put("title", raw.optString("title", "Byte Notes"));
                    item.put("body", raw.optString("body", ""));
                    item.put("alarm", raw.optBoolean("alarm", false));
                    item.put("noteId", raw.optString("noteId", ""));
                    item.put("repeat", repeat);
                    item.put("every", every);
                    if (days != null) item.put("days", days);
                if (until > 0) item.put("until", until);
                    item.put("u", raw.optLong("u", 0L));
                if (raw.optLong("start", 0L) > 0L) item.put("start", raw.optLong("start", 0L));
                if (raw.optBoolean("skipShort", false)) item.put("skipShort", true);

                    stored.put(item);
                    int rc = requestCodeForId(id);
                    reqCodes.put(rc);
                    scheduleSingle(appCtx, am, item, rc);
                } catch (Exception ignored) {
                }
            }
        }

        sp.edit()
                .putString(KEY_ITEMS, stored.toString())
                .putString(KEY_REQ_CODES, reqCodes.toString())
                .apply();
    }

    /** Called on device boot, app update, time/timezone change, or exact-alarm permission grant. */
    public static synchronized void rescheduleAll(Context context) {
        Context appCtx = context.getApplicationContext();
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        SharedPreferences sp = prefs(appCtx);
        since(appCtx);
        restoreOpen(appCtx);

        JSONArray items;
        try {
            items = new JSONArray(sp.getString(KEY_ITEMS, "[]"));
        } catch (Exception e) {
            return;
        }

        cancelAllScheduled(appCtx, am, sp);

        long now = System.currentTimeMillis();
        JSONArray kept = new JSONArray();
        JSONArray reqCodes = new JSONArray();

        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", "").trim();
            if (id.isEmpty()) continue;

            long triggerAt = item.optLong("triggerAt", 0L);
            String kind = item.optString("kind", "cal");
            String repeat = item.optString("repeat", "once");
            int every = Math.max(1, item.optInt("every", 1));
            JSONArray days = item.optJSONArray("days");
            long until = untilMs(item);
            String key = item.optString("key", buildKey(kind, id, triggerAt, ""));

            if (triggerAt <= now) {
                // Missed while device was powered off: fire if within 24h and not yet fired
                if (now - triggerAt <= MISSED_FIRE_WINDOW_MS && !isAlreadyFired(appCtx, key)) {
                    markFired(appCtx, key, now);
                    postNotification(
                            appCtx,
                            item.optString("title", "Byte Notes"),
                            item.optString("body", ""),
                            item.optBoolean("alarm", false),
                            item.optString("noteId", ""),
                            id,
                            triggerAt
                    );
                }
                if (!"once".equals(repeat) && !"timeline".equals(kind)) {
                    long next = advanceToFuture(triggerAt, now, repeat, every, days, until, item);
                    if (next > now) {
                        try {
                            item.put("triggerAt", next);
                            item.put("key", buildKey(kind, id, next, ""));
                            kept.put(item);
                            int rc = requestCodeForId(id);
                            reqCodes.put(rc);
                            scheduleSingle(appCtx, am, item, rc);
                        } catch (Exception ignored) {
                        }
                    }
                }
                continue;
            }

            kept.put(item);
            int rc = requestCodeForId(id);
            reqCodes.put(rc);
            scheduleSingle(appCtx, am, item, rc);
        }

        sp.edit()
                .putString(KEY_ITEMS, kept.toString())
                .putString(KEY_REQ_CODES, reqCodes.toString())
                .apply();
    }

    /** Returns JSON map of { key: firedTimestampMs } so WebView can avoid duplicate notifications. */
    public static synchronized String getFiredMapJson(Context context) {
        Context appCtx = context.getApplicationContext();
        JSONObject map = pruneFiredMap(loadFiredMap(appCtx), System.currentTimeMillis());
        prefs(appCtx).edit().putString(KEY_FIRED, map.toString()).apply();
        return map.toString();
    }

    static int notificationId(String id) {
        return 200000 + (id.hashCode() & 0x0FFFFFFF);
    }

    private static JSONObject loadMap(Context appCtx, String key) {
        try { return new JSONObject(prefs(appCtx).getString(key, "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    /** The user removed or tapped the notification: the other devices hear about it with the next sync, at once if possible. */
    static synchronized void acknowledge(Context context, String id, long at) {
        if (id == null || id.isEmpty() || at <= 0L) return;
        Context appCtx = context.getApplicationContext();
        JSONObject open = loadMap(appCtx, KEY_OPEN), acks = loadMap(appCtx, KEY_ACKS);
        JSONObject shown = open.optJSONObject(id);
        if (shown != null && shown.optLong("at") <= at) { // never a newer date of the same reminder
            open.remove(id);
            // tapped through its bundle, the notification itself is still there
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(notificationId(id));
        }
        try { acks.put(id, Math.max(at, acks.optLong(id, 0L))); } catch (Exception ignored) {}
        prefs(appCtx).edit().putString(KEY_OPEN, open.toString()).putString(KEY_ACKS, acks.toString()).apply();
        updateBundle(appCtx);
        BackgroundSyncJobService.syncSoon(appCtx);
    }

    static synchronized JSONObject getAcks(Context context) {
        JSONObject acks = loadMap(context.getApplicationContext(), KEY_ACKS), out = new JSONObject();
        long now = System.currentTimeMillis();
        for (Iterator<String> it = acks.keys(); it.hasNext(); ) {
            String k = it.next();
            if (now - acks.optLong(k) < MISSED_FIRE_WINDOW_MS) try { out.put(k, acks.optLong(k)); } catch (Exception ignored) {}
        }
        return out;
    }

    /** These are in the cloud now. */
    static synchronized void acksSynced(Context context, JSONObject sent) {
        Context appCtx = context.getApplicationContext();
        JSONObject acks = getAcks(appCtx);
        for (Iterator<String> it = sent.keys(); it.hasNext(); ) {
            String k = it.next();
            if (acks.optLong(k) <= sent.optLong(k)) acks.remove(k);
        }
        prefs(appCtx).edit().putString(KEY_ACKS, acks.toString()).apply();
    }

    /** Clicked or removed on another device: it leaves this phone's tray too (never a newer date of the reminder). */
    static synchronized void closeNotification(Context context, String id, long doneAt) {
        Context appCtx = context.getApplicationContext();
        JSONObject open = loadMap(appCtx, KEY_OPEN), o = open.optJSONObject(id);
        if (o == null || o.optLong("at") > doneAt) return;
        open.remove(id);
        prefs(appCtx).edit().putString(KEY_OPEN, open.toString()).apply();
        NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(notificationId(id));
        updateBundle(appCtx);
    }

    /**
     * Our own bundle for the reminders. Android bundles several notifications of an app by itself, but a tap on its bundle
     * only opens the app and drops all of them. A tap on ours opens the newest reminder, the others stay.
     */
    private static void updateBundle(Context appCtx) {
        try {
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            JSONObject open = loadMap(appCtx, KEY_OPEN);
            String newest = null;
            NotificationCompat.InboxStyle lines = new NotificationCompat.InboxStyle();
            for (Iterator<String> it = open.keys(); it.hasNext(); ) {
                String k = it.next();
                JSONObject o = open.optJSONObject(k);
                if (o == null) continue;
                lines.addLine(o.optString("title"));
                if (newest == null || o.optLong("at") >= open.optJSONObject(newest).optLong("at")) newest = k;
            }
            // (removed only when it is empty: removing it would take the reminders in it along)
            if (newest == null) { nm.cancel(GROUP_ID); return; }
            String lang = appCtx.getSharedPreferences("bn_ui_prefs", Context.MODE_PRIVATE).getString("appLang", "");
            boolean tr = "tr".equalsIgnoreCase(lang.isEmpty() ? java.util.Locale.getDefault().getLanguage() : lang);
            String text = open.length() + (tr ? " hatırlatıcı" : open.length() == 1 ? " reminder" : " reminders");
            JSONObject o = open.optJSONObject(newest);
            Intent tap = new Intent(appCtx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .putExtra(EXTRA_OPEN_REMINDER, new JSONObject().put("id", newest).put("noteId", o.optString("noteId")).put("at", o.optLong("at"))
                            .put("title", o.optString("title")).put("body", o.optString("body")).toString());
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            nm.notify(GROUP_ID, new NotificationCompat.Builder(appCtx, CHANNEL_REMINDERS)
                    .setSmallIcon(R.drawable.ic_stat_bytenotes)
                    .setColor(0xFF2563EB)
                    .setContentTitle("Byte Notes")
                    .setContentText(text)
                    .setStyle(lines.setSummaryText(text))
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setGroup(GROUP).setGroupSummary(true)
                    .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                    .setSilent(true)
                    .setContentIntent(PendingIntent.getActivity(appCtx, GROUP_ID, tap, piFlags))
                    .build());
        } catch (Exception ignored) {
        }
    }

    /** Android empties the tray when the phone restarts: reminders nobody removed are put back, without a sound. */
    private static void restoreOpen(Context appCtx) {
        try {
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            Set<Integer> there = new HashSet<>();
            for (android.service.notification.StatusBarNotification n : nm.getActiveNotifications()) there.add(n.getId());
            JSONObject open = loadMap(appCtx, KEY_OPEN);
            for (Iterator<String> it = open.keys(); it.hasNext(); ) {
                String id = it.next();
                JSONObject o = open.optJSONObject(id);
                if (o == null || there.contains(notificationId(id)) || System.currentTimeMillis() - o.optLong("at") > MISSED_FIRE_WINDOW_MS) continue;
                post(appCtx, o.optString("title"), o.optString("body"), false, o.optString("noteId"), id, o.optLong("at"), true);
            }
            updateBundle(appCtx);
        } catch (Exception ignored) {
        }
    }

    /** Dates that rang before this phone kept its list of shown ones are not brought up again. */
    private static long since(Context appCtx) {
        SharedPreferences sp = prefs(appCtx);
        long s = sp.getLong(KEY_SINCE, 0L);
        if (s <= 0L) {
            s = System.currentTimeMillis();
            sp.edit().putLong(KEY_SINCE, s).apply();
        }
        return s;
    }

    /**
     * True when this date of a reminder has to be shown on this phone now; it then counts as shown.
     * late = it already rang on another device (only dates of the last week, and none from before the list began).
     */
    public static synchronized boolean claim(Context context, String key, long at, boolean late) {
        Context appCtx = context.getApplicationContext();
        long now = System.currentTimeMillis(), since = since(appCtx);
        if (key == null || key.isEmpty() || isAlreadyFired(appCtx, key)) return false;
        if (late && (at <= since || now - at > MISSED_FIRE_WINDOW_MS)) return false;
        markFired(appCtx, key, now);
        return true;
    }

    private static void advanceOrRemoveStoredItem(Context appCtx, String targetId, long firedTriggerAt) {
        SharedPreferences sp = prefs(appCtx);
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        JSONArray items;
        try {
            items = new JSONArray(sp.getString(KEY_ITEMS, "[]"));
        } catch (Exception e) {
            return;
        }

        long now = System.currentTimeMillis();
        JSONArray nextItems = new JSONArray();
        JSONArray reqCodes = new JSONArray();

        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", "");
            if (id.equals(targetId)) {
                String kind = item.optString("kind", "cal");
                String repeat = item.optString("repeat", "once");
                int every = Math.max(1, item.optInt("every", 1));
                JSONArray days = item.optJSONArray("days");
            long until = untilMs(item);
                long baseMs = firedTriggerAt > 0L ? firedTriggerAt : item.optLong("triggerAt", now);

                if (!"once".equals(repeat) && !"timeline".equals(kind)) {
                    long next = advanceToFuture(baseMs, Math.max(now, baseMs + 1000L), repeat, every, days, until, item);
                    if (next > now) {
                        try {
                            item.put("triggerAt", next);
                            item.put("key", buildKey(kind, id, next, ""));
                            nextItems.put(item);
                            int rc = requestCodeForId(id);
                            reqCodes.put(rc);
                            scheduleSingle(appCtx, am, item, rc);
                        } catch (Exception ignored) {
                        }
                    }
                }
                continue;
            }
            nextItems.put(item);
            reqCodes.put(requestCodeForId(id));
        }

        sp.edit()
                .putString(KEY_ITEMS, nextItems.toString())
                .putString(KEY_REQ_CODES, reqCodes.toString())
                .apply();
    }

    private static void cancelAllScheduled(Context appCtx, AlarmManager am, SharedPreferences sp) {
        if (am == null) return;
        try {
            JSONArray oldCodes = new JSONArray(sp.getString(KEY_REQ_CODES, "[]"));
            int piFlags = PendingIntent.FLAG_NO_CREATE
                    | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            for (int i = 0; i < oldCodes.length(); i++) {
                int rc = oldCodes.optInt(i, -1);
                if (rc < 0) continue;
                Intent intent = new Intent(appCtx, ReminderReceiver.class);
                intent.setAction(ACTION_REMINDER_FIRE);
                PendingIntent pi = PendingIntent.getBroadcast(appCtx, rc, intent, piFlags);
                if (pi != null) {
                    am.cancel(pi);
                    pi.cancel();
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void scheduleSingle(Context appCtx, AlarmManager am, JSONObject item, int requestCode) {
        if (am == null || item == null) return;
        long triggerAt = item.optLong("triggerAt", 0L);
        if (triggerAt <= 0L) return;

        Intent fireIntent = new Intent(appCtx, ReminderReceiver.class);
        fireIntent.setAction(ACTION_REMINDER_FIRE);
        fireIntent.putExtra(EXTRA_ID, item.optString("id", ""));
        fireIntent.putExtra(EXTRA_KEY, item.optString("key", ""));
        fireIntent.putExtra(EXTRA_TITLE, item.optString("title", "Byte Notes"));
        fireIntent.putExtra(EXTRA_BODY, item.optString("body", ""));
        fireIntent.putExtra(EXTRA_ALARM, item.optBoolean("alarm", false));
        fireIntent.putExtra(EXTRA_NOTE_ID, item.optString("noteId", ""));
        fireIntent.putExtra(EXTRA_TRIGGER_AT, triggerAt);

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(appCtx, requestCode, fireIntent, piFlags);

        boolean isAlarm = item.optBoolean("alarm", false);
        try {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (isAlarm && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && canExact) {
                Intent showIntent = new Intent(appCtx, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent showPi = PendingIntent.getActivity(appCtx, requestCode + 1, showIntent, piFlags);
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(triggerAt, showPi), pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                if (canExact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
        } catch (SecurityException se) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
            } catch (Exception ignored) {
            }
        } catch (Exception ignored) {
        }
    }

    public static void ensureChannels(Context ctx, NotificationManager nm) {
        if (nm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationChannel remCh = new NotificationChannel(
                CHANNEL_REMINDERS,
                "Byte Notes Reminders",
                NotificationManager.IMPORTANCE_HIGH
        );
        remCh.enableVibration(true);
        remCh.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(remCh);

        NotificationChannel alarmCh = new NotificationChannel(
                CHANNEL_ALARMS,
                "Byte Notes Alarms",
                NotificationManager.IMPORTANCE_HIGH
        );
        alarmCh.enableVibration(true);
        alarmCh.setVibrationPattern(new long[]{0, 400, 250, 400, 250, 400});
        alarmCh.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        Uri alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmSound == null) alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (alarmSound != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            alarmCh.setSound(alarmSound, attrs);
        }
        nm.createNotificationChannel(alarmCh);
    }

    /** at = the date that rings; with id / noteId a tap opens that reminder. The notification stays until it is swiped away or tapped. */
    public static synchronized void postNotification(Context ctx, String title, String body, boolean alarm, String noteId, String id, long at) {
        post(ctx, title, body, alarm, noteId, id, at, false);
        if (id == null || id.isEmpty() || at <= 0L) return;
        Context appCtx = ctx.getApplicationContext();
        JSONObject open = loadMap(appCtx, KEY_OPEN);
        try {
            open.put(id, new JSONObject().put("at", at).put("title", title).put("body", body).put("noteId", noteId == null ? "" : noteId));
            prefs(appCtx).edit().putString(KEY_OPEN, open.toString()).apply();
        } catch (Exception ignored) {
        }
        updateBundle(appCtx);
    }

    private static void post(Context ctx, String title, String body, boolean alarm, String noteId, String id, long at, boolean silent) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return;
            }
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            ensureChannels(ctx, nm);

            String chId = alarm ? CHANNEL_ALARMS : CHANNEL_REMINDERS;
            Intent tapIntent = new Intent(ctx, MainActivity.class);
            tapIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if ((noteId != null && !noteId.isEmpty()) || (id != null && !id.isEmpty())) {
                tapIntent.putExtra(EXTRA_OPEN_REMINDER, new JSONObject()
                        .put("id", id == null ? "" : id).put("noteId", noteId == null ? "" : noteId).put("at", at)
                        .put("title", title == null ? "" : title).put("body", body == null ? "" : body).toString());
            }

            int notifId = (id != null && !id.isEmpty())
                    ? notificationId(id)
                    : (int) (System.currentTimeMillis() & 0x7fffffff);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, tapIntent, piFlags);

            String safeTitle = (title != null && !title.trim().isEmpty()) ? title : "Byte Notes";
            String safeBody = body != null ? body : "";

            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, chId)
                    .setSmallIcon(R.drawable.ic_stat_bytenotes)
                    .setLargeIcon(BitmapFactory.decodeResource(ctx.getResources(), R.mipmap.ic_launcher))
                    .setColor(0xFF2563EB)
                    .setContentTitle(safeTitle)
                    .setContentText(safeBody)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(alarm ? NotificationCompat.CATEGORY_ALARM : NotificationCompat.CATEGORY_REMINDER)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setDefaults(alarm ? NotificationCompat.DEFAULT_VIBRATE : NotificationCompat.DEFAULT_ALL)
                    .setContentIntent(pi)
                    .setAutoCancel(true);
            if (id != null && !id.isEmpty() && at > 0L) {
                Intent gone = new Intent(ctx, ReminderReceiver.class).setAction(ACTION_REMINDER_REMOVED).putExtra(EXTRA_ID, id).putExtra(EXTRA_TRIGGER_AT, at);
                b.setDeleteIntent(PendingIntent.getBroadcast(ctx, notifId, gone, piFlags));
                b.setGroup(GROUP).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN);
            }
            if (silent) b.setSilent(true);

            nm.notify(notifId, b.build());
        } catch (Exception ignored) {
        }
    }

    private static String buildKey(String kind, String id, long triggerAt, String explicitKey) {
        if ("timeline".equals(kind) && explicitKey != null && !explicitKey.isEmpty()) {
            return explicitKey;
        }
        return kind + ":" + id + ":" + triggerAt;
    }

    private static JSONObject loadFiredMap(Context appCtx) {
        try {
            return new JSONObject(prefs(appCtx).getString(KEY_FIRED, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static JSONObject pruneFiredMap(JSONObject map, long now) {
        JSONObject out = new JSONObject();
        long cutoff = now - FIRED_RETENTION_MS;
        Iterator<String> it = map.keys();
        while (it.hasNext()) {
            String k = it.next();
            long ts = map.optLong(k, 0L);
            if (ts >= cutoff) {
                try { out.put(k, ts); } catch (Exception ignored) {}
            }
        }
        return out;
    }

    private static boolean isAlreadyFired(Context appCtx, String key) {
        if (key == null || key.isEmpty()) return false;
        return loadFiredMap(appCtx).has(key);
    }

    private static void markFired(Context appCtx, String key, long firedAtMs) {
        if (key == null || key.isEmpty()) return;
        JSONObject map = pruneFiredMap(loadFiredMap(appCtx), firedAtMs);
        try {
            map.put(key, firedAtMs);
        } catch (Exception ignored) {
        }
        prefs(appCtx).edit().putString(KEY_FIRED, map.toString()).apply();
    }

    /** Mirrors storage.js stepCal() so recurring reminders keep firing even when the app stays closed. */
    private static long untilMs(JSONObject o) {
        Object v = o.opt("until");
        if (v instanceof Number) return ((Number) v).longValue();
        if (v instanceof String && !((String) v).isEmpty()) {
            try {
                java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
                f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                return f.parse((String) v).getTime();
            } catch (Exception ignored) { }
        }
        return -1L;
    }

    private static long advanceToFuture(long baseMs, long afterMs, String repeat, int every, JSONArray days, long until, JSONObject src) {
        if (repeat == null || "once".equals(repeat)) return -1L;
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(baseMs);
        // The day and time it was set for: a reminder on the 31st comes back to the 31st after a short month
        Calendar anchor = Calendar.getInstance();
        long start = src != null ? src.optLong("start", 0L) : 0L;
        anchor.setTimeInMillis(start > 0L ? start : baseMs);
        boolean skipShort = src != null && src.optBoolean("skipShort", false);
        int guard = 0;
        while (cal.getTimeInMillis() <= afterMs && guard++ < 5000) {
            if (!stepCalendar(cal, repeat, every, days, anchor, skipShort)) return -1L;
            cal.set(Calendar.HOUR_OF_DAY, anchor.get(Calendar.HOUR_OF_DAY));
            cal.set(Calendar.MINUTE, anchor.get(Calendar.MINUTE));
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
        }
        if (until > 0 && cal.getTimeInMillis() > until) return -1L;
        return cal.getTimeInMillis() > afterMs ? cal.getTimeInMillis() : -1L;
    }

    private static boolean stepCalendar(Calendar cal, String repeat, int every, JSONArray days, Calendar anchor, boolean skipShort) {
        if ("weekdays".equals(repeat) || "weekend".equals(repeat) || "days".equals(repeat)) {
            Set<Integer> allowed = new HashSet<>();
            if ("weekdays".equals(repeat)) {
                for (int d = 1; d <= 5; d++) allowed.add(d);
            } else if ("weekend".equals(repeat)) {
                allowed.add(0);
                allowed.add(6);
            } else if (days != null) {
                for (int i = 0; i < days.length(); i++) {
                    int v = days.optInt(i, -1);
                    if (v >= 0 && v <= 6) allowed.add(v);
                }
            }
            if (allowed.isEmpty()) return false;
            for (int i = 0; i < 7; i++) {
                cal.add(Calendar.DAY_OF_MONTH, 1);
                int jsDay = cal.get(Calendar.DAY_OF_WEEK) - 1; // Sun=0 .. Sat=6
                if (allowed.contains(jsDay)) return true;
            }
            return false;
        }
        if ("monthnth".equals(repeat)) {
            int wd = days != null && days.length() > 0 ? days.optInt(0, 0) : cal.get(Calendar.DAY_OF_WEEK) - 1;
            int nth = Math.min(5, Math.max(1, every));
            long base = cal.getTimeInMillis();
            for (int k = 0; k < 3; k++) {
                Calendar c = (Calendar) cal.clone();
                c.set(Calendar.DAY_OF_MONTH, 1);
                c.add(Calendar.MONTH, k);
                if (nth >= 5) {
                    c.set(Calendar.DAY_OF_MONTH, c.getActualMaximum(Calendar.DAY_OF_MONTH));
                    while (c.get(Calendar.DAY_OF_WEEK) - 1 != wd) c.add(Calendar.DAY_OF_MONTH, -1);
                } else {
                    while (c.get(Calendar.DAY_OF_WEEK) - 1 != wd) c.add(Calendar.DAY_OF_MONTH, 1);
                    c.add(Calendar.DAY_OF_MONTH, 7 * (nth - 1));
                }
                if (c.getTimeInMillis() > base) { cal.setTimeInMillis(c.getTimeInMillis()); return true; }
            }
            return false;
        }
        int step = Math.max(1, every);
        if ("daily".equals(repeat)) {
            cal.add(Calendar.DAY_OF_MONTH, step);
            return true;
        }
        if ("weekly".equals(repeat)) {
            cal.add(Calendar.DAY_OF_MONTH, 7 * step);
            return true;
        }
        if ("monthly".equals(repeat) || "yearly".equals(repeat)) {
            boolean monthly = "monthly".equals(repeat);
            int want = anchor.get(Calendar.DAY_OF_MONTH);
            cal.set(Calendar.DAY_OF_MONTH, 1);
            for (int tries = 0; tries < 48; tries++) {
                cal.add(Calendar.MONTH, monthly ? step : 12 * step);
                int max = cal.getActualMaximum(Calendar.DAY_OF_MONTH);
                if (skipShort && monthly && want > max) continue; // "skip short months"
                cal.set(Calendar.DAY_OF_MONTH, Math.min(want, max));
                return true;
            }
            return false;
        }
        return false;
    }
}
