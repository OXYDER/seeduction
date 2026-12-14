package org.seeduction.player

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MusicTest {
    @Test fun playsInOrderAndStopsAtTheEnd() {
        val q = PlayQueue(3, 0)
        assertEquals(0, q.current)
        assertEquals(1, q.peek(Repeat.OFF))
        assertEquals(1, q.advance(Repeat.OFF))
        assertEquals(2, q.next(Repeat.OFF))
        assertNull(q.peek(Repeat.OFF))
        assertNull(q.advance(Repeat.OFF))
        assertEquals(2, q.current)
    }

    @Test fun repeats() {
        val q = PlayQueue(2, 1)
        assertEquals(1, q.advance(Repeat.ONE))
        assertEquals("la même piste est déjà là", 1, q.peek(Repeat.ONE))
        assertEquals(0, q.peek(Repeat.ALL))
        assertEquals(0, q.advance(Repeat.ALL))
        assertEquals("« suivant » change de piste même en répétant celle-ci", 1, q.next(Repeat.ONE))
    }

    @Test fun previousAndJump() {
        val q = PlayQueue(3, 0)
        assertEquals(0, q.previous())
        q.jump(2)
        assertEquals(2, q.current)
        assertEquals(1, q.previous())
        q.jump(9)
        assertEquals(1, q.current)
    }

    @Test fun shuffleKeepsTheTrackPlayingAndPlaysEveryTrackOnce() {
        val q = PlayQueue(8, 3, shuffle = false, random = Random(7))
        q.shuffle(true)
        assertTrue(q.shuffled)
        val seen = mutableListOf(q.current)
        while (true) seen.add(q.advance(Repeat.OFF) ?: break)
        assertEquals(3, seen.first())
        assertEquals((0 until 8).toList(), seen.sorted())
        q.shuffle(false)
        assertFalse(q.shuffled)
        assertEquals("on revient à l'ordre à partir de la piste en cours", seen.last(), q.current)
    }

    @Test fun aCutStreamIsNotTheEndOfTheTrack() {
        assertTrue(trackEnded(179_000, 180_000))
        assertFalse(trackEnded(100_000, 180_000))
        assertTrue("durée inconnue", trackEnded(0, 0))
    }

    @Test fun albumLineAndMusicIsNotAnOfflineVideo() {
        assertEquals("12 pistes · FLAC · 1996", albumLine(MusicAlbum("a", "Le Dôme", "Jean Leloup", 1996, null, 12, "FLAC", 0, 1, "c")))
        val session = SessionInfo(id = "s", infoHash = "h", name = "album", torrentId = "t", fileIndex = 2, coverImage = null, passkey = null, addedAt = 1, completedAt = 5, album = "Jean Leloup — Le Dôme")
        assertTrue(watchableOffline(listOf(session)).isEmpty())
    }
}
