package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkCheckTest {
    @Test fun verdictsSuivantLeDebit() {
        assertEquals(listOf(Verdict.PERFECT, Verdict.PERFECT, Verdict.PERFECT), qualityVerdicts(80f).map { it.verdict })
        assertEquals(listOf(Verdict.NO, Verdict.POSSIBLE, Verdict.PERFECT), qualityVerdicts(10f).map { it.verdict })
        assertEquals(listOf(Verdict.NO, Verdict.NO, Verdict.NO), qualityVerdicts(2f).map { it.verdict })
    }

    @Test fun idealSelonDebitEtEcran() {
        assertEquals("4K", idealQuality(80f, true))
        assertEquals("1080p", idealQuality(80f, false))
        assertEquals("1080p", idealQuality(30f, true))
        assertEquals("720p", idealQuality(5f, true))
        assertEquals("SD", idealQuality(1f, false))
    }

    @Test fun conseilsSeulementQuandUtiles() {
        assertTrue(connectionTips(LinkInfo(LinkKind.ETHERNET, portMbps = 1000), 200f, 20, true).isEmpty())
        assertTrue(connectionTips(LinkInfo(LinkKind.WIFI, bandGhz = "2,4", bars = 4), 12f, 20, true).any { it.contains("2,4 GHz") })
        assertTrue(connectionTips(LinkInfo(LinkKind.ETHERNET, portMbps = 100), 90f, 20, true).any { it.contains("100 Mbit/s") })
    }

    @Test fun mesureCourteEtPlafonnee() {
        for (full in listOf(true, false)) for (mobile in listOf(true, false)) {
            val b = speedBudget(full, mobile)
            assertTrue(b.maxMs <= 5000)
            assertTrue(b.maxBytes <= if (mobile) 25_000_000 else 100_000_000)
        }
        assertTrue(speedBudget(false, true).maxBytes < speedBudget(false, false).maxBytes)
    }

    @Test fun pasDe4kRecommandeeSurUnEcranQuiNeLAffichePas() {
        val q = listOf("4K", "1080p", "720p")
        val rec = listOf(true, false, false)
        assertEquals(0, recommendedIndex(q, listOf("great", "great", "great"), rec, true))
        assertEquals(1, recommendedIndex(q, listOf("great", "good", "great"), rec, false))
        assertEquals(2, recommendedIndex(q, listOf("great", "weak", "great"), rec, false))
        assertEquals(0, recommendedIndex(q, listOf("great", "weak", "none"), rec, false))
        assertEquals(-1, recommendedIndex(q, listOf("great", "good", "good"), listOf(false, false, false), false))
        val langs = listOf(listOf("Français (Québec)"), listOf("Français (France)"), listOf("Français (Québec)", "Anglais"))
        assertEquals(2, recommendedIndex(q, listOf("great", "good", "great"), rec, false, langs))
    }
}
