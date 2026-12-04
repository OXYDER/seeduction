package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfilesTest {
    @Test fun `on ne redemande qui regarde qu'apres une longue absence`() {
        assertFalse(ProfileGate.awayTooLong(0, 10_000_000))
        assertFalse(ProfileGate.awayTooLong(1_000, 1_000 + 29 * 60_000L))
        assertTrue(ProfileGate.awayTooLong(1_000, 1_000 + 30 * 60_000L))
    }

    @Test fun `le choix n'est demande qu'a un compte famille connecte`() {
        assertTrue(ProfileGate.needed(connected = true, family = true, chosen = false))
        assertFalse(ProfileGate.needed(connected = true, family = true, chosen = true))
        assertFalse(ProfileGate.needed(connected = true, family = false, chosen = false))
        assertFalse(ProfileGate.needed(connected = false, family = true, chosen = false))
    }

    @Test fun `chaque profil a ses positions et le principal garde les siennes`() {
        assertEquals("pos:t1:0", positionKey(null, "t1", 0))
        assertEquals("pos@p2:t1:3", positionKey("p2", "t1", 3))
    }
}
