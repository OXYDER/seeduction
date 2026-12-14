package org.seeduction.player

import kotlin.math.hypot
import kotlin.math.log10
import kotlin.math.pow

/** L'égaliseur de l'écoute (radio et balados) : activé ou non, préréglage choisi, niveau général et dix bandes, en décibels. */
data class EqSettings(val on: Boolean = false, val preset: Int = -1, val preamp: Float = FLAT_PREAMP, val bands: List<Float> = List(BANDS) { 0f }) {
    fun encode(): String = "${if (on) 1 else 0};$preset;$preamp;" + bands.joinToString(",")

    fun band(index: Int, value: Float) = copy(preset = -1, bands = bands.mapIndexed { i, v -> if (i == index) value.coerceIn(-RANGE, RANGE) else v })

    companion object {
        const val BANDS = 10
        const val RANGE = 20f
        /** L'égaliseur de VLC baisse le son de 12 dB avant de travailler : 12 est le niveau « normal ». */
        const val FLAT_PREAMP = 12f

        fun decode(text: String?): EqSettings {
            val parts = text?.split(';') ?: return EqSettings()
            if (parts.size != 4) return EqSettings()
            val bands = parts[3].split(',').mapNotNull { it.toFloatOrNull()?.takeIf { v -> v.isFinite() } }
            if (bands.size != BANDS) return EqSettings()
            val preamp = parts[2].toFloatOrNull()?.takeIf { it.isFinite() } ?: FLAT_PREAMP
            return EqSettings(parts[0] == "1", parts[1].toIntOrNull() ?: -1, preamp.coerceIn(-RANGE, RANGE), bands.map { it.coerceIn(-RANGE, RANGE) })
        }
    }
}

/** « 60 Hz », « 1 kHz », « 16 kHz ». */
fun hertzLabel(frequency: Float): String = if (frequency < 1000f) "${frequency.toInt()} Hz" else {
    val k = frequency / 1000f
    (if (k == k.toInt().toFloat()) k.toInt().toString() else String.format(java.util.Locale.CANADA_FRENCH, "%.1f", k)) + " kHz"
}

/**
 * Les barres du spectre (de 0 à 1) à partir de la transformée que donne Android : [0] et [1] sont le continu et la limite, puis des paires (réel, imaginaire).
 * Les bandes s'élargissent vers l'aigu, comme l'oreille.
 */
fun spectrumBars(fft: ByteArray, count: Int): FloatArray {
    val out = FloatArray(count)
    val top = fft.size / 2 - 1
    if (count <= 0 || top < 1) return out
    var from = 1
    for (i in 0 until count) {
        val to = top.toDouble().pow((i + 1).toDouble() / count).toInt().coerceIn(from, top)
        var peak = 0f
        for (k in from..to) peak = maxOf(peak, hypot(fft[2 * k].toFloat(), fft[2 * k + 1].toFloat()))
        out[i] = (log10(peak + 1f) / log10(129f)).coerceIn(0f, 1f)
        from = minOf(to + 1, top)
    }
    return out
}
