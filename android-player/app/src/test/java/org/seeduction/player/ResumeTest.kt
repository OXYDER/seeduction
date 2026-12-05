package org.seeduction.player

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.libtorrent4j.SessionManager
import org.libtorrent4j.SessionParams
import org.libtorrent4j.SettingsPack
import org.libtorrent4j.TorrentBuilder
import org.libtorrent4j.TorrentInfo
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.Collections
import java.util.Random
import kotlin.concurrent.thread

/** Reprise de bout en bout : vrai moteur, vrai client d'annonce, faux tracker et seeder local sur le PC. */
class ResumeTest {
    @get:Rule val tmp = TemporaryFolder()

    private lateinit var torrent: ByteArray
    private lateinit var seeder: SessionManager
    private lateinit var engine: TorrentEngine
    private lateinit var server: ServerSocket
    private val seederPort = 44000 + Random().nextInt(1500)
    private val announces = Collections.synchronizedList(mutableListOf<String>())
    private val began = System.currentTimeMillis()

    @Before fun setUp() {
        val src = tmp.newFolder("src")
        val data = ByteArray(40 * 1024 * 1024).also { Random(42).nextBytes(it) }
        val file = File(src, "video.mkv").also { it.writeBytes(data) }
        torrent = TorrentBuilder().path(file).pieceSize(256 * 1024).generate().entry().bencode()
        seeder = SessionManager()
        val sp = SettingsPack()
        sp.listenInterfaces("127.0.0.1:$seederPort")
        sp.isEnableDht = false
        sp.isEnableLsd = false
        seeder.start(SessionParams(sp))
        seeder.download(TorrentInfo(torrent), src)
        val until = System.currentTimeMillis() + 30_000
        while (seeder.find(TorrentInfo(torrent).infoHash())?.status()?.isSeeding != true && System.currentTimeMillis() < until) Thread.sleep(200)

        server = ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"))
        thread(isDaemon = true) {
            while (!server.isClosed) {
                try {
                    server.accept().use { s ->
                        val line = s.getInputStream().bufferedReader().readLine() ?: return@use
                        val q = line.substringAfter('?').substringBefore(' ').split('&').associate { it.substringBefore('=') to it.substringAfter('=') }
                        log("annonce event=${q["event"] ?: "-"} downloaded=${q["downloaded"]} left=${q["left"]}")
                        val body = ByteArrayOutputStream()
                        body.write("d8:intervali1800e5:peers6:".toByteArray())
                        body.write(byteArrayOf(127, 0, 0, 1, (seederPort shr 8).toByte(), (seederPort and 0xff).toByte()))
                        body.write("e".toByteArray())
                        s.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size()}\r\nConnection: close\r\n\r\n".toByteArray() + body.toByteArray())
                        s.getOutputStream().flush()
                    }
                } catch (_: Exception) { /* serveur fermé */ }
            }
        }
        engine = TorrentEngine(tmp.newFolder("dl"), tmp.newFolder("resume"))
        engine.start()
    }

    @After fun tearDown() {
        engine.stop()
        seeder.stop()
        server.close()
    }

    private fun log(line: String) {
        val full = "%6.1f s  %s".format((System.currentTimeMillis() - began) / 1000.0, line)
        announces.add(full)
        println(full)
    }

    private fun waitFor(what: String, seconds: Int = 30, done: () -> Boolean) {
        val until = System.currentTimeMillis() + seconds * 1000
        while (!done() && System.currentTimeMillis() < until) Thread.sleep(100)
        assertTrue(what, done())
    }

    private fun announceBase() = "http://127.0.0.1:${server.localPort}/pk/announce?stream=1"

    private fun lefts(event: String) = synchronized(announces) { announces.filter { "event=$event " in it }.map { it.substringAfter("left=").trim().toLong() } }

    private fun count() = synchronized(announces) { announces.count { "annonce" in it } }

    /** Quitter avant la fin puis reprendre : les données repartent, le site n'est jamais informé qu'« il ne reste rien », et aucune annonce de trop. */
    @Test fun stopThenResume() {
        val handle = engine.add(torrent, 0)
        handle.downloadLimit = 1024 * 1024
        val map = FileMap(handle.torrentFile(), 0)
        fun done() = handle.fileProgress()[0]
        engine.ensureTracker(handle, announceBase())
        engine.primePrebuffer(handle, map)
        waitFor("rien reçu au premier lancement") { done() > 4 * 1024 * 1024 }

        engine.stopFile(handle, map)
        engine.setRunning(handle, false, 0)
        waitFor("pas d'annonce d'arrêt") { lefts("stopped").isNotEmpty() }
        assertTrue("arrêt annoncé comme complet", lefts("stopped").all { it > 0 })

        val atResume = done()
        engine.startFile(handle, map)
        engine.setRunning(handle, true, 0)
        engine.wake(handle)
        waitFor("rien ne repart après la reprise") { done() > atResume + 1024 * 1024 }
        waitFor("pas d'annonce de reprise") { lefts("started").size >= 2 }
        assertTrue("reprise annoncée comme complète", lefts("started").all { it > 0 })

        // arrêt et reprise dans la même seconde
        engine.stopFile(handle, map)
        engine.setRunning(handle, false, 0)
        engine.startFile(handle, map)
        engine.setRunning(handle, true, 0)
        engine.wake(handle)
        val before = done()
        waitFor("rien ne repart après une pause très brève") { done() > before + 1024 * 1024 }

        // une demande d'annonce faite juste après une annonce réussie n'en ajoute pas une deuxième plus tard
        val sent = count()
        Thread.sleep(((System.getenv("ATTENTE_ANNONCE") ?: "3").toLong()) * 1000)
        assertEquals("annonce de trop", sent, count())
        synchronized(announces) { announces.forEach { println(it) } }
    }

    /** Pack d'épisodes : ce qui manque est celui de l'épisode demandé, même arrêté, et pas ceux qu'on ne télécharge pas. */
    @Test fun bytesLeftFollowsTheRequestedEpisode() {
        val dir = File(tmp.newFolder("pack-src"), "pack").also { it.mkdirs() }
        File(dir, "e1.mkv").writeBytes(ByteArray(1_000_000) { 1 })
        File(dir, "e2.mkv").writeBytes(ByteArray(2_000_000) { 2 })
        val bytes = TorrentBuilder().path(dir).pieceSize(256 * 1024).flags(TorrentBuilder.V1_ONLY).generate().entry().bencode()
        val files = TorrentInfo(bytes).files()
        fun index(name: String) = (0 until files.numFiles()).first { files.fileName(it) == name }
        val handle = engine.add(bytes, index("e2.mkv"))
        assertEquals(2_000_000L, engine.bytesLeft(handle))
        engine.add(bytes, index("e1.mkv"))
        assertEquals(1_000_000L, engine.bytesLeft(handle))
        engine.stopFile(handle, FileMap(handle.torrentFile(), index("e1.mkv")))
        assertEquals(1_000_000L, engine.bytesLeft(handle))
    }

    /** Quitté avant que la fin du fichier soit là : à la reprise, elle redevient prioritaire (sinon, en ordre, elle arriverait en dernier). */
    @Test fun endOfFileComesBackFirstAfterStop() {
        val handle = engine.add(torrent, 0)
        handle.downloadLimit = 1024 * 1024
        val map = FileMap(handle.torrentFile(), 0)
        engine.stopFile(handle, map)
        engine.setRunning(handle, false, 0)
        Thread.sleep(500)
        assertTrue(engine.bytesLeft(handle) > 0)
        engine.startFile(handle, map)
        engine.primePrebuffer(handle, map)
        engine.setRunning(handle, true, 0)
        engine.connectPeer(handle, "127.0.0.1", seederPort)
        waitFor("début et fin du fichier non prêts après la reprise", 20) { engine.prebuffer(handle, map) >= 0.999f }
    }
}
