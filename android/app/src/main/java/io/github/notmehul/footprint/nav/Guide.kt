package io.github.notmehul.footprint.nav

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sign

/**
 * Following a route with the screen off: the rules of src/domain/navigation.ts,
 * line for line, so the service and the page agree on when someone is off the
 * route, which way they are going and which turn comes next. Change one,
 * change both: tests/unit/navigation.test.ts and GuideTest.kt check the same
 * cases.
 *
 * The page works out where to call turns (at the junctions, from the map's
 * trail network) and hands them over as [Cues]; without them the guide finds
 * the line's own bends, as the page does with no map.
 */
enum class TurnDirection(val words: String, val id: String) {
    SLIGHT_LEFT("Bear left", "slight-left"),
    LEFT("Turn left", "left"),
    SHARP_LEFT("Sharp left", "sharp-left"),
    SLIGHT_RIGHT("Bear right", "slight-right"),
    RIGHT("Turn right", "right"),
    SHARP_RIGHT("Sharp right", "sharp-right"),
    U_TURN("Turn back", "u-turn"),
    KEEP_LEFT("Keep left", "keep-left"),
    KEEP_RIGHT("Keep right", "keep-right"),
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

        fun fromId(id: String): TurnDirection? = entries.firstOrNull { it.id == id }
    }
}

data class Turn(val along: Double, val angle: Double, val direction: TurnDirection, val announce: Boolean = true)

/** Where to call turns, for each way along the route. */
data class Cues(val forward: List<Turn>, val reverse: List<Turn>)

sealed class GuideEvent {
    data object Joined : GuideEvent()
    data class OffRoute(val distance: Double) : GuideEvent()
    data object BackOnRoute : GuideEvent()
    data class TurnAhead(val turn: Turn, val distance: Double) : GuideEvent()
    data object Arrived : GuideEvent()
}

class Guide(private val coords: List<DoubleArray>, var threshold: Double = OFF_ROUTE_DEFAULT_M, cues: Cues? = null) {
    private val cumulative = Geo.cumulativeDistances(coords)
    val length = if (cumulative.isEmpty()) 0.0 else cumulative.last()
    var cues: Cues = cues ?: geometricCues(coords)
    private var index: Int? = null
    private var offCount = 0
    private val alerted = HashSet<String>()
    private var anchor: Double? = null
    private var streak = 0
    private var streakM = 0.0
    private var startProgress = 0.0

    var offRoute = false
        private set
    var joined = false
        private set
    var arrived = false
        private set
    /** 1 along the line as drawn, -1 against it, 0 until it's clear. */
    var direction = 0
        private set
    var along = 0.0
        private set
    var progress = 0.0
        private set
    var offBy: Double? = null
        private set

    val turns get() = if (direction == -1) cues.reverse else cues.forward
    val remaining get() = max(0.0, length - progress)

    /** Folds in a fix; returns what should be said about it. */
    fun update(lat: Double, lon: Double, accuracy: Double): List<GuideEvent> {
        val events = ArrayList<GuideEvent>()
        if (coords.size < 2) return events
        val proj = locate(lat, lon) ?: return events
        index = proj.index
        // A fix too vague to tell is not counted either way.
        val trustworthy = accuracy <= max(threshold, 25.0)
        val near = proj.distance <= threshold

        if (!joined && trustworthy && near) {
            joined = true
            events.add(GuideEvent.Joined)
        }

        val wasOff = offRoute
        var off = wasOff
        if (joined && trustworthy) {
            if (!near) {
                offCount += 1
                if (offCount >= OFF_ROUTE_FIXES) off = true
            } else {
                offCount = 0
                if (proj.distance <= threshold * BACK_ON_SHARE) off = false
            }
        }
        if (off && !wasOff) events.add(GuideEvent.OffRoute(proj.distance))
        if (!off && wasOff) events.add(GuideEvent.BackOnRoute)

        if (trustworthy && near) trackDirection(proj.along)
        val at = proj.along
        val prog = if (direction == -1) length - at else at
        val rem = max(0.0, length - prog)

        val list = if (direction == -1) cues.reverse else cues.forward
        val next = list.firstOrNull { it.along > prog - 5 }
        if (direction != 0 && joined && !off && next != null && next.announce) {
            val distance = max(0.0, next.along - prog)
            if (distance <= TURN_ALERT_M && alerted.add("$direction:${next.along}")) events.add(GuideEvent.TurnAhead(next, distance))
        }

        val covered = prog - startProgress
        val enough = min(length * 0.5, (length - startProgress) * 0.8)
        val nowArrived = arrived || (direction != 0 && near && rem <= ARRIVE_M && covered >= enough)
        if (nowArrived && !arrived) events.add(GuideEvent.Arrived)

        offRoute = off
        arrived = nowArrived
        along = at
        progress = prog
        offBy = proj.distance
        return events
    }

    /**
     * Which way the walker is going, from steps of 10 m along the line: two
     * the same way settle it, four the other way turn it round. A jump to
     * another leg starts the count again.
     */
    private fun trackDirection(at: Double) {
        val a = anchor
        if (a == null || abs(at - a) > JUMP_M) {
            anchor = at
            streak = 0
            streakM = 0.0
            return
        }
        val step = at - a
        if (abs(step) < STEP_M) return
        anchor = at
        val s = sign(step).toInt()
        if (sign(streak.toDouble()).toInt() == s) {
            streak += s
            streakM += abs(step)
        } else {
            streak = s
            streakM = abs(step)
        }
        val settled = direction == 0 && abs(streak) >= SETTLE_STEPS
        val turnedRound = direction != 0 && s != direction && abs(streak) >= TURN_ROUND_STEPS
        if (settled || turnedRound) {
            direction = s
            val p = if (direction == -1) length - at else at
            startProgress = max(0.0, p - streakM)
        }
    }

