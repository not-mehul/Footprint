package io.github.notmehul.footprint.trip

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import io.github.notmehul.footprint.MainActivity
import io.github.notmehul.footprint.R

/**
 * The trip plan's reminder (src/state/trip.ts): "You planned to be back by
 * 18:00", raised at that time by the alarm manager even with the app
 * closed. Tapping it opens Footprint on your position, ready to send.
 * Inexact on purpose: a few minutes either way needs no exact-alarm
 * permission, and it's one reminder, not a timer.
 */
object TripReminder {
    const val CHANNEL = "trip"
    const val EXTRA_OPEN = "footprint.tripReminder"
    private const val ID = 7301
    private const val PREFS = "trip"

    fun schedule(context: Context, at: Long, title: String, text: String): Boolean {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit { putString("title", title).putString("text", text) }
        val am = context.getSystemService(AlarmManager::class.java) ?: return false
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire(context))
        return true
    }

    fun cancel(context: Context) {
        context.getSystemService(AlarmManager::class.java)?.cancel(fire(context))
        NotificationManagerCompat.from(context).cancel(ID)
    }

    private fun fire(context: Context): PendingIntent =
        PendingIntent.getBroadcast(context, ID, Intent(context, Receiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun createChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.channel_trip), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.channel_trip_description)
            },
        )
    }

    class Receiver : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            createChannel(context)
            val open = PendingIntent.getActivity(
                context,
                ID,
                Intent(context, MainActivity::class.java).putExtra(EXTRA_OPEN, true).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val n = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_footprint)
                .setContentTitle(prefs.getString("title", null) ?: context.getString(R.string.app_name))
                .setContentText(prefs.getString("text", null) ?: "")
                .setStyle(NotificationCompat.BigTextStyle().bigText(prefs.getString("text", null) ?: ""))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            try {
                NotificationManagerCompat.from(context).notify(ID, n)
            } catch (_: SecurityException) {
                // Notifications turned off: the app says it on opening instead.
            }
        }
    }
}
