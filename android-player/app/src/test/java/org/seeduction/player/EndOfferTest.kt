package org.seeduction.player

import org.junit.Assert.assertEquals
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
}
