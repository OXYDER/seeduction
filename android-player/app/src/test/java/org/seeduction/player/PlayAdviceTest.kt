package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayAdviceTest {
    private val go = 1024L * 1024 * 1024

    @Test fun rienQuandLaConnexionSuffitOuQuOnNeSaitPas() {
        assertNull(playAdvice(4 * go, 120, 100f))   // environ 4,8 Mbit/s demandés
        assertNull(playAdvice(60 * go, 120, 0f))    // débit pas mesuré
        assertNull(playAdvice(60 * go, null, 20f))  // durée inconnue
        assertNull(playAdvice(0, 120, 20f))
    }

    @Test fun uneVersionTropLourdeDitCombienAttendre() {
        val a = playAdvice(60 * go, 120, 25f)!!     // environ 72 Mbit/s demandés, 21 utilisables
        assertTrue(a.certain)
        assertTrue(a.waitMinutes in 270..295)
        assertTrue(a.detail.contains("Mbit/s") && a.detail.contains("pause"))
    }

    @Test fun uneMargeMinceEstSeulementSignalee() {
        val a = playAdvice(9 * go, 120, 14f)!!      // environ 10,7 demandés, 11,9 utilisables
        assertTrue(!a.certain)
        assertEquals(0, a.waitMinutes)
    }

    @Test fun laVersionProposeeEstLaPlusBelleQuiPasse() {
        data class V(val name: String, val size: Long, val seeders: Int)
        val list = listOf(V("4K", 60 * go, 9), V("1080p sans partage", 8 * go, 0), V("1080p", 9 * go, 4), V("720p", 3 * go, 4))
        assertEquals("1080p", lighterChoice(list, list[0], 120, 30f, { it.size }, { it.seeders })?.name)
        assertNull(lighterChoice(list, list[0], 120, 0.5f, { it.size }, { it.seeders }))
    }
}
