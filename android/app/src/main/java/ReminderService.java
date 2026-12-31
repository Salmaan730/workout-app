package io.github.salmaan730.workout;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.browser.trusted.TrustedWebActivityCallbackRemote;

import com.google.androidbrowserhelper.trusted.DelegationService;
import com.google.androidbrowserhelper.trusted.PermissionStatus;

/**
 * Shows the reminders as this app. Chrome remembers the answer "blocked" until Chrome itself starts again, even after
 * the person allowed notifications in the phone's settings. So from Android 13 on, where the page may ask again
 * at any time, this never answers "blocked", only "you may ask".
 */
public class ReminderService extends DelegationService {
    @Nullable
    @Override
    public Bundle onExtraCommand(@NonNull String command, @NonNull Bundle args, @Nullable TrustedWebActivityCallbackRemote callback) {
        Bundle answer = super.onExtraCommand(command, args, callback);
        if (answer == null || answer.isEmpty() || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return answer;
        if (command.equals("checkNotificationPermission")
                && answer.getInt(AskActivity.STATUS, PermissionStatus.BLOCK) == PermissionStatus.BLOCK) {
            answer.putInt(AskActivity.STATUS, PermissionStatus.ASK);
        }
        if (command.equals("getNotificationPermissionRequestPendingIntent")) {
            // Changeable, because the browser adds where to send the answer. It can only open AskActivity.
            answer.putParcelable("notificationPermissionRequestPendingIntent", PendingIntent.getActivity(this, 0,
                    new Intent(this, AskActivity.class), PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        return answer;
    }
}
