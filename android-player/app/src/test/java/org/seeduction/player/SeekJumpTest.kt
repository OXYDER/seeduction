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

    @After fun tearDown() { engine.stop(); seeder.stop() }

    @Test fun downloadFollowsAJumpInsteadOfFillingFromTheStart() {
        val handle = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort)))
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
        val handle = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort)))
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
}
