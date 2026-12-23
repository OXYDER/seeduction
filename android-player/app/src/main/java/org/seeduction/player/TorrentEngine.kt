package org.seeduction.player

import kotlinx.coroutines.launch
import org.libtorrent4j.AddTorrentParams
import org.libtorrent4j.Priority
import org.libtorrent4j.AlertListener
import org.libtorrent4j.SessionManager
import org.libtorrent4j.alerts.Alert
import org.libtorrent4j.alerts.AlertType
import org.libtorrent4j.alerts.CacheFlushedAlert
import org.libtorrent4j.alerts.PeerDisconnectedAlert
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.TorrentFlags
import org.libtorrent4j.TorrentHandle
import org.libtorrent4j.TorrentInfo
import org.libtorrent4j.TorrentStatus
import org.libtorrent4j.alerts.SaveResumeDataAlert
import org.libtorrent4j.swig.settings_pack
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.security.MessageDigest

/** Où est un fichier du torrent, en octets et en morceaux (« pièces ») : sert à savoir quels morceaux couvrent une zone du fichier. */
class FileMap(val ti: TorrentInfo, val fileIndex: Int) {
    private val fs = ti.files()
    val size: Long = fs.fileSize(fileIndex)
    val offset: Long = fs.fileOffset(fileIndex)
    val pieceLength: Int = ti.pieceLength()
    val path: String = fs.filePath(fileIndex)
    val name: String = fs.fileName(fileIndex)

    fun pieceAt(pos: Long): Int = ((offset + pos.coerceIn(0, (size - 1).coerceAtLeast(0))) / pieceLength).toInt()
    val firstPiece: Int get() = pieceAt(0)
    val lastPiece: Int get() = pieceAt(size - 1)

    /** Position dans le fichier du début et de la fin (exclue) d'un morceau ; peuvent déborder du fichier si le morceau est partagé avec un voisin. */
    fun pieceStart(p: Int): Long = p.toLong() * pieceLength - offset
    fun pieceEnd(p: Int): Long = pieceStart(p) + ti.pieceSize(p)

    /** Le morceau est-il tout entier dans ce fichier (et le torrent a-t-il des empreintes SHA-1) : peut-on le vérifier en relisant ce seul fichier ? */
    fun canVerify(p: Int): Boolean = pieceStart(p) >= 0 && pieceEnd(p) <= size && ti.infoHashes().hasV1()
}

/** Ce qu'on affiche à l'écran sur une lecture ou un partage. */
class SessionStats(
    val progress: Float,          // fichier regardé : 0 à 1
    val fileSize: Long,
    val downRate: Int,
    val upRate: Int,
    val peers: Int,
    val seeds: Int,
    val state: String,
    val uploaded: Long,
    val torrentSize: Long,
    val seedingSeconds: Long,
    val finished: Boolean,
    val paused: Boolean,
) {
    val ratio: Double get() = if (torrentSize > 0) uploaded.toDouble() / torrentSize else 0.0
    /** L'obligation de partage (72 h ou ratio 1) est-elle remplie, d'après nos estimations locales ? */
    val obligationDone: Boolean get() = finished && (seedingSeconds >= Config.HNR_SEED_HOURS * 3600L || ratio >= Config.HNR_RATIO)
}

