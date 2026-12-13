package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LetterStripTest {
    private val starts = listOf("#" to 0, "A" to 3, "C" to 70)

    @Test fun laLettreSuitLaPosition() {
        assertEquals("#", letterAt(starts, 0))
        assertEquals("A", letterAt(starts, 3))
        assertEquals("A", letterAt(starts, 69))
        assertEquals("C", letterAt(starts, 500))
        assertNull(letterAt(emptyList(), 2))
    }

    @Test fun onNeChargeQueLesPagesVisibles() {
        assertEquals(1..1, pagesFor(0, 20, 500))
        assertEquals(2..3, pagesFor(100, 130, 500))
        assertEquals(9..9, pagesFor(490, 530, 500))
        assertEquals(IntRange.EMPTY, pagesFor(0, 10, 0))
    }
}
