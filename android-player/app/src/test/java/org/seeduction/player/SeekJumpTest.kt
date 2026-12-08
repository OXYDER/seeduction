package org.seeduction.player

import org.junit.After
import org.junit.Assert.assertFalse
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
import java.util.Random

/**
 * Saut dans la vidéo : le téléchargement doit suivre la lecture (continuer à partir du nouvel endroit) au lieu de continuer à remplir le fichier depuis le début.
 * Fichier de 48 Mo, débit limité pour pouvoir observer l'ordre dans lequel les morceaux arrivent.
 */
class SeekJumpTest {
    @get:Rule val tmp = TemporaryFolder()

    private lateinit var torrent: ByteArray
    private lateinit var seeder: SessionManager
    private lateinit var engine: TorrentEngine
    private val seederPort = 48000 + Random().nextInt(2000)
    private val mb = 1024 * 1024

    @Before fun setUp() {
        val src = tmp.newFolder("src")
        val file = File(src, "video.mkv").also { it.writeBytes(ByteArray(48 * mb).also { b -> Random(7).nextBytes(b) }) }
        torrent = TorrentBuilder().path(file).pieceSize(256 * 1024).generate().entry().bencode()
        seeder = SessionManager()
        val sp = SettingsPack()
        sp.listenInterfaces("127.0.0.1:$seederPort")
        sp.isEnableDht = false
        sp.isEnableLsd = false
        seeder.start(SessionParams(sp))
        seeder.download(TorrentInfo(torrent), src)
        val hash = TorrentInfo(torrent).infoHash()
        val until = System.currentTimeMillis() + 60_000
        while (System.currentTimeMillis() < until && seeder.find(hash)?.status()?.isSeeding != true) Thread.sleep(200)
        assertTrue("le seeder n'est pas prêt", seeder.find(hash)?.status()?.isSeeding == true)
        engine = TorrentEngine(tmp.newFolder("dl"), tmp.newFolder("resume"))
        engine.start()
    }

    private var running: org.libtorrent4j.TorrentHandle? = null

    /** Le téléchargement limité est encore en cours à la fin d'un essai : on l'arrête proprement avant de fermer les sessions. */
    @After fun tearDown() {
        try { running?.pause(); Thread.sleep(500) } catch (_: Throwable) { /* déjà fermé */ }
        engine.stop(); seeder.stop()
    }

    @Test fun downloadFollowsAJumpInsteadOfFillingFromTheStart() {
        val handle = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort))).also { running = it }
        val map = FileMap(handle.torrentFile(), 0)
        handle.setDownloadLimit(3 * mb)
        engine.prioritize(handle, map, 0)
        Thread.sleep(500)
        engine.prioritize(handle, map, 20L * mb) // saut au milieu
        val end = map.pieceAt(44L * mb)
        val until = System.currentTimeMillis() + 60_000
        while (!handle.havePiece(end) && System.currentTimeMillis() < until) Thread.sleep(100)
        assertTrue("la suite de la lecture n'arrive pas", handle.havePiece(end))
        // Pendant ce temps, la zone sautée (entre le début et l'endroit visé) ne doit presque pas avoir avancé.
        val skipped = (map.pieceAt(4L * mb)..map.pieceAt(19L * mb))
        val got = skipped.count { handle.havePiece(it) }
        assertFalse("la zone sautée a été téléchargée ($got morceaux) avant la suite", got > 8)
    }

    @Test fun backwardJumpResumesFromTheNewPlace() {
        val handle = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort))).also { running = it }
        val map = FileMap(handle.torrentFile(), 0)
        handle.setDownloadLimit(3 * mb)
        engine.prioritize(handle, map, 30L * mb)
        Thread.sleep(500)
        engine.prioritize(handle, map, 10L * mb) // retour en arrière
        val end = map.pieceAt(34L * mb)
        val until = System.currentTimeMillis() + 60_000
        while (!handle.havePiece(end) && System.currentTimeMillis() < until) Thread.sleep(100)
        assertTrue("la suite de la lecture n'arrive pas", handle.havePiece(end))
    }

    /** Saut proche vers l'avant, dans la zone déjà demandée : le nouvel endroit passe avant ce qui a été sauté (dont les anciennes échéances, déjà dépassées, ne doivent plus doubler). */
    @Test fun closeJumpForwardServesTheNewPlaceFirst() {
        val handle = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort))).also { running = it }
        val map = FileMap(handle.torrentFile(), 0)
        handle.setDownloadLimit(3 * mb)
        engine.prioritize(handle, map, 20L * mb)
        Thread.sleep(300)
        engine.prioritize(handle, map, 24L * mb) // 4 Mo plus loin, avant que le premier endroit soit chargé
        val target = map.pieceAt(25L * mb)
        val until = System.currentTimeMillis() + 60_000
        while (!handle.havePiece(target) && System.currentTimeMillis() < until) Thread.sleep(50)
        assertTrue("le nouvel endroit n'arrive pas", handle.havePiece(target))
        val gap = (map.pieceAt(21L * mb)..map.pieceAt(23L * mb))
        val got = gap.count { handle.havePiece(it) }
        assertFalse("la partie sautée est arrivée avant le nouvel endroit ($got morceaux)", got > 3)
    }

    /** Une ancienne lecture de VLC, abandonnée par un saut mais toujours bloquée, ne redemande plus son endroit et finit par s'arrêter. */
    @Test fun anAbandonedReadStopsAndDoesNotCompete() {
        val handle = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort))).also { running = it }
        val map = FileMap(handle.torrentFile(), 0)
        handle.setDownloadLimit(2048) // presque rien n'arrive : la lecture reste bloquée
        val old = PieceInputStream(engine, handle, map, engine.fileOf(map), 40L * mb, map.size - 1) { false }
        var failed = false
        val t = Thread { try { old.read(ByteArray(1000)) } catch (_: java.io.IOException) { failed = true } }
        t.start()
        Thread.sleep(800)
        PieceInputStream(engine, handle, map, engine.fileOf(map), 5L * mb, map.size - 1) { false } // VLC a sauté ailleurs
        t.join(8_000)
        assertTrue("l'ancienne lecture ne s'est pas arrêtée", failed && !t.isAlive)
    }
}
