package org.seeduction.player

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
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
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.util.Random
import kotlin.concurrent.thread

/**
 * Essai du vrai moteur sur le PC : un seeder local (libtorrent) partage un fichier de 8 Mo, le lecteur le télécharge et le sert par morceaux (lecture au milieu, à la fin, par HTTP avec Range)
 * exactement comme VLC le demandera sur le téléphone. Vérifie que chaque octet lu est le bon et que les zones demandées sont téléchargées en priorité.
 */
class StreamingTest {
    @get:Rule val tmp = TemporaryFolder()

    private lateinit var data: ByteArray
    private lateinit var torrent: ByteArray
    private lateinit var seeder: SessionManager
    private lateinit var engine: TorrentEngine
    private lateinit var downloads: File
    private lateinit var resumes: File
    private val seederPort = 46000 + Random().nextInt(2000)

    @Before fun setUp() {
        val src = tmp.newFolder("src")
        data = ByteArray(8 * 1024 * 1024).also { Random(42).nextBytes(it) }
        val file = File(src, "video.mkv").also { it.writeBytes(data) }
        torrent = TorrentBuilder().path(file).pieceSize(256 * 1024).generate().entry().bencode()

        seeder = SessionManager()
        val sp = SettingsPack()
        sp.listenInterfaces("127.0.0.1:$seederPort")
        sp.isEnableDht = false
        sp.isEnableLsd = false
        seeder.start(SessionParams(sp))
        seed(torrent, src)

        downloads = tmp.newFolder("dl")
        resumes = tmp.newFolder("resume")
        engine = TorrentEngine(downloads, resumes)
        engine.start()
    }

    /** Le seeder vérifie son fichier avant de pouvoir le partager. */
    private fun seed(bytes: ByteArray, parent: File) {
        seeder.download(TorrentInfo(bytes), parent)
        val hash = TorrentInfo(bytes).infoHash()
        val until = System.currentTimeMillis() + 30_000
        while (System.currentTimeMillis() < until) {
            val h = seeder.find(hash)
            if (h != null && h.isValid && h.status().isSeeding) break
            Thread.sleep(200)
        }
        assertTrue("le seeder n'est pas prêt", seeder.find(hash)?.status()?.isSeeding == true)
    }

    @After fun tearDown() {
        engine.stop()
        seeder.stop()
    }

    private fun add() = engine.add(torrent, 0, listOf(TcpEndpoint("127.0.0.1", seederPort)))

    private fun InputStream.readExactly(n: Int): ByteArray {
        val out = ByteArray(n)
        var off = 0
        while (off < n) {
            val r = read(out, off, n - off)
            if (r < 0) break
            off += r
        }
        return out.copyOf(off)
    }

    @Test fun readsTheMiddleOfTheFileFirst() {
        val handle = add()
        val map = FileMap(handle.torrentFile(), 0)
        assertEquals(8L * 1024 * 1024, map.size)
        // la fin du fichier avant son début : la lecture au milieu / à la fin doit marcher sans avoir tout téléchargé
        val tail = PieceInputStream(engine, handle, map, engine.fileOf(map), map.size - 100_000, map.size - 1) { false }.use { it.readExactly(100_000) }
        assertArrayEquals(data.copyOfRange(data.size - 100_000, data.size), tail)
        val mid = PieceInputStream(engine, handle, map, engine.fileOf(map), 3_000_000, 3_999_999) { false }.use { it.readExactly(1_000_000) }
        assertArrayEquals(data.copyOfRange(3_000_000, 4_000_000), mid)
    }

    @Test fun prebufferBecomesReady() {
        val handle = add()
        val map = FileMap(handle.torrentFile(), 0)
        engine.primePrebuffer(handle, map)
        val until = System.currentTimeMillis() + 30_000
        while (engine.prebuffer(handle, map) < 0.999f && System.currentTimeMillis() < until) Thread.sleep(200)
        assertTrue("tampon de départ non prêt", engine.prebuffer(handle, map) >= 0.999f)
    }

    private fun waitFor(what: String, seconds: Int = 30, done: () -> Boolean) {
        val until = System.currentTimeMillis() + seconds * 1000
        while (!done() && System.currentTimeMillis() < until) Thread.sleep(100)
        assertTrue(what, done())
    }

