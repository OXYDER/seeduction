package org.seeduction.player

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import androidx.core.content.ContextCompat
import java.io.IOException
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.concurrent.thread
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Assez de données reçues depuis le début pour que VLC commence sans accrocher. */
private const val START_BYTES = 768L * 1024
private const val NOBODY_AFTER = 90_000L
/** L'écoute a son propre « écran » aux yeux du moteur : elle n'arrête jamais une lecture vidéo arrivée après elle. */
private const val OWNER = 0x4D55

/**
 * Les pistes d'un album viennent du torrent, comme les vidéos : le site remet un jeton de lecture (téléchargement non compté), le moteur
 * télécharge le seul fichier demandé, et le lecteur audio le lit sur le serveur local de l'appareil. La piste suivante est préparée d'avance.
 */
class MusicSource(context: Context) {
    private val app = context.applicationContext
    @Volatile private var service: TorrentService? = null
    private var connection: ServiceConnection? = null
    private val lock = Mutex()
    /** Le .torrent de l'album en cours, gardé pour les pistes suivantes (un seul appel au site par album). */
    private var torrent: Pair<String, PlaySession>? = null
    private val opened = CopyOnWriteArraySet<String>() // relu depuis l'écran à la fermeture
    private var current: String? = null
    private var ahead: Pair<String, String>? = null // piste préparée d'avance : album et fichier → session
    private var unready: String? = null // la préparation de ce fichier a échoué : on n'insiste pas toutes les deux secondes
    @Volatile private var closed = false

    private suspend fun connect(): TorrentService {
        service?.let { return it }
        if (!TorrentService.engineAvailable) throw IllegalStateException("La musique par torrent n'est pas disponible sur cet appareil.")
        val intent = Intent(app, TorrentService::class.java)
        ContextCompat.startForegroundService(app, intent)
        return withContext(Dispatchers.Main) {
            suspendCancellableCoroutine { cont ->
                val link = object : ServiceConnection {
                    override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                        val found = (binder as TorrentService.LocalBinder).service
                        service = found
                        if (cont.isActive) cont.resume(found)
                    }
                    override fun onServiceDisconnected(name: ComponentName?) { service = null }
                }
                connection = link
                if (!app.bindService(intent, link, Context.BIND_AUTO_CREATE)) cont.resumeWithException(IllegalStateException("Impossible de démarrer le téléchargement."))
            }
        }
    }

    /**
     * L'adresse locale où lire la piste, dès que son début est là. `wanted` devient faux si le membre a choisi autre chose entre-temps
     * (on rend alors null sans rien toucher) ; `note` dit où on en est.
     */
    suspend fun open(page: MusicAlbumPage, track: MusicTrack, wanted: () -> Boolean, note: (String) -> Unit): String? = withContext(Dispatchers.IO) {
        val svc = connect()
        val id = lock.withLock {
            if (!wanted() || closed) return@withContext null
            session(svc, page, track).also { current = it }
        }
        var since = System.currentTimeMillis()
        var best = 0f
        while (wanted() && !closed) {
            val stats = svc.stats(id) ?: throw IllegalStateException("Cette piste n'est plus sur l'appareil.")
            if (stats.finished || svc.aheadBytes(id, 0) >= minOf(stats.fileSize, START_BYTES)) return@withContext svc.streamUrl(id)
            val now = System.currentTimeMillis()
            if (stats.progress > best) { best = stats.progress; since = now }
            else if (now - since > NOBODY_AFTER) throw IllegalStateException("Personne ne partage cette piste pour le moment. Réessaie plus tard.")
            note(if (stats.downRate > 0) "Téléchargement de la piste… " + (stats.progress * 100).toInt() + " %" else "Recherche des partageurs…")
            delay(400)
        }
        null
    }

    /** La session de cette piste : celle déjà sur l'appareil si le fichier est complet, sinon un nouveau téléchargement. */
    private suspend fun session(svc: TorrentService, page: MusicAlbumPage, track: MusicTrack): String {
        ahead?.takeIf { it.first == keyOf(page, track) }?.let { (_, id) -> if (svc.entry(id) != null) { ahead = null; return id } }
        ahead = null
        val kept = completeCopy(svc.all().map { it.first }, page.album.id, track.index)
        val info = (kept?.let { svc.open(it.id, OWNER) }) ?: run {
            val play = torrentOf(page, track)
            // Une vidéo ou une radio a pu prendre la place pendant qu'on attendait le site : on ne lui coupe rien.
            if (closed) throw CancellationException()
            try {
                svc.addSession(PlaySession(play.torrent, track.index, page.album.id, play.torrentName, play.coverImage), OWNER).also { svc.resume(it.id) }
            } catch (e: IOException) {
                throw IllegalStateException(e.message ?: "Impossible de démarrer le téléchargement.")
            }
        }
        svc.markMusic(info.id, page.label, track.title)
        opened.add(info.id)
        if (closed) release(svc, info.id) // fermé pendant l'ajout
        return info.id
    }

    private fun keyOf(page: MusicAlbumPage, track: MusicTrack) = page.album.id + "/" + track.index

    private suspend fun torrentOf(page: MusicAlbumPage, track: MusicTrack): PlaySession {
        torrent?.takeIf { it.first == page.album.id }?.let { return it.second }
        val token = Prefs(app).vodToken ?: throw IllegalStateException("Connecte l'application à Seeduction pour écouter.")
        val play = SiteApi.session(VodApi.play(token, page.album.id, track.index))
        torrent = page.album.id to play
        return play
    }

    /**
     * À appeler de temps en temps : quand la piste écoutée est entièrement reçue, la suivante est préparée ; quand il ne reste plus rien
     * à recevoir, les partages reprennent (ils se mettent en retrait pendant un téléchargement d'écoute).
     */
    suspend fun follow(page: MusicAlbumPage, next: MusicTrack?, wanted: () -> Boolean) = withContext(Dispatchers.IO) {
        lock.withLock {
            val svc = service ?: return@withLock
            val id = current ?: return@withLock
            if (closed || !wanted() || svc.stats(id)?.finished != true) return@withLock
            val waiting = ahead
            val key = next?.let { keyOf(page, it) }
            if (next != null && waiting?.first != key && unready != key && next.index != svc.entry(id)?.info?.fileIndex) {
                try { ahead = keyOf(page, next) to session(svc, page, next) }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { unready = key; Journal.log("piste suivante : " + e.message) }
                return@withLock
            }
            val last = ahead?.second ?: id
            if (svc.stats(last)?.finished == true) svc.playerClosed(last, OWNER)
        }
    }

    private fun release(svc: TorrentService, id: String) {
        svc.endPlayback(id, watchedToEnd = false, owner = OWNER)
        svc.playerClosed(id, OWNER)
    }

    /** L'écoute s'arrête : les pistes incomplètes cessent de se télécharger, ce qui est complet reste partagé. */
    fun close() {
        closed = true
        val svc = service
        val ids = opened.toList()
        val link = connection
        service = null; connection = null
        thread(name = "musique-fin") {
            try {
                if (svc != null) for (id in ids) release(svc, id)
            } catch (e: Exception) { Journal.log("écoute (fin) : " + e.message) }
            if (link != null) android.os.Handler(app.mainLooper).post { try { app.unbindService(link) } catch (_: Exception) { /* déjà détaché */ } }
        }
    }
}
