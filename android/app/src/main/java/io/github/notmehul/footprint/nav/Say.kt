package io.github.notmehul.footprint.nav

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Saying what the guide noticed with the screen off: the vibration patterns
 * and tones of src/platform/alerts.ts, so a walker learns one set. Long-long
 * for off the route, short-short for a turn, one long on arrival.
 */
object Say {
    fun pattern(e: GuideEvent): LongArray = when (e) {
        GuideEvent.Joined -> longArrayOf(0, 80)
        is GuideEvent.OffRoute -> longArrayOf(0, 400, 150, 400)
        GuideEvent.BackOnRoute -> longArrayOf(0, 80)
        is GuideEvent.TurnAhead -> longArrayOf(0, 120, 100, 120)
        GuideEvent.Arrived -> longArrayOf(0, 600)
    }

    /** Hz: low for trouble, higher for direction. */
    fun tones(e: GuideEvent): DoubleArray = when (e) {
        GuideEvent.Joined -> doubleArrayOf(523.0, 659.0)
        is GuideEvent.OffRoute -> doubleArrayOf(392.0, 330.0)
        GuideEvent.BackOnRoute -> doubleArrayOf(523.0)
        is GuideEvent.TurnAhead -> doubleArrayOf(659.0, 659.0)
        GuideEvent.Arrived -> doubleArrayOf(523.0, 659.0, 784.0)
    }

    /** The line for the notification: "Turn left in 30 m". */
    fun words(e: GuideEvent, unit: String, routeName: String): String = when (e) {
        GuideEvent.Joined -> if (routeName.isBlank()) "On the route" else "On $routeName"
        is GuideEvent.OffRoute -> "Off the route, ${short(e.distance, unit)} away"
        GuideEvent.BackOnRoute -> "Back on the route"
        is GuideEvent.TurnAhead -> "${e.turn.direction.words} in ${short(e.distance, unit)}"
        GuideEvent.Arrived -> if (routeName.isBlank()) "You’ve reached the end of the route" else "You’ve reached the end of $routeName"
    }

    /** A short distance, rounded the way it's read: 30 m, 100 ft. */
    fun short(meters: Double, unit: String): String =
        if (unit == "mi") "${(meters * 3.28084 / 10).roundToInt() * 10} ft" else "${(meters / 5).roundToInt() * 5} m"

    fun vibrate(context: Context, e: GuideEvent) {
        val vibrator = if (android.os.Build.VERSION.SDK_INT >= 31) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Vibrator::class.java)
        } ?: return
        if (!vibrator.hasVibrator()) return
        vibrator.vibrate(VibrationEffect.createWaveform(pattern(e), -1))
    }

    /** Short sine beeps, played as navigation guidance so music ducks for them. */
    fun beep(e: GuideEvent) {
        val freqs = tones(e)
        val rate = 22_050
        val gap = (rate * 0.22).toInt()
        val len = (rate * 0.18).toInt()
        val samples = ShortArray(gap * (freqs.size - 1) + len)
        freqs.forEachIndexed { i, f ->
            val start = i * gap
            for (n in 0 until len) {
                // A quick rise and fall, so the beep doesn't click.
                val env = min(1.0, min(n, len - n) / (rate * 0.02))
                val v = sin(2 * PI * f * n / rate) * env * 0.25
                samples[start + n] = (v * Short.MAX_VALUE).toInt().toShort()
            }
        }
        runCatching {
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build(),
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(rate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(samples.size * 2)
                .build()
            track.write(samples, 0, samples.size)
            track.setNotificationMarkerPosition(samples.size)
            track.setPlaybackPositionUpdateListener(object : AudioTrack.OnPlaybackPositionUpdateListener {
                override fun onMarkerReached(t: AudioTrack) = t.release()
                override fun onPeriodicNotification(t: AudioTrack) = Unit
            })
            track.play()
        }
    }
}
