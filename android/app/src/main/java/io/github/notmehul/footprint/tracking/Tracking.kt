package io.github.notmehul.footprint.tracking

import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorManager
import androidx.core.content.ContextCompat

/**
 * The one place the recording's state changes, whoever asks: the page
 * through the plugin, or the notification's buttons through the service.
 * Each change is saved at once (so a restarted service carries on), then
 * the service is told to catch up with it, and the page is told what changed.
 */
object Tracking {
    interface Listener {
        fun onPoints(sessionId: String, points: List<PointStore.Point>)
        fun onState(state: TrackingState, barometer: Boolean, reason: String?)
    }

    /** The plugin, while the page is alive. */
    @Volatile
    var listener: Listener? = null

    private val lock = Any()
    private var current: TrackingState? = null

    fun state(context: Context): TrackingState = synchronized(lock) {
        current ?: TrackingState.load(context).also { current = it }
    }

    /** Changes the state, saves it, and tells the service (and the page) about it. */
    fun change(context: Context, reason: String? = null, apply: Boolean = true, f: (TrackingState) -> TrackingState): TrackingState {
        val next = synchronized(lock) {
            val n = f(state(context))
            current = n
            n.save(context)
            n
        }
        if (apply) TrackingService.apply(context, next)
        listener?.onState(next, hasBarometer(context), reason)
        return next
    }

    /** The service's running distance: saved now and then, not on every fix. */
    fun setDistance(context: Context, meters: Double, persist: Boolean) {
        synchronized(lock) {
            val n = state(context).copy(distance = meters)
            current = n
            if (persist) n.save(context)
        }
    }

    fun start(context: Context, s: TrackingState) = change(context) {
        s.copy(active = true, paused = false, segment = 0, bankedMs = 0, since = System.currentTimeMillis(), distance = 0.0)
    }

    fun pause(context: Context, reason: String? = null) = change(context, reason) { s ->
        if (!s.active || s.paused) s
        else s.copy(paused = true, bankedMs = s.bankedMs + (System.currentTimeMillis() - s.since).coerceAtLeast(0), since = 0)
    }

    /**
     * Carries on. If the service had stopped (Android ended it, or the phone
     * restarted) and the page asks to carry on with the same activity, it
     * starts again from the saved state.
     */
    fun resume(context: Context, reason: String? = null) = change(context, reason) { s ->
        when {
            s.sessionId == null -> s
            s.active && !s.paused -> s
            else -> s.copy(active = true, paused = false, segment = s.segment + 1, since = System.currentTimeMillis())
        }
    }

    fun stop(context: Context, reason: String? = null) = change(context, reason) { s ->
        // The session id stays: the page drains what's left by it afterwards.
        s.copy(active = false, paused = false, since = 0)
    }

    fun hasBarometer(context: Context): Boolean =
        context.getSystemService(SensorManager::class.java)?.getDefaultSensor(Sensor.TYPE_PRESSURE) != null

    internal fun startService(context: Context, action: String) {
        val intent = Intent(context, TrackingService::class.java).setAction(action)
        ContextCompat.startForegroundService(context, intent)
    }
}
