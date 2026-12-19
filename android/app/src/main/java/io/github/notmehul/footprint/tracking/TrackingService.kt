package io.github.notmehul.footprint.tracking

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationManager
import android.location.altitude.AltitudeConverter
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import io.github.notmehul.footprint.MainActivity
import io.github.notmehul.footprint.R
import io.github.notmehul.footprint.nav.Guide
import io.github.notmehul.footprint.nav.GuideEvent
import io.github.notmehul.footprint.nav.Say
import io.github.notmehul.footprint.nav.Voice
import java.util.concurrent.Executors
import kotlin.math.max

/**
 * Recording, with the screen off and the page asleep: a foreground service
 * of type location, started while Footprint is on screen, so "while using
 * the app" location is all it needs. Every fix goes into the PointStore
 * first and to the page only while it's awake; the route guide runs here
 * so its alerts come on time in a pocket.
 */
class TrackingService : Service(), LocationListenerCompat, SensorEventListener {
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private lateinit var store: PointStore
    private lateinit var locations: LocationManager
    private var sensors: SensorManager? = null

    private var state = TrackingState()
    private val cadence = Cadence(false)
    private val altitude = Altitude()
    private var odometer = Odometer()
    private var guide: Guide? = null
    private var guideRoute: FollowRoute? = null
    private var listeningAt = 0L
    private var lastTime = 0L
    private var lastNotified = 0L
    private var lastSaved = 0L
    private var foreground = false
    private var barometerOn = false
    private var converter: AltitudeConverter? = null
    private var voice: Voice? = null
    private var splitsDone = 0
    private var splitStartMs = 0L

