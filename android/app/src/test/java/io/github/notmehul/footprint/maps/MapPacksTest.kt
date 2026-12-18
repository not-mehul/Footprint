package io.github.notmehul.footprint.maps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MapPacksTest {
    @Test
    fun tellsMapFilesByTheirFirstBytes() {
        assertEquals(MapPacks.Format.PMTILES, MapPacks.sniff("PMTiles\u0003rest".toByteArray(Charsets.ISO_8859_1)))
        assertEquals(MapPacks.Format.MBTILES, MapPacks.sniff("SQLite format 3\u0000".toByteArray(Charsets.ISO_8859_1)))
        assertNull(MapPacks.sniff("<?xml version".toByteArray()))
        assertNull(MapPacks.sniff(ByteArray(0)))
    }
}
