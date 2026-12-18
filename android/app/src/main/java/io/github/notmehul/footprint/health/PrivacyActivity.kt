package io.github.notmehul.footprint.health

import android.app.Activity
import android.os.Bundle
import android.util.TypedValue
import android.view.ViewGroup
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.ContextCompat
import io.github.notmehul.footprint.R

/**
 * What Health Connect shows when someone asks why Footprint wants its
 * permissions: what is sent, and that nothing is read back.
 */
class PrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 24f, resources.displayMetrics).toInt()
        val text = TextView(this).apply {
            text = getString(R.string.health_rationale)
            textSize = 18f
            setPadding(pad, pad, pad, pad)
        }
        setContentView(
            ScrollView(this).apply {
                setBackgroundColor(ContextCompat.getColor(this@PrivacyActivity, R.color.footprint_surface))
                text.setTextColor(ContextCompat.getColor(this@PrivacyActivity, R.color.footprint_text))
                addView(text, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            },
        )
    }
}