    override fun onCreate() {
        super.onCreate()
        store = PointStore(this)
        locations = getSystemService(LocationManager::class.java)
        sensors = getSystemService(SensorManager::class.java)
        createChannels(this)
        running = this
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Whatever the reason it was started, it must be in the foreground at once.
        val s = Tracking.state(this)
        if (!goForeground(s)) return START_NOT_STICKY
        when (intent?.action) {
            ACTION_PAUSE -> Tracking.pause(this, "notification")
            ACTION_RESUME -> Tracking.resume(this, "notification")
            ACTION_STOP -> Tracking.stop(this, "notification")
            // ACTION_APPLY, or a restart by Android after it stopped the
            // service (a null intent): carry on from the saved state.
            else -> applyState(s)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        voice?.shutdown()
        voice = null
        stopLocation()
        stopBarometer()
        if (running === this) running = null
        io.shutdown()
        super.onDestroy()
    }

    // ---------- state ----------

    private fun applyState(next: TrackingState) {
        val starting = next.sessionId != state.sessionId || (!state.active && next.active)
        val resumed = state.paused && !next.paused
        state = next
        if (!next.active) {
            finish()
            return
        }
        if (!goForeground(next)) return
        if (starting) {
            odometer = Odometer(next.distance)
            splitsDone = (next.distance / splitMeters(next.unit)).toInt()
            splitStartMs = recordedMs(next)
            lastTime = 0
            cadence.reset()
            next.sessionId?.let { id -> io.execute { runCatching { store.forgetStale(id, System.currentTimeMillis()) } } }
        }
        if (resumed) cadence.reset()
        cadence.batterySaver = next.batterySaver
        if (!sameLine(next.route, guideRoute)) {
            guideRoute = next.route
            guide = next.route?.let { Guide(it.coordinates, it.thresholdM, it.cues) }
        } else {
            next.route?.let { r ->
                guide?.threshold = r.thresholdM
                // The junctions, found by the page a moment after the route was sent.
                if (r.cues != null && r.cues != guideRoute?.cues) guide?.cues = r.cues
                guideRoute = r
            }
        }
        startBarometer()
        if (next.paused) stopLocation() else startLocation()
        notifyCard(force = true)
    }

    /** The same line to follow (a threshold or a setting may have changed): keep the guide and what it has said. */
    private fun sameLine(a: FollowRoute?, b: FollowRoute?): Boolean {
        if (a == null || b == null) return a == null && b == null
        if (a.coordinates.size != b.coordinates.size) return false
        return a.coordinates.indices.all { a.coordinates[it].contentEquals(b.coordinates[it]) }
    }

    private fun finish() {
        stopLocation()
        stopBarometer()
        Tracking.setDistance(this, odometer.meters, persist = true)
        if (foreground) ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        foreground = false
        stopSelf()
    }

    private fun goForeground(s: TrackingState): Boolean {
        if (foreground) return true
        return try {
            val type = ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            ServiceCompat.startForeground(this, NOTIFICATION_ID, card(s), type)
            foreground = true
            true
        } catch (e: Exception) {
            // Android refused (location not allowed, or started from the
            // background). The points so far are safe; the page offers to
            // carry on when it's next opened.
            stopSelf()
            false
        }
    }

    // ---------- location ----------

    @SuppressLint("MissingPermission")
    private fun startLocation() {
        if (!hasLocationPermission(this)) return
        val interval = cadence.intervalMs
        if (listeningAt == interval) return
        stopLocation()
        val provider = provider() ?: return
        val request = LocationRequestCompat.Builder(interval)
            .setMinUpdateIntervalMillis(interval)
            .setQuality(if (state.batterySaver) LocationRequestCompat.QUALITY_BALANCED_POWER_ACCURACY else LocationRequestCompat.QUALITY_HIGH_ACCURACY)
            .build()
        LocationManagerCompat.requestLocationUpdates(locations, provider, request, ContextCompat.getMainExecutor(this), this)
        listeningAt = interval
    }

    // Removing our own listener; it was only ever added with location allowed.
    @SuppressLint("MissingPermission")
    private fun stopLocation() {
        if (listeningAt == 0L) return
        LocationManagerCompat.removeUpdates(locations, this)
        listeningAt = 0
    }

    /** The GPS itself where there is one; the platform's fused or network provider otherwise. No Play services. */
    private fun provider(): String? {
        val all = locations.allProviders
        return when {
            LocationManager.GPS_PROVIDER in all -> LocationManager.GPS_PROVIDER
            Build.VERSION.SDK_INT >= 31 && LocationManager.FUSED_PROVIDER in all -> LocationManager.FUSED_PROVIDER
            LocationManager.NETWORK_PROVIDER in all -> LocationManager.NETWORK_PROVIDER
            else -> null
        }
    }

    override fun onLocationChanged(location: Location) {
        val s = state
        val session = s.sessionId ?: return
        if (!s.active || s.paused) return
        val time = max(location.time, lastTime + 1)
        lastTime = time
        val accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else 20.0
        val lat = location.latitude
        val lon = location.longitude
        val speed = if (location.hasSpeed()) location.speed.toDouble() else null

        if (cadence.onFix(time, lat, lon, accuracy)) {
            listeningAt = -1
            startLocation()
        }
        odometer.onFix(lat, lon, accuracy, s.segment)
        guide?.let { g -> s.route?.let { r -> say(g.update(lat, lon, accuracy), r) } }
        saySplits(s)

        val segment = s.segment
        io.execute {
            val alt = altitude.at(seaLevelAltitude(location), verticalAccuracy(location))
            val point = PointStore.Point(time, lat, lon, alt, accuracy, speed, segment)
            runCatching { store.add(session, point) }
            Tracking.listener?.onPoints(session, listOf(point))
        }
        val now = SystemClock.elapsedRealtime()
        Tracking.setDistance(this, odometer.meters, persist = now - lastSaved > SAVE_EVERY_MS)
        if (now - lastSaved > SAVE_EVERY_MS) lastSaved = now
        notifyCard(force = false)
    }

    /**
     * Height above sea level, as maps give it. GPS reports height above the
     * ellipsoid, tens of metres off in places; Android 14+ can convert it.
     */
    private fun seaLevelAltitude(location: Location): Double? {
        if (Build.VERSION.SDK_INT >= 34) {
            if (!location.hasMslAltitude() && location.hasAltitude()) {
                runCatching {
                    val c = converter ?: AltitudeConverter().also { converter = it }
                    c.addMslAltitudeToLocation(this, location)
                }
            }
            if (location.hasMslAltitude()) return location.mslAltitudeMeters
        }
        return if (location.hasAltitude()) location.altitude else null
    }

    private fun verticalAccuracy(location: Location): Double? {
        if (Build.VERSION.SDK_INT >= 34 && location.hasMslAltitudeAccuracy()) return location.mslAltitudeAccuracyMeters.toDouble()
        return if (location.hasVerticalAccuracy()) location.verticalAccuracyMeters.toDouble() else null
    }

    // ---------- barometer ----------

    private fun startBarometer() {
        if (barometerOn) return
        val sensor = sensors?.getDefaultSensor(Sensor.TYPE_PRESSURE) ?: return
        // Batched, so the phone can sleep between readings.
        val latencyUs = if (state.batterySaver) 10_000_000 else 2_000_000
        barometerOn = sensors?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL, latencyUs) == true
    }

    private fun stopBarometer() {
        if (!barometerOn) return
        sensors?.unregisterListener(this)
        barometerOn = false
    }

