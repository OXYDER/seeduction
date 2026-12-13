package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PostersTest {
    @Test
    fun dixAffichesParLigneSurUneTele() {
        assertEquals(10, posterColumns(960, tv = true, big = false))
        assertEquals(6, posterColumns(960, tv = true, big = true))
    }

    @Test
    fun telephonesEtTablettes() {
        assertEquals(4, posterColumns(360, tv = false, big = false))
        assertEquals(3, posterColumns(360, tv = false, big = true))
        assertEquals(9, posterColumns(800, tv = false, big = false))
        assertEquals(12, posterColumns(1280, tv = false, big = false))
        assertEquals(3, posterColumns(280, tv = false, big = false))
    }

    @Test
    fun lesAffichesCompactesSontPlusPetites() {
        for (wide in listOf(true, false)) {
            assertTrue(railPosterShare(wide, big = false) < railPosterShare(wide, big = true))
            assertTrue(railCardShare(wide, big = false) < railCardShare(wide, big = true))
        }
    }

    @Test
    fun lesLettres() {
        assertEquals(28, LETTERS.size)
        assertEquals(null, LETTERS.first())
        assertEquals("#", LETTERS.last())
    }
}
