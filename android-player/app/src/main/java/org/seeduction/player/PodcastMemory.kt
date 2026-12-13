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
        return heard[key(token, episode.id)] ?: Heard(episode.position, episode.done)
    }

    fun save(c: Context, episode: PodcastEpisode, positionMs: Long, lengthMs: Long, done: Boolean) {
        val token = Prefs(c).vodToken ?: return
        val at = (positionMs / 1000).toInt()
        if (at < 5 && !done) return
        val total = (lengthMs / 1000).toInt()
        heard[key(token, episode.id)] = Heard(at, done)
        scope.launch {
            try {
                VodApi.podcastProgress(token, episode.id, at, total, done)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("balado (reprise) : " + e.message)
            }
        }
    }
}
