package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Test

class HautTest {
    @Test fun noticesALongScroll() {
        assertEquals(false, farFromTop(0, 1080))
        assertEquals(false, farFromTop(360, 1080))
        assertEquals(true, farFromTop(361, 1080))
        assertEquals(true, farFromTop(9000, 1080))
    }

    @Test fun backGoesTopThenHomeThenAsks() {
        assertEquals(BackStep.TOP, backStep(farFromTop = true, onHome = true))
        assertEquals(BackStep.TOP, backStep(farFromTop = true, onHome = false))
        assertEquals(BackStep.HOME, backStep(farFromTop = false, onHome = false))
        assertEquals(BackStep.CONFIRM_EXIT, backStep(farFromTop = false, onHome = true))
    }

    @Test fun offersTheNinetySecondJumpOnlyAtTheStartOfALongVideo() {
        val film = 100 * 60_000L
        assertEquals(false, aheadOffered(3_000, film))        // trop tôt : le film vient de démarrer
        assertEquals(true, aheadOffered(8_000, film))
        assertEquals(true, aheadOffered(240_000, film))
        assertEquals(false, aheadOffered(241_000, film))      // passé le début
        assertEquals(false, aheadOffered(60_000, 10 * 60_000L)) // une courte vidéo n'a pas d'intro à sauter
        assertEquals(false, aheadOffered(60_000, 0))          // durée inconnue
    }
}
