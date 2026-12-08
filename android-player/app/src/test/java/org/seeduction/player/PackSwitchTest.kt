package org.seeduction.player

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.TcpEndpoint
import org.libtorrent4j.TorrentBuilder
import org.libtorrent4j.TorrentInfo
import java.io.File
import java.io.InputStream
import java.util.Random

/**
 * Un pack de trois épisodes avec un seul partageur : on lit l'épisode 1, on l'arrête, puis on passe à l'épisode 2, comme le fait TorrentService.
 * Mesure combien de temps il faut pour avoir un pair connecté et recevoir le premier morceau de l'épisode suivant.
 */
class PackSwitchTest {
    @get:Rule val tmp = TemporaryFolder()

    private lateinit var seeder: SessionManager
    private lateinit var engine: TorrentEngine
    private lateinit var bytes: ByteArray
    private lateinit var contents: Map<String, ByteArray>
    private val seederPort = 48000 + Random().nextInt(2000)

    @Before fun setUp() {
        val src = tmp.newFolder("pack-src")
        val dir = File(src, "pack").also { it.mkdirs() }
        val random = Random(5)
        contents = listOf("e1.mkv", "e2.mkv", "e3.mkv").associateWith { name ->
            ByteArray(3_000_000).also { random.nextBytes(it); File(dir, name).writeBytes(it) }
        }
        bytes = TorrentBuilder().path(dir).pieceSize(256 * 1024).flags(TorrentBuilder.V1_ONLY).generate().entry().bencode()
        seeder = SessionManager()
        val sp = SettingsPack()
        sp.listenInterfaces("127.0.0.1:$seederPort")
        sp.isEnableDht = false
        sp.isEnableLsd = false
        seeder.start(SessionParams(sp))
        seeder.download(TorrentInfo(bytes), src)
        val hash = TorrentInfo(bytes).infoHash()
        val until = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < until && seeder.find(hash)?.status()?.isSeeding != true) Thread.sleep(200)
        assertTrue("le seeder n'est pas prêt", seeder.find(hash)?.status()?.isSeeding == true)
        engine = TorrentEngine(tmp.newFolder("dl"), tmp.newFolder("resume"))
        engine.start()
    }

    @After fun tearDown() { engine.stop(); seeder.stop() }

    private fun indexOf(name: String): Int { val f = TorrentInfo(bytes).files(); return (0 until f.numFiles()).first { f.fileName(it) == name } }

    private fun InputStream.readExactly(n: Int): ByteArray {
        val out = ByteArray(n); var off = 0
        while (off < n) { val r = read(out, off, n - off); if (r < 0) break; off += r }
        return out.copyOf(off)
    }

    /** Passe de l'épisode 1 à l'épisode 2 ; renvoie le temps (ms) avant d'avoir lu le début du 2. */
    private fun switchTime(keepConnected: Boolean): Long {
        val e1 = indexOf("e1.mkv"); val e2 = indexOf("e2.mkv")
        val h = engine.add(bytes, e1, listOf(TcpEndpoint("127.0.0.1", seederPort)))
        val m1 = FileMap(h.torrentFile(), e1)
        val t0 = System.currentTimeMillis()
        val first = PieceInputStream(engine, h, m1, engine.fileOf(m1), 0, 999_999) { false }.use { it.readExactly(1_000_000) }
        assertArrayEquals(contents.getValue("e1.mkv").copyOfRange(0, 1_000_000), first)
        println("PACK épisode 1 lu en " + (System.currentTimeMillis() - t0) + " ms, pairs " + h.status().numPeers())
        // fin de la lecture de l'épisode 1 (TorrentService.endPlayback) puis lecture de l'épisode 2 (TorrentService.addSession)
        engine.stopFile(h, m1, keepConnected)
        val began = System.currentTimeMillis()
        val h2 = engine.add(bytes, e2)
        engine.wake(h2)
        val m2 = FileMap(h2.torrentFile(), e2)
        println("PACK après add : pairs " + h2.status().numPeers() + " t=" + (System.currentTimeMillis() - began))
        val tp = Thread { while (!h2.havePiece(m2.firstPiece + 1)) Thread.sleep(20); println("PACK morceau 2 de l'épisode reçu à t=" + (System.currentTimeMillis() - began) + " pairs " + h2.status().numPeers()) }.also { it.start() }
        val got = PieceInputStream(engine, h2, m2, engine.fileOf(m2), 0, 999_999) { false }.use { it.readExactly(1_000_000) }
        assertArrayEquals(contents.getValue("e2.mkv").copyOfRange(0, 1_000_000), got)
        return System.currentTimeMillis() - began
    }

    @Test fun nextEpisodeStartsFastWhenTheConnectionIsKept() {
        val ms = switchTime(keepConnected = true)
        println("PACK épisode suivant (connexion gardée) : $ms ms")
        assertTrue("trop lent : $ms ms", ms < 2_000)
    }

    @Test fun nextEpisodeStartsFastWhenTheFileWasIgnoredFirst() {
        val ms = switchTime(keepConnected = false)
        println("PACK épisode suivant (fichier ignoré d'abord) : $ms ms")
        assertTrue("trop lent : $ms ms", ms < 2_000)
    }

    /** Un titre préchargé en silence (débit limité) est repris tel quel par la vraie lecture, sans limite de débit. */
    @Test fun aWarmedTorrentIsAdoptedWithoutTheSpeedLimit() {
        val e1 = indexOf("e1.mkv")
        val warm = engine.add(bytes, e1, listOf(TcpEndpoint("127.0.0.1", seederPort)))
        warm.downloadLimit = 1_000_000
        val played = engine.add(bytes, e1)
        org.junit.Assert.assertEquals(0, played.downloadLimit)
        org.junit.Assert.assertTrue(played.isValid)
    }

    private fun readStart(h: org.libtorrent4j.TorrentHandle, name: String): Long {
        val idx = indexOf(name)
        val m = FileMap(h.torrentFile(), idx)
        val began = System.currentTimeMillis()
        val got = PieceInputStream(engine, h, m, engine.fileOf(m), 0, 999_999) { false }.use { it.readExactly(1_000_000) }
        val want = contents.getValue(name).copyOfRange(0, 1_000_000)
        val bad = (0 until 1_000_000).firstOrNull { got[it] != want[it] }
        println("PACK octets différents dès " + bad + " ; fichiers : " + File(tmp.root, "dl").walkTopDown().filter { it.isFile }.joinToString { it.name + "=" + it.length() })
        assertArrayEquals(want, got)
        return System.currentTimeMillis() - began
    }

    /** Le torrent a été mis en pause entre-temps (partage arrêté, fin du maintien) : l'épisode suivant le relance. */
    @Test fun nextEpisodeAfterAPauseStartsFast() {
        val e1 = indexOf("e1.mkv"); val e2 = indexOf("e2.mkv")
        val h = engine.add(bytes, e1, listOf(TcpEndpoint("127.0.0.1", seederPort)))
        println("PACK pause : épisode 1 en " + readStart(h, "e1.mkv") + " ms")
        engine.stopFile(h, FileMap(h.torrentFile(), e1), keepConnected = false)
        engine.setRunning(h, false, 0)
        Thread.sleep(1500)
        val h2 = engine.add(bytes, e2)
        engine.wake(h2)
        val ms = readStart(h2, "e2.mkv")
        println("PACK épisode suivant après une pause : $ms ms")
        assertTrue("trop lent : $ms ms", ms < 4_000)
    }

    /** L'application a été fermée puis rouverte (données de reprise) : on reprend l'épisode 2 d'un pack dont l'épisode 1 était complet. */
    @Test fun nextEpisodeAfterARestartStartsFast() {
        val e1 = indexOf("e1.mkv"); val e2 = indexOf("e2.mkv")
        val peer = listOf(TcpEndpoint("127.0.0.1", seederPort))
        val h = engine.add(bytes, e1, peer)
        val m1 = FileMap(h.torrentFile(), e1)
        val until = System.currentTimeMillis() + 20_000
        while (!engine.stats(h, m1, false).finished && System.currentTimeMillis() < until) Thread.sleep(100)
        engine.stopFile(h, m1)
        engine.saveResume(h)
        val saved = File(tmp.root, "resume")
        Thread.sleep(1500)
        val dl = File(tmp.root, "dl"); val rs = File(tmp.root, "resume")
        engine.stop()
        engine = TorrentEngine(dl, rs)
        engine.start()
        val began = System.currentTimeMillis()
        val h2 = engine.add(bytes, e2, peer)
        val ms = readStart(h2, "e2.mkv")
        println("PACK épisode 2 après redémarrage : $ms ms (total " + (System.currentTimeMillis() - began) + " ms)")
        assertTrue("trop lent : $ms ms", ms < 4_000)
    }

    /** Même chose à l'envers : l'épisode 2 a été regardé en entier, redémarrage, puis on revient à la fin de l'épisode 1 (son dernier morceau est partagé avec le début du 2). */
    @Test fun previousEpisodeTailAfterARestartIsNotEmpty() {
        val e1 = indexOf("e1.mkv"); val e2 = indexOf("e2.mkv")
        val peer = listOf(TcpEndpoint("127.0.0.1", seederPort))
        val h = engine.add(bytes, e2, peer)
        val m2 = FileMap(h.torrentFile(), e2)
        val until = System.currentTimeMillis() + 20_000
        while (!engine.stats(h, m2, false).finished && System.currentTimeMillis() < until) Thread.sleep(100)
        engine.saveResume(h)
        Thread.sleep(1500)
        val dl = File(tmp.root, "dl"); val rs = File(tmp.root, "resume")
        engine.stop()
        engine = TorrentEngine(dl, rs)
        engine.start()
        val h1 = engine.add(bytes, e1, peer)
        val m1 = FileMap(h1.torrentFile(), e1)
        val got = PieceInputStream(engine, h1, m1, engine.fileOf(m1), m1.size - 200_000, m1.size - 1) { false }.use { it.readExactly(200_000) }
        assertArrayEquals(contents.getValue("e1.mkv").copyOfRange(2_800_000, 3_000_000), got)
    }
}
