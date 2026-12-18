package io.github.notmehul.footprint.tracking

import io.github.notmehul.footprint.nav.Geo
import kotlin.math.max

/**
 * How often to ask the GPS for a fix. Every second while moving; every five
 * in Battery Saver. After more than 30 s within a few metres of one spot (a
 * gate, a view, a red light) the walker is standing still and a fix every
 * 15 s (30 s in Battery Saver) will do, until one lands away from that spot.
 */
class Cadence(var batterySaver: Boolean) {
    private var anchorLat = Double.NaN
    private var anchorLon = 0.0
    private var anchorTime = 0L

    var stationary = false
        private set

    val intervalMs: Long
        get() = when {
            stationary && batterySaver -> STILL_SAVER_MS
            stationary -> STILL_MS
            batterySaver -> SAVER_MS
            else -> MOVING_MS
        }

    /** Folds in a fix; true when the interval should change. */
    fun onFix(time: Long, lat: Double, lon: Double, accuracy: Double): Boolean {
        val before = intervalMs
        if (anchorLat.isNaN()) {
            anchor(time, lat, lon)
            return false
        }
        // A vague fix can't say whether someone moved.
        if (accuracy > VAGUE_M) return false
        val away = Geo.distance(anchorLat, anchorLon, lat, lon)
        if (away > max(STILL_RADIUS_M, accuracy)) {
            anchor(time, lat, lon)
            stationary = false
        } else if (time - anchorTime >= STILL_AFTER_MS) {
            stationary = true
        }
        return intervalMs != before
    }

    /** After a pause, start afresh: the next fix sets the spot. */
    fun reset() {
        anchorLat = Double.NaN
        stationary = false
    }

    private fun anchor(time: Long, lat: Double, lon: Double) {
        anchorLat = lat
        anchorLon = lon
        anchorTime = time
    }

    companion object {
        const val MOVING_MS = 1_000L
        const val SAVER_MS = 5_000L
        const val STILL_MS = 15_000L
        const val STILL_SAVER_MS = 30_000L
        const val STILL_AFTER_MS = 30_000L
        const val STILL_RADIUS_M = 12.0
        private const val VAGUE_M = 50.0
    }
}
