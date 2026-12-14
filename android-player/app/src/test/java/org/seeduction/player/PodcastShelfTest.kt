package org.seeduction.player

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.nio.file.Files
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

class PodcastShelfTest {
    private val dir: File = Files.createTempDirectory("balados").toFile()
    private val audio = ByteArray(300_000) { (it % 251).toByte() }
    private val asked = CopyOnWriteArrayList<String>()
    private var cut = false
    private val server = ServerSocket(0, 20, InetAddress.getByName("127.0.0.1"))

    init {
        // Un petit serveur d'éditeur : une redirection de suivi, puis le fichier, avec reprise (Range) et coupure au besoin.
        thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket = try { server.accept() } catch (_: IOException) { break }
                socket.use { s ->
                    val lines = s.getInputStream().bufferedReader()
                    val path = (lines.readLine() ?: return@use).split(" ")[1]
                    var from = 0
                    while (true) {
                        val line = lines.readLine()
                        if (line.isNullOrEmpty()) break
                        if (line.startsWith("Range:", true)) from = line.substringAfter("bytes=").substringBefore("-").toInt()
                    }
                    asked.add("$path $from")
                    val out = s.getOutputStream()
                    fun head(status: String, vararg headers: String) = out.write(("HTTP/1.1 $status\r\n" + headers.joinToString("") { "$it\r\n" } + "Connection: close\r\n\r\n").toByteArray())
                    when (path) {
                        "/suivi" -> head("302 Found", "Location: /ep.mp3", "Content-Length: 0")
                        "/portail" -> { head("200 OK", "Content-Type: text/html", "Content-Length: 3"); out.write("<a>".toByteArray()) }
                        else -> {
                            val size = audio.size - from
                            head(if (from > 0) "206 Partial Content" else "200 OK", "Content-Type: audio/mpeg", "Content-Length: $size")
                            out.write(audio, from, if (cut) 100_000 else size)
                        }
                    }
                    out.flush()
                }
            }
        }
    }

    @After fun close() { server.close(); dir.deleteRecursively() }

    private fun url(path: String) = "http://127.0.0.1:${server.localPort}$path"
    private fun episode(id: String) = PodcastEpisode(id, "s", "Émission", null, "Épisode « un »", "Ligne 1\nLigne 2", "https://exemple.ca/ep.mp3?x=1", false, 3600, "2026-12-01T10:00:00", 0, false)

    @Test fun telechargeApresUneRedirectionEtReprendApresUneCoupure() {
        val shelf = DownloadShelf(dir)
        val target = shelf.target(episode("abc"))
        assertEquals("abc.mp3", target.name)
        cut = true
        assertThrows(IOException::class.java) { fetchEpisode(url("/suivi"), target, { true }) }
        assertFalse(target.exists())
        cut = false
        fetchEpisode(url("/suivi"), target, { true })
        assertArrayEquals(audio, target.readBytes())
        assertEquals("/ep.mp3 100000", asked.last())
    }

    @Test fun refuseUnePageEtUneAdressePrivee() {
        val target = File(dir, "x.mp3")
        assertThrows(IOException::class.java) { fetchEpisode(url("/portail"), target, { true }) }
        // La vérification normale refuse les adresses locales, à chaque redirection.
        assertThrows(IOException::class.java) { fetchEpisode(url("/ep.mp3"), target) }
        assertThrows(DownloadCancelled::class.java) { fetchEpisode(url("/ep.mp3"), target, { true }, { true }) }
        assertFalse(target.exists())
    }

    @Test fun gardeLEpisodeSaPositionPuisLEfface() {
        val shelf = DownloadShelf(dir)
        val e = episode("abc")
        val target = shelf.target(e)
        target.writeBytes(audio)
        shelf.add(e, target, 1000)
        val kept = shelf.get("abc")!!
        assertEquals(listOf("Épisode « un »", "Ligne 1\nLigne 2", 3600, 300_000L), listOf(kept.episode.title, kept.episode.description, kept.episode.duration, kept.bytes))
        shelf.remember("abc", 120, false, true)
        assertTrue(shelf.get("abc")!!.pending)
        shelf.sent("abc", 90, false) // une vieille réponse ne compte pas
        assertTrue(shelf.get("abc")!!.pending)
        shelf.sent("abc", 120, false)
        assertFalse(shelf.get("abc")!!.pending)
        assertEquals(120, shelf.list().single().episode.position)
        shelf.remove("abc")
        assertNull(shelf.get("abc"))
        assertFalse(target.exists())
    }

    @Test fun ecritLesTailles() {
        assertEquals("54 Mo", sizeText(54_200_000))
        assertEquals("1,2 Go", sizeText(1_200_000_000))
    }
}
