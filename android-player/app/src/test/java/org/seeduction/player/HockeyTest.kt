package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

class HockeyTest {
    private val hour = 3_600_000L
    private val minute = 60_000L
    private val start = 1_800_000_000_000L

    private fun side(abbrev: String, name: String, score: Int? = null) = HockeySide(abbrev, name, score, null)

    private fun game(id: Long = 1, state: String = "FUT", startMs: Long = start, broadcast: Boolean = true, remindAtMs: Long? = start - 10 * minute,
                     mine: Int? = null, other: Int? = null) = HockeyGame(
        id, startMs, state, "SAISON", side("MTL", "Canadiens", mine), side("BOS", "Bruins", other), "Centre Bell", listOf("RDS"), null, null, null, null,
        atHome = true, broadcast = broadcast, broadcastStartMs = if (broadcast) startMs - 15 * minute else null, remindAtMs = remindAtMs,
    )

    @Test
    fun `les heures du site sont lues avec ou sans millisecondes`() {
        assertEquals(0L, parseIso("1970-01-01T00:00:00Z"))
        assertEquals(1_500L, parseIso("1970-01-01T00:00:01.5Z"))
        assertEquals(90_061_007L, parseIso("1970-01-02T01:01:01.007Z"))
        assertNull(parseIso("bientôt"))
        assertNull(parseIso(null))
    }

    @Test
    fun `le decompte passe des jours aux secondes`() {
        assertEquals("dans 2 j 4 h", countdownText(52 * hour + 10 * minute))
        assertEquals("dans 3 h 05 min", countdownText(3 * hour + 5 * minute + 30_000))
        assertEquals("dans 12:09", countdownText(12 * minute + 9_000))
        assertEquals("Mise au jeu", countdownText(-1))
    }

    @Test
    fun `le chrono avance seulement quand le jeu avance`() {
        assertEquals("11:50", clockLeft(HockeyClock("12:00", true, false), 10_000))
        assertEquals("12:00", clockLeft(HockeyClock("12:00", false, false), 10_000))
        assertEquals("12:00", clockLeft(HockeyClock("12:00", true, true), 10_000))
        assertEquals("00:00", clockLeft(HockeyClock("00:03", true, false), 10_000))
        assertEquals("", clockLeft(null, 10_000))
    }

    @Test
    fun `la salle d'attente ouvre une heure avant la diffusion`() {
        val g = game()
        assertFalse(waitingRoomOpen(g, start - 2 * hour))
        assertTrue(waitingRoomOpen(g, start - 70 * minute))
        assertTrue(waitingRoomOpen(g, start + 2 * hour))
        assertFalse(waitingRoomOpen(g, start + 6 * hour))
        assertFalse(waitingRoomOpen(game(state = "FINAL"), start))
    }

    @Test
    fun `le direct n'est celui du match que pendant sa diffusion`() {
        val on = HockeyDirect(true, "Canadiens", "https://relais/x")
        assertTrue(directIsFor(game(), on, start - 20 * minute))
        assertFalse(directIsFor(game(), on, start - 2 * hour))
        assertFalse(directIsFor(game(broadcast = false), on, start))
        assertFalse(directIsFor(game(), on.copy(live = false), start))
    }

    @Test
    fun `les rappels suivent l'heure du site et ne sont donnes qu'une fois`() {
        val skew = 2 * minute // le site avance de deux minutes sur l'appareil
        val now = start - 24 * hour
        val games = listOf(
            game(id = 1), game(id = 2, startMs = start + 48 * hour, remindAtMs = start + 48 * hour - 15 * minute),
            game(id = 3, remindAtMs = null), game(id = 4, state = "FINAL"), game(id = 5, state = "PPD"),
        )
        val plan = reminderPlan(games, now, skew, emptySet())
        assertEquals(listOf(1L, 2L), plan.map { it.gameId })
        assertEquals(start - 10 * minute - skew, plan[0].atMs)
        assertEquals(start - skew, plan[0].startMs)
        assertEquals("Canadiens vs Bruins", plan[0].title)
        assertTrue(reminderPlan(games, now, skew, setOf(plan[0].key)).none { it.gameId == 1L })
        // application ouverte à cinq minutes du match : le rappel part tout de suite ; après la mise au jeu, plus rien
        val late = start - 5 * minute
        assertEquals(late, reminderPlan(listOf(game()), late, 0, emptySet()).single().atMs)
        assertTrue(reminderPlan(listOf(game()), start + minute, 0, emptySet()).isEmpty())
    }

    @Test
    fun `le texte du rappel dit l'heure et si le match est diffuse`() {
        val zone = TimeZone.getTimeZone("UTC")
        val r = HockeyReminder(1, 0, 23 * hour + 30 * minute, "Canadiens vs Bruins", true)
        assertEquals("Mise au jeu à 23 h 30 · diffusé en direct : touche pour regarder", reminderText(r, zone))
        assertEquals("Mise au jeu à 23 h 30", reminderText(r.copy(broadcast = false), zone))
        assertEquals(" (TB)", overtimeSuffix("Final (tirs de barrage)"))
        assertEquals(" (Pr.)", overtimeSuffix("Final (prolongation)"))
        assertEquals("", overtimeSuffix("Final"))
    }
}
