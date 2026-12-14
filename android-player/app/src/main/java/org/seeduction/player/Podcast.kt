package org.seeduction.player

import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Les balados de Seeduction TV : ce qu'est un balado et un épisode, et comment on les écrit à l'écran. L'audio ou la vidéo vient directement de l'éditeur,
 * sans passer par le site ; le site ne retient que les favoris et où chaque profil est rendu.
 */

data class PodcastShow(
    val id: String,
    val title: String,
    val author: String?,
    val image: String?,
    val categories: List<String>,
    val video: Boolean,
    val episodeCount: Int,
    val lastEpisodeAt: String?,
)

data class PodcastEpisode(
    val id: String,
    val showId: String,
    val showTitle: String,
    val image: String?,
    val title: String,
    val description: String?,
    val url: String,
    val video: Boolean,
    val duration: Int?,
    val date: String,
    val position: Int,
    val done: Boolean,
)

/** Un pays ou un genre des palmarès. */
class ChartChoice(val id: String, val name: String)

class PodcastHome(val total: Int, val quebec: Int, val favorites: List<String>, val categories: List<String>, val search: Boolean, val chartCountries: List<ChartChoice> = emptyList(), val chartGenres: List<ChartChoice> = emptyList(), val favoriteEpisodes: List<String> = emptyList(), val resume: Int? = null)

data class PodcastList(val items: List<PodcastShow>, val hasMore: Boolean, val facets: PodcastFacets?)

/** Un résultat de la recherche dans tous les balados du monde : pas encore au répertoire. */
class PodcastFound(val piId: Int, val title: String, val author: String?, val image: String?, val episodeCount: Int)

class PodcastPage(val show: PodcastShow, val description: String?, val favorite: Boolean, val episodes: List<PodcastEpisode>, val hasMore: Boolean)

/** « 45 min », « 1 h 05 » ; rien si la durée est inconnue. */
fun durationLabel(seconds: Int?): String {
    if (seconds == null || seconds <= 0) return ""
    val minutes = ((seconds + 30) / 60).coerceAtLeast(1)
    return if (minutes < 60) "$minutes min" else "${minutes / 60} h " + (minutes % 60).toString().padStart(2, '0')
}

/** « 4:09 » ou « 1:02:05 ». */
fun clockLabel(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    val tail = (s % 60).toString().padStart(2, '0')
    return if (s < 3600) "${s / 60}:$tail" else "${s / 3600}:" + ((s / 60) % 60).toString().padStart(2, '0') + ":$tail"
}

/** La date d'un épisode (le site l'envoie en heure universelle), écrite dans le fuseau de l'appareil. */
fun dateLabel(iso: String?, zone: TimeZone = TimeZone.getDefault()): String {
    if (iso == null || iso.length < 19) return ""
    val date = try {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(iso.substring(0, 19))
    } catch (_: java.text.ParseException) { null } ?: return ""
    return SimpleDateFormat("d MMM yyyy", Locale.CANADA_FRENCH).apply { timeZone = zone }.format(date)
}

/** D'où reprendre (en secondes) : du début si l'épisode est fini ou à peine commencé. */
fun resumeAt(position: Int, duration: Int?, done: Boolean): Int =
    if (done || position < 10 || (duration != null && duration > 0 && position > duration - 30)) 0 else position

/** La fin du fichier est-elle la vraie fin de l'épisode (et non une coupure du réseau) ? */
fun reachedEnd(positionMs: Long, lengthMs: Long): Boolean = lengthMs <= 0 || positionMs >= lengthMs - 60_000

/**
 * Hors ligne : l'épisode à enchaîner parmi ceux de l'appareil, même balado et même sorte. Le suivant plus récent non écouté, puis on
 * redescend vers les plus vieux ; `older` inverse.
 */
fun nextKept(current: PodcastEpisode, kept: List<PodcastEpisode>, older: Boolean): PodcastEpisode? {
    val others = kept.filter { it.showId == current.showId && it.video == current.video && it.id != current.id && !it.done }.sortedBy { it.date }
    val newer = others.filter { it.date >= current.date }
    val past = others.filter { it.date < current.date }.reversed()
    return (if (older) past + newer else newer + past).firstOrNull()
}

/** La ligne sous le titre d'un épisode. */
fun episodeLine(date: String, duration: Int?, position: Int, done: Boolean, video: Boolean): String {
    val state = when {
        done -> "✓ écouté"
        position >= 10 && duration != null && duration > position -> "reste " + durationLabel(duration - position)
        position >= 10 -> "commencé"
        else -> durationLabel(duration)
    }
    return listOf(date, state, if (video) "vidéo" else "").filter { it.isNotEmpty() }.joinToString(" · ")
}