    /** Réouverture de l'application : le partage reprend avec les données enregistrées, sans seeder et sans rien retélécharger. */
    @Test fun sharingResumesAfterRestartWithoutDownloadingAgain() {
        val handle = add()
        waitFor("fichier non téléchargé") { engine.stats(handle, FileMap(handle.torrentFile(), 0), false).finished }
        val hash = handle.infoHash().toHex()
        engine.saveResume(handle)
        val saved = File(resumes, "$hash.resume")
        waitFor("données de reprise non écrites") { saved.exists() && saved.length() > 0 }
        engine.stop()
        seeder.stop()

        engine = TorrentEngine(downloads, resumes)
        engine.start()
        val again = engine.add(torrent, 0)
        val map = FileMap(again.torrentFile(), 0)
        waitFor("le fichier n'est pas reconnu comme complet") { !engine.isChecking(again) && engine.stats(again, map, false).finished }
        assertEquals(0L, again.status().totalPayloadDownload())
        assertArrayEquals(data, engine.fileOf(map).readBytes())
    }

    /** Une pause de l'application tient (libtorrent ne relance pas tout seul) et le retrait garde le fichier. */
    @Test fun pauseStaysAndRemoveKeepsTheFile() {
        val handle = add()
        val map = FileMap(handle.torrentFile(), 0)
        waitFor("fichier non téléchargé") { engine.stats(handle, map, false).finished }
        val hash = handle.infoHash().toHex()
        engine.setRunning(handle, false, 0)
        Thread.sleep(1500)
        assertTrue(engine.isMuted(hash))
        assertTrue("la pause n'a pas tenu", handle.status().flags().and_(org.libtorrent4j.TorrentFlags.PAUSED).non_zero())
        engine.setRunning(handle, true, 384 * 1024)
        waitFor("pas reparti") { !handle.status().flags().and_(org.libtorrent4j.TorrentFlags.PAUSED).non_zero() }
        assertEquals(384 * 1024, handle.uploadLimit)
        engine.remove(handle)
        assertTrue(engine.find(hash) == null)
        assertTrue(engine.fileOf(map).exists())
    }

    private fun writeAt(file: File, pos: Long, bytes: ByteArray) = RandomAccessFile(file, "rw").use { it.seek(pos); it.write(bytes) }

    /** libtorrent peut annoncer un morceau reçu avant la fin de son écriture : on l'imite en effaçant une zone à cheval sur deux morceaux, réécrite un peu après. */
    @Test fun waitsForBytesNotYetOnDisk() {
        val handle = add()
        val map = FileMap(handle.torrentFile(), 0)
        waitFor("fichier non téléchargé") { engine.stats(handle, map, false).finished }
        val file = engine.fileOf(map)
        waitFor("fichier pas entièrement écrit") { file.readBytes().contentEquals(data) }
        val hole = 8 * 256 * 1024 // début du 9e morceau
        writeAt(file, hole.toLong(), ByteArray(32 * 1024))
        val late = thread { Thread.sleep(700); writeAt(file, hole.toLong(), data.copyOfRange(hole, hole + 32 * 1024)) }
        val got = PieceInputStream(engine, handle, map, file, 2_000_000, 2_299_999) { false }.use { it.readExactly(300_000) }
        late.join()
        assertArrayEquals(data.copyOfRange(2_000_000, 2_300_000), got)
    }

    /** Un fichier qui contient réellement de longues zones de zéros se lit sans attente. */
    @Test fun realZerosAreServedWithoutDelay() {
        val src = tmp.newFolder("zeros")
        val content = ByteArray(4 * 1024 * 1024).also { Random(7).nextBytes(it); it.fill(0, 500_000, 3_500_000) }
        val file = File(src, "zeros.mkv").also { it.writeBytes(content) }
        val bytes = TorrentBuilder().path(file).pieceSize(256 * 1024).generate().entry().bencode()
        seed(bytes, src)
        val handle = engine.add(bytes, 0, listOf(TcpEndpoint("127.0.0.1", seederPort)))
        val map = FileMap(handle.torrentFile(), 0)
        waitFor("fichier non téléchargé") { engine.stats(handle, map, false).finished }
        val began = System.currentTimeMillis()
        val got = PieceInputStream(engine, handle, map, engine.fileOf(map), 0, map.size - 1) { false }.use { it.readExactly(content.size) }
        val took = System.currentTimeMillis() - began
        assertArrayEquals(content, got)
        assertTrue("lecture ralentie par les zéros : $took ms", took < 2_000)
    }

