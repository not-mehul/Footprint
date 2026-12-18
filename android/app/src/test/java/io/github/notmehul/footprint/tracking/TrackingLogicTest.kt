package io.github.notmehul.footprint.tracking

import io.github.notmehul.footprint.nav.Geo
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class TrackingLogicTest {
    private val lat = 57.12
    private val lon = -3.66

    @Test
    fun cadenceSlowsWhenStandingStillAndSpeedsUpOnMoving() {
        val c = Cadence(batterySaver = false)
        assertEquals(Cadence.MOVING_MS, c.intervalMs)
        c.onFix(0, lat, lon, 5.0)
        // 31 s within a few metres of one spot.
        var changed = false
        for (s in 1..31) changed = c.onFix(s * 1000L, lat + 0.00002 * (s % 2), lon, 5.0) || changed
        assertTrue(changed)
        assertTrue(c.stationary)
        assertEquals(Cadence.STILL_MS, c.intervalMs)
        // Off again.
        val away = Geo.destination(lat, lon, 45.0, 40.0)
        assertTrue(c.onFix(40_000, away[0], away[1], 5.0))
        assertFalse(c.stationary)
        assertEquals(Cadence.MOVING_MS, c.intervalMs)
    }

    @Test
    fun cadenceInBatterySaver() {
        val c = Cadence(batterySaver = true)
        assertEquals(Cadence.SAVER_MS, c.intervalMs)
        c.onFix(0, lat, lon, 5.0)
        c.onFix(31_000, lat, lon, 5.0)
        assertEquals(Cadence.STILL_SAVER_MS, c.intervalMs)
    }

    @Test
    fun cadenceIgnoresVagueFixes() {
        val c = Cadence(false)
        c.onFix(0, lat, lon, 5.0)
        val far = Geo.destination(lat, lon, 0.0, 300.0)
        c.onFix(31_000, far[0], far[1], 200.0)
        c.onFix(32_000, lat, lon, 5.0)
        assertTrue(c.stationary)
    }

    @Test
    fun altitudeFollowsTheBarometerLevelledByGps() {
        val a = Altitude()
        // No barometer: GPS height as it is.
        assertEquals(312.0, a.at(312.0, 10.0)!!, 0.0)
        a.onPressure(1000.0)
        val base = Altitude.barometricHeight(1000.0)
        // GPS says 300 m: the level is set from it.
        assertEquals(300.0, a.at(300.0, 10.0)!!, 0.01)
        // The air thins by 1.2 hPa, about 10 m up; GPS wanders off by 25 m, vaguely.
        repeat(40) { a.onPressure(998.8) }
        val up = Altitude.barometricHeight(998.8) - base
        val h = a.at(335.0, 50.0)!!
        assertTrue("rose $up m, said ${h - 300}", abs(h - 300 - up) < 3)
        assertNull(Altitude().at(null, null))
    }

    @Test
    fun odometerSkipsWobbleAndVagueFixes() {
        val o = Odometer()
        o.onFix(lat, lon, 5.0, 0)
        val p100 = Geo.destination(lat, lon, 0.0, 100.0)
        o.onFix(p100[0], p100[1], 5.0, 0)
        assertEquals(100.0, o.meters, 0.5)
        // A wild fix is skipped.
        val wild = Geo.destination(lat, lon, 90.0, 2000.0)
        o.onFix(wild[0], wild[1], 300.0, 0)
        assertEquals(100.0, o.meters, 0.5)
        // A new segment (after a pause) starts afresh.
        val far = Geo.destination(lat, lon, 180.0, 500.0)
        o.onFix(far[0], far[1], 5.0, 1)
        assertEquals(100.0, o.meters, 0.5)
    }

    @Test
    fun stateSurvivesARestart() {
        val route = FollowRoute(listOf(doubleArrayOf(-3.66, 57.12), doubleArrayOf(-3.65, 57.13)), 50.0, true, false, true, "Cairn loop")
        val s = TrackingState(active = true, sessionId = "abc", type = "hike", title = "Hike", batterySaver = true, unit = "mi", route = route, paused = true, segment = 2, bankedMs = 6000, since = 0, distance = 1234.5)
        val back = TrackingState.fromJson(JSONObject(s.toJson().toString()))
        assertEquals(s.copy(route = null), back.copy(route = null))
        assertEquals(2, back.route!!.coordinates.size)
        assertEquals("Cairn loop", back.route!!.name)
        assertFalse(back.route!!.turns)
        assertNull(FollowRoute.from(JSONObject("""{"coordinates":[[1,2]]}""")))
    }

    @Test
    fun formatsTheCardsDistance() {
        assertEquals("3.42 km", TrackingService.formatDistance(3420.0, "km"))
        assertEquals("1.00 mi", TrackingService.formatDistance(1609.344, "mi"))
    }
}
