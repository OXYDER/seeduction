package org.seeduction.player

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

val SPECTRUM_EFFECTS = listOf("Barres", "Miroir", "Cercle", "Vague", "DEL", "Oscillo")

private const val BARS = 40

/** Le spectre du son qui joue. Les valeurs arrivent par [feed] ; les barres redescendent doucement entre deux mesures. */
class SpectrumView(context: Context) : View(context) {
    var effect = 0
        set(v) { field = v.mod(SPECTRUM_EFFECTS.size); invalidate() }

    private val level = FloatArray(BARS)
    private val target = FloatArray(BARS)
    private val cap = FloatArray(BARS)
    private var wave = ByteArray(0)
    private var turn = 0f
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()
    private var gradient: Shader? = null

    fun feed(fft: ByteArray) { spectrumBars(fft, BARS).copyInto(target); postInvalidateOnAnimation() }
    fun wave(samples: ByteArray) { wave = samples.copyOf(); if (effect == 5) postInvalidateOnAnimation() }
    fun silence() { target.fill(0f); wave = ByteArray(0); postInvalidateOnAnimation() }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        gradient = LinearGradient(0f, h.toFloat(), 0f, 0f, intArrayOf(Color.parseColor("#34D399"), Ui.GOLD, Color.parseColor("#F4727E")), null, Shader.TileMode.CLAMP)
    }

    override fun onDraw(canvas: Canvas) {
        var moving = false
        for (i in 0 until BARS) {
            level[i] += (target[i] - level[i]) * if (target[i] > level[i]) 0.55f else 0.16f
            cap[i] = if (level[i] >= cap[i]) level[i] else (cap[i] - 0.012f).coerceAtLeast(0f)
            if (level[i] > 0.005f || cap[i] > 0.005f) moving = true
        }
        val w = width.toFloat()
        val h = height.toFloat()
        val slot = w / BARS
        val dp = resources.displayMetrics.density
        paint.shader = gradient; paint.style = Paint.Style.FILL; paint.strokeWidth = 2f * dp; paint.strokeCap = Paint.Cap.ROUND
        when (effect) {
            0 -> for (i in 0 until BARS) {
                canvas.drawRoundRect(i * slot + slot * 0.14f, h - level[i] * (h - 4 * dp), (i + 1) * slot - slot * 0.14f, h, 2 * dp, 2 * dp, paint)
                canvas.drawRect(i * slot + slot * 0.14f, h - cap[i] * (h - 4 * dp) - 3 * dp, (i + 1) * slot - slot * 0.14f, h - cap[i] * (h - 4 * dp), paint)
            }
            1 -> for (i in 0 until BARS) {
                // Les graves au centre, l'aigu vers les bords, en haut et en bas.
                val v = level[i] * h / 2f
                for (side in intArrayOf(-1, 1)) {
                    val x = w / 2f + side * (i + 0.5f) * slot / 2f
                    canvas.drawRoundRect(x - slot * 0.18f, h / 2f - v - dp, x + slot * 0.18f, h / 2f + v + dp, 2 * dp, 2 * dp, paint)
                }
            }
            2 -> {
                val r = min(w, h) * 0.24f
                val reach = min(w, h) * 0.5f - r
                turn += 0.12f
                paint.strokeWidth = 3f * dp
                val count = BARS * 2
                for (i in 0 until count) {
                    val v = level[if (i < BARS) i else count - 1 - i]
                    val a = (i * 2 * PI / count + turn * PI / 180).toFloat()
                    canvas.drawLine(w / 2 + cos(a) * r, h / 2 + sin(a) * r, w / 2 + cos(a) * (r + 2 * dp + v * reach), h / 2 + sin(a) * (r + 2 * dp + v * reach), paint)
                }
                paint.style = Paint.Style.STROKE
                canvas.drawCircle(w / 2, h / 2, r * (0.86f + level.take(6).average().toFloat() * 0.12f), paint)
            }
            3 -> {
                path.reset(); path.moveTo(0f, h)
                var px = 0f; var py = h - level[0] * h * 0.95f
                path.lineTo(px, py)
                for (i in 1 until BARS) {
                    val x = i * w / (BARS - 1); val y = h - level[i] * h * 0.95f
                    path.quadTo(px, py, (px + x) / 2, (py + y) / 2)
                    px = x; py = y
                }
                path.lineTo(w, py); path.lineTo(w, h); path.close()
                paint.alpha = 150
                canvas.drawPath(path, paint)
                paint.alpha = 255; paint.style = Paint.Style.STROKE
                canvas.drawPath(path, paint)
            }
            4 -> {
                val rows = 18
                val cell = h / rows
                for (i in 0 until BARS) for (row in 0 until rows) {
                    val lit = row < (level[i] * rows).toInt() || (cap[i] > 0.02f && row == (cap[i] * (rows - 1)).toInt())
                    paint.alpha = if (lit) 255 else 26
                    canvas.drawRect(i * slot + slot * 0.12f, h - (row + 1) * cell + dp, (i + 1) * slot - slot * 0.12f, h - row * cell, paint)
                }
                paint.alpha = 255
            }
            else -> {
                paint.style = Paint.Style.STROKE
                path.reset()
                if (wave.size < 2) { path.moveTo(0f, h / 2); path.lineTo(w, h / 2) } else {
                    val step = (wave.size / 256).coerceAtLeast(1)
                    var i = 0
                    while (i < wave.size) {
                        val x = i * w / (wave.size - 1)
                        val y = h / 2 + ((wave[i].toInt() and 0xFF) - 128) / 128f * h * 0.48f
                        if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                        i += step
                    }
                }
                canvas.drawPath(path, paint)
            }
        }
        if (moving) postInvalidateOnAnimation()
    }
}
