package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TvHomeTest {
    @Test fun saysWhatTheTvKept() {
        assertEquals("La télé n'a rien gardé.", tvStatusText(0, false, 0))
        assertEquals("Reçu par la télé : 12 nouveauté(s), 3 titre(s) à reprendre.", tvStatusText(12, true, 3))
        assertEquals("Reçu par la télé : 12 nouveauté(s) (rangée non autorisée par la télé), 0 titre(s) à reprendre.", tvStatusText(12, false, 0))
    }

    private fun item(id: String, percent: Int? = null, remaining: Int? = null, adult: Boolean = false, play: String? = id, type: String? = null,
                     cover: String? = "/api/covers/a.jpg", backdrop: String? = null, epLabel: String? = null) =
        VodItem(id, "Titre $id", null, 2024, null, cover, 3, null, null, percent, play, 0, type = type, backdrop = backdrop, remainingMin = remaining, epLabel = epLabel, adult = adult)

    @Test
    fun `la duree et la position se deduisent du pourcentage et du temps restant`() {
        val e = tvWatchEntries(listOf(item("a", percent = 25, remaining = 90, epLabel = "S2:E5", backdrop = "/api/covers/b.jpg"))).single()
        assertEquals(120 * 60_000L, e.durationMs)
        assertEquals(30 * 60_000L, e.positionMs)
        assertEquals(false, e.next)
        assertEquals(2, e.season)
        assertEquals(5, e.episode)
        assertTrue(e.wide)
        assertEquals("t:a:0", e.key)
    }

    @Test
    fun `un episode suivant n a pas de position`() {
        val e = tvWatchEntries(listOf(item("b"))).single()
        assertTrue(e.next)
        assertEquals(0L, e.positionMs)
        assertNull(e.season)
        assertEquals(false, e.wide)
    }

    @Test
    fun `rien de la section pour adultes ni de ce qui ne se lit pas`() {
        assertTrue(tvWatchEntries(listOf(item("x", adult = true), item("y", play = null))).isEmpty())
        assertEquals(listOf("v:f"), tvNewEntries(listOf(item("x", adult = true), item("s", type = "saga"), item("n", cover = null), item("f"))).map { it.key })
    }

    @Test
    fun `apres une lecture la carte reste, part ou ne bouge pas`() {
        val hour = 3_600_000L
        assertEquals(TvAfter.NOTHING, tvAfterPlayback(30_000, hour))
        assertEquals(TvAfter.KEEP, tvAfterPlayback(10 * 60_000L, hour))
        assertEquals(TvAfter.REMOVE, tvAfterPlayback(56 * 60_000L, hour))
        assertEquals(TvAfter.NOTHING, tvAfterPlayback(10 * 60_000L, 0))
    }
}
