package io.github.notmehul.footprint.nav

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cases of tests/unit/navigation.test.ts: the page and the service must agree. */
class GuideTest {
    /** North for `a` metres, then east for `b`, a vertex every 50 m ([lon, lat]). */
    private fun lRoute(a: Int = 500, b: Int = 500, startLat: Double = 51.5, startLon: Double = -0.12): List<DoubleArray> {
        val out = ArrayList<DoubleArray>()
        for (m in 0..a step 50) {
            val p = Geo.destination(startLat, startLon, 0.0, m.toDouble())
            out.add(doubleArrayOf(p[1], p[0]))
        }
        val corner = Geo.destination(startLat, startLon, 0.0, a.toDouble())
        for (m in 50..b step 50) {
            val p = Geo.destination(corner[0], corner[1], 90.0, m.toDouble())
            out.add(doubleArrayOf(p[1], p[0]))
        }
        return out
    }

    private fun north(m: Int) = Geo.destination(51.5, -0.12, 0.0, m.toDouble())

    @Test
    fun findsTheRightTurnOfAnL() {
        val turns = Guide.findTurns(lRoute())
        assertEquals(1, turns.size)
        assertEquals(TurnDirection.RIGHT, turns[0].direction)
        assertTrue(turns[0].along > 470 && turns[0].along < 530)
    }

    @Test
    fun namesTurnsByAngle() {
        assertEquals(TurnDirection.SLIGHT_LEFT, TurnDirection.of(-50.0))
        assertEquals(TurnDirection.RIGHT, TurnDirection.of(90.0))
        assertEquals(TurnDirection.SHARP_LEFT, TurnDirection.of(-130.0))
        assertEquals(TurnDirection.U_TURN, TurnDirection.of(170.0))
        assertEquals("Turn left", TurnDirection.LEFT.words)
    }

    @Test
    fun callsTheTurnAbout30mBeforeItOnce() {
        val guide = Guide(lRoute())
        val events = ArrayList<GuideEvent>()
        for (m in 0..500 step 5) {
            val p = north(m)
            events += guide.update(p[0], p[1], 5.0)
        }
        val turns = events.filterIsInstance<GuideEvent.TurnAhead>()
        assertEquals(1, turns.size)
        assertTrue(turns[0].distance <= 30)
    }

    @Test
    fun raisesOffRouteAfterTwoFixesAndClearsIt() {
        val guide = Guide(lRoute(), 40.0)
        val on = north(200)
        assertEquals(listOf(GuideEvent.Joined), guide.update(on[0], on[1], 5.0))
        val off = Geo.destination(on[0], on[1], 270.0, 60.0)
        assertTrue(guide.update(off[0], off[1], 5.0).isEmpty())
        val second = guide.update(off[0], off[1], 5.0)
        assertTrue(second.first() is GuideEvent.OffRoute)
        assertTrue(guide.offRoute)
        // 35 m off: inside the threshold, not inside the hysteresis band. Still off.
        val mid = Geo.destination(on[0], on[1], 270.0, 35.0)
        assertTrue(guide.update(mid[0], mid[1], 5.0).isEmpty())
        assertEquals(GuideEvent.BackOnRoute, guide.update(on[0], on[1], 5.0).first())
    }

    @Test
    fun ignoresASingleWildFixAndVagueOnes() {
        val guide = Guide(lRoute(), 40.0)
        val on = north(100)
        guide.update(on[0], on[1], 5.0)
        val off = Geo.destination(on[0], on[1], 90.0, 200.0)
        guide.update(off[0], off[1], 5.0)
        guide.update(on[0], on[1], 5.0)
        guide.update(off[0], off[1], 150.0)
        guide.update(off[0], off[1], 150.0)
        assertFalse(guide.offRoute)
    }

    @Test
    fun keepsToTheRightLegOfAnOutAndBack() {
        val out = lRoute(1000, 0)
        val route = out + out.reversed().drop(1)
        val guide = Guide(route)
        for (m in 0..1000 step 20) {
            val p = north(m)
            guide.update(p[0], p[1], 5.0)
        }
        for (m in 980 downTo 500 step 20) {
            val p = north(m)
            guide.update(p[0], p[1], 5.0)
        }
        assertTrue(guide.along > 1400)
        assertTrue(guide.remaining < 600)
    }

    @Test
    fun saysArrivedAtTheEnd() {
        val route = lRoute()
        val guide = Guide(route)
        val events = route.flatMap { guide.update(it[1], it[0], 5.0) }
        assertTrue(events.any { it == GuideEvent.Arrived })
    }

    @Test
    fun saysTurnsInWordsAndUnits() {
        val turn = Turn(500.0, 90.0, TurnDirection.RIGHT)
        assertEquals("Turn right in 30 m", Say.words(GuideEvent.TurnAhead(turn, 29.0), "km", ""))
        assertEquals("Turn right in 100 ft", Say.words(GuideEvent.TurnAhead(turn, 30.0), "mi", ""))
        assertEquals("Off the route, 55 m away", Say.words(GuideEvent.OffRoute(53.0), "km", ""))
    }

    @Test
    fun followsARouteWalkedTheOtherWayRound() {
        val route = lRoute()
        val guide = Guide(route)
        val events = route.reversed().flatMap { guide.update(it[1], it[0], 5.0) }
        val said = events.map { if (it is GuideEvent.TurnAhead) "turn:${it.turn.direction.id}" else it::class.simpleName }
        assertEquals(listOf("Joined", "turn:left", "Arrived"), said)
        assertEquals(-1, guide.direction)
        assertTrue(guide.remaining < 30)
    }

    @Test
    fun waitsUntilTheWalkerReachesTheRoute() {
        val guide = Guide(lRoute(), 40.0)
        for (m in 600 downTo 150 step 50) {
            val p = Geo.destination(51.5, -0.12, 180.0, m.toDouble())
            assertTrue(guide.update(p[0], p[1], 5.0).none { it is GuideEvent.OffRoute })
        }
        assertFalse(guide.joined)
        val p = north(10)
        assertEquals(listOf(GuideEvent.Joined), guide.update(p[0], p[1], 5.0))
    }

    @Test
    fun usesTheTurnsThePageSends() {
        val cues = Cues(listOf(Turn(500.0, -20.0, TurnDirection.KEEP_LEFT)), emptyList())
        val guide = Guide(lRoute(), 40.0, cues)
        val events = ArrayList<GuideEvent>()
        for (m in 0..500 step 5) {
            val p = north(m)
            events += guide.update(p[0], p[1], 5.0)
        }
        val turn = events.filterIsInstance<GuideEvent.TurnAhead>().single()
        assertEquals(TurnDirection.KEEP_LEFT, turn.turn.direction)
        assertEquals("Keep left in 30 metres", Voice.words(turn, "km", ""))
    }

    @Test
    fun saysSplitsInWords() {
        assertEquals("3 kilometres. Last kilometre 5 minutes 32.", Voice.split(3, 332_000, 1_000_000, "km", true))
        assertEquals("1 mile, in 21 minutes.", Voice.split(1, 1_260_000, 1_260_000, "mi", false))
    }
}