/** Le client BitTorrent (libtorrent) : ajoute un torrent, télécharge dans l'ordre et en priorité la zone qu'on lit, dit quels morceaux sont arrivés. */
class TorrentEngine(private val saveDir: File, private val resumeDir: File? = null) {
    val sm = SessionManager()
    /** Torrents mis en pause par l'application (partage arrêté ou en retrait pendant une lecture) : on ne les annonce pas comme disponibles. */
    private val muted: MutableSet<String> = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())
    fun isMuted(hash: String): Boolean = hash in muted
    /** Fichiers demandés par torrent. Un fichier arrêté avant la fin y reste s'il était le seul : il manque toujours, et le tracker doit le savoir. */
    private val wantedFiles = java.util.concurrent.ConcurrentHashMap<String, Set<Int>>()
    private val tracker = TrackerClient(this)
    private val announces = java.util.concurrent.ConcurrentHashMap<String, String>()
    /** Nombre de « écritures vidées sur le disque » confirmées par libtorrent, par torrent (voir flushToDisk). */
    private val flushes = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicInteger>()
    private fun flushCount(hash: String) = flushes.getOrPut(hash) { java.util.concurrent.atomic.AtomicInteger() }
    private val events = java.util.ArrayDeque<String>()

    /** Les derniers événements utiles au diagnostic (réponses et erreurs du tracker, connexions de pairs), les plus récents en dernier. */
    fun recentEvents(n: Int): List<String> = synchronized(events) { events.toList().takeLast(n) }

    /** Le journal est montré et partageable : la passkey (dans l'adresse d'annonce) n'y apparaît jamais. */
    private fun redact(line: String) = line.replace(Regex("(?i)(passkey=|/announce/|/tracker/)[0-9a-f]{16,}"), "$1•••")

    private fun note(rawLine: String) {
        val line = redact(rawLine)
        synchronized(events) { events.addLast(line); while (events.size > 40) events.removeFirst() }
        Journal.log(line)
    }

    /** Pourquoi la dernière connexion à un partageur est tombée ou n'a pas abouti (sans adresse), par torrent. */
    private val lastLoss = java.util.concurrent.ConcurrentHashMap<String, String>()

    private fun peerLost(a: PeerDisconnectedAlert) {
        try {
            val hash = a.handle().infoHash().toHex()
            val why = a.operation().toString() + " : " + a.error().message
            lastLoss[hash] = why
            Journal.log("partageur déconnecté (" + why + ")")
        } catch (_: Throwable) { /* pas bloquant */ }
    }

    fun start() {
        val sp = SettingsPack()
        sp.setString(settings_pack.string_types.user_agent.swigValue(), "Seeduction-Android/" + Config.APP_VERSION)
        sp.connectionsLimit(150)
        // Souvent un seul partageur : on le recontacte vite après une coupure et on ne l'abandonne pas au bout de trois essais.
        sp.setInteger(settings_pack.int_types.min_reconnect_time.swigValue(), 1)
        // Ne jamais couper un partageur parce que nous n'avons « plus rien à lui demander » : dans un pack, l'épisode 1 fini (ou un fichier choisi complet) rendait le torrent « terminé »,
        // libtorrent fermait alors la connexion au seeder (deux seeders n'ont rien à s'échanger) et l'épisode suivant devait la rétablir : plus de 5 s mesurées, davantage sur un vrai réseau.
        sp.setBoolean(settings_pack.bool_types.close_redundant_connections.swigValue(), false)
        // Moteur plus vif au démarrage : plus de tentatives de connexion à la seconde, abandon plus rapide d'une connexion ou d'une demande restée sans réponse.
        sp.setInteger(settings_pack.int_types.connection_speed.swigValue(), 60)
        sp.setInteger(settings_pack.int_types.torrent_connect_boost.swigValue(), 60)
        sp.setInteger(settings_pack.int_types.handshake_timeout.swigValue(), 6)
        sp.setInteger(settings_pack.int_types.request_timeout.swigValue(), 12)
        sp.setInteger(settings_pack.int_types.piece_timeout.swigValue(), 12)
        sp.setInteger(settings_pack.int_types.max_failcount.swigValue(), 20)
        // Une tentative de connexion sans réponse est abandonnée (puis refaite) au bout de 5 s au lieu de 15 : la reconnexion à un partageur qui tarde est plus rapide.
        sp.setInteger(settings_pack.int_types.peer_connect_timeout.swigValue(), 5)
        // Débit plus régulier : plus d'écritures en attente avant de ralentir les partageurs (disques lents des téléviseurs) et de plus grands tampons réseau.
        sp.setInteger(settings_pack.int_types.max_queued_disk_bytes.swigValue(), 8 * 1024 * 1024)
        sp.setInteger(settings_pack.int_types.recv_socket_buffer_size.swigValue(), 1024 * 1024)
        // Connexions sortantes en TCP seulement : l'uTP (essayé en premier par défaut) ralentit fortement sur le Wi-Fi d'une télé et face à un seul partageur, alors que les clients de bureau et les seedbox acceptent tous le TCP.
        sp.setBoolean(settings_pack.bool_types.enable_outgoing_utp.swigValue(), false)
        // Alertes utiles : erreurs, tracker, connexions, état (pour expliquer à l'écran pourquoi aucun pair n'arrive).
        sp.setInteger(settings_pack.int_types.alert_mask.swigValue(), 1 or 8 or 16 or 32 or 64)
        sm.addListener(object : AlertListener {
            override fun types(): IntArray? = null
            override fun alert(alert: Alert<*>) {
                when (alert.type()) {
                    AlertType.TRACKER_REPLY, AlertType.TRACKER_ERROR, AlertType.TRACKER_WARNING, AlertType.TORRENT_ERROR,
                    AlertType.LISTEN_SUCCEEDED, AlertType.LISTEN_FAILED, AlertType.PEER_ERROR, AlertType.FASTRESUME_REJECTED -> note(alert.message())
                    AlertType.PEER_DISCONNECTED -> peerLost(alert as PeerDisconnectedAlert)
                    AlertType.SAVE_RESUME_DATA -> writeResume(alert as SaveResumeDataAlert)
                    AlertType.CACHE_FLUSHED -> flushCount((alert as CacheFlushedAlert).handle().infoHash().toHex()).incrementAndGet()
                    else -> {}
                }
            }
        })
        sm.start(SessionParams(sp))
        saveDir.mkdirs()
        Journal.log("libtorrent démarré, dossier : " + saveDir.absolutePath)
    }

    // ------------------------------------------------------------------ données de reprise (évitent de revérifier tout le fichier à la réouverture)

    private fun resumeFile(hash: String): File? = resumeDir?.let { File(it, "$hash.resume") }
    private fun peersFile(hash: String): File? = resumeDir?.let { File(it, "$hash.peers") }

    /** Retient les derniers partageurs donnés par le tracker : à la prochaine ouverture (même après des heures), on s'y connecte tout de suite, sans attendre la réponse du tracker. */
    fun savePeers(hash: String, peers: List<Pair<String, Int>>) {
        val f = peersFile(hash) ?: return
        if (peers.isEmpty()) return
        try { f.parentFile?.mkdirs(); f.writeText(peers.take(30).joinToString("\n") { it.first + "\t" + it.second }) } catch (_: Throwable) { /* pas bloquant */ }
    }

    /** Les partageurs retenus à la dernière annonce réussie (vide s'il n'y en a pas). */
    fun knownPeers(hash: String): List<Pair<String, Int>> = try {
        peersFile(hash)?.takeIf { it.exists() }?.readLines()?.mapNotNull { l -> val a = l.split('\t'); val port = a.getOrNull(1)?.toIntOrNull(); if (a.size == 2 && port != null) a[0] to port else null } ?: emptyList()
    } catch (_: Throwable) { emptyList() }

    fun forgetPeers(hash: String) { peersFile(hash)?.delete() }

    private fun writeResume(a: SaveResumeDataAlert) {
        try {
            val target = resumeFile(a.handle().infoHash().toHex()) ?: return
            target.parentFile?.mkdirs()
            val tmp = File(target.path + ".tmp")
            tmp.writeBytes(AddTorrentParams.writeResumeDataBuf(a.params()))
            if (!tmp.renameTo(target)) { target.delete(); tmp.renameTo(target) }
        } catch (e: Throwable) { Journal.log("reprise non enregistrée : " + e.message) }
    }

    /** Demande à libtorrent l'état du torrent à enregistrer (la réponse arrive par une alerte). */
    fun saveResume(handle: TorrentHandle) {
        if (resumeDir == null) return
        try { if (handle.isValid && handle.needSaveResumeData()) handle.saveResumeData(TorrentHandle.FLUSH_DISK_CACHE) } catch (_: Throwable) { /* pas bloquant */ }
    }

    fun forgetResume(hash: String) { resumeFile(hash)?.delete(); forgetPeers(hash) }

    /** Le fichier est-il en cours de vérification sur le disque ? */
    fun isChecking(handle: TorrentHandle): Boolean = try {
        val s = handle.status().state()
        s == TorrentStatus.State.CHECKING_FILES || s == TorrentStatus.State.CHECKING_RESUME_DATA
    } catch (_: Throwable) { false }

    /**
     * Octets qui manquent aux fichiers demandés, pour l'annonce (« left »). Ne dépend pas des priorités de libtorrent : elles s'appliquent avec un léger retard,
     * et un fichier arrêté est ignoré, ce qui annonçait « il ne reste rien » et faisait passer un téléchargement partiel pour un partage complet.
     */
    fun bytesLeft(handle: TorrentHandle): Long {
        val files = wantedFiles[handle.infoHash().toHex()]
        val ti = handle.torrentFile()
        if (files == null || ti == null) { val st = handle.status(); return (st.totalWanted() - st.totalWantedDone()).coerceAtLeast(0) }
        val done = handle.fileProgress()
        return files.sumOf { (ti.files().fileSize(it) - done[it]).coerceAtLeast(0) }
    }

    /** Met le torrent en marche ou en pause, avec une limite d'envoi (octets par seconde, 0 = aucune). */
    fun setRunning(handle: TorrentHandle, run: Boolean, uploadLimit: Int) {
        try {
            val hash = handle.infoHash().toHex()
            handle.uploadLimit = uploadLimit
            if (run) { muted.remove(hash); handle.resume() } else { muted.add(hash); handle.pause() }
        } catch (e: Throwable) { Journal.log("partage : " + e.message) }
    }

    /** Reprise : se reconnecte aux partageurs connus et redemande la liste au tracker, sans attendre son intervalle. Sans effet sur un torrent en pause. */
    fun wake(handle: TorrentHandle) {
        try {
            val hash = handle.infoHash().toHex()
            if (hash in muted) return
            handle.resume()
            tracker.reconnect(handle)
            tracker.refresh(hash)
        } catch (e: Throwable) { Journal.log("relance : " + e.message) }
    }

    @Volatile private var utpUntil = 0L

    /** Aucun partageur ne se connecte en TCP : pendant 90 s, les connexions sortantes essaient aussi l'uTP (certains partageurs ne sont joignables que par là). Remis ensuite : l'uTP est plus lent face à un seul partageur. */
    private fun utpFallback() {
        if (System.currentTimeMillis() < utpUntil) return
        utpUntil = System.currentTimeMillis() + 90_000
        fun set(on: Boolean) { try { val sp = SettingsPack(); sp.setBoolean(settings_pack.bool_types.enable_outgoing_utp.swigValue(), on); sm.applySettings(sp) } catch (_: Throwable) { /* pas bloquant */ } }
        set(true)
        AppScope.scope.launch { kotlinx.coroutines.delay(90_000); set(false) }
    }

    /** Un téléchargement attendu ne reçoit rien : on tente de le débloquer. Le fichier voulu est aussi remis en priorité s'il l'avait perdue. */
    fun rescue(handle: TorrentHandle, map: FileMap, step: Rescue) {
        if (step == Rescue.NONE) return
        try {
            val hash = handle.infoHash().toHex()
            if (hash in muted) return
            if (handle.status().numPeers() == 0) probe(hash)
            if (handle.filePriority(map.fileIndex) == Priority.IGNORE) startFile(handle, map)
            if (step == Rescue.RESTART) {
                val alone = handle.status().numPeers() == 0
                handle.pause(); try { handle.swig().clear_peers() } catch (_: Throwable) { /* pas bloquant */ }
                // Aucun partageur ne répond alors que le tracker en donne : les connexions du moteur sont peut-être liées à une ancienne adresse (réseau de la télé changé ou réveillé) : on les rouvre.
                if (alone) try { sm.reopenNetworkSockets() } catch (_: Throwable) { /* pas bloquant */ }
                if (alone) utpFallback()
            }
            handle.resume()
            tracker.reconnect(handle)
            if (step == Rescue.ANNOUNCE) tracker.refresh(hash)
        } catch (e: Throwable) { Journal.log("relance : " + e.message) }
    }

    /** Les pairs connectés, sans leur adresse : logiciel, s'il nous laisse télécharger (« bloqué » = il ne nous envoie rien), vitesse, avancement. Sert au diagnostic quand ça ralentit. */
    fun peerSummary(h: TorrentHandle): String = try {
        val list = h.peerInfo()
        if (list.isEmpty()) "aucun pair connecté" else list.take(8).joinToString(" ; ") { p ->
            (p.client().takeIf { it.isNotBlank() } ?: "?") + " " + (if (p.flags() and 8 != 0) "nous bloque" else "débloqué") + " " + formatSpeed(p.downSpeed()) + " " + (p.progress() * 100).toInt() + " %"
        }
    } catch (e: Throwable) { "pairs illisibles : " + e.javaClass.simpleName }

    /** État de chaque tracker du torrent (adresse sans la passkey) : fonctionne, en cours, ou échec avec le message du serveur. Sert au diagnostic quand aucun pair n'arrive. */
    /** Une ligne courte pour l'écran d'attente : ce que le tracker a répondu, pairs connectés et pairs connus. */
    fun waitingDetail(h: TorrentHandle): String = try {
        val t = tracker.statusOf(h.infoHash().toHex())?.replace("selon le tracker", "")?.trim() ?: "pas encore d'annonce"
        val st = h.status()
        val loss = lastLoss[h.infoHash().toHex()]?.let { " · dernier échec : $it" } ?: ""
        val direct = probes[h.infoHash().toHex()]?.let { " · $it" } ?: ""
        "$t · connectés : ${st.numPeers()} · connus : ${st.listPeers()}$loss$direct"
    } catch (_: Throwable) { "" }

    fun trackerLines(h: TorrentHandle): List<String> {
        val own = try { tracker.statusOf(h.infoHash().toHex()) } catch (_: Throwable) { null }
        if (own != null) return listOf("tracker (annonce par l'application) : $own")
        val list = try { h.trackers() } catch (e: Throwable) { return listOf("trackers illisibles : " + e.javaClass.simpleName + " " + (e.message ?: "")) }
        if (list.isEmpty()) return listOf("aucun tracker dans le torrent")
        return list.map { t ->
            val url = try { t.url().replace(Regex("/[^/?]+/announce"), "/…/announce") } catch (_: Throwable) { "?" }
            val state = try {
                val eps = t.endpoints()
                if (eps.isEmpty()) "pas encore contacté" else eps.joinToString(" ; ") { e ->
                    val v = e.infohashV1()
                    (if (v.isWorking) "OK" else if (v.updating()) "contact en cours…" else "échec ×" + v.fails()) + (v.message().takeIf { it.isNotBlank() }?.let { " : $it" } ?: "")
                }
            } catch (e: Throwable) { "état illisible : " + e.javaClass.simpleName }
            "$url → $state"
        }
    }

    /** Port sur lequel le moteur écoute (annoncé au tracker pour que les autres membres puissent nous joindre). */
    fun listenPort(): Int = try { sm.swig().listen_port().takeIf { it > 0 } ?: 6881 } catch (_: Throwable) { 6881 }

    /** Donne une adresse de pair (reçue du tracker) au moteur, qui s'y connecte. */
    fun connectPeer(h: TorrentHandle, ip: String, port: Int): Boolean = try { h.swig().connect_peer(org.libtorrent4j.TcpEndpoint(ip, port).swig()); true } catch (_: Throwable) { false }

    /**
     * Les annonces au tracker sont faites par l'application (voir TrackerClient) : la connexion HTTPS du moteur échoue sur certains appareils (« BIO routines » sur BlueStacks).
     * On retire donc l'adresse du moteur pour qu'il n'annonce pas en double.
     */
    fun ensureTracker(h: TorrentHandle, announce: String?) {
        if (announce == null) return
        try {
            announces[h.infoHash().toHex()] = announce
            try { h.replaceTrackers(emptyList()) } catch (_: Throwable) { /* pas bloquant */ }
            tracker.start(h, announce)
        } catch (e: Throwable) { Journal.log("annonce au tracker impossible : " + e.message) }
    }

    fun stop() { try { sm.stop() } catch (_: Exception) { /* déjà arrêté */ } }

    /** Ajoute le torrent (ou retrouve celui déjà présent) et ne télécharge que le fichier choisi, dans l'ordre. */
    fun add(torrentBytes: ByteArray, fileIndex: Int, peers: List<org.libtorrent4j.TcpEndpoint>? = null): TorrentHandle {
        val ti = TorrentInfo(torrentBytes)
        val hash = ti.infoHash()
        val existing = sm.find(hash)
        if (existing != null && existing.isValid) {
            existing.filePriority(fileIndex, Priority.TOP_PRIORITY)
            ignoreOthers(existing, fileIndex)
            try { existing.downloadLimit = 0 } catch (_: Throwable) { /* pas bloquant */ } // un préchargement silencieux avait limité le débit
            existing.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD)
            wantedFiles[existing.infoHash().toHex()] = setOf(fileIndex)
            muted.remove(existing.infoHash().toHex())
            existing.resume()
            return existing
        }
        wantedFiles[hash.toHex()] = setOf(fileIndex)
        val priorities = Priority.array(Priority.IGNORE, ti.numFiles())
        priorities[fileIndex] = Priority.TOP_PRIORITY
        val resume = resumeFile(hash.toHex())?.takeIf { it.exists() }
        // Les partageurs de la dernière fois, tout de suite (avant même la réponse du tracker).
        val seed = peers ?: knownPeers(hash.toHex()).mapNotNull { try { org.libtorrent4j.TcpEndpoint(it.first, it.second) } catch (_: Throwable) { null } }.ifEmpty { null }
        // Avec des données de reprise, le torrent est d'abord chargé avec les priorités qu'il avait : libtorrent garde en effet les morceaux des fichiers ignorés dans un fichier à part (« .parts »)
        // et ne les remet dans le bon fichier que lorsqu'une priorité CHANGE pendant qu'il tourne. Les imposer dès le chargement laissait le début d'un épisode (le morceau partagé avec le voisin) vide :
        // l'en-tête de la vidéo manquait et la lecture d'un épisode d'un pack échouait après un redémarrage. Les priorités voulues sont appliquées juste après (voir plus bas).
        sm.download(ti, saveDir, resume, if (resume != null) null else priorities, seed, TorrentFlags.SEQUENTIAL_DOWNLOAD)
        // L'ajout est asynchrone : on attend que libtorrent connaisse le torrent.
        for (i in 0 until 100) {
            val h = sm.find(hash)
            if (h != null && h.isValid) {
                // L'application décide seule des pauses (le gestionnaire automatique de libtorrent annulerait les siennes).
                try { h.unsetFlags(TorrentFlags.AUTO_MANAGED) } catch (_: Throwable) { /* pas bloquant */ }
                // Les priorités par morceau d'une ancienne session (données de reprise) sont remplacées par le fichier choisi maintenant.
                if (resume != null) try { h.prioritizeFiles(priorities) } catch (_: Throwable) { /* pas bloquant */ }
                // Les données de reprise d'une ancienne session rapportent aussi des pairs (et des pairs écartés) : à froid, on repart de la liste fraîche du tracker, sans rien d'écarté.
                if (resume != null) try { h.swig().clear_peers() } catch (_: Throwable) { /* pas bloquant */ }
                muted.remove(hash.toHex())
                h.resume()
                return h
            }
            Thread.sleep(100)
        }
        throw IOException("Impossible de démarrer le téléchargement")
    }

    /** Arrête de télécharger ce fichier (ce qui est déjà arrivé reste sur l'appareil et reprendra si on le relit). */
    fun stopFile(handle: TorrentHandle, map: FileMap, keepConnected: Boolean = false) {
        try { wantedFiles.computeIfPresent(handle.infoHash().toHex()) { _, files -> if (files.size > 1) files - map.fileIndex else files } } catch (_: Throwable) { /* pas bloquant */ }
        try { handle.clearPieceDeadlines() } catch (_: Throwable) { /* pas bloquant */ }
        // Épisode suivant du même torrent : si plus aucun fichier n'est voulu, libtorrent croit le torrent terminé et coupe la connexion à l'unique partageur (qui ne revient pas) :
        // on ne retire donc la priorité qu'au moment où l'épisode suivant prend la sienne (voir startFile et add).
        if (keepConnected) return
        try { handle.filePriority(map.fileIndex, Priority.IGNORE) } catch (_: Throwable) { /* pas bloquant */ }
    }

    /** Reprend le téléchargement de ce fichier, dans l'ordre (après un arrêt avec stopFile). */
    fun startFile(handle: TorrentHandle, map: FileMap) {
        try { val hash = handle.infoHash().toHex(); wantedFiles[hash] = wantedFiles[hash].orEmpty() + map.fileIndex } catch (_: Throwable) { /* pas bloquant */ }
        try { handle.filePriority(map.fileIndex, Priority.TOP_PRIORITY); handle.setFlags(TorrentFlags.SEQUENTIAL_DOWNLOAD) } catch (_: Throwable) { /* pas bloquant */ }
        ignoreOthers(handle, map.fileIndex)
    }

    /** Un seul fichier à la fois : les autres fichiers du pack (l'épisode précédent...) ne sont plus téléchargés, sauf ce qui est déjà complet. Toujours après avoir donné la priorité au fichier voulu. */
    private fun ignoreOthers(handle: TorrentHandle, keep: Int) {
        try {
            val ti = handle.torrentFile() ?: return
            val progress = handle.fileProgress()
            val fs = ti.files()
            for (i in 0 until ti.numFiles()) if (i != keep && progress[i] < fs.fileSize(i) && handle.filePriority(i) != Priority.IGNORE) handle.filePriority(i, Priority.IGNORE)
        } catch (_: Throwable) { /* pas bloquant */ }
    }

    fun find(infoHashHex: String): TorrentHandle? = try {
        sm.find(org.libtorrent4j.Sha1Hash.parseHex(infoHashHex))?.takeIf { it.isValid }
    } catch (_: Exception) { null }

    /** Retire le torrent du moteur (les fichiers restent : c'est le service qui supprime ceux qu'il faut) et attend que ce soit fait. */
    fun remove(handle: TorrentHandle) {
        val hash = try { handle.infoHash() } catch (_: Throwable) { return }
        try { tracker.stop(handle, announces.remove(hash.toHex())) } catch (_: Throwable) { /* déjà parti */ }
        muted.remove(hash.toHex())
        wantedFiles.remove(hash.toHex())
        try { sm.remove(handle) } catch (e: Exception) { Journal.log("retrait : " + e.message) }
        for (i in 0 until 30) { if (sm.find(hash)?.isValid != true) break; Thread.sleep(100) }
    }

    /**
     * Dernier recours quand plus aucun partageur ne se connecte : le torrent est retiré du moteur puis remis à neuf (connexions, liste de pairs, pairs écartés, état interne),
     * en gardant ce qui est déjà téléchargé. Renvoie le nouveau handle ; l'ancien n'est plus valide.
     */
    fun rebuild(handle: TorrentHandle, torrentBytes: ByteArray, fileIndex: Int): TorrentHandle {
        val hex = handle.infoHash().toHex()
        val rf = resumeFile(hex)
        try {
            if (rf != null && handle.needSaveResumeData()) {
                val before = if (rf.exists()) rf.lastModified() else 0L
                saveResume(handle)
                val until = System.currentTimeMillis() + 2500
                while (System.currentTimeMillis() < until && (!rf.exists() || rf.lastModified() == before)) Thread.sleep(50)
            }
        } catch (_: Throwable) { /* pas bloquant */ }
        note("torrent remis à neuf (aucun partageur ne se connectait)")
        remove(handle)
        lastLoss.remove(hex); probes.remove(hex)
        return add(torrentBytes, fileIndex)
    }

    /** Résultat du dernier essai de connexion directe (hors libtorrent) aux partageurs connus : dit si le réseau les atteint. */
    private val probes = java.util.concurrent.ConcurrentHashMap<String, String>()
    /** Quand le dernier essai direct n'a joint AUCUN partageur connu (heure de l'essai). */
    private val probeFailed = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /** Aucun partageur connecté, et un essai direct récent n'en a joint aucun : c'est de leur côté que ça bloque. */
    fun seederUnreachable(h: TorrentHandle): Boolean = try {
        h.status().numPeers() == 0 && System.currentTimeMillis() - (probeFailed[h.infoHash().toHex()] ?: 0L) < 10 * 60_000L
    } catch (_: Throwable) { false }

    private val probing: MutableSet<String> = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

    private fun probe(hash: String) {
        val peers = knownPeers(hash).take(4)
        if (peers.isEmpty() || !probing.add(hash)) return
        AppScope.scope.launch {
            try {
                val out = peers.mapIndexed { i, (ip, port) ->
                    val r = try {
                        java.net.Socket().use { it.connect(java.net.InetSocketAddress(ip, port), 3000) }; "ok"
                    } catch (_: java.net.SocketTimeoutException) { "délai"
                    } catch (e: java.net.ConnectException) { if ((e.message ?: "").contains("refused", true)) "refusé" else "injoignable"
                    } catch (e: Exception) { e.javaClass.simpleName }
                    "#" + (i + 1) + " " + r
                }
                if (out.any { it.endsWith(" ok") }) probeFailed.remove(hash) else probeFailed[hash] = System.currentTimeMillis()
                probes[hash] = "test direct : " + out.joinToString(" ")
                Journal.log(probes[hash]!!)
            } finally { probing.remove(hash) }
        }
    }

    /** Lectures ouvertes par VLC pour un même fichier (clé → numéro de la plus récente) : quand VLC saute, il ouvre une nouvelle lecture et abandonne l'ancienne sans la prévenir. */
    private val streams = java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicLong>()
    fun newStream(key: String): Long = streams.computeIfAbsent(key) { java.util.concurrent.atomic.AtomicLong() }.incrementAndGet()
    fun isLatestStream(key: String, id: Long): Boolean = streams[key]?.get() == id

    /** Premier morceau de la dernière zone demandée par la lecture (hash → numéro) : sert à repérer un saut dans la vidéo. */
    private val focus = java.util.concurrent.ConcurrentHashMap<String, Int>()

    /**
     * Demande en priorité les morceaux qui suivent la position de lecture (les plus urgents en premier).
     * Si la lecture a sauté (avance ou retour dans la vidéo), le téléchargement saute aussi : ce qui se trouve avant le nouvel endroit passe en dernier
     * (le début et la fin du fichier restent demandés) et tout ce qui suit repart dans l'ordre à partir de là, au lieu de continuer à remplir depuis le début du fichier.
     */
    fun prioritize(handle: TorrentHandle, map: FileMap, pos: Long) {
        val ahead = (Config.READ_AHEAD_BYTES / map.pieceLength).toInt().coerceIn(4, 64)
        val first = map.pieceAt(pos)
        val last = minOf(map.lastPiece, first + ahead)
        val hash = try { handle.infoHash().toHex() } catch (_: Throwable) { null }
        val prev = if (hash != null) focus.put(hash, first) else null
        if (prev != null && first != prev) refocus(handle, map, first, last, prev, ahead)
        for (p in first..last) {
            if (handle.havePiece(p)) continue
            handle.piecePriority(p, Priority.TOP_PRIORITY)
            handle.setPieceDeadline(p, 80 + (p - first) * 180)
        }
    }

    /** La lecture est passée de `prev` à `first` (saut proche ou lointain) : l'ancienne zone n'est plus urgente, ce qui précède le nouvel endroit passe en dernier, la suite reprend sa priorité normale. */
    private fun refocus(handle: TorrentHandle, map: FileMap, first: Int, last: Int, prev: Int, ahead: Int) {
        try {
            val headEnd = map.pieceAt((Config.PREBUFFER_BYTES - 1).coerceAtMost(map.size - 1))
            // L'ancienne zone ne presse plus : ses échéances (déjà dépassées) passeraient avant celles de la nouvelle ; on les repousse loin plutôt que de les retirer
            // (clearPieceDeadlines / resetPieceDeadline font planter libtorrent de temps en temps quand des demandes sont en cours).
            for (p in prev..minOf(map.lastPiece, prev + ahead)) if ((p < first || p > last) && !handle.havePiece(p)) handle.setPieceDeadline(p, 120_000 + (p - prev) * 200)
            for (p in map.firstPiece..map.lastPiece) {
                if (p in first..last || handle.havePiece(p)) continue
                if (p < first) { if (p > headEnd && p != map.lastPiece) handle.piecePriority(p, Priority.LOW) }
                else handle.piecePriority(p, Priority.TOP_PRIORITY) // (re)devenu la suite de la lecture
            }
        } catch (e: Throwable) { Journal.log("saut de la lecture : " + e.message) }
    }

    /** Bloque jusqu'à ce que tous les morceaux qui couvrent [pos, pos+len) soient arrivés (ou lève une erreur après `timeoutMs`). */
    fun ensure(handle: TorrentHandle, map: FileMap, pos: Long, len: Int, timeoutMs: Long, cancelled: () -> Boolean) = ensure({ handle }, map, pos, len, timeoutMs, cancelled)

    /** Comme ci-dessus, mais le torrent est redemandé à chaque tour : s'il est remis à neuf pendant l'attente, on continue avec le nouveau. */
    fun ensure(handleOf: () -> TorrentHandle, map: FileMap, pos: Long, len: Int, timeoutMs: Long, cancelled: () -> Boolean, mayPrioritize: () -> Boolean = { true }) {
        val firstP = map.pieceAt(pos)
        val lastP = map.pieceAt(pos + len - 1)
        var p = firstP
        fun have(i: Int) = try { handleOf().havePiece(i) } catch (_: Throwable) { false } // torrent en cours de remplacement : pas encore là
        if ((firstP..lastP).all { have(it) }) return
        if (mayPrioritize()) try { prioritize(handleOf(), map, pos) } catch (_: Throwable) { /* remis à neuf : au prochain tour */ }
        val until = System.currentTimeMillis() + timeoutMs
        var lastPrio = System.currentTimeMillis()
        while (true) {
            while (p <= lastP && have(p)) p++
            if (p > lastP) return
            if (cancelled()) throw IOException("annulé")
            if (System.currentTimeMillis() > until) throw IOException("Aucun seeder ne répond : le morceau $p n'arrive pas")
            if (System.currentTimeMillis() - lastPrio > 2500 && mayPrioritize()) { try { prioritize(handleOf(), map, pos) } catch (_: Throwable) { /* idem */ }; lastPrio = System.currentTimeMillis() }
            Thread.sleep(120)
        }
    }

    /** Attend que les écritures en cours de ce torrent soient terminées (au plus 10 s). */
    fun flushToDisk(handle: TorrentHandle, cancelled: () -> Boolean) {
        val done = flushCount(handle.infoHash().toHex())
        val before = done.get()
        handle.flushCache()
        val until = System.currentTimeMillis() + 10_000
        while (done.get() == before) {
            if (cancelled()) throw IOException("annulé")
            if (System.currentTimeMillis() > until) { Journal.log("écriture sur le disque non confirmée"); return }
            Thread.sleep(10)
        }
    }

    /** Octets déjà reçus d'affilée à partir de la position (Long.MAX_VALUE : tout jusqu'à la fin du fichier est arrivé). Sert à savoir combien de secondes d'avance a la lecture. */
    fun aheadBytes(handle: TorrentHandle, map: FileMap, pos: Long): Long {
        var p = map.pieceAt(pos)
        val last = map.lastPiece
        var scanned = 0
        while (p <= last && scanned < 16_384 && handle.havePiece(p)) { p++; scanned++ }
        if (p > last) return Long.MAX_VALUE
        return (map.pieceStart(p) - pos).coerceAtLeast(0)
    }

    /**
     * Premier morceau manquant devant la position de lecture : où il se trouve dans le fichier (en %) et combien de partageurs connectés l'ont
     * (`peersWith` 0 : personne ne peut nous l'envoyer pour l'instant ; -1 : inconnu). Null quand tout est reçu d'affilée.
     */
    class Hole(val piece: Int, val percent: Int, val peersWith: Int)

    fun holeAhead(handle: TorrentHandle, map: FileMap, pos: Long): Hole? {
        var p = map.pieceAt(pos)
        val last = map.lastPiece
        var scanned = 0
        while (p <= last && scanned < 16_384 && handle.havePiece(p)) { p++; scanned++ }
        if (p > last || scanned >= 16_384) return null
        val with = try { handle.pieceAvailability().getOrNull(p) ?: -1 } catch (_: Throwable) { -1 }
        val percent = if (map.size > 0) (map.pieceStart(p).coerceIn(0, map.size) * 100 / map.size).toInt() else 0
        return Hole(p, percent, with)
    }

    /** Morceau visé par une reprise (hash → numéro), pour que l'attente du début de lecture porte aussi sur l'endroit où l'on reprend. */
    private val aims = java.util.concurrent.ConcurrentHashMap<String, Int>()

    /**
     * Reprise en cours de film : on vise l'endroit où le membre en était (part de la durée × taille du fichier, approximatif pour un film à débit variable) au lieu de télécharger
     * depuis le début. Le début (en-têtes) et la fin (index) restent demandés ; ce qui précède la zone visée passe en dernier ; la zone visée et la suite partent en priorité.
     * `fraction` : 0 (ou hors de 2 à 98 %) efface la visée.
     */
    fun aimAt(handle: TorrentHandle, map: FileMap, fraction: Double) {
        val hash = try { handle.infoHash().toHex() } catch (_: Throwable) { return }
        if (fraction < 0.02 || fraction > 0.98 || map.size <= 0) { aims.remove(hash); return }
        val est = (map.size * fraction).toLong()
        val margin = maxOf(24L * 1024 * 1024, map.size / 50)
        val from = map.pieceAt((est - margin).coerceAtLeast(0))
        val center = map.pieceAt(est)
        val headEnd = map.pieceAt((Config.PREBUFFER_BYTES - 1).coerceAtMost(map.size - 1))
        aims[hash] = center
        try {
            for (p in (headEnd + 1) until from) if (!handle.havePiece(p)) handle.piecePriority(p, Priority.LOW)
            val to = minOf(map.lastPiece, map.pieceAt(est + Config.READ_AHEAD_BYTES * 2))
            for (p in from..to) {
                if (handle.havePiece(p)) continue
                handle.piecePriority(p, Priority.TOP_PRIORITY)
                // Les plus proches de l'endroit visé d'abord (le début et la fin du fichier gardent leurs échéances, plus courtes).
                handle.setPieceDeadline(p, 600 + Math.abs(p - center) * 150)
            }
        } catch (e: Throwable) { Journal.log("visée de la reprise : " + e.message) }
    }

    /** Début du fichier + dernier morceau (l'index d'un .mkv / .mp4 est souvent à la fin) : prêts pour lancer la lecture ? Renvoie la part prête, de 0 à 1. */
    fun prebuffer(handle: TorrentHandle, map: FileMap): Float {
        val head = map.pieceAt((Config.PREBUFFER_BYTES - 1).coerceAtMost(map.size - 1))
        val needed = (map.firstPiece..head).toMutableList()
        if (map.lastPiece > head) needed.add(map.lastPiece)
        // Reprise en cours de film : l'endroit visé compte aussi (quelques mégaoctets de part et d'autre).
        val aim = try { aims[handle.infoHash().toHex()] } catch (_: Throwable) { null }
        if (aim != null) {
            val k = (6L * 1024 * 1024 / map.pieceLength).toInt().coerceAtLeast(1)
            for (p in (aim - 1).coerceAtLeast(map.firstPiece)..minOf(map.lastPiece, aim + k)) if (p !in needed) needed.add(p)
        }
        val have = needed.count { handle.havePiece(it) }
        return have.toFloat() / needed.size
    }

    /** Demande les morceaux du début et de la fin, pour que la lecture démarre vite. */
    fun primePrebuffer(handle: TorrentHandle, map: FileMap) {
        val head = map.pieceAt((Config.PREBUFFER_BYTES - 1).coerceAtMost(map.size - 1))
        for (p in map.firstPiece..head) { handle.piecePriority(p, Priority.TOP_PRIORITY); handle.setPieceDeadline(p, 50 + (p - map.firstPiece) * 120) }
        if (map.lastPiece > head) { handle.piecePriority(map.lastPiece, Priority.TOP_PRIORITY); handle.setPieceDeadline(map.lastPiece, 400) }
    }

    fun stats(handle: TorrentHandle, map: FileMap, paused: Boolean): SessionStats {
        val st = handle.status()
        val fileDone = try { handle.fileProgress()[map.fileIndex] } catch (_: Exception) { 0L }
        val progress = if (map.size > 0) (fileDone.toFloat() / map.size).coerceIn(0f, 1f) else 0f
        return SessionStats(
            progress = progress, fileSize = map.size, downRate = st.downloadPayloadRate(), upRate = st.uploadPayloadRate(),
            peers = st.numPeers(), seeds = st.numSeeds(), state = st.state().name,
            uploaded = st.allTimeUpload(), torrentSize = st.total(), seedingSeconds = st.seedingDuration(),
            finished = progress >= 0.9999f, paused = paused,
        )
    }

    fun fileOf(map: FileMap): File = File(saveDir, map.path)
}

