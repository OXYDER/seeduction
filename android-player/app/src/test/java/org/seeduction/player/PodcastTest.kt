package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

class PodcastTest {
    @Test fun durees() {
        assertEquals("", durationLabel(null))
        assertEquals("1 min", durationLabel(20))
        assertEquals("45 min", durationLabel(2700))
        assertEquals("1 h 05", durationLabel(3900))
        assertEquals("4:09", clockLabel(249_000))
        assertEquals("1:02:05", clockLabel(3_725_000))
        assertEquals("0:00", clockLabel(-5))
    }

    @Test fun dates() {
        val montreal = TimeZone.getTimeZone("America/Toronto")
        assertTrue(dateLabel("2026-12-11T15:00:00.000Z", montreal).startsWith("11 "))
        // 3 h du matin en temps universel : la veille au soir ici.
        assertTrue(dateLabel("2026-12-11T03:00:00.000Z", montreal).startsWith("10 "))
        assertEquals("", dateLabel("hier", montreal))
        assertEquals("", dateLabel(null, montreal))
    }

    @Test fun reprise() {
        assertEquals(600, resumeAt(600, 3600, false))
        assertEquals(0, resumeAt(600, 3600, true))
        assertEquals(0, resumeAt(5, 3600, false))
        assertEquals(0, resumeAt(3590, 3600, false))
        assertEquals(600, resumeAt(600, null, false))
    }

    @Test fun finOuCoupure() {
        assertTrue(reachedEnd(3_590_000, 3_600_000))
        assertFalse(reachedEnd(600_000, 3_600_000))
        assertTrue(reachedEnd(600_000, 0))
    }

    @Test fun ligne() {
        assertEquals("11 déc. · 45 min", episodeLine("11 déc.", 2700, 0, false, false))
        assertEquals("11 déc. · reste 35 min", episodeLine("11 déc.", 2700, 600, false, false))
        assertEquals("11 déc. · ✓ écouté · vidéo", episodeLine("11 déc.", 2700, 0, true, true))
        assertEquals("commencé", episodeLine("", null, 600, false, false))
    }
}
