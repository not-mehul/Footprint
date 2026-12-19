package io.github.notmehul.footprint.nav

import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The geometry the route guide needs, as src/domain/geo.ts has it: great-circle
 * distance and bearing, and a flat local projection for a point's distance from
 * a stretch of route. Coordinates are [lon, lat], as GeoJSON and the page keep them.
 */
object Geo {
    const val EARTH_RADIUS_M = 6_371_008.8
    private const val RAD = Math.PI / 180

    fun distance(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val dLat = (lat2 - lat1) * RAD
        val dLon = (lon2 - lon1) * RAD
        val s1 = sin(dLat / 2)
        val s2 = sin(dLon / 2)
        val a = s1 * s1 + cos(lat1 * RAD) * cos(lat2 * RAD) * s2 * s2
        return 2 * EARTH_RADIUS_M * asin(min(1.0, sqrt(a)))
    }

    fun coordDistance(a: DoubleArray, b: DoubleArray) = distance(a[1], a[0], b[1], b[0])

    /** Initial bearing, 0–360° clockwise from north. */
    fun bearing(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val p1 = lat1 * RAD
        val p2 = lat2 * RAD
        val dl = (lon2 - lon1) * RAD
        val y = sin(dl) * cos(p2)
        val x = cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dl)
        return (atan2(y, x) / RAD + 360) % 360
    }

    /** The signed change from one bearing to the next, -180 (sharp left) to 180. */
    fun turnAngle(from: Double, to: Double): Double {
        var d = (to - from) % 360
        if (d > 180) d -= 360
        if (d <= -180) d += 360
        return d
    }

    /** The point `meters` away along a bearing, as [lat, lon]. */
    fun destination(lat: Double, lon: Double, bearingDeg: Double, meters: Double): DoubleArray {
        val d = meters / EARTH_RADIUS_M
        val t = bearingDeg * RAD
        val p1 = lat * RAD
        val l1 = lon * RAD
        val p2 = asin(sin(p1) * cos(d) + cos(p1) * sin(d) * cos(t))
        val l2 = l1 + atan2(sin(t) * sin(d) * cos(p1), cos(d) - sin(p1) * sin(p2))
        return doubleArrayOf(p2 / RAD, ((l2 / RAD + 540) % 360) - 180)
    }

    fun cumulativeDistances(coords: List<DoubleArray>): DoubleArray {
        val out = DoubleArray(coords.size)
        var total = 0.0
        for (i in coords.indices) {
            if (i > 0) total += coordDistance(coords[i - 1], coords[i])
            out[i] = total
        }
        return out
    }

    class Projection(val distance: Double, val index: Int, val t: Double, val along: Double, val point: DoubleArray)

    /** The nearest point of a line to (lat, lon), over segments `from` to `to`. */
    fun projectOnLine(
        lat: Double,
        lon: Double,
        coords: List<DoubleArray>,
        cumulative: DoubleArray,
        from: Int = 0,
        to: Int = coords.size - 1,
    ): Projection? {
        if (coords.isEmpty()) return null
        if (coords.size == 1) {
            val only = coords[0]
            return Projection(distance(lat, lon, only[1], only[0]), 0, 0.0, 0.0, doubleArrayOf(only[0], only[1]))
        }
        val kx = cos(lat * RAD) * RAD * EARTH_RADIUS_M
        val ky = RAD * EARTH_RADIUS_M
        var best: Projection? = null
        val start = maxOf(0, from)
        val end = minOf(coords.size - 1, to)
        for (i in start until end) {
            val a = coords[i]
            val b = coords[i + 1]
            val ax = (a[0] - lon) * kx
            val ay = (a[1] - lat) * ky
            val bx = (b[0] - lon) * kx
            val by = (b[1] - lat) * ky
            val dx = bx - ax
            val dy = by - ay
            val len2 = dx * dx + dy * dy
            var t = if (len2 > 0) -(ax * dx + ay * dy) / len2 else 0.0
            t = t.coerceIn(0.0, 1.0)
            val d = hypot(ax + t * dx, ay + t * dy)
            if (best == null || d < best.distance) {
                val segLen = cumulative[i + 1] - cumulative[i]
                best = Projection(d, i, t, cumulative[i] + t * segLen, doubleArrayOf(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
            }
        }
        return best
    }

    /** The point `meters` along a line, [lon, lat]. */
    fun pointAlong(coords: List<DoubleArray>, cumulative: DoubleArray, meters: Double): DoubleArray? {
        if (coords.size < 2) return null
        val total = cumulative.last()
        val m = meters.coerceIn(0.0, total)
        var lo = 0
        var hi = cumulative.size - 1
        while (hi - lo > 1) {
            val mid = (lo + hi) ushr 1
            if (cumulative[mid] <= m) lo = mid else hi = mid
        }
        val a = coords[lo]
        val b = coords[hi]
        val seg = cumulative[hi] - cumulative[lo]
        val t = if (seg > 0) (m - cumulative[lo]) / seg else 0.0
        return doubleArrayOf(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
    }

    /** Points every `step` metres along a line, and its last point. */
    fun resample(coords: List<DoubleArray>, step: Double): List<DoubleArray> {
        if (coords.size < 2) return coords.map { doubleArrayOf(it[0], it[1]) }
        val cum = cumulativeDistances(coords)
        val total = cum.last()
        val out = ArrayList<DoubleArray>()
        var m = 0.0
        while (m < total) {
            out.add(pointAlong(coords, cum, m)!!)
            m += step
        }
        val last = coords.last()
        out.add(doubleArrayOf(last[0], last[1]))
        return out
    }

    /** Douglas–Peucker: the indices of the vertices kept at a tolerance in metres, ends included. */
    fun simplifyIndices(coords: List<DoubleArray>, toleranceM: Double): List<Int> {
        if (coords.size <= 2) return coords.indices.toList()
        val lat0 = coords[0][1]
        val lon0 = coords[0][0]
        val kx = cos(lat0 * RAD) * RAD * EARTH_RADIUS_M
        val ky = RAD * EARTH_RADIUS_M
        val xs = DoubleArray(coords.size) { (coords[it][0] - lon0) * kx }
        val ys = DoubleArray(coords.size) { (coords[it][1] - lat0) * ky }
        val keep = BooleanArray(coords.size)
        keep[0] = true
        keep[coords.size - 1] = true
        val stack = ArrayDeque<IntArray>()
        stack.addLast(intArrayOf(0, coords.size - 1))
        while (stack.isNotEmpty()) {
            val (s, e) = stack.removeLast()
            val ax = xs[s]
            val ay = ys[s]
            val bx = xs[e]
            val by = ys[e]
            val dx = bx - ax
            val dy = by - ay
            val len = hypot(dx, dy)
            var maxD = -1.0
            var maxI = -1
            for (i in s + 1 until e) {
                val d = if (len > 0) kotlin.math.abs(dy * xs[i] - dx * ys[i] + bx * ay - by * ax) / len else hypot(xs[i] - ax, ys[i] - ay)
                if (d > maxD) {
                    maxD = d
                    maxI = i
                }
            }
            if (maxD > toleranceM && maxI > 0) {
                keep[maxI] = true
                stack.addLast(intArrayOf(s, maxI))
                stack.addLast(intArrayOf(maxI, e))
            }
        }
        return coords.indices.filter { keep[it] }
    }
}
