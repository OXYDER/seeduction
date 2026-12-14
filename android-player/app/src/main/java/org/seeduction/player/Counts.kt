package org.seeduction.player

import java.text.NumberFormat
import java.util.Locale

/** Les compteurs des onglets Radios et Balados : « Rock (312) », « 4 210 stations ». */
class RadioFacets(val count: Int, val bands: Map<String, Int>, val allBands: Int, val genres: Map<String, Int>, val allGenres: Int)
class PodcastFacets(val count: Int, val categories: Map<String, Int>, val allCategories: Int, val audio: Int, val video: Int)

fun frenchNumber(n: Int): String = NumberFormat.getIntegerInstance(Locale.CANADA_FRENCH).format(n)

/** Le nom seul tant qu'on ne connaît pas le nombre. */
fun withCount(name: String, n: Int?): String = if (n == null) name else "$name (${frenchNumber(n)})"

/** « 1 station », « 4 210 stations ». */
fun countLine(n: Int, one: String, many: String): String = frenchNumber(n) + " " + if (n > 1) many else one

/** Pour les favoris, déjà sur l'appareil : mêmes règles que le site (chaque compteur ignore son propre filtre). */
fun radioFacets(stations: Collection<RadioStation>, band: String?, genre: String?): RadioFacets {
    val forBands = stations.filter { genre == null || genre in it.genres }
    val forGenres = stations.filter { band == null || it.band == band }
    return RadioFacets(
        forBands.count { band == null || it.band == band },
        forBands.groupingBy { it.band }.eachCount(), forBands.size,
        forGenres.flatMap { it.genres }.groupingBy { it }.eachCount(), forGenres.size,
    )
}
