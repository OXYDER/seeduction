package org.seeduction.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Binder
import android.os.Build
import android.os.Environment
import android.os.IBinder
import android.os.PowerManager
import android.system.Os
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.libtorrent4j.TorrentHandle
import org.libtorrent4j.TorrentInfo
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Un torrent actif dans le service : sa fiche enregistrée, son handle libtorrent et la carte du fichier lu. */
class Entry(val info: SessionInfo, handle: TorrentHandle, val map: FileMap) {
    /** Remplacé quand le torrent est remis à neuf (voir TorrentService.rebuild). */
    @Volatile var handle: TorrentHandle = handle
    @Volatile var paused = false
    @Volatile var closed = false
    /** En pause seulement parce qu'on regarde autre chose. */
    @Volatile var held = false
}

/**
 * Le moteur qui vit tant qu'il y a des torrents à lire ou à partager : service au premier plan (une notification discrète indique le partage en cours), pour que le téléchargement
 * et le seed continuent écran éteint. Comme le lecteur Windows, c'est un vrai client BitTorrent : le fichier reste sur le téléphone et continue d'être partagé après la lecture.
 *
 * `known` retient tout ce qui est enregistré (même arrêté) ; `entries` seulement ce qui est chargé dans le moteur.
 */
class TorrentService : Service(), StreamSource {
    inner class LocalBinder : Binder() { val service: TorrentService get() = this@TorrentService }

    private val binder = LocalBinder()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val known = ConcurrentHashMap<String, SessionInfo>()
    private val entries = ConcurrentHashMap<String, Entry>()
    /** Tout ajout, retrait ou réactivation passe un à la fois. */
    private val lock = Any()
    private lateinit var prefs: Prefs
    lateinit var engine: TorrentEngine
    private lateinit var saveDir: File
    private lateinit var server: StreamServer
    private var wake: PowerManager.WakeLock? = null
    /** La notification est-elle à l'écran (service au premier plan) ? Et depuis quand plus rien ne circule. */
    @Volatile private var shown = false
    @Volatile private var lastTraffic = 0L

    /** La lecture en cours : l'écran du lecteur est visible, ou un lecteur lit encore le flux (application externe). */
    @Volatile private var playingId: String? = null
    @Volatile private var playerVisible = false
    @Volatile private var lastRead = 0L
    @Volatile private var restoring = true

    val port: Int get() = server.listeningPort

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onCreate() {
        super.onCreate()
        Journal.init(this)
        prefs = Prefs(this)
        createChannel()
        showForeground("Préparation du partage…")
        saveDir = getExternalFilesDir("Seeduction") ?: File(filesDir, "Seeduction")
        engine = TorrentEngine(saveDir, File(filesDir, "resume"))
        engine.start()
        server = StreamServer(this)
        server.start(60_000, false)
        Journal.log("serveur local sur le port " + server.listeningPort)
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "seeduction:partage").apply { setReferenceCounted(false); acquire() }
        for (s in prefs.sessions()) known[s.id] = s
        scope.launch(Dispatchers.IO) { housekeeping() }
        scope.launch { loop() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android exige la notification après chaque démarrage « au premier plan » : posée, puis retirée aussitôt s'il n'y a rien à montrer.
        if (!shown) showForeground("Préparation du partage…")
        if (!ShareNotice.wanted(playbackActive(), false, System.currentTimeMillis(), lastTraffic)) hideNotice()
        if (intent?.action == ACTION_PREWARM) {
            val tid = intent.getStringExtra("torrentId"); val fi = intent.getIntExtra("fileIndex", 0); val fraction = intent.getDoubleExtra("fraction", 0.0)
            if (tid != null) scope.launch(Dispatchers.IO) { try { prewarm(tid, fi, fraction) } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("préchargement : " + e.message) } }
            return START_STICKY
        }
        if (intent?.action == ACTION_STOP_ALL) {
            known.keys.toList().forEach { pause(it, true) }
            stopSelfIfIdle(force = true)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        entries.values.forEach { engine.saveResume(it.handle) }
        scope.cancel()
        try { server.stop() } catch (_: Exception) { /* déjà arrêté */ }
        engine.stop()
        try { wake?.release() } catch (_: Exception) { /* déjà relâché */ }
        super.onDestroy()
    }

    // ------------------------------------------------------------------ réouverture : ce qui était partagé

    private fun saveAll() = prefs.saveSessions(known.values.sortedBy { it.addedAt })

    private fun torrentCopy(id: String) = File(File(filesDir, "torrents").apply { mkdirs() }, "$id.torrent")

    /** Où est le fichier d'une session, d'après la copie de son .torrent (null : copie perdue ou illisible). */
    private fun mapOf(s: SessionInfo): FileMap? = try {
        torrentCopy(s.id).takeIf { it.exists() }?.let { FileMap(TorrentInfo(it.readBytes()), s.fileIndex) }
    } catch (_: Throwable) { null }

