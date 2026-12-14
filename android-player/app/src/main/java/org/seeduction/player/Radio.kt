package org.seeduction.player

import java.net.URI
import java.util.Locale

/*
 * La radio de Seeduction TV : ce qu'est une station et comment on l'écrit à l'écran. L'audio vient directement de la station, sans passer par le site.
 * Les adresses viennent d'une base communautaire : on ne lit que des adresses web publiques (jamais « file:// », jamais le réseau de la maison).
 */

data class RadioStation(
    val id: String,
    val name: String,
    val url: String,
    val logo: String?,
    val countryCode: String?,
    val province: String?,
    val city: String?,
    val genres: List<String>,
    val band: String,
    val frequency: Double?,
)

class RadioPlace(val code: String, val name: String, val count: Int)

data class RadioList(val items: List<RadioStation>, val hasMore: Boolean, val facets: RadioFacets?)

class RadioHome(
    val total: Int,
    val countries: List<RadioPlace>,
    val provinces: List<RadioPlace>,
    val genres: List<String>,
    val favorites: List<RadioStation>,
    val cities: List<String> = emptyList(),
)

fun playableStream(url: String): Boolean {
    val u = try { URI(url) } catch (_: Exception) { return false }
    val scheme = u.scheme?.lowercase() ?: return false
    if (scheme != "http" && scheme != "https") return false
    if (u.userInfo != null) return false
    val host = u.host?.lowercase()?.trimEnd('.') ?: return false
    if (!host.contains('.') || host.startsWith("[")) return false
    if (listOf(".local", ".localhost", ".lan", ".home", ".internal", ".arpa").any { host.endsWith(it) }) return false
    val ip = Regex("""^(\d+)\.(\d+)\.(\d+)\.(\d+)$""").find(host) ?: return true
    val (a, b) = ip.destructured.let { (x, y) -> x.toInt() to y.toInt() }
    return !(a == 0 || a == 10 || a == 127 || a >= 224 || (a == 169 && b == 254) || (a == 192 && b == 168) || (a == 172 && b in 16..31) || (a == 100 && b in 64..127))
}

/** « FM 96,9 », « AM 800 » ; rien pour une radio Internet ou de fréquence inconnue. */
fun frequencyLabel(band: String, frequency: Double?): String? {
    if (frequency == null || (band != "fm" && band != "am")) return null
    return if (band == "am") "AM ${Math.round(frequency)}" else "FM " + String.format(Locale.US, "%.1f", frequency).replace('.', ',')
}

fun countryLabel(code: String): String = Locale("", code).getDisplayCountry(Locale.CANADA_FRENCH).ifEmpty { code }

/** La ligne sous le nom : fréquence (ou « Internet »), lieu, genres. */
fun stationLine(s: RadioStation): String {
    val place = s.city ?: if (s.countryCode == "CA") s.province else s.countryCode?.let { countryLabel(it) }
    return listOfNotNull(frequencyLabel(s.band, s.frequency) ?: "Internet", place, s.genres.take(2).joinToString(", ").ifEmpty { null }).joinToString("  •  ")
}

/** Les deux lettres de la tuile quand la station n'a pas de logo. */
fun stationInitials(name: String): String {
    val words = name.split(' ', '-', '.', '_').map { w -> w.filter { it.isLetterOrDigit() } }.filter { it.isNotEmpty() }
    if (words.isEmpty()) return "♪"
    return (if (words.size == 1) words[0].take(2) else "${words[0].first()}${words[1].first()}").uppercase(Locale.CANADA_FRENCH)
}
