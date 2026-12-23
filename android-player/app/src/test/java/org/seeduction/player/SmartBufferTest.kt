package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Test

class SmartBufferTest {
    private val inf = Double.POSITIVE_INFINITY

    @Test fun pausesWhenTheReserveRunsLow() {
        assertEquals(BufferAction.PAUSE, SmartBuffer.decide(playing = true, smartPaused = false, aheadSeconds = 3.0, highSeconds = 45.0))
        assertEquals(BufferAction.NONE, SmartBuffer.decide(playing = true, smartPaused = false, aheadSeconds = 20.0, highSeconds = 45.0))
        assertEquals(BufferAction.NONE, SmartBuffer.decide(playing = false, smartPaused = false, aheadSeconds = 1.0, highSeconds = 45.0)) // pause demandée par le membre : on n'y touche pas
    }

    @Test fun resumesOnlyOnceComfortable() {
        assertEquals(BufferAction.NONE, SmartBuffer.decide(playing = false, smartPaused = true, aheadSeconds = 30.0, highSeconds = 45.0))
        assertEquals(BufferAction.RESUME, SmartBuffer.decide(playing = false, smartPaused = true, aheadSeconds = 46.0, highSeconds = 45.0))
        assertEquals(BufferAction.RESUME, SmartBuffer.decide(playing = false, smartPaused = true, aheadSeconds = inf, highSeconds = 120.0)) // tout est reçu
    }

    @Test fun neverPausesWhenEverythingIsDownloaded() {
        assertEquals(BufferAction.NONE, SmartBuffer.decide(playing = true, smartPaused = false, aheadSeconds = inf, highSeconds = 45.0))
    }

    @Test fun slowDownloadsWaitLongerButPauseLessOften() {
        val video = 500_000.0 // ~4 Mb/s
        assertEquals(30.0, SmartBuffer.high(900_000, video), 0.0)
        assertEquals(45.0, SmartBuffer.high(520_000, video), 0.0)
        assertEquals(90.0, SmartBuffer.high(350_000, video), 0.0)
        assertEquals(120.0, SmartBuffer.high(100_000, video), 0.0)
        assertEquals(60.0, SmartBuffer.high(0, video), 0.0)
        assertEquals(45.0, SmartBuffer.high(500_000, 0.0), 0.0)
    }

    @Test fun aheadIsShownInPlainWords() {
        assertEquals("avance 42 s", SmartBuffer.aheadLabel(42.7))
        assertEquals("avance 0 s", SmartBuffer.aheadLabel(0.0))
        assertEquals("avance 3 min", SmartBuffer.aheadLabel(200.0))
        assertEquals(null, SmartBuffer.aheadLabel(inf)) // tout est reçu : rien à signaler
    }

    @Test fun theMissingPieceIsExplained() {
        assertEquals("il manque un morceau à 12 % du film, aucun des 3 pairs ne l'a", SmartBuffer.holeLabel(12, 0, 3))
        assertEquals("il manque un morceau à 12 % du film, 1 pair l'a", SmartBuffer.holeLabel(12, 1, 3))
        assertEquals("il manque un morceau à 12 % du film, 2 pairs l'ont", SmartBuffer.holeLabel(12, 2, 3))
        assertEquals("il manque un morceau à 40 % du film", SmartBuffer.holeLabel(40, -1, 3))
    }

    @Test fun aSingleSeederGetsABiggerReserve() {
        val video = 500_000.0
        assertEquals(75.0, SmartBuffer.high(900_000, video, peers = 1), 0.0) // débit confortable mais sans relève
        assertEquals(75.0, SmartBuffer.high(520_000, video, peers = 0), 0.0)
        assertEquals(120.0, SmartBuffer.high(100_000, video, peers = 1), 0.0) // déjà plus grand : inchangé
        assertEquals(30.0, SmartBuffer.high(900_000, video, peers = 5), 0.0)
    }
}