    /** Au démarrage : oublie ce qui n'est plus disponible, puis reprend les partages un à la fois (jamais pendant une lecture). */
    private suspend fun housekeeping() {
        try {
            dropMissingFiles()
            dropGoneFromSite()
            // Une lecture interrompue (appareil redémarré avant la fin du fichier) ne reprend pas toute seule : elle reste dans la liste, arrêtée.
            synchronized(lock) { known.values.filter { it.completedAt == 0L && !entries.containsKey(it.id) }.forEach { it.stopped = true }; saveAll() }
            for (s in known.values.filter { !it.stopped && it.completedAt > 0 }.sortedByDescending { it.usedAt }) {
                while (playbackActive()) delay(3000)
                if (entries.containsKey(s.id) || !known.containsKey(s.id)) continue
                try { activate(s); Journal.log("partage repris : " + shown(s)) } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("reprise impossible : " + e.message) }
                applyPolicy()
                // Une vérification du disque à la fois, pour ne pas écraser l'appareil.
                while (entries[s.id]?.let { engine.isChecking(it.handle) } == true && !playbackActive()) delay(1000)
                // Le résultat de la vérification est gardé tout de suite : la prochaine réouverture sera immédiate.
                entries[s.id]?.let { delay(1000); engine.saveResume(it.handle) }
            }
        } finally {
            restoring = false
            delay(2000)
            stopSelfIfIdle()
        }
    }

    /** Le fichier n'est plus sur l'appareil (supprimé ailleurs, mémoire retirée de l'application) : la ligne disparaît toute seule. */
    private fun dropMissingFiles() {
        // Mémoire partagée momentanément indisponible : on ne conclut rien.
        if (getExternalFilesDir("Seeduction") == null || Environment.getExternalStorageState(saveDir) != Environment.MEDIA_MOUNTED) return
        for (s in known.values.toList()) {
            if (entries.containsKey(s.id)) continue
            val map = mapOf(s)
            if (map == null || !engine.fileOf(map).exists()) { Journal.log("fichier disparu, retiré de la liste : " + shown(s)); remove(s.id, true) }
        }
    }

    /** Le torrent a été retiré du site : le fichier et le partage sont supprimés (au besoin on réessaie à la prochaine ouverture). */
    private fun dropGoneFromSite() {
        val token = prefs.vodToken ?: return
        val ids = known.values.mapNotNull { it.torrentId }.distinct()
        if (ids.isEmpty()) return
        val gone = try { VodApi.gone(token, ids) } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("vérification des partages impossible : " + e.message); return }
        var removed = 0
        for (s in known.values.toList()) if (s.torrentId in gone && s.id != playingId) { Journal.log("plus offert sur le site, supprimé : " + shown(s)); remove(s.id, true); removed++ }
        // Dit clairement ce qui s'est passé, sans nom (certains titres peuvent être privés).
        if (removed > 0) android.os.Handler(mainLooper).post { Toast.makeText(applicationContext, if (removed == 1) "Une version retirée du site a été supprimée de cet appareil." else "$removed versions retirées du site ont été supprimées de cet appareil.", Toast.LENGTH_LONG).show() }
    }

    private fun shown(s: SessionInfo) = if (s.adult) "vidéo privée" else s.name

    /** Charge dans le moteur une session enregistrée. */
    private fun activate(s: SessionInfo): Entry = synchronized(lock) {
        entries[s.id]?.let { return@synchronized it }
        val bytes = torrentCopy(s.id).takeIf { it.exists() }?.readBytes() ?: throw IOException("Cette lecture n'existe plus : relance-la depuis Seeduction.")
        val h = engine.add(bytes, s.fileIndex)
        engine.ensureTracker(h, announceOf(bytes))
        val e = Entry(s, h, FileMap(h.torrentFile(), s.fileIndex))
        entries[s.id] = e
        e
    }

    // ------------------------------------------------------------------ lecture

    /** Quel écran de lecture tient quel fichier : un ancien écran qui se ferme en retard ne doit pas arrêter la lecture qu'un nouveau vient de reprendre. */
    private val owners = java.util.concurrent.ConcurrentHashMap<String, Int>()
    /** Torrents qu'on laisse connectés après l'arrêt d'une lecture : hash → heure de fin. */
    private val linger = java.util.concurrent.ConcurrentHashMap<String, Long>()

    private fun heldByAnother(id: String, owner: Int?): Boolean = owner != null && owners[id]?.let { it != owner } == true

    /** Ajoute (ou retrouve) le torrent d'une lecture et commence à télécharger le fichier choisi. À appeler hors du fil principal. */
    fun addSession(play: PlaySession, owner: Int = 0): SessionInfo = synchronized(lock) {
        keepAlive()
        val ti = TorrentInfo(play.torrent)
        val newHash = ti.infoHash().toHex()
        val existing = known.values.firstOrNull { it.infoHash == newHash && it.fileIndex == play.fileIndex }
        val id = existing?.id ?: UUID.randomUUID().toString()
        playingId = id; playerVisible = true; owners[id] = owner
        // Un seul film ou épisode se télécharge à la fois : ce qui n'est pas fini et qu'on ne lit plus s'arrête (sauf ce qui est regardé en entier, qui reste partagé).
        // Même torrent (épisode suivant d'un pack) : on ne le met surtout pas en pause entre les deux, ce qui couperait la connexion à l'unique partageur.
        val sameTorrent = entries.values.any { it.info.infoHash == newHash && it.info.id != id }
        for (o in entries.values.toList()) if (o.info.id != id && !o.info.stopped) endPlayback(o.info.id, watchedToEnd = false, keepRunning = o.info.infoHash == newHash)
        if (!sameTorrent) applyPolicy()
        makeRoom(FileMap(ti, play.fileIndex), id)
        val handle = engine.add(play.torrent, play.fileIndex)
        if (sameTorrent) engine.wake(handle) // se reconnecte tout de suite aux partageurs connus, au cas où la connexion serait tombée
        val hash = handle.infoHash().toHex()
        val announce = announceOf(play.torrent)
        val passkey = extractPasskey(announce) ?: try { handle.trackers().firstNotNullOfOrNull { extractPasskey(it.url()) } } catch (_: Throwable) { null }
        engine.ensureTracker(handle, announce)
        Journal.log("annonce du torrent : " + (announce?.replace(Regex("/[^/?]+/announce"), "/…/announce") ?: "introuvable"))
        val map = FileMap(handle.torrentFile(), play.fileIndex)
        val now = System.currentTimeMillis()
        val info = SessionInfo(
            id = id, infoHash = hash, name = play.torrentName ?: map.ti.name(), torrentId = play.torrentId ?: existing?.torrentId, fileIndex = play.fileIndex,
            coverImage = play.coverImage ?: existing?.coverImage, passkey = passkey ?: existing?.passkey, addedAt = existing?.addedAt ?: now,
            completedAt = existing?.completedAt ?: 0, adult = play.adult || existing?.adult == true,
            vod = announce?.contains("vod=1") == true, usedAt = now, progress = existing?.progress ?: 0f, size = map.size,
            uploaded = existing?.uploaded ?: 0, seededSeconds = existing?.seededSeconds ?: 0, torrentSize = existing?.torrentSize ?: 0, label = existing?.label, album = existing?.album,
        )
        val entry = Entry(info, handle, map)
        known[id] = info
        entries[id] = entry
        torrentCopy(id).writeBytes(play.torrent)
        engine.primePrebuffer(handle, entry.map)
        saveAll()
        applyPolicy()
        Journal.log("lecture ajoutée : " + shown(info) + " (fichier " + play.fileIndex + ")")
        info
    }

    /** Relit un élément de « Mes téléchargements » (chargé au besoin). À appeler hors du fil principal. */
    fun open(id: String, owner: Int = 0): SessionInfo? {
        val s = known[id] ?: return null
        keepAlive()
        playingId = id; playerVisible = true; owners[id] = owner
        val sameTorrent = entries.values.any { it.info.infoHash == s.infoHash && it.info.id != id }
        for (o in entries.values.toList()) if (o.info.id != id && !o.info.stopped) endPlayback(o.info.id, watchedToEnd = false, keepRunning = o.info.infoHash == s.infoHash)
        if (!sameTorrent) applyPolicy()
        if (!entries.containsKey(id)) {
            val map = mapOf(s) ?: return null
            if (s.completedAt == 0L || !engine.fileOf(map).exists()) makeRoom(map, id)
        }
        activate(s)
        s.usedAt = System.currentTimeMillis()
        resume(id)
        return s
    }

    /** Le lecteur est à l'écran (ou le quitte) : le partage se met en retrait tant qu'on regarde. */
    fun setPlayback(id: String, visible: Boolean) {
        if (playingId != null && playingId != id && !visible) return
        playingId = id; playerVisible = visible
        scope.launch { applyPolicy() }
    }

    /** Le lecteur est fermé : les partages reprennent. */
    fun playerClosed(id: String, owner: Int? = null) {
        if (playingId != id || heldByAnother(id, owner)) return
        playingId = null; playerVisible = false
        scope.launch { applyPolicy() }
    }

    private fun playbackActive(): Boolean = playingId != null && (playerVisible || System.currentTimeMillis() - lastRead < 60_000)

    /** Applique la règle : qui tourne, à quelle vitesse d'envoi. */
    private fun applyPolicy() = synchronized(lock) {
        val playing = if (playbackActive()) playingId else null
        val playedHash = playing?.let { known[it]?.infoHash }
        val seeding = isUnmetered(this) || !prefs.wifiOnlySeed
        for ((hash, group) in entries.values.groupBy { it.info.infoHash }) {
            val isPlayed = hash == playedHash
            // Juste après une lecture arrêtée, le torrent reste connecté un moment : « Continuer » ou l'épisode suivant retrouvent tout de suite le partageur (le couper et le rouvrir faisait attendre, voire échouer).
            val lingering = (linger[hash] ?: 0L) > System.currentTimeMillis()
            val run = shouldRun(group.map { ShareItem(it.info.stopped, it.info.completedAt > 0) }, isPlayed, playing != null, seeding) || lingering
            for (e in group) {
                e.paused = !run || e.info.stopped
                e.held = !run && !e.info.stopped && playing != null
            }
            engine.setRunning(group.first().handle, run, if (isPlayed) Config.PLAY_UPLOAD_LIMIT else 0)
        }
    }

    /**
     * La lecture s'arrête : si le fichier n'est pas fini et n'a pas été regardé jusqu'au bout, on arrête de le télécharger (le prochain film ou épisode a toute la bande passante).
     * Ce qui est arrivé reste sur l'appareil. Un fichier terminé, ou regardé en entier, continue d'être partagé comme avant.
     */
    fun endPlayback(id: String, watchedToEnd: Boolean, owner: Int? = null, keepRunning: Boolean = false) {
        if (heldByAnother(id, owner)) return
        val e = entries[id] ?: return
        if (e.closed || e.info.stopped) return
        val st = engine.stats(e.handle, e.map, e.paused)
        remember(e.info, st)
        if (st.finished || e.info.completedAt > 0 || watchedToEnd) { saveAll(); engine.saveResume(e.handle); return }
        engine.stopFile(e.handle, e.map, keepConnected = keepRunning)
        linger[e.info.infoHash] = System.currentTimeMillis() + LINGER_MS
        e.paused = true
        e.info.stopped = true
        saveAll()
        if (!keepRunning) applyPolicy() // keepRunning : l'épisode suivant est du même torrent, qui doit continuer de tourner
        engine.saveResume(e.handle)
        Journal.log("lecture arrêtée avant la fin : téléchargement arrêté pour " + shown(e.info) + " (" + (st.progress * 100).toInt() + " % reçu)")
    }

    /** Cette session est une piste de la section Musique. */
    fun markMusic(id: String, album: String, title: String) {
        val s = known[id] ?: return
        s.album = album; s.label = title
        saveAll()
    }

    fun entry(id: String): Entry? = entries[id]
    fun streamUrl(id: String) = "http://127.0.0.1:$port/stream/$id"
    override fun streamEntry(id: String): Entry? = entries[id]?.takeIf { !it.closed }

    override fun openStream(entry: Entry, start: Long, end: Long): InputStream {
        lastRead = System.currentTimeMillis()
        engine.prioritize(entry.handle, entry.map, start)
        return PieceInputStream(engine, { entry.handle }, entry.map, engine.fileOf(entry.map), start, end, { lastRead = System.currentTimeMillis() }) { entry.closed }
    }

    /** Reprise en cours de film : vise l'endroit où l'on en est plutôt que le début du fichier (0 pour effacer). */
    fun aimAt(id: String, fraction: Double) { entries[id]?.let { engine.aimAt(it.handle, it.map, fraction) } }

    fun prebuffer(id: String): Float = entries[id]?.let { engine.prebuffer(it.handle, it.map) } ?: 0f

    /** Remet en tête de file les morceaux juste devant la position de lecture (octets du fichier) : sert quand la lecture est en pause faute de réserve. */
    fun prioritizeAt(id: String, pos: Long) { entries[id]?.let { try { engine.prioritize(it.handle, it.map, pos) } catch (_: Throwable) { /* torrent en cours de remplacement : au prochain tour */ } } }

    /** Premier morceau manquant devant la position (voir TorrentEngine.holeAhead). */
    fun holeAhead(id: String, pos: Long): TorrentEngine.Hole? = entries[id]?.let { try { engine.holeAhead(it.handle, it.map, pos) } catch (_: Throwable) { null } }

    /** Relance pour un morceau qu'aucun partageur connecté n'a : reconnexion et nouvelle demande de partageurs au tracker. */
    fun searchSeeders(id: String) { entries[id]?.let { engine.rescue(it.handle, it.map, Rescue.ANNOUNCE) } }

    /** Octets reçus d'affilée à partir de la position (voir TorrentEngine.aheadBytes). */
    fun aheadBytes(id: String, pos: Long): Long = entries[id]?.let { engine.aheadBytes(it.handle, it.map, pos) } ?: 0L

    fun stats(id: String): SessionStats? = entries[id]?.let { engine.stats(it.handle, it.map, it.paused) }

    // ------------------------------------------------------------------ « Mes téléchargements »

    private fun remember(s: SessionInfo, st: SessionStats) {
        // Pendant la vérification du disque les compteurs sont faux : on garde ceux d'avant.
        if (st.state.startsWith("CHECKING")) return
        s.progress = st.progress; s.size = st.fileSize; s.uploaded = st.uploaded; s.seededSeconds = st.seedingSeconds; s.torrentSize = st.torrentSize
    }

    fun all(): List<Pair<SessionInfo, SessionStats>> = known.values.sortedByDescending { it.addedAt }.map { s ->
        val e = entries[s.id]
        s to (if (e != null) engine.stats(e.handle, e.map, e.paused) else SessionStats(
            progress = if (s.completedAt > 0) 1f else s.progress, fileSize = s.size, downRate = 0, upRate = 0, peers = 0, seeds = 0, state = "STOPPED",
            uploaded = s.uploaded, torrentSize = s.torrentSize, seedingSeconds = s.seededSeconds, finished = s.completedAt > 0, paused = true,
        ))
    }

    fun held(id: String): Boolean = entries[id]?.held == true

    fun pause(id: String, stopped: Boolean) {
        val s = known[id] ?: return
        s.stopped = stopped
        entries[id]?.let { e ->
            remember(s, engine.stats(e.handle, e.map, e.paused))
            e.paused = true
            if (s.completedAt == 0L) engine.stopFile(e.handle, e.map)
        }
        saveAll()
        applyPolicy()
        entries[id]?.let { engine.saveResume(it.handle) }
    }

    /** Reprend un téléchargement ou un partage (chargé au besoin). À appeler hors du fil principal. */
    fun resume(id: String) {
        val s = known[id] ?: return
        keepAlive()
        s.stopped = false
        val e = try { activate(s) } catch (ex: Exception) { Journal.log("reprise impossible : " + ex.message); return }
        engine.startFile(e.handle, e.map)
        // Comme au premier lancement : le début et la fin du fichier d'abord (l'arrêt a effacé cette priorité), pour que la lecture reparte vite.
        if (s.completedAt == 0L) engine.primePrebuffer(e.handle, e.map)
        saveAll()
        applyPolicy()
        // Reprise : sans attendre, on se reconnecte aux partageurs et on redemande la liste au tracker.
        if (!e.info.stopped) engine.wake(e.handle)
    }

    /**
     * Retire un élément de la liste, avec ou sans son fichier. Les autres fichiers du même torrent (épisodes d'un pack) restent et sont rechargés.
     * À appeler hors du fil principal.
     */
    fun remove(id: String, deleteFiles: Boolean) = removeAll(listOf(id), deleteFiles)

    /** Plusieurs éléments d'un coup (les pistes d'un album) : chaque torrent n'est retiré et rechargé qu'une fois. */
    fun removeAll(ids: List<String>, deleteFiles: Boolean): Unit = synchronized(lock) {
        val gone = ids.mapNotNull { id -> known.remove(id)?.let { s -> Triple(id, s, entries.remove(id)?.also { it.closed = true }) } }
        if (gone.isEmpty()) return@synchronized
        for ((hash, group) in gone.groupBy { it.second.infoHash }) {
            val maps = group.map { (_, s, e) -> s to (e?.map ?: mapOf(s)) }
            val siblings = known.values.filter { it.infoHash == hash }
            val loaded = siblings.filter { entries.containsKey(it.id) }
            val handle = group.firstNotNullOfOrNull { it.third?.handle } ?: loaded.firstOrNull()?.let { entries[it.id]?.handle }
            if (handle != null) {
                // libtorrent doit lâcher le fichier avant qu'on le supprime.
                for (o in loaded) entries.remove(o.id)?.closed = true
                engine.remove(handle)
            }
            engine.forgetResume(hash)
            for ((s, map) in maps) if (deleteFiles && map != null && siblings.none { it.fileIndex == s.fileIndex }) {
                deleteUnderSaveDir(engine.fileOf(map))
                if (siblings.isEmpty()) File(saveDir, ".$hash.parts").delete()
            }
            for ((id, _, _) in group) torrentCopy(id).delete()
            saveAll()
            for (o in loaded) try { activate(o) } catch (ex: Exception) { Journal.log("reprise impossible : " + ex.message) }
        }
        applyPolicy()
        stopSelfIfIdle()
    }

    private fun deleteUnderSaveDir(f: File) {
        val root = saveDir.canonicalPath + File.separator
        if (!f.canonicalPath.startsWith(root)) return
        f.delete()
        var dir = f.parentFile
        while (dir != null && dir.canonicalPath.startsWith(root) && dir.list()?.isEmpty() == true) { dir.delete(); dir = dir.parentFile }
    }

    // ------------------------------------------------------------------ ménage de l'espace

    /** Espace réellement occupé (un fichier incomplet est « troué » : sa taille affichée est trompeuse). */
    private fun diskBytes(f: File): Long = try { Os.stat(f.path).st_blocks * 512 } catch (_: Exception) { if (f.exists()) f.length() else 0 }

    /** Avant une lecture : s'il manque de place pour le fichier choisi, supprime les fichiers les plus anciens. */
    private fun makeRoom(wanted: FileMap, wantedId: String) {
        val target = engine.fileOf(wanted)
        val missing = (wanted.size - diskBytes(target)).coerceAtLeast(0)
        if (missing == 0L) return
        val free = saveDir.usableSpace
        if (free >= missing + Config.KEEP_FREE_BYTES) return
        val used = HashSet<String>()
        used.add(target.absolutePath)
        val sessions = HashMap<String, SessionInfo>()
        val candidates = mutableListOf<CleanupCandidate>()
        for (s in known.values) {
            val f = mapOf(s)?.let { engine.fileOf(it) } ?: continue
            if (!used.add(f.absolutePath) || s.id == wantedId) continue
            sessions[s.id] = s
            val owed = !s.vod && s.completedAt > 0 && s.seededSeconds < Config.HNR_SEED_HOURS * 3600L && !(s.torrentSize > 0 && s.uploaded >= s.torrentSize)
            candidates.add(CleanupCandidate(s.id, diskBytes(f), maxOf(s.usedAt, s.addedAt), owed))
        }
        // Fichiers qui ne sont plus dans la liste (« Garder le fichier », anciennes versions) : ils comptent aussi.
        for (f in saveDir.walkTopDown().filter { it.isFile && !it.name.endsWith(".parts") && it.absolutePath !in used }) {
            candidates.add(CleanupCandidate("file:" + f.absolutePath, diskBytes(f), f.lastModified(), false))
        }
        val picked = pickForCleanup(free, missing + Config.KEEP_FREE_BYTES, candidates)
            ?: pickForCleanup(free, missing + 100L * 1024 * 1024, candidates)
            ?: throw IOException("Pas assez d'espace sur l'appareil pour cette vidéo (" + formatSize(wanted.size) + "). Libère de la place ou choisis une version plus légère.")
        if (picked.isEmpty()) return
        var freed = 0L
        for (c in picked) {
            val s = sessions[c.key]
            if (s != null) remove(s.id, true) else deleteUnderSaveDir(File(c.key.removePrefix("file:")))
            freed += c.bytes
        }
        Journal.log("espace libéré : " + picked.size + " fichier(s), " + formatSize(freed))
        // Jamais les titres : certains peuvent être privés.
        android.os.Handler(mainLooper).post { Toast.makeText(applicationContext, "Espace libéré : " + formatSize(freed) + " d'anciens fichiers supprimés.", Toast.LENGTH_LONG).show() }
    }

    // ------------------------------------------------------------------ vie du service

    // ------------------------------------------------------------------ préchargement silencieux

    /** Le titre préparé d'avance (hash, handle) : un seul à la fois, jamais déclaré au site. */
    @Volatile private var warm: Pair<String, TorrentHandle>? = null
    private var warmJob: Job? = null

    /**
     * Quand le membre s'arrête sur un titre déjà commencé sur cet appareil, la connexion aux derniers partageurs connus est ouverte et le début de l'endroit où il en était est reçu à l'avance :
     * la lecture démarre alors presque tout de suite. Rien n'est jamais déclaré au site : aucune annonce au tracker, aucune demande de lecture, aucun compteur (les octets reçus ne sont pas
     * comptés : l'annonce de la vraie lecture repart de zéro). Débit limité, Wi-Fi seulement, jamais pendant une lecture, jamais la section XXX, 30 s au plus, un seul titre à la fois.
     */
    private fun prewarm(torrentId: String, fileIndex: Int, fraction: Double) {
        if (playbackActive() || !isUnmetered(this) || saveDir.usableSpace < 2L * 1024 * 1024 * 1024) return
        synchronized(lock) {
            val s = known.values.filter { it.torrentId == torrentId && it.fileIndex == fileIndex && !it.adult }.maxByOrNull { it.usedAt } ?: return
            // Fichier complet : rien à préparer. Torrent déjà chargé (partage ou épisode juste vu) : sa connexion existe déjà.
            if (s.completedAt > 0 || entries.values.any { it.info.infoHash == s.infoHash } || warm?.first == s.infoHash) return
            endWarm()
            // Sans partageurs retenus, il faudrait interroger le tracker, donc se déclarer : on s'abstient.
            if (engine.knownPeers(s.infoHash).isEmpty()) return
            val bytes = torrentCopy(s.id).takeIf { it.exists() }?.readBytes() ?: return
            val h = engine.add(bytes, fileIndex)
            try { h.downloadLimit = 1_000_000; h.uploadLimit = 16 * 1024 } catch (_: Throwable) { /* pas bloquant */ }
            val map = FileMap(h.torrentFile(), fileIndex)
            engine.aimAt(h, map, fraction.coerceIn(0.0, 0.98))
            engine.primePrebuffer(h, map)
            warm = s.infoHash to h
            Journal.log("préchargement silencieux (aucune annonce)")
            val hash = s.infoHash
            warmJob = scope.launch { delay(30_000); synchronized(lock) { if (warm?.first == hash) endWarm() } }
        }
    }

    /** Arrête le préchargement en cours, sauf si une vraie lecture a repris ce torrent entre-temps. */
    private fun endWarm() {
        val (hash, h) = warm ?: return
        warm = null; warmJob?.cancel(); warmJob = null
        if (entries.values.any { it.info.infoHash == hash }) return
        scope.launch(Dispatchers.IO) {
            engine.saveResume(h) // ce qui est arrivé n'est pas retéléchargé
            delay(800)
            synchronized(lock) { if (entries.values.none { it.info.infoHash == hash }) engine.remove(h) }
            stopSelfIfIdle()
        }
    }

    /** Le service doit survivre à l'écran qui s'en sert : (re)démarré au premier plan. */
    private fun keepAlive() {
        try {
            lastTraffic = System.currentTimeMillis() // une demande du membre : le temps de trouver des partageurs
            ContextCompat.startForegroundService(this, Intent(this, TorrentService::class.java))
            showForeground("Préparation du partage…")
        } catch (e: Exception) { Journal.log("service : " + e.message) }
    }

    private fun stopSelfIfIdle(force: Boolean = false) {
        if (force || (!restoring && playingId == null && warm == null && entries.values.all { it.info.stopped })) {
            Journal.log("plus rien à partager : arrêt du service")
            shown = false
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    // ------------------------------------------------------------------ boucle de surveillance et notification

    private suspend fun loop() {
        var tick = 0
        val starved = HashMap<String, Int>() // tours d'affilée sans rien recevoir, par lecture
        val rebuilding: MutableSet<String> = java.util.Collections.newSetFromMap(ConcurrentHashMap<String, Boolean>())
        while (true) {
            // Une lecture qui attend ses données est surveillée de plus près (relances plus rapprochées) ; sinon, un tour toutes les 3 s.
            delay(if (starved.isNotEmpty() && playingId != null) 1000 else 3000)
            tick++
            try {
                var down = 0; var up = 0; var changed = false
                for (e in entries.values) {
                    val st = engine.stats(e.handle, e.map, e.paused)
                    if (st.finished && e.info.completedAt == 0L) {
                        e.info.completedAt = System.currentTimeMillis(); remember(e.info, st); changed = true
                        engine.saveResume(e.handle)
                        Journal.log("téléchargement terminé : " + shown(e.info))
                    }
                    if (!e.paused) { down += st.downRate; up += st.upRate }
                    // Un téléchargement attendu mais muet est relancé tout seul (reconnexion, nouvelle annonce, puis redémarrage).
                    if (!e.paused && !e.info.stopped && !st.finished && st.downRate == 0 && !st.state.startsWith("CHECKING")) {
                        val n = (starved[e.info.id] ?: 0) + 1
                        starved[e.info.id] = n
                        val step = rescueAt(n, e.info.id == playingId && playbackActive(), st.peers)
                        // Dernier recours : toujours aucun partageur après 10 s de lecture attendue (puis toutes les 20 s) → le torrent est remis à neuf.
                        if (e.info.id == playingId && playbackActive() && st.peers == 0 && n >= 10 && (n - 10) % 20 == 0 && rebuilding.add(e.info.id)) {
                            scope.launch(Dispatchers.IO) { try { rebuild(e) } catch (ex: Exception) { Journal.log("remise à neuf impossible : " + ex.message) } finally { rebuilding.remove(e.info.id) } }
                        }
                        if (step != Rescue.NONE) { Journal.log("rien ne se télécharge (" + st.peers + " pairs) : " + step.name + " pour " + shown(e.info)); engine.rescue(e.handle, e.map, step) }
                    } else starved.remove(e.info.id)
                    // Toutes les 2 minutes : compteurs et données de reprise, au cas où l'appareil s'éteindrait sans prévenir.
                    if (tick % 40 == 0) { remember(e.info, st); changed = true; engine.saveResume(e.handle) }
                }
                if (changed) saveAll()
                applyPolicy()
                // Aussi toutes les 6 heures, pour un appareil allumé en permanence.
                if (tick % 7200 == 0) scope.launch(Dispatchers.IO) { dropGoneFromSite() }
                val now = System.currentTimeMillis()
                if (ShareNotice.moving(down, up)) lastTraffic = now
                val unfinished = entries.values.any { !it.info.stopped && !it.paused && it.info.completedAt == 0L }
                val playing = playbackActive()
                if (ShareNotice.wanted(playing, unfinished, now, lastTraffic)) {
                    val held = if (entries.values.any { it.held }) " · partage en retrait pendant la lecture" else ""
                    val text = ShareNotice.text(down, up, unfinished, playing) { formatSpeed(it) } + held
                    if (shown) (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIF_ID, notification(text)) else showForeground(text)
                } else hideNotice()
            } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("surveillance : " + e.message) }
        }
    }

    /** Remet le torrent à neuf dans le moteur (tous les fichiers du même torrent suivent le nouveau handle). */
    private fun rebuild(e: Entry) {
        val bytes = torrentCopy(e.info.id).takeIf { it.exists() }?.readBytes() ?: return
        val group = synchronized(lock) { entries.values.filter { it.info.infoHash == e.info.infoHash } }
        val h = engine.rebuild(e.handle, bytes, e.info.fileIndex)
        engine.ensureTracker(h, announceOf(bytes))
        for (o in group) o.handle = h
        engine.primePrebuffer(h, e.map)
        Journal.log("torrent remis à neuf pour " + shown(e.info))
    }

        private fun createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(CHANNEL, "Partage Seeduction", NotificationManager.IMPORTANCE_LOW)
            ch.description = "Indique que Seeduction télécharge ou partage un torrent en arrière-plan."
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(ch)
        }
    }

    private fun notification(text: String): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 1, Intent(this, TorrentService::class.java).setAction(ACTION_STOP_ALL), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Seeduction TV")
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            // Android 12+ attend quelques secondes avant de l'afficher : posée puis retirée aussitôt, elle ne se voit pas
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_DEFERRED)
            .addAction(0, "Tout arrêter", stop)
            .build()
    }

    private fun showForeground(text: String) {
        val n = notification(text)
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(NOTIF_ID, n)
            shown = true
            if (wake?.isHeld == false) wake?.acquire()
        } catch (e: Exception) { Journal.log("notification du partage refusée : " + e.message) } // Android la refuse depuis l'arrière-plan
    }

    /** Rien ne circule : plus de notification ni d'appareil gardé éveillé. Le partage continue tant que l'application est ouverte. */
    private fun hideNotice() {
        if (!shown) return
        shown = false
        stopForeground(STOP_FOREGROUND_REMOVE)
        if (wake?.isHeld == true) wake?.release()
    }

    companion object {
        /** Combien de temps un torrent reste connecté après l'arrêt d'une lecture inachevée. */
        const val LINGER_MS = 10 * 60_000L
        const val CHANNEL = "partage"
        const val NOTIF_ID = 42
        const val ACTION_STOP_ALL = "org.seeduction.player.STOP_ALL"
        const val ACTION_PREWARM = "org.seeduction.player.PREWARM"

        /** Voir TorrentService.prewarm : seulement pour un titre déjà commencé sur cet appareil (une copie du .torrent et les derniers partageurs y sont gardés). */
        fun prewarm(ctx: Context, torrentId: String, fileIndex: Int, percent: Int?) {
            if (!engineAvailable) return
            if (Prefs(ctx).sessions().none { it.torrentId == torrentId && it.fileIndex == fileIndex && it.completedAt == 0L && !it.adult }) return
            try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, TorrentService::class.java).setAction(ACTION_PREWARM)
                    .putExtra("torrentId", torrentId).putExtra("fileIndex", fileIndex).putExtra("fraction", (percent ?: 0) / 100.0))
            } catch (e: Exception) { Journal.log("préchargement impossible : " + e.message) }
        }

        /** Le moteur de téléchargement existe-t-il pour ce processeur ? Sinon l'application doit quand même s'ouvrir. */
        val engineAvailable: Boolean by lazy { try { Class.forName("org.libtorrent4j.swig.libtorrent_jni"); true } catch (_: Throwable) { false } }

        /** À l'ouverture de l'application : reprend les partages enregistrés (et fait le ménage de ce qui n'existe plus). */
        fun resumeSharing(ctx: Context) {
            if (Prefs(ctx).sessions().isEmpty() || !engineAvailable) return
            try { ContextCompat.startForegroundService(ctx, Intent(ctx, TorrentService::class.java)) } catch (e: Exception) { Journal.log("reprise du partage impossible : " + e.message) }
        }
    }
}
