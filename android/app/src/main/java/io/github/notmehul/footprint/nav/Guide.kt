package io.github.notmehul.footprint.nav

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign

/**
 * Following a route with the screen off: the rules of src/domain/navigation.ts,
 * line for line, so the service and the page agree on when someone is off the
 * route and which bend comes next. Change one, change both:
 * tests/unit/navigation.test.ts and GuideTest.kt check the same cases.
 */
enum class TurnDirection(val words: String) {
    SLIGHT_LEFT("Bear left"),
    LEFT("Turn left"),
    SHARP_LEFT("Sharp left"),
    SLIGHT_RIGHT("Bear right"),
    RIGHT("Turn right"),
    SHARP_RIGHT("Sharp right"),
    U_TURN("Turn back"),
    ;

    companion object {
        fun of(angle: Double): TurnDirection {
            val a = abs(angle)
            val left = angle < 0
            return when {
                a >= 150 -> U_TURN
                a >= 110 -> if (left) SHARP_LEFT else SHARP_RIGHT
                a >= 60 -> if (left) LEFT else RIGHT
                else -> if (left) SLIGHT_LEFT else SLIGHT_RIGHT
            }
        }
    }
}

data class Turn(val along: Double, val angle: Double, val direction: TurnDirection)

sealed class GuideEvent {
    data class OffRoute(val distance: Double) : GuideEvent()
    data object BackOnRoute : GuideEvent()
    data class TurnAhead(val turn: Turn, val distance: Double) : GuideEvent()
    data object Arrived : GuideEvent()
}

class Guide(private val coords: List<DoubleArray>, var threshold: Double = OFF_ROUTE_DEFAULT_M) {
    private val cumulative = Geo.cumulativeDistances(coords)
    val length = if (cumulative.isEmpty()) 0.0 else cumulative.last()
    val turns = findTurns(coords)
    private var index: Int? = null
    private var offCount = 0
    private val alerted = HashSet<Double>()

    var offRoute = false
        private set
    var arrived = false
        private set
    var along = 0.0
        private set
    var offBy: Double? = null
        private set

    /** Folds in a fix; returns what should be said about it. */
    fun update(lat: Double, lon: Double, accuracy: Double): List<GuideEvent> {
        val events = ArrayList<GuideEvent>()
        if (coords.size < 2) return events
        val proj = locate(lat, lon) ?: return events
        index = proj.index
        val wasOff = offRoute
        // A fix too vague to tell is not counted either way.
        val trustworthy = accuracy <= max(threshold, 25.0)
        var off = wasOff
        if (trustworthy) {
            if (proj.distance > threshold) {
                offCount += 1
                if (offCount >= OFF_ROUTE_FIXES) off = true
            } else {
                offCount = 0
                if (proj.distance <= threshold * BACK_ON_SHARE) off = false
            }
        }
        if (off && !wasOff) events.add(GuideEvent.OffRoute(proj.distance))
        if (!off && wasOff) events.add(GuideEvent.BackOnRoute)

        val at = proj.along
        val next = turns.firstOrNull { it.along > at - 5 }
        if (!off && next != null) {
            val distance = max(0.0, next.along - at)
            if (distance <= TURN_ALERT_M && alerted.add(next.along)) events.add(GuideEvent.TurnAhead(next, distance))
        }
        val remaining = max(0.0, length - at)
        val nowArrived = arrived || (remaining <= ARRIVE_M && at >= length * 0.8 && proj.distance <= threshold)
        if (nowArrived && !arrived) events.add(GuideEvent.Arrived)

        offRoute = off
        arrived = nowArrived
        along = at
        offBy = proj.distance
        return events
    }

    val remaining get() = max(0.0, length - along)

    /** Near the last place first, so a loop or an out-and-back keeps to the right leg. */
    private fun locate(lat: Double, lon: Double): Geo.Projection? {
        index?.let { i ->
            val at = cumulative[i]
            val from = indexAt(at - SEARCH_BEHIND_M)
            val to = indexAt(at + SEARCH_AHEAD_M) + 1
            val near = Geo.projectOnLine(lat, lon, coords, cumulative, from, to)
            if (near != null && near.distance <= threshold) return near
        }
        return Geo.projectOnLine(lat, lon, coords, cumulative)
    }

    private fun indexAt(meters: Double): Int {
        val m = meters.coerceIn(0.0, length)
        var lo = 0
        var hi = cumulative.size - 1
        while (lo < hi) {
            val mid = (lo + hi + 1) ushr 1
            if (cumulative[mid] <= m) lo = mid else hi = mid - 1
        }
        return lo
    }

    companion object {
        const val OFF_ROUTE_DEFAULT_M = 40.0
        const val TURN_MIN_ANGLE = 45.0
        const val TURN_ALERT_M = 30.0
        private const val OFF_ROUTE_FIXES = 2
        private const val BACK_ON_SHARE = 0.75
        private const val SEARCH_AHEAD_M = 400.0
        private const val SEARCH_BEHIND_M = 60.0
        private const val ARRIVE_M = 25.0

        /**
         * Resampled every 10 m, each sample compares the bearing over the 20 m
         * before it with the 20 m after; neighbouring samples of one bend are
         * merged into its sharpest.
         */
        fun findTurns(coords: List<DoubleArray>, minAngle: Double = TURN_MIN_ANGLE): List<Turn> {
            val step = 10.0
            val look = 2
            val pts = Geo.resample(coords, step)
            if (pts.size < 2 * look + 1) return emptyList()
            val candidates = ArrayList<Turn>()
            for (i in look until pts.size - look) {
                val a = pts[i - look]
                val b = pts[i]
                val c = pts[i + look]
                if (Geo.coordDistance(a, b) < 5 || Geo.coordDistance(b, c) < 5) continue
                val angle = Geo.turnAngle(Geo.bearing(a[1], a[0], b[1], b[0]), Geo.bearing(b[1], b[0], c[1], c[0]))
                if (abs(angle) >= minAngle) candidates.add(Turn(i * step, angle, TurnDirection.of(angle)))
            }
            val out = ArrayList<Turn>()
            for (t in candidates) {
                val prev = out.lastOrNull()
                if (prev != null && t.along - prev.along <= 3 * step && sign(t.angle) == sign(prev.angle)) {
                    if (abs(t.angle) > abs(prev.angle)) out[out.size - 1] = t
                } else {
                    out.add(t)
                }
            }
            return out
        }
    }
}
