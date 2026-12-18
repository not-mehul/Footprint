package io.github.notmehul.footprint.health

import android.content.Context
import android.content.Intent
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ElevationGainedRecord
import androidx.health.connect.client.records.ExerciseRoute
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Length
import java.time.Instant
import java.time.ZoneId

/**
 * Sends a finished run or hike to Health Connect, when the person asks (or
 * has turned on sending each one): the session with its route, its distance
 * and its climb. Footprint asks only to write, never to read. Each record
 * carries the activity's id, so sending one again updates it in place.
 */
class HealthWriter(private val context: Context) {

    /** One activity, as the page sends it (HealthActivity in src/platform/native.ts). */
    data class Activity(
        val id: String,
        val title: String,
        val type: String,
        val startTime: Long,
        val endTime: Long,
        val distanceMeters: Double,
        val elevationGainMeters: Double,
        /** [time, lat, lon, altitude?] */
        val route: List<RoutePoint>,
    )

    data class RoutePoint(val time: Long, val lat: Double, val lon: Double, val altitude: Double?)

    fun status(): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "needs-update"
        else -> "unavailable"
    }

    private val client get() = HealthConnectClient.getOrCreate(context)

    suspend fun granted(): Boolean =
        status() == "available" && client.permissionController.getGrantedPermissions().containsAll(PERMISSIONS)

    /** The system's permission screen, for the plugin to start. */
    fun permissionIntent(): Intent =
        PermissionController.createRequestPermissionResultContract().createIntent(context, PERMISSIONS)

    fun parsePermissionResult(resultCode: Int, data: Intent?): Boolean =
        PermissionController.createRequestPermissionResultContract().parseResult(resultCode, data).containsAll(PERMISSIONS)

    suspend fun write(a: Activity): Boolean {
        if (!granted()) return false
        val start = Instant.ofEpochMilli(a.startTime)
        val end = Instant.ofEpochMilli(maxOf(a.endTime, a.startTime + 1000))
        val zone = ZoneId.systemDefault().rules
        val startOffset = zone.getOffset(start)
        val endOffset = zone.getOffset(end)
        val device = Device(type = Device.TYPE_PHONE)
        // Health Connect keeps the record with the highest version for an id:
        // sending again (a renamed activity) replaces what was sent before.
        val version = System.currentTimeMillis()

        // The route may only hold points inside the session, in time order.
        val locations = a.route
            .filter { it.time in a.startTime..end.toEpochMilli() && it.lat in -90.0..90.0 && it.lon in -180.0..180.0 }
            .sortedBy { it.time }
            .distinctBy { it.time }
            .map { p ->
                ExerciseRoute.Location(
                    time = Instant.ofEpochMilli(p.time),
                    latitude = p.lat,
                    longitude = p.lon,
                    altitude = p.altitude?.let { Length.meters(it) },
                )
            }

        val records = ArrayList<Record>()
        records.add(
            ExerciseSessionRecord(
                startTime = start,
                startZoneOffset = startOffset,
                endTime = end,
                endZoneOffset = endOffset,
                metadata = Metadata.autoRecorded(device = device, clientRecordId = "${a.id}:session", clientRecordVersion = version),
                exerciseType = if (a.type == "hike") ExerciseSessionRecord.EXERCISE_TYPE_HIKING else ExerciseSessionRecord.EXERCISE_TYPE_RUNNING,
                title = a.title.take(100).ifBlank { null },
                exerciseRoute = if (locations.isNotEmpty()) ExerciseRoute(locations) else null,
            ),
        )
        if (a.distanceMeters > 0) {
            records.add(
                DistanceRecord(
                    startTime = start,
                    startZoneOffset = startOffset,
                    endTime = end,
                    endZoneOffset = endOffset,
                    distance = Length.meters(a.distanceMeters),
                    metadata = Metadata.autoRecorded(device = device, clientRecordId = "${a.id}:distance", clientRecordVersion = version),
                ),
            )
        }
        if (a.elevationGainMeters > 0) {
            records.add(
                ElevationGainedRecord(
                    startTime = start,
                    startZoneOffset = startOffset,
                    endTime = end,
                    endZoneOffset = endOffset,
                    elevation = Length.meters(a.elevationGainMeters),
                    metadata = Metadata.autoRecorded(device = device, clientRecordId = "${a.id}:climb", clientRecordVersion = version),
                ),
            )
        }
        client.insertRecords(records)
        return true
    }

    companion object {
        val PERMISSIONS = setOf(
            HealthPermission.getWritePermission(ExerciseSessionRecord::class),
            HealthPermission.PERMISSION_WRITE_EXERCISE_ROUTE,
            HealthPermission.getWritePermission(DistanceRecord::class),
            HealthPermission.getWritePermission(ElevationGainedRecord::class),
        )
    }
}