/** Flux de lecture d'une zone du fichier en cours de téléchargement : chaque lecture attend les morceaux nécessaires. Sert VLC par HTTP. */
class PieceInputStream(
    private val engine: TorrentEngine, private val handleOf: () -> TorrentHandle, private val map: FileMap, private val file: File,
    start: Long, private val endInclusive: Long, private val onRead: () -> Unit = {}, private val cancelled: () -> Boolean,
) : InputStream() {
    constructor(engine: TorrentEngine, handle: TorrentHandle, map: FileMap, file: File, start: Long, endInclusive: Long, onRead: () -> Unit = {}, cancelled: () -> Boolean) :
        this(engine, { handle }, map, file, start, endInclusive, onRead, cancelled)

    private val handle: TorrentHandle get() = handleOf() // le torrent peut être remis à neuf pendant une lecture (voir TorrentEngine.rebuild)
    private var pos = start
    private var raf: RandomAccessFile? = null
    private val streamKey = try { handleOf().infoHash().toHex() + ":" + map.fileIndex } catch (_: Throwable) { null }
    private val streamId = streamKey?.let { engine.newStream(it) } ?: 0L
    private var supersededAt = 0L
    /** Une lecture plus récente existe (VLC a sauté ailleurs) : celle-ci ne redemande plus son ancien endroit et, si elle attend encore 3 s plus tard, abandonne. */
    private fun superseded(): Boolean {
        if (streamKey == null || engine.isLatestStream(streamKey, streamId)) return false
        if (supersededAt == 0L) supersededAt = System.currentTimeMillis()
        return true
    }
    private fun abandoned(): Boolean = cancelled() || (superseded() && System.currentTimeMillis() - supersededAt > 3_000)
    private var onDisk = -1 // dernier morceau dont les octets sont confirmés sur le disque

    private fun open(): RandomAccessFile {
        raf?.let { return it }
        val until = System.currentTimeMillis() + 120_000
        while (!file.exists()) { // libtorrent crée le fichier à la première écriture
            if (cancelled() || System.currentTimeMillis() > until) throw IOException("Fichier introuvable")
            Thread.sleep(150)
        }
        return RandomAccessFile(file, "r").also { raf = it }
    }

    override fun read(): Int {
        val b = ByteArray(1)
        return if (read(b, 0, 1) <= 0) -1 else (b[0].toInt() and 0xFF)
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (pos > endInclusive) return -1
        if (len == 0) return 0
        onRead()
        val piece = map.pieceAt(pos)
        // Jamais plus d'un morceau à la fois : chacun est confirmé sur le disque avant d'être servi.
        val chunk = minOf(len.toLong(), endInclusive - pos + 1, 256L * 1024, map.pieceEnd(piece) - pos).toInt()
        engine.ensure(handleOf, map, pos, chunk, 150_000, { abandoned() }, { !superseded() })
        val f = open()
        if (piece != onDisk) { awaitOnDisk(f, piece); onDisk = piece }
        f.seek(pos)
        val n = f.read(b, off, chunk)
        if (n <= 0) throw IOException("Lecture impossible à la position $pos")
        pos += n
        return n
    }

    /**
     * Un morceau déclaré « reçu » n'est pas toujours déjà sur le disque (libtorrent l'écrit par blocs de 16 Kio, qui peuvent finir après) : le lire trop tôt
     * donne des zéros (artefacts dans la vidéo). On compare donc l'empreinte de ce qui est sur le disque à celle du torrent ; de vrais zéros passent tout de suite.
     * Un morceau partagé avec un fichier voisin ne peut pas être comparé ainsi : on demande alors à libtorrent de terminer ses écritures.
     */
    private fun awaitOnDisk(f: RandomAccessFile, piece: Int) {
        if (!map.canVerify(piece)) { engine.flushToDisk(handle, cancelled); return }
        val expected = map.ti.hashForPiece(piece).toHex()
        val until = System.currentTimeMillis() + 30_000
        while (sha1(f, map.pieceStart(piece), map.ti.pieceSize(piece)) != expected) {
            if (cancelled()) throw IOException("annulé")
            if (System.currentTimeMillis() > until) throw IOException("Le morceau $piece sur l'appareil ne correspond pas au torrent")
            Thread.sleep(100)
        }
    }

    private fun sha1(f: RandomAccessFile, start: Long, length: Int): String {
        val digest = MessageDigest.getInstance("SHA-1")
        val buf = ByteArray(minOf(length, 64 * 1024))
        f.seek(start)
        var left = length
        while (left > 0) {
            val n = f.read(buf, 0, minOf(left, buf.size))
            if (n <= 0) break // fichier pas encore assez long : l'empreinte ne correspondra pas
            digest.update(buf, 0, n)
            left -= n
        }
        return digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xFF) }
    }

    override fun available(): Int = 0
    override fun close() { try { raf?.close() } catch (_: Exception) { /* déjà fermé */ } }
}
