package org.seeduction.player

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Properties

/*
 * Les épisodes gardés sur l'appareil pour l'écoute hors ligne : le son ou la vidéo, et à côté un petit fichier « <id>.properties » qui dit ce que
 * c'est et où on est rendu. Rien d'Android ici : tout s'essaie sur l'ordinateur.
 */

/** Un épisode sur l'appareil. `pending` : sa position n'a pas encore pu être envoyée au site. */
class Kept(val episode: PodcastEpisode, val file: File, val bytes: Long, val pending: Boolean, val keptAt: Long)

class DownloadShelf(private val dir: File) {
    private fun safe(id: String) = id.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(64)
    private fun sheet(id: String) = File(dir, safe(id) + ".properties")

    /** Où va le fichier d'un épisode : l'extension de son adresse si elle est connue. */
    fun target(e: PodcastEpisode): File {
        dir.mkdirs()
        val path = e.url.substringBefore('?').substringBefore('#')
        val ext = path.substringAfterLast('.', "").lowercase().takeIf { it in MEDIA } ?: if (e.video) "mp4" else "mp3"
        return File(dir, safe(e.id) + "." + ext)
    }

    private fun read(sheet: File): Kept? {
        val p = Properties()
        try { sheet.reader(Charsets.UTF_8).use { p.load(it) } } catch (_: IOException) { return null }
        val id = p.getProperty("id") ?: return null
        val file = File(dir, p.getProperty("file") ?: return null)
        if (!file.isFile) return null
        val e = PodcastEpisode(
            id, p.getProperty("showId", ""), p.getProperty("showTitle", ""), p.getProperty("image"), p.getProperty("title", ""), p.getProperty("description"),
            p.getProperty("url", ""), p.getProperty("video") == "true", p.getProperty("duration")?.toIntOrNull(), p.getProperty("date", ""),
            p.getProperty("position")?.toIntOrNull() ?: 0, p.getProperty("done") == "true",
        )
        return Kept(e, file, file.length(), p.getProperty("pending") == "true", p.getProperty("keptAt")?.toLongOrNull() ?: 0L)
    }

    private fun write(e: PodcastEpisode, fileName: String, position: Int, done: Boolean, pending: Boolean, keptAt: Long) {
        val p = Properties()
        val values = mapOf(
            "id" to e.id, "showId" to e.showId, "showTitle" to e.showTitle, "image" to e.image, "title" to e.title, "description" to e.description, "url" to e.url,
            "video" to e.video.toString(), "duration" to e.duration?.toString(), "date" to e.date, "position" to position.toString(), "done" to done.toString(),
            "pending" to pending.toString(), "file" to fileName, "keptAt" to keptAt.toString(),
        )
        values.forEach { (k, v) -> if (v != null) p.setProperty(k, v) }
        dir.mkdirs()
        sheet(e.id).writer(Charsets.UTF_8).use { p.store(it, null) }
    }

    @Synchronized fun add(e: PodcastEpisode, file: File, now: Long = System.currentTimeMillis()) = write(e, file.name, e.position, e.done, false, now)

    @Synchronized fun get(id: String): Kept? = sheet(id).takeIf { it.isFile }?.let { read(it) }

    /** Les épisodes complets, le dernier téléchargé en premier. */
    @Synchronized fun list(): List<Kept> = (dir.listFiles { f -> f.name.endsWith(".properties") } ?: emptyArray()).mapNotNull { read(it) }.sortedByDescending { it.keptAt }

    @Synchronized fun remember(id: String, position: Int, done: Boolean, pending: Boolean) {
        val kept = get(id) ?: return
        write(kept.episode, kept.file.name, position, done, pending, kept.keptAt)
    }

    /** La position est arrivée au site (et n'a pas bougé depuis). */
    @Synchronized fun sent(id: String, position: Int, done: Boolean) {
        val kept = get(id) ?: return
        if (kept.episode.position == position && kept.episode.done == done) write(kept.episode, kept.file.name, position, done, false, kept.keptAt)
    }

    /** Efface l'épisode, y compris un téléchargement commencé. */
    @Synchronized fun remove(id: String) {
        val name = safe(id)
        if (name.isEmpty()) return
        dir.listFiles { f -> f.name.startsWith("$name.") }?.forEach { it.delete() }
    }

    private companion object {
        val MEDIA = setOf("mp3", "m4a", "aac", "ogg", "opus", "flac", "wav", "mp4", "m4v", "mov", "webm")
    }
}

/** Le téléchargement a été arrêté par le membre. */
class DownloadCancelled : IOException("annulé")

private const val MARGIN = 200L * 1024 * 1024

/**
 * Télécharge un épisode chez son éditeur vers `target` (en passant par « target.part », repris là où il s'était arrêté). Les balados passent souvent par
 * plusieurs redirections : chacune est vérifiée par `allowed`. Lève une IOException au message lisible si ça ne marche pas.
 */
fun fetchEpisode(url: String, target: File, allowed: (String) -> Boolean = ::playableStream, cancelled: () -> Boolean = { false }, progress: (Long, Long) -> Unit = { _, _ -> }) {
    val part = File(target.path + ".part")
    var address = url
    var hops = 0
    while (true) {
        if (!allowed(address)) throw IOException("Adresse refusée.")
        val have = if (part.isFile) part.length() else 0L
        val c = URL(address).openConnection() as HttpURLConnection
        try {
            c.instanceFollowRedirects = false
            c.connectTimeout = 20_000; c.readTimeout = 30_000
            c.setRequestProperty("User-Agent", "SeeductionTV")
            c.setRequestProperty("Accept-Encoding", "identity")
            if (have > 0) c.setRequestProperty("Range", "bytes=$have-")
            val code = c.responseCode
            if (code in 300..399) {
                val next = c.getHeaderField("Location") ?: throw IOException("Redirection sans adresse.")
                if (++hops > 12) throw IOException("Trop de redirections.")
                address = URL(URL(address), next).toString()
                continue
            }
            if (code == 416 && have > 0) { part.delete(); continue } // le morceau gardé ne correspond plus
            if (code != 200 && code != 206) throw IOException("L'éditeur répond $code.")
            if (c.contentType?.startsWith("text/") == true) throw IOException("L'adresse ne donne pas un épisode.")
            val append = code == 206
            val length = c.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
            val total = if (length < 0) -1L else if (append) have + length else length
            val folder = part.parentFile
            if (folder != null && length > 0 && folder.usableSpace in 1 until length + MARGIN) throw IOException("Pas assez d'espace sur l'appareil.")
            var done = if (append) have else 0L
            c.inputStream.use { input ->
                FileOutputStream(part, append).use { out ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelled()) throw DownloadCancelled()
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        done += n
                        progress(done, total)
                    }
                }
            }
            if (done == 0L || (total >= 0 && done < total)) throw IOException("Le téléchargement s'est coupé.")
            target.delete()
            if (!part.renameTo(target)) throw IOException("Impossible d'enregistrer le fichier.")
            return
        } finally {
            c.disconnect()
        }
    }
}

/** « 54 Mo », « 1,2 Go ». */
fun sizeText(bytes: Long): String = when {
    bytes < 1_000_000 -> "1 Mo"
    bytes < 1_000_000_000 -> "${(bytes + 500_000) / 1_000_000} Mo"
    else -> "%.1f Go".format(java.util.Locale.CANADA_FRENCH, bytes / 1e9)
}