    /** Pack de plusieurs fichiers : le premier et le dernier morceau d'un épisode contiennent aussi des octets de ses voisins. */
    @Test fun readsAFileWhosePiecesAreSharedWithItsNeighbours() {
        val src = tmp.newFolder("pack-src")
        val dir = File(src, "pack").also { it.mkdirs() }
        val random = Random(11)
        val contents = listOf("e1.mkv", "e2.mkv", "e3.mkv").associateWith { name ->
            ByteArray(1_000_000 + random.nextInt(500_000)).also { random.nextBytes(it); File(dir, name).writeBytes(it) }
        }
        // v1 seul, comme les torrents sans remplissage : les fichiers ne commencent pas sur une frontière de morceau
        val bytes = TorrentBuilder().path(dir).pieceSize(256 * 1024).flags(TorrentBuilder.V1_ONLY).generate().entry().bencode()
        seed(bytes, src)
        val files = TorrentInfo(bytes).files()
        val index = (0 until files.numFiles()).first { files.fileName(it) == "e2.mkv" }
        val handle = engine.add(bytes, index, listOf(TcpEndpoint("127.0.0.1", seederPort)))
        val map = FileMap(handle.torrentFile(), index)
        assertTrue("le premier morceau devrait être partagé", !map.canVerify(map.firstPiece))
        assertTrue("le dernier morceau devrait être partagé", !map.canVerify(map.lastPiece))
        assertTrue(map.canVerify(map.firstPiece + 1))
        val content = contents.getValue("e2.mkv")
        val began = System.currentTimeMillis()
        val got = PieceInputStream(engine, handle, map, engine.fileOf(map), 0, map.size - 1) { false }.use { it.readExactly(content.size) }
        assertArrayEquals(content, got)
        // l'écriture confirmée par libtorrent arrive tout de suite (pas le délai de secours de 10 s par morceau partagé)
        assertTrue("confirmation d'écriture non reçue", System.currentTimeMillis() - began < 9_000)
    }

    @Test fun servesRangesOverHttpLikeVlc() {
        val handle = add()
        val map = FileMap(handle.torrentFile(), 0)
        val info = SessionInfo(id = "t1", infoHash = handle.infoHash().toHex(), name = "video.mkv", torrentId = "x", fileIndex = 0, coverImage = null, passkey = null, addedAt = 0)
        val entry = Entry(info, handle, map)
        val source = object : StreamSource {
            override fun streamEntry(id: String) = if (id == "t1") entry else null
            override fun openStream(entry: Entry, start: Long, end: Long): InputStream {
                engine.prioritize(entry.handle, entry.map, start)
                return PieceInputStream(engine, entry.handle, entry.map, engine.fileOf(entry.map), start, end) { entry.closed }
            }
        }
        val server = StreamServer(source)
        server.start(60_000, false)
        try {
            val base = "http://127.0.0.1:${server.listeningPort}/stream/t1"
            fun get(range: String?): Pair<HttpURLConnection, ByteArray> {
                val c = URL(base).openConnection() as HttpURLConnection
                if (range != null) c.setRequestProperty("Range", range)
                c.readTimeout = 60_000
                val body = c.inputStream.use { it.readBytes() }
                return c to body
            }
            // fin de fichier d'abord (l'index d'un .mkv), puis une zone au milieu, puis un « Range » ouvert
            val (c1, b1) = get("bytes=-65536")
            assertEquals(206, c1.responseCode)
            assertEquals("bytes ${data.size - 65536}-${data.size - 1}/${data.size}", c1.getHeaderField("Content-Range"))
            assertArrayEquals(data.copyOfRange(data.size - 65536, data.size), b1)

            val (c2, b2) = get("bytes=2000000-2299999")
            assertEquals(206, c2.responseCode)
            assertArrayEquals(data.copyOfRange(2_000_000, 2_300_000), b2)

            val (c3, b3) = get("bytes=7500000-")
            assertEquals(206, c3.responseCode)
            assertEquals("bytes", c3.getHeaderField("Accept-Ranges"))
            assertArrayEquals(data.copyOfRange(7_500_000, data.size), b3)

            val head = URL(base).openConnection() as HttpURLConnection
            head.requestMethod = "HEAD"
            assertEquals(200, head.responseCode)
            assertEquals(data.size.toString(), head.getHeaderField("Content-Length"))
            assertEquals("video/x-matroska", head.contentType)

            val unknown = URL("http://127.0.0.1:${server.listeningPort}/stream/inconnu").openConnection() as HttpURLConnection
            assertEquals(404, unknown.responseCode)
        } finally { server.stop() }
    }
}
