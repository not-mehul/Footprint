package io.github.notmehul.footprint.tracking

import io.github.notmehul.footprint.nav.Geo
import kotlin.math.max

/**
 * Distance for the notification, while the page sleeps. The page measures
 * the activity itself, smoothing the track first; this keeps to the same
 * spirit with less: vague fixes are skipped, and a step shorter than the
 * fixes' own wobble isn't counted until it adds up to one that is.
 */
class Odometer(var meters: Double = 0.0) {
    private var lastLat = Double.NaN
    private var lastLon = 0.0
    private var lastSegment = -1

    fun onFix(lat: Double, lon: Double, accuracy: Double, segment: Int) {
        if (accuracy > MAX_ACCURACY_M) return
        if (lastLat.isNaN() || segment != lastSegment) {
            mark(lat, lon, segment)
            return
        }
        val step = Geo.distance(lastLat, lastLon, lat, lon)
        if (step >= max(MIN_STEP_M, accuracy * 0.5)) {
            meters += step
            mark(lat, lon, segment)
        }
    }

    private fun mark(lat: Double, lon: Double, segment: Int) {
        lastLat = lat
        lastLon = lon
        lastSegment = segment
    }

    companion object {
        private const val MAX_ACCURACY_M = 35.0
        private const val MIN_STEP_M = 3.0
    }
}
