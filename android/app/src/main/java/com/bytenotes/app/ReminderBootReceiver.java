package com.bytenotes.app;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Reschedules all saved Byte Notes reminders after device reboot, app update,
 * clock/timezone change, or exact-alarm permission change.
 */
public class ReminderBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
                || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            ReminderReceiver.rescheduleAll(context);
            BackgroundSyncJobService.ensureScheduled(context);
            if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
                MainActivity.cleanupDownloadedApks(context);
                UpdateInstaller.onReplaced(context);
            }
        }
    }
}
