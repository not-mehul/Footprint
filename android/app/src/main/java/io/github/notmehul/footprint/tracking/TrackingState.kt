package io.github.notmehul.footprint.tracking

import android.content.Context
import androidx.core.content.edit
import io.github.notmehul.footprint.nav.Cues
import io.github.notmehul.footprint.nav.Turn
import io.github.notmehul.footprint.nav.TurnDirection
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
    /** With sound on: "tone", "words" or "both". */
    val voice: String = "both",
    /** Where the page found turns to call (the junctions); null to find the bends here. */
    val cues: Cues? = null,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("coordinates", JSONArray().apply { coordinates.forEach { put(JSONArray().put(it[0]).put(it[1])) } })
        put("thresholdM", thresholdM)
        put("offRoute", offRoute)
        put("turns", turns)
        put("sound", sound)
        put("name", name)
        put("voice", voice)
        put("cues", cues?.let { c -> JSONObject().put("forward", cuesJson(c.forward)).put("reverse", cuesJson(c.reverse)) } ?: JSONObject.NULL)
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
            val cues = o.optJSONObject("cues")?.let { c ->
                val forward = parseCues(c.optJSONArray("forward"))
                val reverse = parseCues(c.optJSONArray("reverse"))
                if (forward != null && reverse != null) Cues(forward, reverse) else null
            }
            return FollowRoute(
                coordinates = coords,
                thresholdM = o.optDouble("thresholdM", 40.0).takeIf { it.isFinite() && it > 0 } ?: 40.0,
                offRoute = o.optBoolean("offRoute", true),
                turns = o.optBoolean("turns", true),
                sound = o.optBoolean("sound", true),
                name = o.optString("name", ""),
                voice = o.optString("voice", "both"),
                cues = cues,
            )
        }

        /** [along, angle, direction, announce] for each turn, as the page sends them. */
        private fun parseCues(arr: JSONArray?): List<Turn>? {
            if (arr == null) return null
            val out = ArrayList<Turn>(arr.length())
            for (i in 0 until arr.length()) {
                val t = arr.optJSONArray(i) ?: continue
                val along = t.optDouble(0)
                val angle = t.optDouble(1)
                val direction = TurnDirection.fromId(t.optString(2)) ?: continue
                if (!along.isFinite() || !angle.isFinite()) continue
                out.add(Turn(along, angle, direction, t.optBoolean(3, true)))
            }
            return out
        }

        private fun cuesJson(turns: List<Turn>) = JSONArray().apply {
            turns.forEach { put(JSONArray().put(it.along).put(it.angle).put(it.direction.id).put(it.announce)) }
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
    /** Say each km or mile as it passes. */
    val splits: Boolean = false,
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
        put("splits", splits)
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
            splits = o.optBoolean("splits"),
        )
    }
}
