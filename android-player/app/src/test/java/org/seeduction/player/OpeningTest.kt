package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Test

class OpeningTest {
    private val hour = 3_600_000L
    private val now = 1_000_000_000_000L

    private fun notice(access: String = "open", key: String? = "k1", until: Long? = now + 48 * hour, nextAt: Long? = null) = OpeningNotice(
        access, key, "🎄", "Noël", until, "samedi", "Titre", "Texte", "Dernières heures", "Fin bientôt", nextAt,
    )

    @Test
    fun `une annonce par ouverture, puis un rappel quand elle acheve`() {
        assertEquals(OpeningAction.ANNOUNCE, openingAction(notice(), now, null, null))
        assertEquals(OpeningAction.NONE, openingAction(notice(), now, "k1", null))
        assertEquals(OpeningAction.LAST_CALL, openingAction(notice(until = now + 2 * hour), now, "k1", null))
        assertEquals(OpeningAction.NONE, openingAction(notice(until = now + 2 * hour), now, "k1", "k1"))
        assertEquals(OpeningAction.ANNOUNCE, openingAction(notice(key = "k2"), now, "k1", "k1"))
    }

    @Test
    fun `rien pour un acces permanent, un compte bloque, une ouverture fermee ou passee`() {
        listOf("permanent", "blocked", "closed").forEach { assertEquals(OpeningAction.NONE, openingAction(notice(access = it), now, null, null)) }
        assertEquals(OpeningAction.NONE, openingAction(notice(until = now - 1), now, null, null))
        assertEquals(OpeningAction.ANNOUNCE, openingAction(notice(until = null), now, null, null))
    }

    @Test
    fun `le prochain regard suit le freeleech programme et les dernieres heures`() {
        assertEquals(now + OPENING_EVERY_MS, openingNextCheck(null, now))
        assertEquals(now + hour + 120_000, openingNextCheck(notice(access = "closed", nextAt = now + hour), now))
        assertEquals(now + OPENING_EVERY_MS, openingNextCheck(notice(access = "closed", nextAt = now - hour), now))
        assertEquals(now + hour + 60_000, openingNextCheck(notice(until = now + 4 * hour), now))
        assertEquals(now + OPENING_EVERY_MS, openingNextCheck(notice(until = now + 2 * hour), now))
    }
}
