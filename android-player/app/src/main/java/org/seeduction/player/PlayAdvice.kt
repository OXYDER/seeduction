package org.seeduction.player

import kotlin.math.ceil
import kotlin.math.roundToInt

/** Une version trop lourde pour la connexion mesurée. `certain` : la lecture saccadera ; sinon, la marge est seulement mince. */
class PlayAdvice(val certain: Boolean, val short: String, val detail: String, val waitMinutes: Int)

/** La part de la connexion que la lecture peut vraiment utiliser (comme le site). */
private const val USABLE = 0.85f
/** Marge à garder au-dessus du débit de la vidéo (les scènes chargées en demandent plus que la moyenne). */
private const val MARGIN = 1.25f

/** Débit moyen que demande la vidéo, en Mbit/s : le poids du fichier réparti sur sa durée. */
fun videoMbps(size: Long, minutes: Int): Float = size * 8f / (minutes * 60f) / 1e6f

private fun mbpsText(v: Float) = if (v < 10f) String.format(java.util.Locale.CANADA_FRENCH, "%.1f", v) else v.roundToInt().toString()

private fun waitText(min: Int) = if (min >= 60) "${min / 60} h ${String.format(java.util.Locale.US, "%02d", min % 60)}" else "$min min"

/**
 * Rien : la version devrait se lire sans coupure, ou on ne peut pas le savoir (durée ou débit inconnus : on ne dit rien plutôt que d'alarmer à tort).
 * Seule la connexion mesurée compte ici ; le manque de partageurs est déjà dit par la ligne « Fluide / Peut saccader ».
 */
fun playAdvice(size: Long, minutes: Int?, mbps: Float): PlayAdvice? {
    if (size <= 0 || minutes == null || minutes <= 0 || mbps <= 0f) return null
    val need = videoMbps(size, minutes)
    val usable = mbps * USABLE
    if (usable >= need * MARGIN) return null
    val facts = "Cette version (${formatSize(size)}) demande environ ${mbpsText(need)} Mbit/s ; ta connexion en mesure ${mbpsText(mbps)}."
    if (usable >= need) return PlayAdvice(false, "⚠ Lourde pour ta connexion : coupures possibles", "$facts La marge est mince.", 0)
    // Ce qui n'arrivera pas pendant la lecture doit être téléchargé avant de la lancer.
    val wait = ceil(minutes * (need / usable - 1f)).toInt().coerceAtLeast(1)
    return PlayAdvice(true, "⚠ Trop lourde pour ta connexion : ne sera pas fluide",
        "$facts Pour la voir sans coupure, lance-la puis laisse-la en pause au moins ${waitText(wait)}.", wait)
}

/** La version à proposer à la place : la première (la plus belle d'abord) qui a des partageurs et que la connexion tient. */
fun <T> lighterChoice(options: List<T>, chosen: T, minutes: Int?, mbps: Float, size: (T) -> Long, seeders: (T) -> Int): T? =
    options.firstOrNull { it !== chosen && seeders(it) > 0 && size(it) < size(chosen) && playAdvice(size(it), minutes, mbps) == null }
