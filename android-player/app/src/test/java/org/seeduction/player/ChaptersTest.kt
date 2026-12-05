package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Test

class ChaptersTest {
    @Test fun genericNamesBecomeNumbered() {
        assertEquals("Chapitre 1", chapterTitle("Chapter 01", 0))
        assertEquals("Chapitre 3", chapterTitle("00:12:30.500", 2))
        assertEquals("Chapitre 2", chapterTitle("  ", 1))
        assertEquals("Chapitre 4", chapterTitle(null, 3))
        assertEquals("La poursuite", chapterTitle("La poursuite", 5))
    }

    @Test fun findsTheCurrentChapter() {
        val starts = listOf(0L, 60_000L, 180_000L)
        assertEquals(0, chapterIndexAt(starts, 0))
        assertEquals(1, chapterIndexAt(starts, 179_999))
        assertEquals(2, chapterIndexAt(starts, 500_000))
        assertEquals(-1, chapterIndexAt(emptyList(), 10))
    }

    @Test fun describesProgress() {
        assertEquals("45 % · 32 min restantes", progressLine(45, 32))
        assertEquals("10 % · 1 h 05 restantes", progressLine(10, 65))
        assertEquals("80 %", progressLine(80, null))
    }
}
