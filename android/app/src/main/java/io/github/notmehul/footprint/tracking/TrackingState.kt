package io.github.notmehul.footprint.tracking

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject

/** A route to follow, as the page sends it (RouteForService in src/platform/native.ts). */
data class FollowRoute(
    val coordinates: List<DoubleArray>,
    val thresholdM: Double,
    val offRoute: Boolean,
    val turns: Boolean,
    val sound: Boolean,
    val name: String,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("coordinates", JSONArray().apply { coordinates.forEach { put(JSONArray().put(it[0]).put(it[1])) } })
        put("thresholdM", thresholdM)
        put("offRoute", offRoute)
        put("turns", turns)
        put("sound", sound)
        put("name", name)
    }

    companion object {
        fun from(o: JSONObject?): FollowRoute? {
            if (o == null) return null
            val arr = o.optJSONArray("coordinates") ?: return null
            val coords = ArrayList<DoubleArray>(arr.length())
            for (i in 0 until arr.length()) {
                val c = arr.optJSONArray(i) ?: continue
                val lon = c.optDouble(0)
                val lat = c.optDouble(1)
                if (lon.isFinite() && lat.isFinite()) coords.add(doubleArrayOf(lon, lat))
            }
            if (coords.size < 2) return null
            return FollowRoute(
                coordinates = coords,
                thresholdM = o.optDouble("thresholdM", 40.0).takeIf { it.isFinite() && it > 0 } ?: 40.0,
                offRoute = o.optBoolean("offRoute", true),
                turns = o.optBoolean("turns", true),
                sound = o.optBoolean("sound", true),
                name = o.optString("name", ""),
            )
        }
    }
}

/**
 * The recording, as the service needs it to carry on after Android has
 * stopped and restarted it: kept in SharedPreferences on every change.
 */
data class TrackingState(
    val active: Boolean = false,
    val sessionId: String? = null,
    val type: String = "run",
    val title: String = "",
    val batterySaver: Boolean = false,
    val unit: String = "km",
    val route: FollowRoute? = null,
    val paused: Boolean = false,
    val segment: Int = 0,
    /** Moving time banked before the current stretch, for the notification's clock. */
    val bankedMs: Long = 0,
    /** When the current stretch began (wall clock), 0 while paused. */
    val since: Long = 0,
    /** Metres so far, for the notification. */
    val distance: Double = 0.0,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("active", active)
        put("sessionId", sessionId ?: JSONObject.NULL)
        put("type", type)
        put("title", title)
        put("batterySaver", batterySaver)
        put("unit", unit)
        put("route", route?.toJson() ?: JSONObject.NULL)
        put("paused", paused)
        put("segment", segment)
        put("bankedMs", bankedMs)
        put("since", since)
        put("distance", distance)
    }

    fun save(context: Context) {
        prefs(context).edit { putString(KEY, toJson().toString()) }
    }

    companion object {
        private const val KEY = "state"
        private fun prefs(context: Context) = context.getSharedPreferences("tracking", Context.MODE_PRIVATE)

        fun load(context: Context): TrackingState {
            val raw = prefs(context).getString(KEY, null) ?: return TrackingState()
            return runCatching { fromJson(JSONObject(raw)) }.getOrDefault(TrackingState())
        }

        fun fromJson(o: JSONObject) = TrackingState(
            active = o.optBoolean("active"),
            sessionId = if (o.isNull("sessionId")) null else o.optString("sessionId"),
            type = o.optString("type", "run"),
            title = o.optString("title", ""),
            batterySaver = o.optBoolean("batterySaver"),
            unit = o.optString("unit", "km"),
            route = FollowRoute.from(o.optJSONObject("route")),
            paused = o.optBoolean("paused"),
            segment = o.optInt("segment"),
            bankedMs = o.optLong("bankedMs"),
            since = o.optLong("since"),
            distance = o.optDouble("distance", 0.0).takeIf { it.isFinite() } ?: 0.0,
        )
    }
}
