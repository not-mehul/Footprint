package io.github.notmehul.footprint

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.net.toUri
import androidx.health.connect.client.HealthConnectClient
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import io.github.notmehul.footprint.health.HealthWriter
import io.github.notmehul.footprint.maps.MapPacks
import io.github.notmehul.footprint.tracking.FollowRoute
import io.github.notmehul.footprint.tracking.PointStore
import io.github.notmehul.footprint.tracking.Tracking
import io.github.notmehul.footprint.tracking.TrackingService
import io.github.notmehul.footprint.tracking.TrackingState
import io.github.notmehul.footprint.trip.TripReminder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * What the page can't do from a WebView (src/platform/native.ts): record
 * with the screen off, follow a route in a pocket, save a file where the
 * person chooses, keep map files, and send an activity to Health Connect.
 * Also hands the page a GPX, KML or GeoJSON file opened with Footprint.
 */
@CapacitorPlugin(
    name = "Footprint",
    permissions = [
        Permission(alias = "location", strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
class FootprintPlugin : Plugin(), Tracking.Listener {
    private val work = Executors.newSingleThreadExecutor()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val store by lazy { PointStore(context) }
    private val packs by lazy { MapPacks(context) }
    private val health by lazy { HealthWriter(context) }

    /** Live points go to the page only while it's on screen; it catches up on waking. */
    @Volatile
    private var awake = true

    override fun load() {
        Tracking.listener = this
        TrackingService.createChannels(context)
        TripReminder.createChannel(context)
        activity?.intent?.let { incoming(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        incoming(intent)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        awake = true
    }

    override fun handleOnPause() {
        super.handleOnPause()
        awake = false
    }

    override fun handleOnDestroy() {
        if (Tracking.listener === this) Tracking.listener = null
        scope.cancel()
        work.shutdown()
        super.handleOnDestroy()
    }

    // ---------- permissions ----------

    @PluginMethod
    fun checkLocation(call: PluginCall) = call.resolve(permissionResult())

    @PluginMethod
    fun requestLocation(call: PluginCall) {
        val aliases = if (Build.VERSION.SDK_INT >= 33) arrayOf("location", "notifications") else arrayOf("location")
        requestPermissionForAliases(aliases, call, "locationAnswered")
    }

    @PermissionCallback
    private fun locationAnswered(call: PluginCall) = call.resolve(permissionResult())

    private fun permissionResult(): JSObject {
        val fine = granted(Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = granted(Manifest.permission.ACCESS_COARSE_LOCATION)
        val location = if (fine || coarse) "granted" else stateWord(getPermissionState("location"))
        val notifications = if (Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS)) "granted" else stateWord(getPermissionState("notifications"))
        return JSObject().put("location", location).put("precise", fine).put("notifications", notifications)
    }

    private fun granted(p: String) = ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED

    private fun stateWord(s: PermissionState?) = when (s) {
        PermissionState.GRANTED -> "granted"
        PermissionState.DENIED -> "denied"
        PermissionState.PROMPT_WITH_RATIONALE -> "prompt-with-rationale"
        else -> "prompt"
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
        call.resolve()
    }

    // ---------- recording ----------

    @PluginMethod
    fun startTracking(call: PluginCall) {
        val sessionId = call.getString("sessionId")
        if (sessionId.isNullOrBlank()) return call.reject("A session id is needed")
        if (!TrackingService.hasLocationPermission(context)) return call.reject("Location isn't allowed", "location-denied")
        val s = TrackingState(
            sessionId = sessionId,
            type = call.getString("type") ?: "run",
            title = call.getString("title") ?: "",
            batterySaver = call.getBoolean("batterySaver", false) == true,
            unit = call.getString("unit") ?: "km",
            route = FollowRoute.from(call.getObject("route")),
            splits = call.getBoolean("splits", false) == true,
        )
        call.resolve(status(Tracking.start(context, s)))
    }

    @PluginMethod
    fun pauseTracking(call: PluginCall) = call.resolve(status(Tracking.pause(context)))

    @PluginMethod
    fun resumeTracking(call: PluginCall) {
        if (!TrackingService.hasLocationPermission(context)) return call.reject("Location isn't allowed", "location-denied")
        call.resolve(status(Tracking.resume(context)))
    }

    @PluginMethod
    fun stopTracking(call: PluginCall) = call.resolve(status(Tracking.stop(context)))

    @PluginMethod
    fun trackingStatus(call: PluginCall) {
        val s = Tracking.state(context)
        // Saved as active, but the service isn't running (Android ended it and
        // couldn't bring it back): say so, and the page treats it as paused.
        val live = if (s.active && !TrackingService.isRunning) s.copy(active = false) else s
        call.resolve(status(live))
    }

    @PluginMethod
    fun updateTracking(call: PluginCall) {
        val data = call.data
        Tracking.change(context) { s ->
            var n = s
            if (data.has("batterySaver")) n = n.copy(batterySaver = data.optBoolean("batterySaver"))
            if (data.has("unit")) n = n.copy(unit = data.optString("unit", n.unit))
            if (data.has("splits")) n = n.copy(splits = data.optBoolean("splits"))
            if (data.has("route")) n = n.copy(route = FollowRoute.from(data.optJSONObject("route")))
            n
        }
        call.resolve()
    }

    @PluginMethod
    fun drainPoints(call: PluginCall) {
        val sessionId = call.getString("sessionId") ?: return call.reject("A session id is needed")
        val after = call.data.optLong("after", 0)
        val limit = (call.getInt("limit") ?: 2000).coerceIn(1, 10_000)
        val (points, more) = store.drain(sessionId, after, limit)
        val arr = JSArray()
        points.forEach { arr.put(it.toJson()) }
        call.resolve(JSObject().put("points", arr).put("more", more))
    }

    @PluginMethod
    fun ackPoints(call: PluginCall) {
        val sessionId = call.getString("sessionId") ?: return call.reject("A session id is needed")
        store.ack(sessionId, call.data.optLong("upTo", 0))
        call.resolve()
    }

    @PluginMethod
    fun hasBarometer(call: PluginCall) = call.resolve(JSObject().put("value", Tracking.hasBarometer(context)))

    @PluginMethod
    fun keepScreenOn(call: PluginCall) {
        val on = call.getBoolean("on", false) == true
        activity?.runOnUiThread {
            if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        call.resolve()
    }

    private fun status(s: TrackingState) = JSObject()
        .put("active", s.active)
        .put("sessionId", s.sessionId ?: JSONObject.NULL)
        .put("paused", s.paused)
        .put("segment", s.segment)
        .put("barometer", Tracking.hasBarometer(context))

    override fun onPoints(sessionId: String, points: List<PointStore.Point>) {
        if (!awake) return
        val arr = JSArray()
        points.forEach { arr.put(it.toJson()) }
        notifyListeners("points", JSObject().put("sessionId", sessionId).put("points", arr))
    }

    override fun onState(state: TrackingState, barometer: Boolean, reason: String?) {
        val o = status(state)
        if (reason != null) o.put("reason", reason)
        notifyListeners("trackingState", o)
    }

    // ---------- files ----------

    @PluginMethod
    fun saveDocument(call: PluginCall) {
        val name = call.getString("name") ?: "footprint.gpx"
        val mime = call.getString("mime") ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime)
            .putExtra(Intent.EXTRA_TITLE, name)
        try {
            startActivityForResult(call, intent, "documentChosen")
        } catch (e: ActivityNotFoundException) {
            call.reject("No app can save files", "unavailable")
        }
    }

    @ActivityCallback
    private fun documentChosen(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject().put("saved", false))
        val text = call.getString("text") ?: ""
        work.execute {
            try {
                context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(text.toByteArray(Charsets.UTF_8)) }
                    ?: throw IllegalStateException("Couldn't open the file")
                call.resolve(JSObject().put("saved", true))
            } catch (e: Exception) {
                call.reject("Couldn't save the file", e)
            }
        }
    }

    // ---------- map files ----------

    @PluginMethod
    fun importMapPack(call: PluginCall) {
        // .pmtiles and .mbtiles have no MIME type of their own: any file, checked once copied.
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        try {
            startActivityForResult(call, intent, "mapPicked")
        } catch (e: ActivityNotFoundException) {
            call.reject("No app can pick files", "unavailable")
        }
    }

    @ActivityCallback
    private fun mapPicked(call: PluginCall, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) return call.resolve(JSObject())
        work.execute {
            try {
                val p = packs.import(uri)
                val meta = JSObject()
                p.meta.forEach { (k, v) -> meta.put(k, v) }
                call.resolve(
                    JSObject()
                        .put("id", p.id)
                        .put("name", p.name)
                        .put("format", p.format.ext)
                        .put("bytes", p.bytes)
                        .put("meta", meta),
                )
            } catch (e: Exception) {
                call.reject("That file isn't a map Footprint can read", "not-a-map")
            }
        }
    }

    @PluginMethod
    fun mapPackRead(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("No map")
        try {
            val bytes = packs.read(id, call.data.optLong("offset", 0), (call.getInt("length") ?: 0).coerceIn(0, 32 shl 20))
            call.resolve(JSObject().put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)))
        } catch (e: Exception) {
            call.reject("Couldn't read the map", e)
        }
    }

    @PluginMethod
    fun mapPackTile(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("No map")
        try {
            val tile = packs.tile(id, call.getInt("z") ?: 0, call.getInt("x") ?: 0, call.getInt("y") ?: 0)
            call.resolve(JSObject().put("data", tile?.let { Base64.encodeToString(it, Base64.NO_WRAP) } ?: JSONObject.NULL))
        } catch (e: Exception) {
            call.reject("Couldn't read the map", e)
        }
    }

    @PluginMethod
    fun deleteMapPack(call: PluginCall) {
        call.getString("id")?.let { packs.delete(it) }
        call.resolve()
    }

    // ---------- Health Connect ----------

    @PluginMethod
    fun healthStatus(call: PluginCall) {
        scope.launch {
            val status = health.status()
            val granted = runCatching { health.granted() }.getOrDefault(false)
            call.resolve(JSObject().put("status", status).put("granted", granted))
        }
    }

    @PluginMethod
    fun healthRequest(call: PluginCall) {
        if (health.status() != "available") return call.resolve(JSObject().put("granted", false))
        try {
            startActivityForResult(call, health.permissionIntent(), "healthAnswered")
        } catch (e: ActivityNotFoundException) {
            call.resolve(JSObject().put("granted", false))
        }
    }

    @ActivityCallback
    private fun healthAnswered(call: PluginCall, result: ActivityResult) {
        val now = runCatching { health.parsePermissionResult(result.resultCode, result.data) }.getOrDefault(false)
        if (now) return call.resolve(JSObject().put("granted", true))
        // The screen may say nothing back when everything was already allowed.
        scope.launch { call.resolve(JSObject().put("granted", runCatching { health.granted() }.getOrDefault(false))) }
    }

    @PluginMethod
    fun healthWrite(call: PluginCall) {
        val d = call.data
        val route = ArrayList<HealthWriter.RoutePoint>()
        val arr = d.optJSONArray("route") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val p = arr.optJSONArray(i) ?: continue
            route.add(HealthWriter.RoutePoint(p.optLong(0), p.optDouble(1), p.optDouble(2), if (p.isNull(3)) null else p.optDouble(3)))
        }
        val a = HealthWriter.Activity(
            id = d.optString("id"),
            title = d.optString("title"),
            type = d.optString("type", "run"),
            startTime = d.optLong("startTime"),
            endTime = d.optLong("endTime"),
            distanceMeters = d.optDouble("distanceMeters", 0.0).takeIf { it.isFinite() } ?: 0.0,
            elevationGainMeters = d.optDouble("elevationGainMeters", 0.0).takeIf { it.isFinite() } ?: 0.0,
            route = route,
        )
        scope.launch {
            try {
                call.resolve(JSObject().put("written", health.write(a)))
            } catch (e: Exception) {
                call.reject("Health Connect didn't take it", e)
            }
        }
    }

    @PluginMethod
    fun healthOpenSettings(call: PluginCall) {
        val intent = if (health.status() == "needs-update") {
            Intent(Intent.ACTION_VIEW, "market://details?id=$HEALTH_PACKAGE&url=healthconnect%3A%2F%2Fonboarding".toUri())
                .setPackage("com.android.vending")
        } else {
            HealthConnectClient.getHealthConnectManageDataIntent(context)
        }
        runCatching { activity.startActivity(intent) }
        call.resolve()
    }

    // ---------- files opened with Footprint ----------

    /**
     * A GPX, KML or GeoJSON file opened with or shared to Footprint: read and
     * handed to the page, which shows the import sheet (nothing is kept until
     * the person says so). Kept until the page is listening.
     */
    // ---------- the trip plan, and the battery ----------

    @PluginMethod
    fun scheduleReminder(call: PluginCall) {
        val at = call.getLong("at") ?: return call.reject("at is required")
        val ok = TripReminder.schedule(context, at, call.getString("title") ?: "", call.getString("text") ?: "")
        call.resolve(JSObject().put("scheduled", ok))
    }

    @PluginMethod
    fun cancelReminder(call: PluginCall) {
        TripReminder.cancel(context)
        call.resolve()
    }

    @PluginMethod
    fun batteryStatus(call: PluginCall) {
        val sticky = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = sticky?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = sticky?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val status = sticky?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        if (level < 0 || scale <= 0) return call.reject("unknown")
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        call.resolve(JSObject().put("level", level * 100.0 / scale).put("charging", charging))
    }

    private fun incoming(intent: Intent) {
        if (intent.getBooleanExtra(TripReminder.EXTRA_OPEN, false)) {
            activity?.intent = Intent(intent).apply { removeExtra(TripReminder.EXTRA_OPEN) }
            notifyListeners("tripReminder", JSObject(), true)
            return
        }
        val uri: Uri = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data?.takeIf { it.scheme == "content" || it.scheme == "file" }
            Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
            else -> null
        } ?: return
        // Handled once: not again when the activity comes back with the same intent.
        activity?.intent = Intent(intent).setAction(Intent.ACTION_MAIN).setData(null)
        work.execute {
            try {
                val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) c.getString(0) else null
                } ?: uri.lastPathSegment ?: "route.gpx"
                val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
                    val out = java.io.ByteArrayOutputStream()
                    val buf = ByteArray(1 shl 16)
                    var total = 0
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > MAX_OPEN_BYTES) throw IllegalStateException("Too large")
                        out.write(buf, 0, n)
                    }
                    out.toByteArray()
                } ?: return@execute
                notifyListeners("openFile", JSObject().put("name", name).put("text", String(bytes, Charsets.UTF_8)), true)
            } catch (_: Exception) {
                // Unreadable or too large: nothing reaches the page, nothing is kept.
            }
        }
    }

    companion object {
        private const val HEALTH_PACKAGE = "com.google.android.apps.healthdata"
        private const val MAX_OPEN_BYTES = 40 shl 20
    }
}
