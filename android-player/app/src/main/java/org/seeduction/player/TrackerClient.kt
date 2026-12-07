package org.seeduction.player

import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** Réponse d'un tracker : intervalle demandé, pairs (IPv4 + IPv6) ou raison de l'échec. */
class AnnounceReply(val interval: Int, val peers: List<Pair<String, Int>>, val failure: String?, val complete: Int, val incomplete: Int)

/** Décodeur bencode minimal (entiers, chaînes d'octets, listes, dictionnaires) : juste ce qu'il faut pour lire la réponse d'un tracker. */
object Bencode {
    fun decode(data: ByteArray): Any? = Reader(data).read()

    private class Reader(val d: ByteArray) {
        var i = 0
        fun read(): Any? {
            if (i >= d.size) throw IllegalArgumentException("réponse tronquée")
            return when (val c = d[i].toInt().toChar()) {
                'i' -> { i++; val e = indexOf('e'); val n = String(d, i, e - i, Charsets.ISO_8859_1).toLong(); i = e + 1; n }
                'l' -> { i++; val out = mutableListOf<Any?>(); while (peek() != 'e') out.add(read()); i++; out }
                'd' -> { i++; val out = linkedMapOf<String, Any?>(); while (peek() != 'e') { val k = bytes(); out[String(k, Charsets.ISO_8859_1)] = read() }; i++; out }
                in '0'..'9' -> bytes()
                else -> throw IllegalArgumentException("octet inattendu « $c »")
            }
        }
        fun peek(): Char { if (i >= d.size) throw IllegalArgumentException("réponse tronquée"); return d[i].toInt().toChar() }
        fun indexOf(ch: Char): Int { var j = i; while (j < d.size && d[j].toInt().toChar() != ch) j++; if (j >= d.size) throw IllegalArgumentException("réponse tronquée"); return j }
        fun bytes(): ByteArray {
            val colon = indexOf(':')
            val len = String(d, i, colon - i, Charsets.ISO_8859_1).toInt()
            val start = colon + 1
            if (len < 0 || start + len > d.size) throw IllegalArgumentException("réponse tronquée")
            i = start + len
            return d.copyOfRange(start, start + len)
        }
    }
}

object TrackerWire {
    /** Pourcentage-encodage d'un identifiant de 20 octets (info_hash donné en hexadécimal). */
    fun encodeHash(hex: String): String {
        val sb = StringBuilder()
        for (k in 0 until hex.length / 2) sb.append('%').append(hex.substring(k * 2, k * 2 + 2).uppercase())
        return sb.toString()
    }

    /** Adresse complète d'une annonce (le .torrent du site contient déjà « ?stream=1 »). */
    fun announceUrl(base: String, infoHashHex: String, peerId: String, port: Int, uploaded: Long, downloaded: Long, left: Long, event: String?): String {
        val sep = if (base.contains('?')) '&' else '?'
        val sb = StringBuilder(base).append(sep)
            .append("info_hash=").append(encodeHash(infoHashHex))
            .append("&peer_id=").append(peerId)
            .append("&port=").append(port)
            .append("&uploaded=").append(uploaded).append("&downloaded=").append(downloaded).append("&left=").append(left)
            .append("&compact=1&numwant=60")
        if (event != null) sb.append("&event=").append(event)
        return sb.toString()
    }

    fun parse(body: ByteArray): AnnounceReply {
        @Suppress("UNCHECKED_CAST")
        val dict = Bencode.decode(body) as? Map<String, Any?> ?: throw IllegalArgumentException("réponse du tracker illisible")
        val failure = (dict["failure reason"] as? ByteArray)?.let { String(it, Charsets.UTF_8) }
        val peers = mutableListOf<Pair<String, Int>>()
        when (val p = dict["peers"]) {
            is ByteArray -> compact(p, 4, peers)
            is List<*> -> p.forEach { e -> (e as? Map<*, *>)?.let { m ->
                val ip = (m["ip"] as? ByteArray)?.let { String(it, Charsets.UTF_8) }; val port = (m["port"] as? Long)?.toInt()
                if (ip != null && port != null) peers.add(ip to port)
            } }
        }
        (dict["peers6"] as? ByteArray)?.let { compact(it, 16, peers) }
        return AnnounceReply(
            interval = ((dict["interval"] as? Long) ?: 1800L).toInt(), peers = peers, failure = failure,
            complete = ((dict["complete"] as? Long) ?: 0L).toInt(), incomplete = ((dict["incomplete"] as? Long) ?: 0L).toInt(),
        )
    }

