package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MenuTest {
    @Test fun toutTientQuandIlYAAssezDeLargeur() {
        assertEquals(56 to false, phoneMenuCell(393, 7))
        // Une tablette : les cases ne s'étirent pas sans fin.
        assertEquals(96 to false, phoneMenuCell(1280, 9))
    }

    @Test fun sinonLeMenuDefileAvecUneCaseQuiDepasse() {
        for (width in intArrayOf(320, 360, 393, 412)) {
            val (cell, scrolls) = phoneMenuCell(width, 9)
            assertTrue(scrolls)
            assertTrue(cell >= 55)
            val shown = width.toDouble() / cell
            assertTrue("$width : $shown", shown - shown.toInt() in 0.35..0.65)
        }
    }
}