    /** Carrying on the same way first, then near the last place, then anywhere. */
    private fun locate(lat: Double, lon: Double): Geo.Projection? {
        val all = Geo.projectOnLine(lat, lon, coords, cumulative) ?: return null
        if (index == null) return all
        val at = along
        val forward = direction != -1
        fun fits(p: Geo.Projection?) = p != null && p.distance <= threshold && p.distance <= all.distance + LOCAL_SLACK_M
        val onward = if (forward) projectWithin(lat, lon, at - 5, at + SEARCH_AHEAD_M, at) else projectWithin(lat, lon, at - SEARCH_AHEAD_M, at + 5, at)
        if (fits(onward)) return onward
        val back = if (forward) SEARCH_BEHIND_M else SEARCH_AHEAD_M
        val ahead = if (forward) SEARCH_AHEAD_M else SEARCH_BEHIND_M
        val near = Geo.projectOnLine(lat, lon, coords, cumulative, indexAt(at - back), indexAt(at + ahead) + 1)
        return if (fits(near)) near else all
    }

    /** The nearest point between two distances along; where the line passes twice, the pass that comes next wins. */
    private fun projectWithin(lat: Double, lon: Double, fromM: Double, toM: Double, at: Double): Geo.Projection? {
        val found = ArrayList<Geo.Projection>()
        val last = min(coords.size - 2, indexAt(toM))
        for (i in indexAt(fromM)..last) {
            val p = Geo.projectOnLine(lat, lon, coords, cumulative, i, i + 1) ?: continue
            if (p.along in fromM..toM) found.add(p)
        }
        if (found.isEmpty()) return null
        val nearest = found.minOf { it.distance }
        return found.filter { it.distance <= nearest + 5 }.minByOrNull { abs(it.along - at) }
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
        private const val TURN_SIMPLIFY_M = 12.0
        private const val TURN_LOOK_M = 60.0
        private const val TURN_STEP_M = 10.0
        private const val OFF_ROUTE_FIXES = 2
        private const val BACK_ON_SHARE = 0.75
        private const val SEARCH_AHEAD_M = 400.0
        private const val SEARCH_BEHIND_M = 60.0
        private const val LOCAL_SLACK_M = 15.0
        private const val ARRIVE_M = 25.0
        private const val STEP_M = 10.0
        private const val JUMP_M = 150.0
        private const val SETTLE_STEPS = 2
        private const val TURN_ROUND_STEPS = 4

        fun geometricCues(coords: List<DoubleArray>) = Cues(findTurns(coords), findTurns(coords.reversed()))

        /**
         * The line's bends: GPS wander taken out first (simplified to 12 m),
         * then every 10 m the bearing over the 60 m before is compared with the
         * 60 m after, and neighbouring samples of one bend are merged into its
         * sharpest.
         */
        fun findTurns(coords: List<DoubleArray>, minAngle: Double = TURN_MIN_ANGLE): List<Turn> {
            if (coords.size < 2) return emptyList()
            val kept = Geo.simplifyIndices(coords, TURN_SIMPLIFY_M)
            val simple = kept.map { coords[it] }
            val cumSimple = Geo.cumulativeDistances(simple)
            val cum = Geo.cumulativeDistances(coords)
            val pts = Geo.resample(simple, TURN_STEP_M)
            val look = (TURN_LOOK_M / TURN_STEP_M).roundToInt()
            if (pts.size < 2 * look + 1) return emptyList()
            data class Candidate(val at: Double, val angle: Double, val point: DoubleArray)
            val candidates = ArrayList<Candidate>()
            for (i in look until pts.size - look) {
                val a = pts[i - look]
                val b = pts[i]
                val c = pts[i + look]
                if (Geo.coordDistance(a, b) < TURN_LOOK_M / 3 || Geo.coordDistance(b, c) < TURN_LOOK_M / 3) continue
                val angle = Geo.turnAngle(Geo.bearing(a[1], a[0], b[1], b[0]), Geo.bearing(b[1], b[0], c[1], c[0]))
                if (abs(angle) >= minAngle) candidates.add(Candidate(i * TURN_STEP_M, angle, b))
            }
            val merged = ArrayList<Candidate>()
            for (t in candidates) {
                val prev = merged.lastOrNull()
                if (prev != null && t.at - prev.at <= 1.5 * TURN_LOOK_M && sign(t.angle) == sign(prev.angle)) {
                    if (abs(t.angle) > abs(prev.angle)) merged[merged.size - 1] = t
                } else {
                    merged.add(t)
                }
            }
            return merged.map { t ->
                var k = 0
                while (k < cumSimple.size - 2 && cumSimple[k + 1] <= t.at) k++
                val p = Geo.projectOnLine(t.point[1], t.point[0], coords, cum, kept[k], kept[k + 1])
                Turn(p?.along ?: t.at, t.angle, TurnDirection.of(t.angle))
            }
        }
    }
}
