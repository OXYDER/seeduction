package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ListeningTest {
    private fun episode(id: String, day: Int, show: String = "a", done: Boolean = false, position: Int = 0) =
        PodcastEpisode(id, show, "Émission", null, id, null, "https://exemple.ca/$id.mp3", false, 3600, "2026-12-0${day}T10:00:00", position, done)

    @Test fun enchaineVersLePlusRecentPuisRedescend() {
        val kept = listOf(episode("e1", 1), episode("e2", 2), episode("e3", 3), episode("x", 4, "b"))
        assertEquals("e3", nextKept(kept[1], kept, false)?.id)
        assertEquals("e2", nextKept(kept[2], kept, false)?.id)
        assertEquals("e1", nextKept(kept[1], kept, true)?.id)
        assertNull(nextKept(kept[3], kept, false))
        assertNull(nextKept(kept[0], listOf(kept[0], episode("e2", 2, done = true)), false))
    }

    @Test fun ecritLaLigneDUneCarte() {
        assertEquals("reste 50 min · Émission", listenLine(ListenItem(episode = episode("e1", 1, position = 600))))
        assertEquals("Parce que tu écoutes « X »", listenLine(ListenItem(show = PodcastShow("a", "A", "Moi", null, emptyList(), false, 0, null), reason = "Parce que tu écoutes « X »")))
    }
}
