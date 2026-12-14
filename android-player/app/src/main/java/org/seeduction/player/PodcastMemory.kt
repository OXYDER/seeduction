package org.seeduction.player

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap

/** Où le profil est rendu dans les épisodes : envoyé au site, et gardé sous la main pour que l'écran suive sans attendre. */
object PodcastMemory {
    class Heard(val position: Int, val done: Boolean)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val heard = ConcurrentHashMap<String, Heard>()

    // La clé tient compte du profil : chacun a sa propre reprise.
    private fun key(token: String, episode: String) = "${token.hashCode()}/$episode"

    fun of(c: Context, episode: PodcastEpisode): Heard {
        val token = Prefs(c).vodToken ?: return Heard(episode.position, episode.done)
        heard[key(token, episode.id)]?.let { return it }
        // Une position prise hors ligne, pas encore arrivée au site, passe avant celle du site.
        val kept = PodcastDownloads.shelf(c).get(episode.id)
        if (kept != null && kept.pending) return Heard(kept.episode.position, kept.episode.done)
        return Heard(episode.position, episode.done)
    }

    fun save(c: Context, episode: PodcastEpisode, positionMs: Long, lengthMs: Long, done: Boolean) {
        val token = Prefs(c).vodToken ?: return
        val at = (positionMs / 1000).toInt()
        if (at < 5 && !done) return
        val total = (lengthMs / 1000).toInt()
        heard[key(token, episode.id)] = Heard(at, done)
        val shelf = PodcastDownloads.shelf(c)
        scope.launch {
            try {
                shelf.remember(episode.id, at, done, true)
                VodApi.podcastProgress(token, episode.id, at, total, done)
                shelf.sent(episode.id, at, done)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("balado (reprise) : " + e.message)
            }
        }
    }

    /** De retour en ligne : les positions prises sans réseau partent au site. */
    fun sync(c: Context) {
        val token = Prefs(c).vodToken ?: return
        val shelf = PodcastDownloads.shelf(c)
        scope.launch {
            for (kept in shelf.list().filter { it.pending }) {
                val e = kept.episode
                try {
                    VodApi.podcastProgress(token, e.id, e.position, e.duration ?: 0, e.done)
                    shelf.sent(e.id, e.position, e.done)
                } catch (x: CancellationException) {
                    throw x
                } catch (x: Exception) {
                    Journal.log("balado (reprise) : " + x.message)
                }
            }
        }
    }
}
