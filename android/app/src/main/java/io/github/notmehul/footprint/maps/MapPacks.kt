package io.github.notmehul.footprint.maps

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID

/**
 * Map files picked from the phone: copied into the app's own storage (a
 * picked document's permission doesn't last), then read for the page, a
 * byte range at a time for PMTiles, a tile at a time for MBTiles (SQLite).
 */
class MapPacks(private val context: Context) {
    enum class Format(val ext: String) { PMTILES("pmtiles"), MBTILES("mbtiles") }

    data class Imported(val id: String, val name: String, val format: Format, val bytes: Long, val meta: Map<String, String>)

    class NotAMap : Exception("Not a PMTiles or MBTiles file")

    private val dir get() = File(context.filesDir, "maps").apply { mkdirs() }

    private val open = HashMap<String, SQLiteDatabase>()

    /** Copies a picked file in, checks what it is, and reads an MBTiles file's metadata. */
    fun import(uri: Uri): Imported {
        val name = displayName(uri) ?: "Map file"
        val id = UUID.randomUUID().toString()
        val tmp = File(dir, "$id.part")
        try {
            context.contentResolver.openInputStream(uri)?.use { input ->
                tmp.outputStream().use { input.copyTo(it, 1 shl 16) }
            } ?: throw NotAMap()
            val format = sniff(tmp) ?: throw NotAMap()
            val file = File(dir, "$id.${format.ext}")
            if (!tmp.renameTo(file)) throw NotAMap()
            val meta = if (format == Format.MBTILES) readMeta(file) else emptyMap()
            val base = name.replace(Regex("\\.(pmtiles|mbtiles)$", RegexOption.IGNORE_CASE), "")
            return Imported(id, base, format, file.length(), meta)
        } catch (e: Exception) {
            tmp.delete()
            File(dir, "$id.pmtiles").delete()
            File(dir, "$id.mbtiles").delete()
            throw if (e is NotAMap) e else NotAMap()
        }
    }

    fun read(id: String, offset: Long, length: Int): ByteArray {
        val file = file(id, Format.PMTILES) ?: throw IllegalArgumentException("No such map")
        RandomAccessFile(file, "r").use { raf ->
            if (offset >= raf.length()) return ByteArray(0)
            val n = minOf(length.toLong(), raf.length() - offset).toInt()
            val out = ByteArray(n)
            raf.seek(offset)
            raf.readFully(out)
            return out
        }
    }

    /** One tile, or null where the file has none. MBTiles counts rows from the bottom (TMS). */
    fun tile(id: String, z: Int, x: Int, y: Int): ByteArray? {
        val db = database(id) ?: return null
        val row = (1 shl z) - 1 - y
        db.rawQuery(
            "SELECT tile_data FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ? LIMIT 1",
            arrayOf(z.toString(), x.toString(), row.toString()),
        ).use { c -> return if (c.moveToFirst()) c.getBlob(0) else null }
    }

    fun delete(id: String) {
        synchronized(open) { open.remove(id)?.close() }
        Format.entries.forEach { File(dir, "$id.${it.ext}").delete() }
    }

    private fun file(id: String, format: Format): File? {
        // Ids are ours (UUIDs): anything else is refused rather than read as a path.
        if (!ID.matches(id)) return null
        return File(dir, "$id.${format.ext}").takeIf { it.exists() }
    }

    private fun database(id: String): SQLiteDatabase? = synchronized(open) {
        open[id]?.let { return it }
        val file = file(id, Format.MBTILES) ?: return null
        val db = SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY or SQLiteDatabase.NO_LOCALIZED_COLLATORS)
        open[id] = db
        db
    }

    private fun readMeta(file: File): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY or SQLiteDatabase.NO_LOCALIZED_COLLATORS).use { db ->
            db.rawQuery("SELECT name, value FROM metadata", null).use { c ->
                while (c.moveToNext()) {
                    val k = c.getString(0) ?: continue
                    // The `json` entry (vector layers) can be large; its layer names are what matter.
                    out[k] = (c.getString(1) ?: "").take(20_000)
                }
            }
            // A file with no tiles table isn't an MBTiles map.
            db.rawQuery("SELECT 1 FROM tiles LIMIT 1", null).use { }
        }
        return out
    }

    private fun displayName(uri: Uri): String? =
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }

    companion object {
        private val ID = Regex("^[0-9a-f-]{36}$")

        /** What a file is, from its first bytes. */
        fun sniff(file: File): Format? {
            val head = ByteArray(16)
            val n = file.inputStream().use { it.read(head) }
            return sniff(head.copyOf(maxOf(0, n)))
        }

        fun sniff(head: ByteArray): Format? {
            val text = String(head, Charsets.ISO_8859_1)
            return when {
                text.startsWith("PMTiles") -> Format.PMTILES
                text.startsWith("SQLite format 3") -> Format.MBTILES
                else -> null
            }
        }
    }
}