    private fun compact(b: ByteArray, ipLen: Int, out: MutableList<Pair<String, Int>>) {
        val step = ipLen + 2
        var o = 0
        while (o + step <= b.size) {
            val addr = InetAddress.getByAddress(b.copyOfRange(o, o + ipLen)).hostAddress ?: ""
            val port = ((b[o + ipLen].toInt() and 0xff) shl 8) or (b[o + ipLen + 1].toInt() and 0xff)
            if (port in 1..65535 && addr.isNotEmpty()) out.add(addr to port)
            o += step
        }
    }

    /** « -LT2000-xxxxxxxxxxxx » : le tracker du site n'impose rien au lecteur (annonces marquées lecteur), mais le format classique évite tout doute. */
    fun newPeerId(): String {
        val chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        val r = java.security.SecureRandom()
        return "-LT2000-" + (1..12).map { chars[r.nextInt(chars.length)] }.joinToString("")
    }
}

/**
 * Annonces au tracker faites par l'application elle-même (HTTPS d'Android, qui connaît les certificats du téléphone) : sur certains appareils et émulateurs
 * (BlueStacks) le moteur de téléchargement n'arrive pas à ouvrir la connexion sécurisée vers le tracker et ne trouvait donc jamais de pairs.
 * Les pairs reçus sont donnés au moteur, qui s'y connecte lui-même.
 */
class TrackerClient(private val engine: TorrentEngine) {
    private val peerId = TrackerWire.newPeerId()
    private val jobs = ConcurrentHashMap<String, Job>()
    private val status = ConcurrentHashMap<String, String>()
    /** Les derniers partageurs donnés par le tracker : on peut s'y reconnecter sans rien lui redemander. */
    private val lastPeers = ConcurrentHashMap<String, List<Pair<String, Int>>>()
    private val lastSuccess = ConcurrentHashMap<String, Long>()
    /** Torrents pour lesquels on veut une annonce sans attendre l'intervalle du tracker. */
    private val refreshes: MutableSet<String> = java.util.Collections.newSetFromMap(ConcurrentHashMap<String, Boolean>())
    /**
     * Compteurs au début de la session d'annonce (envoyé, reçu). Le tracker compte depuis « started » : lui redonner les totaux gardés dans les données de reprise
     * ferait recompter à chaque réouverture ce qui l'a déjà été.
     */
    private val bases = ConcurrentHashMap<String, Pair<Long, Long>>()

    fun statusOf(hash: String): String? = status[hash]

    /** Redonne au moteur les partageurs connus ; renvoie combien. */
    fun reconnect(h: org.libtorrent4j.TorrentHandle): Int {
        val hash = try { h.infoHash().toHex() } catch (_: Throwable) { return 0 }
        return (lastPeers[hash] ?: engine.knownPeers(hash).takeIf { it.isNotEmpty() })?.count { engine.connectPeer(h, it.first, it.second) } ?: 0
    }

    /** Demande une annonce sans attendre l'intervalle du tracker, mais jamais à moins de deux minutes de la précédente : le site n'est pas sollicité pour rien. */
    fun refresh(hash: String) { if (System.currentTimeMillis() - (lastSuccess[hash] ?: 0L) >= 125_000) refreshes.add(hash) }

    private fun url(h: org.libtorrent4j.TorrentHandle, hash: String, base: String, event: String?): String {
        val st = h.status()
        val from = bases[hash] ?: (st.allTimeUpload() to st.allTimeDownload())
        return TrackerWire.announceUrl(base, hash, peerId, engine.listenPort(), (st.allTimeUpload() - from.first).coerceAtLeast(0), (st.allTimeDownload() - from.second).coerceAtLeast(0),
            engine.bytesLeft(h), event)
    }

