package org.seeduction.player

import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FocusAndRescueTest {
    // 6 colonnes, 15 affiches : deux rangées pleines et une de trois.
    private fun move(from: Int, direction: Int) = gridNeighbor(from, direction, 6, 15)

    @Test fun gridStaysOnTheEdges() {
        assertEquals(6, move(6, View.FOCUS_LEFT))
        assertEquals(5, move(5, View.FOCUS_RIGHT))
        assertEquals(14, move(14, View.FOCUS_RIGHT))
        assertEquals(13, move(13, View.FOCUS_DOWN))
    }

    @Test fun gridGoesToTheNeighbor() {
        assertEquals(3, move(2, View.FOCUS_RIGHT))
        assertEquals(8, move(2, View.FOCUS_DOWN))
        assertEquals(2, move(8, View.FOCUS_UP))
        assertEquals(14, move(11, View.FOCUS_DOWN)) // dernière rangée incomplète : sa dernière case
    }

    @Test fun upFromTheFirstRowLeavesTheGrid() = assertNull(move(2, View.FOCUS_UP))

    @Test fun playbackIsRescuedQuicklyAndAgain() {
        val steps = (1..24).filter { rescueAt(it, true) != Rescue.NONE }.map { it to rescueAt(it, true) }
        assertEquals(listOf(2 to Rescue.RECONNECT, 4 to Rescue.ANNOUNCE, 8 to Rescue.RECONNECT, 12 to Rescue.RESTART, 22 to Rescue.RECONNECT, 24 to Rescue.ANNOUNCE), steps)
        assertEquals(Rescue.NONE, rescueAt(0, true))
        assertEquals(Rescue.NONE, rescueAt(2, false))
        assertEquals(Rescue.RECONNECT, rescueAt(10, false))
    }

    @Test fun aLostSoleSeederIsRedialedEveryTick() {
        val steps = (1..13).map { rescueAt(it, true, peers = 0) }
        assertEquals(Rescue.RECONNECT, steps[0])
        assertEquals(Rescue.ANNOUNCE, steps[3])
        assertEquals(Rescue.RESTART, steps[11])
        assertEquals(Rescue.RECONNECT, steps[12])
        assertEquals(Rescue.NONE, rescueAt(1, true, peers = 1)) // encore connecté : l'ancien rythme
        assertEquals(Rescue.RECONNECT, rescueAt(10, false, peers = 0)) // lecture pas en cours : inchangé
        assertEquals(Rescue.NONE, rescueAt(1, false, peers = 0))
    }

    @Test fun playerSubtitleDropsThePercent() {
        assertEquals("", playerSubtitle("16 %"))
        assertEquals("Saison 1 · Épisode 5", playerSubtitle("Saison 1 · Épisode 5 · 40 %"))
        assertEquals("Saison 2 · Épisode 1", playerSubtitle("Suite · Saison 2 · Épisode 1"))
        assertEquals("Saison 2 · Épisode 1", playerSubtitle("Continuer · Saison 2 · Épisode 1"))
        assertEquals("Saison 2 · Épisode 1", playerSubtitle("Continuer · Saison 2 · Épisode 1 · 40 %"))
        assertEquals("", playerSubtitle(null))
    }
}
