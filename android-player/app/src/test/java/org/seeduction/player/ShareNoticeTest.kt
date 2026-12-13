package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShareNoticeTest {
    private val speed = { v: Int -> "$v o/s" }
    private val now = 3_600_000L

    @Test fun `des partages qui attendent ne montrent rien`() {
        assertFalse(ShareNotice.wanted(playing = false, unfinished = false, now = now, lastTraffic = 0))
        assertFalse(ShareNotice.wanted(playing = false, unfinished = true, now = now, lastTraffic = 0))
        assertFalse(ShareNotice.moving(0, 900))
    }

    @Test fun `un transfert ou une lecture la montrent`() {
        assertTrue(ShareNotice.wanted(playing = true, unfinished = false, now = now, lastTraffic = 0))
        assertTrue(ShareNotice.wanted(playing = false, unfinished = false, now = now, lastTraffic = now - 1_000))
        assertTrue(ShareNotice.moving(0, 50_000))
    }

    @Test fun `elle part apres un moment sans rien, plus tard s'il reste a telecharger`() {
        val fiveMinutesAgo = now - 5 * 60_000
        assertFalse(ShareNotice.wanted(playing = false, unfinished = false, now = now, lastTraffic = fiveMinutesAgo))
        assertTrue(ShareNotice.wanted(playing = false, unfinished = true, now = now, lastTraffic = fiveMinutesAgo))
        assertFalse(ShareNotice.wanted(playing = false, unfinished = true, now = now, lastTraffic = now - 11 * 60_000))
    }

    @Test fun `le texte dit ce qui se passe`() {
        assertEquals("Téléchargement · ↓ 200000 o/s", ShareNotice.text(200_000, 0, true, false, speed))
        assertEquals("Partage en cours · ↑ 50000 o/s", ShareNotice.text(0, 50_000, false, false, speed))
        assertEquals("Lecture en cours", ShareNotice.text(0, 0, false, true, speed))
        assertEquals("Téléchargement en attente de partageurs", ShareNotice.text(0, 0, true, false, speed))
    }
}