    fun start(h: org.libtorrent4j.TorrentHandle, base: String) {
        val hash = h.infoHash().toHex()
        if (jobs[hash]?.isActive == true) { return }
        jobs[hash] = AppScope.scope.launch {
            var event: String? = "started"
            var fresh = true // la prochaine annonce ouvre une session : les compteurs repartent de zéro
            var failures = 0
            while (isActive) {
                var wait = 1800
                // Partage en pause : on se retire de la liste des pairs (sinon le site nous compterait comme un seeder qui ne répond pas) et on attend la reprise.
                if (engine.isMuted(hash)) {
                    if (!fresh) {
                        try { fetch(url(h, hash, base, "stopped")) } catch (_: Exception) { /* le tracker oubliera de lui-même */ }
                        event = "started"; fresh = true
                    }
                    delay(1000)
                    continue
                }
                // Pendant la vérification du disque, ce qui reste à recevoir est faux : on attend.
                if (engine.isChecking(h)) { delay(1000); continue }
                try {
                    if (fresh) { val st = h.status(); bases[hash] = st.allTimeUpload() to st.allTimeDownload(); fresh = false }
                    val reply = fetch(url(h, hash, base, event))
                    if (reply.failure != null) throw IllegalStateException("le tracker refuse : " + reply.failure)
                    failures = 0
                    event = null
                    lastPeers[hash] = reply.peers
                    engine.savePeers(hash, reply.peers)
                    lastSuccess[hash] = System.currentTimeMillis()
                    refreshes.remove(hash) // une demande en attente est satisfaite par cette annonce
                    for ((ip, port) in reply.peers) engine.connectPeer(h, ip, port)
                    status[hash] = "annonce OK : " + reply.peers.size + " pair(s) reçu(s), " + reply.complete + " seeder(s) / " + reply.incomplete + " leecher(s) selon le tracker"
                    Journal.log("tracker : " + status[hash])
                    // Sans aucun pair, on réessaie assez vite (sans passer sous 2 minutes : le tracker y verrait un abus).
                    wait = if (reply.peers.isEmpty()) 125 else reply.interval.coerceIn(125, 1800)
                } catch (e: Exception) {
                    failures++
                    val why = e.javaClass.simpleName + (e.message?.let { " : $it" } ?: "")
                    status[hash] = "annonce en échec ($failures) : $why"
                    Journal.log("tracker : " + status[hash])
                    wait = minOf(300, 30 * failures)
                }
                var waited = 0
                fun asked() = waited >= 20 && hash in refreshes
                while (waited < wait && !engine.isMuted(hash) && !asked()) { delay(1000); waited++ }
                refreshes.remove(hash)
            }
        }
    }

    /** Dit au tracker qu'on quitte le torrent (il oublie notre adresse tout de suite). */
    fun stop(h: org.libtorrent4j.TorrentHandle, base: String?) {
        val hash = try { h.infoHash().toHex() } catch (_: Throwable) { return }
        jobs.remove(hash)?.cancel()
        status.remove(hash); lastPeers.remove(hash); lastSuccess.remove(hash); refreshes.remove(hash)
        // L'adresse est composée tout de suite : le torrent va être retiré du moteur.
        val goodbye = if (base == null) null else try { url(h, hash, base, "stopped") } catch (_: Throwable) { null }
        bases.remove(hash)
        if (goodbye == null) return
        AppScope.scope.launch { try { fetch(goodbye) } catch (_: Throwable) { /* pas grave : le tracker oubliera de lui-même */ } }
    }

    private fun fetch(url: String): AnnounceReply {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000; c.readTimeout = 20_000
            c.setRequestProperty("User-Agent", "Seeduction-Android/" + Config.APP_VERSION)
            val code = c.responseCode
            val body = (if (code in 200..299) c.inputStream else c.errorStream)?.use { it.readBytes() } ?: ByteArray(0)
            if (body.isEmpty()) throw IllegalStateException("HTTP $code sans réponse")
            return TrackerWire.parse(body)
        } finally { c.disconnect() }
    }
}
