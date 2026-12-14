package org.seeduction.player

import java.util.Locale

/** Ce qui joue sur une station : la chanson, l'émission et les dernières chansons entendues. */
data class Song(val title: String, val artist: String, val at: Long = 0L)
data class OnAir(val song: Song? = null, val show: String? = null, val recent: List<Song> = emptyList())

private const val HEARD = 20

fun songLine(s: Song): String = if (s.artist.isEmpty()) s.title else "${s.artist} – ${s.title}"

/** La même chanson, qu'elle soit écrite en majuscules ou pas. */
fun songKey(s: Song): String = (s.artist + "|" + s.title).lowercase(Locale.CANADA_FRENCH)

/**
 * Le titre que certaines stations glissent dans leur diffusion (« Artiste - Titre »).
 * Un slogan, une adresse, le nom de la station ou un bout de page ne sont pas des chansons.
 */
fun icySong(raw: String?, station: String, now: Long): Song? {
    val text = raw?.trim() ?: return null
    if (text.length !in 3..200 || text.startsWith("<") || text.contains("://")) return null
    val cut = text.indexOf(" - ")
    if (cut < 0) return null
    val artist = text.substring(0, cut).trim()
    val title = text.substring(cut + 3).trim()
    if (artist.isEmpty() || title.isEmpty()) return null
    // « Énergie 94,3 Montréal » : le nom avant la fréquence, et la fréquence elle-même.
    val name = station.takeWhile { !it.isDigit() }.trim()
    if (name.length >= 4 && (artist.startsWith(name, true) || title.startsWith(name, true))) return null
    val frequency = Regex("\\d{2,3}[,.]\\d").find(station)?.value
    if (frequency != null && (text.contains(frequency.replace('.', ',')) || text.contains(frequency.replace(',', '.')))) return null
    return Song(title, artist, now)
}

/** Les chansons déjà entendues et les nouvelles, sans répétition (on garde l'heure à laquelle chacune a commencé), de la plus récente à la plus ancienne. */
fun mergeHeard(before: List<Song>, fresh: List<Song>): List<Song> {
    val all = LinkedHashMap<String, Song>()
    for (s in before + fresh) {
        val key = songKey(s)
        val kept = all[key]
        if (kept == null || (s.at in 1 until kept.at) || kept.at <= 0L) all[key] = s
    }
    return all.values.sortedByDescending { it.at }.take(HEARD)
}
