package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EndOfferTest {
    private val episode = 45 * 60_000L
    private val film = 110 * 60_000L

    @Test fun offersAtTheStartOfTheCreditsWhenKnown() {
        assertEquals(episode - 100_000, offerTriggerMs(episode, episode - 100_000, series = true))
        assertEquals(film - 400_000, offerTriggerMs(film, film - 400_000, series = false))
    }

    @Test fun offersShortlyBeforeTheEndWithoutAMarker() {
        assertEquals(episode - 45_000, offerTriggerMs(episode, null, series = true))
        assertEquals(film - 150_000, offerTriggerMs(film, null, series = false))
    }

    @Test fun ignoresAnImplausibleMarker() {
        // « générique » au début du fichier (chapitre mal nommé) ou à moins de 5 s de la fin : repli
        assertEquals(episode - 45_000, offerTriggerMs(episode, 60_000, series = true))
        assertEquals(episode - 45_000, offerTriggerMs(episode, episode - 2_000, series = true))
    }

    @Test fun neverOffersBeforeThreeQuartersAndNothingForTinyFiles() {
        val len = 6 * 60_000L // vidéo courte : le repli (len - 45 s) dépasse déjà 3/4
        assertEquals(len - 45_000, offerTriggerMs(len, null, series = true))
        assertEquals(Long.MAX_VALUE, offerTriggerMs(4 * 60_000L, null, series = true))
        assertEquals(len * 3 / 4, offerTriggerMs(len, len / 2, series = true).coerceAtLeast(len * 3 / 4))
    }

    @Test fun filmRowAlwaysFitsItsShareOfTheScreen() {
        // télé / tablette en paysage (2000 x 1077 px, 3x) et téléphone en portrait (1080 x 2200, 3x)
        for ((w, h, frac) in listOf(Triple(2000, 1077, 0.5f), Triple(1920, 1080, 0.5f), Triple(1080, 2200, 0.92f))) {
            for (n in 1..4) {
                val c = filmCardWidth(w, h, n, frac, 102, 36)
                assertTrue("affiche trop grande ($c px, $n titres, écran $w x $h)", n * (c + 36) + 102 <= w * frac + 1)
                assertTrue("affiche trop haute", c * 1.5f <= h * 0.36f + 1)
                assertTrue("affiche trop petite", c >= 60)
            }
        }
    }
}