    override fun onSensorChanged(event: SensorEvent) {
        val hPa = event.values.firstOrNull()?.toDouble() ?: return
        io.execute { altitude.onPressure(hPa) }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    // ---------- alerts ----------

    private fun say(events: List<GuideEvent>, route: FollowRoute) {
        for (e in events) {
            val wanted = when (e) {
                is GuideEvent.OffRoute, GuideEvent.BackOnRoute -> route.offRoute
                is GuideEvent.TurnAhead -> route.turns
                GuideEvent.Joined, GuideEvent.Arrived -> route.offRoute || route.turns
            }
            if (!wanted) continue
            Say.vibrate(this, e)
            if (route.sound && route.voice != "words") Say.beep(e)
            if (route.sound && route.voice != "tone") speaker().say(Voice.words(e, state.unit, route.name))
            postAlert(Say.words(e, state.unit, route.name))
        }
    }

    private fun speaker(): Voice = voice ?: Voice(this).also { voice = it }

    private fun splitMeters(unit: String) = if (unit == "mi") 1609.344 else 1000.0

    /** Time recorded so far, pauses left out: the notification's clock. */
    private fun recordedMs(s: TrackingState) = s.bankedMs + if (s.since > 0) (System.currentTimeMillis() - s.since).coerceAtLeast(0) else 0

    /** Each km or mile as the odometer passes it, spoken if asked for. */
    private fun saySplits(s: TrackingState) {
        val unitM = splitMeters(s.unit)
        while (odometer.meters >= (splitsDone + 1) * unitM) {
            splitsDone += 1
            val total = recordedMs(s)
            if (s.splits) speaker().say(Voice.split(splitsDone, total - splitStartMs, total, s.unit, s.type == "run"))
            splitStartMs = total
        }
    }

    @SuppressLint("MissingPermission")
    private fun postAlert(text: String) {
        val n = NotificationCompat.Builder(this, CHANNEL_GUIDE)
            .setSmallIcon(R.drawable.ic_stat_footprint)
            .setColor(ContextCompat.getColor(this, R.color.footprint_accent))
            .setContentTitle(text)
            .setContentText(state.route?.name ?: "")
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(openApp(this))
            .setAutoCancel(true)
            .setTimeoutAfter(20_000)
            .build()
        if (canNotify(this)) NotificationManagerCompat.from(this).notify(ALERT_ID, n)
    }

    // ---------- the card ----------

    @SuppressLint("MissingPermission")
    private fun notifyCard(force: Boolean) {
        val now = SystemClock.elapsedRealtime()
        val every = if (state.batterySaver) 30_000 else 5_000
        if (!force && now - lastNotified < every) return
        lastNotified = now
        if (canNotify(this)) NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, card(state))
    }

    private fun card(s: TrackingState): Notification {
        val distance = formatDistance(Tracking.state(this).distance.coerceAtLeast(odometer.meters), s.unit)
        val b = NotificationCompat.Builder(this, CHANNEL_RECORDING)
            .setSmallIcon(R.drawable.ic_stat_footprint)
            .setColor(ContextCompat.getColor(this, R.color.footprint_accent))
            .setContentTitle(s.title.ifBlank { if (s.type == "hike") "Hike" else "Run" })
            .setContentIntent(openApp(this))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        if (s.paused) {
            b.setContentText("$distance · ${getString(R.string.recording_paused)}")
                .setShowWhen(false)
                .addAction(0, getString(R.string.action_resume), action(this, ACTION_RESUME))
        } else {
            val moving = s.bankedMs + (System.currentTimeMillis() - s.since).coerceAtLeast(0)
            b.setContentText(distance)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setWhen(System.currentTimeMillis() - moving)
                .addAction(0, getString(R.string.action_pause), action(this, ACTION_PAUSE))
        }
        b.addAction(0, getString(R.string.action_finish), action(this, ACTION_STOP))
        return b.build()
    }

    companion object {
        const val ACTION_APPLY = "io.github.notmehul.footprint.tracking.APPLY"
        const val ACTION_PAUSE = "io.github.notmehul.footprint.tracking.PAUSE"
        const val ACTION_RESUME = "io.github.notmehul.footprint.tracking.RESUME"
        const val ACTION_STOP = "io.github.notmehul.footprint.tracking.STOP"
        const val CHANNEL_RECORDING = "recording"
        const val CHANNEL_GUIDE = "guide"
        private const val NOTIFICATION_ID = 1
        private const val ALERT_ID = 2
        private const val SAVE_EVERY_MS = 10_000L

        @Volatile
        private var running: TrackingService? = null

        val isRunning get() = running != null

        /** Brings the service in line with a new state: started, changed or ended. */
        fun apply(context: Context, s: TrackingState) {
            val handler = Handler(Looper.getMainLooper())
            val service = running
            when {
                service != null -> handler.post { service.applyState(s) }
                s.active -> Tracking.startService(context, ACTION_APPLY)
            }
        }

        fun formatDistance(meters: Double, unit: String): String =
            if (unit == "mi") String.format(java.util.Locale.ROOT, "%.2f mi", meters / 1609.344)
            else String.format(java.util.Locale.ROOT, "%.2f km", meters / 1000)

        fun hasLocationPermission(context: Context) =
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

        private fun canNotify(context: Context) =
            Build.VERSION.SDK_INT < 33 ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        private fun action(context: Context, what: String): PendingIntent = PendingIntent.getService(
            context,
            what.hashCode(),
            Intent(context, TrackingService::class.java).setAction(what),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        fun createChannels(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_RECORDING, context.getString(R.string.channel_recording), NotificationManager.IMPORTANCE_LOW).apply {
                    description = context.getString(R.string.channel_recording_description)
                    setShowBadge(false)
                },
            )
            // Heads-up, but silent as a channel: the service vibrates and beeps
            // itself, in patterns that say which alert it is.
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_GUIDE, context.getString(R.string.channel_guide), NotificationManager.IMPORTANCE_HIGH).apply {
                    description = context.getString(R.string.channel_guide_description)
                    setSound(null, null)
                    enableVibration(false)
                },
            )
        }
    }
}
