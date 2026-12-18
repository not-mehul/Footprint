package io.github.notmehul.footprint.tracking

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray

/**
 * Where the service keeps points until the page has stored them. The page
 * may be asleep for hours with the screen off; every fix lands here first,
 * and goes only when the page acknowledges it (ackPoints), so a crash, a
 * killed WebView or a flat battery loses nothing that was written.
 */
class PointStore(context: Context) : SQLiteOpenHelper(context, "footprint-points.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE points (session TEXT NOT NULL, t INTEGER NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, " +
                "alt REAL, acc REAL NOT NULL, speed REAL, seg INTEGER NOT NULL, PRIMARY KEY (session, t)) WITHOUT ROWID",
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun add(session: String, p: Point) {
        val v = ContentValues().apply {
            put("session", session)
            put("t", p.time)
            put("lat", p.lat)
            put("lon", p.lon)
            put("alt", p.altitude)
            put("acc", p.accuracy)
            put("speed", p.speed)
            put("seg", p.segment)
        }
        writableDatabase.insertWithOnConflict("points", null, v, SQLiteDatabase.CONFLICT_IGNORE)
    }

    /** Points after `after`, oldest first; `more` when there are others beyond `limit`. */
    fun drain(session: String, after: Long, limit: Int): Pair<List<Point>, Boolean> {
        val out = ArrayList<Point>()
        readableDatabase.rawQuery(
            "SELECT t, lat, lon, alt, acc, speed, seg FROM points WHERE session = ? AND t > ? ORDER BY t LIMIT ?",
            arrayOf(session, after.toString(), (limit + 1).toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    Point(
                        time = c.getLong(0),
                        lat = c.getDouble(1),
                        lon = c.getDouble(2),
                        altitude = if (c.isNull(3)) null else c.getDouble(3),
                        accuracy = c.getDouble(4),
                        speed = if (c.isNull(5)) null else c.getDouble(5),
                        segment = c.getInt(6),
                    ),
                )
            }
        }
        val more = out.size > limit
        return (if (more) out.subList(0, limit) else out) to more
    }

    fun ack(session: String, upTo: Long) {
        writableDatabase.delete("points", "session = ? AND t <= ?", arrayOf(session, upTo.toString()))
    }

    /** Points of other activities nobody came back for in a week: discarded on the page. */
    fun forgetStale(keep: String, now: Long) {
        writableDatabase.delete("points", "session != ? AND t < ?", arrayOf(keep, (now - WEEK_MS).toString()))
    }

    data class Point(
        val time: Long,
        val lat: Double,
        val lon: Double,
        val altitude: Double?,
        val accuracy: Double,
        val speed: Double?,
        val segment: Int,
    ) {
        /** As the page reads it (NativePoint in src/platform/native.ts). */
        fun toJson(): JSONArray = JSONArray().apply {
            put(time)
            put(lat)
            put(lon)
            put(altitude ?: org.json.JSONObject.NULL)
            put(accuracy)
            put(speed ?: org.json.JSONObject.NULL)
            put(segment)
        }
    }

    companion object {
        private const val WEEK_MS = 7L * 24 * 3600 * 1000
    }
}
