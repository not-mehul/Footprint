package io.github.notmehul.footprint.nav

import android.content.Context
import android.media.AudioAttributes
import android.speech.tts.TextToSpeech
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The guide's words, spoken with the screen off: Android's own text to
 * speech, which works offline with the voice the phone already has. It is
 * played as navigation guidance, so music ducks for it. The turn words match
 * turnWords in src/domain/navigation.ts, so the live screen shows what's said.
 */
class Voice(context: Context) {
    private var ready = false
    private val waiting = ArrayList<String>()
    private val tts: TextToSpeech = TextToSpeech(context.applicationContext) { status ->
        if (status == TextToSpeech.SUCCESS) {
            ready = true
            tts.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            runCatching { tts.language = Locale.getDefault() }
            waiting.forEach { say(it) }
        }
        waiting.clear()
    }

    fun say(text: String) {
        if (!ready) {
            waiting.add(text)
            return
        }
        tts.speak(text, TextToSpeech.QUEUE_ADD, null, "fp-${System.nanoTime()}")
    }

    fun shutdown() {
        runCatching { tts.shutdown() }
    }

    companion object {
        /** "30 metres", "100 feet". */
        fun distance(meters: Double, unit: String): String =
            if (unit == "mi") "${max(10, (meters * 3.28084 / 10).roundToInt() * 10)} feet" else "${max(5, (meters / 5).roundToInt() * 5)} metres"

        fun words(e: GuideEvent, unit: String, routeName: String): String = when (e) {
            GuideEvent.Joined -> "On the route"
            is GuideEvent.OffRoute -> "Off the route, ${distance(e.distance, unit)}"
            GuideEvent.BackOnRoute -> "Back on the route"
            is GuideEvent.TurnAhead -> "${e.turn.direction.words} in ${distance(e.distance, unit)}"
            GuideEvent.Arrived -> if (routeName.isBlank()) "You’ve reached the end of the route" else "You’ve reached the end of $routeName"
        }

        /** "5 minutes 32", "1 hour 4 minutes". */
        fun time(ms: Long): String {
            val total = (ms / 1000.0).roundToInt()
            val h = total / 3600
            val m = (total % 3600) / 60
            val s = total % 60
            fun mins(n: Int) = "$n ${if (n == 1) "minute" else "minutes"}"
            return when {
                h > 0 -> "$h ${if (h == 1) "hour" else "hours"}" + if (m > 0) " ${mins(m)}" else ""
                m > 0 -> if (s > 0) "${mins(m)} $s" else mins(m)
                else -> "$s seconds"
            }
        }

        /** "3 kilometres. Last kilometre 5 minutes 32." on a run; "3 kilometres, in 41 minutes." on a hike. */
        fun split(index: Int, splitMs: Long, totalMs: Long, unit: String, run: Boolean): String {
            val name = if (unit == "mi") "mile" else "kilometre"
            val done = "$index ${if (index == 1) name else "${name}s"}"
            return if (run) "$done. Last $name ${time(splitMs)}." else "$done, in ${time(totalMs)}."
        }
    }
}
