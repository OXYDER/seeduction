package org.seeduction.player

import kotlin.random.Random

/** La section Musique : les albums des torrents de musique du site, leurs pistes et l'ordre d'écoute (logique pure, testée). */
class MusicAlbum(
    val id: String, val title: String, val artist: String?, val year: Int?, val cover: String?,
    val tracks: Int, val format: String, val size: Long, val seeders: Int, val category: String,
)

/** `index` : le numéro du fichier dans le torrent. */
class MusicTrack(val index: Int, val title: String, val artist: String?, val number: Int?, val disc: Int?, val size: Long, val format: String)

class MusicAlbumPage(val album: MusicAlbum, val tracks: List<MusicTrack>) {
    fun artistOf(track: MusicTrack): String = track.artist ?: album.artist ?: ""
    /** « Artiste — Album », pour la liste des fichiers gardés sur l'appareil. */
    val label: String get() = listOfNotNull(album.artist, album.title).joinToString(" — ")
}

class MusicCategory(val id: String, val name: String, val count: Int)
class MusicFacets(val count: Int, val categories: List<MusicCategory>, val allCategories: Int, val genres: Map<String, Int>, val allGenres: Int)
class MusicList(val items: List<MusicAlbum>, val hasMore: Boolean, val facets: MusicFacets?)

val MUSIC_SORTS = listOf("recent" to "Ajouts récents", "popular" to "Populaires", "az" to "Artiste A–Z")

enum class Repeat { OFF, ALL, ONE }

/** L'ordre d'écoute des `size` pistes d'un album (des positions dans sa liste) : à la suite ou au hasard. */
class PlayQueue(private val size: Int, start: Int, shuffle: Boolean = false, private val random: Random = Random.Default) {
    private var order: List<Int> = (0 until size).toList()
    private var at = start.coerceIn(0, (size - 1).coerceAtLeast(0))
    var shuffled = false
        private set

    init { if (shuffle) shuffle(true) }

    val current: Int get() = order[at]

    /** La piste en cours ne change pas : seul ce qui suit est mélangé (ou remis dans l'ordre). */
    fun shuffle(on: Boolean) {
        val playing = current
        order = if (on) listOf(playing) + (0 until size).filter { it != playing }.shuffled(random) else (0 until size).toList()
        at = if (on) 0 else playing
        shuffled = on
    }

    /** Ce qui suivra à la fin de la piste, ou null si c'est la dernière. */
    fun peek(repeat: Repeat): Int? = when {
        repeat == Repeat.ONE -> current
        at + 1 < size -> order[at + 1]
        repeat == Repeat.ALL -> order[0]
        else -> null
    }

    /** La piste vient de finir. */
    fun advance(repeat: Repeat): Int? {
        if (repeat == Repeat.ONE) return current
        return next(repeat)
    }

    /** Le bouton « suivant » change de piste même quand on répète celle-ci. */
    fun next(repeat: Repeat): Int? {
        if (at + 1 < size) at++ else if (repeat != Repeat.OFF) at = 0 else return null
        return current
    }

    /** La piste d'avant ; à la première, on la recommence. */
    fun previous(): Int {
        if (at > 0) at--
        return current
    }

    /** Une piste choisie dans la liste. */
    fun jump(position: Int) {
        val found = order.indexOf(position)
        if (found >= 0) at = found
    }
}

/** « 1 piste », « 12 pistes · FLAC ». */
fun albumLine(album: MusicAlbum): String = listOfNotNull(countLine(album.tracks, "piste", "pistes"), album.format.ifEmpty { null }, album.year?.toString()).joinToString(" · ")

/** La piste est-elle vraiment finie, ou le flux s'est-il coupé en chemin ? */
fun trackEnded(positionMs: Long, lengthMs: Long): Boolean = lengthMs <= 0 || positionMs >= lengthMs - 10_000
