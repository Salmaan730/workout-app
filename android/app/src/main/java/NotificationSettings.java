package io.github.salmaan730.workout;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * Opens this app's own notification page in the phone's settings, which a web page may not do.
 * It takes nothing from the link that opened it.
 */
public class NotificationSettings extends Activity {
    private boolean opened;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        opened = saved != null && saved.getBoolean("opened");
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putBoolean("opened", opened);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!opened) {
            opened = true;
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
            return;
        }
        // Back from the settings. From Android 13 on the page asks again by itself, see ReminderService.
        // Older phones only tell it when the app starts, so there start it again.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                && getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            // The address makes the launcher open the page again even if it thinks the app is still running
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://salmaan730.github.io/workout-app/?app"), this, LauncherActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        }
        finish();
    }
}
