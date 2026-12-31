package io.github.salmaan730.workout;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.Log;

import androidx.annotation.RequiresApi;

import com.google.androidbrowserhelper.trusted.PermissionStatus;

/** Lets the phone ask "Allow notifications?" and tells the browser the answer. See ReminderService. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
public class AskActivity extends Activity {
    static final String STATUS = "permissionStatus";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Already allowed, or refused for good: then the phone answers at once without a question
        if (saved == null) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        boolean on = getSystemService(NotificationManager.class).areNotificationsEnabled();
        Messenger browser = getIntent().getParcelableExtra("messenger", Messenger.class);
        if (browser != null) {
            Message message = Message.obtain();
            message.getData().putInt(STATUS, on ? PermissionStatus.ALLOW : PermissionStatus.ASK);
            try { browser.send(message); } catch (RemoteException e) { Log.w("Workout", "The browser is gone", e); }
        }
        finish();
    }
}
