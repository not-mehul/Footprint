package io.github.notmehul.footprint.tracking

import kotlin.math.pow

/**
 * Height from the barometer where the phone has one, held to GPS height.
 * Air pressure tells small rises and falls far better than GPS does (a stair,
 * not a storey), but not where sea level is, and it drifts with the weather;
 * GPS knows sea level but wanders by tens of metres. So the barometer gives
 * the shape and a slow average of the GPS's disagreement gives the level:
 * the climb counted is the barometer's, the height shown agrees with the map.
 */
class Altitude {
    private var pressure = Double.NaN
    private var offset = Double.NaN
    private var offsetWeight = 0.0

    val hasPressure get() = !pressure.isNaN()

    /** A pressure reading in hPa. Smoothed, as single readings jitter. */
    fun onPressure(hPa: Double) {
        if (hPa !in 300.0..1100.0) return
        pressure = if (pressure.isNaN()) hPa else pressure + PRESSURE_ALPHA * (hPa - pressure)
    }

    /**
     * Height for a fix: the barometer's, levelled by GPS, or the GPS's own
     * when there's no barometer. Null when neither has one.
     */
    fun at(gpsAltitude: Double?, verticalAccuracy: Double?): Double? {
        if (pressure.isNaN()) return gpsAltitude
        val baro = barometricHeight(pressure)
        if (gpsAltitude != null) {
            // Vague GPS heights count for little; none count for nothing.
            val acc = verticalAccuracy ?: DEFAULT_VERTICAL_M
            if (acc <= MAX_VERTICAL_M) {
                val w = 1.0 / (acc * acc)
                val diff = gpsAltitude - baro
                if (offset.isNaN()) {
                    offset = diff
                    offsetWeight = w
                } else {
                    // A running weighted mean that slowly forgets, to follow the weather.
                    offsetWeight = offsetWeight * FORGET + w
                    offset += (w / offsetWeight) * (diff - offset)
                }
            }
        }
        return if (offset.isNaN()) gpsAltitude else baro + offset
    }

    companion object {
        private const val PRESSURE_ALPHA = 0.25
        private const val DEFAULT_VERTICAL_M = 20.0
        private const val MAX_VERTICAL_M = 60.0
        /** Per fix: at a fix a second, older disagreements fade over a few minutes. */
        private const val FORGET = 0.995

        /** The standard atmosphere's height for a pressure, as SensorManager.getAltitude has it. */
        fun barometricHeight(hPa: Double): Double = 44330.0 * (1.0 - (hPa / 1013.25).pow(1.0 / 5.255))
    }
}
