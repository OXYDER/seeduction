package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AudioLanguageTest {
    @Test fun litLaLangueDansLeNomDeLaPiste() {
        assertEquals("vfq", trackLanguage("VFQ - [French]"))
        assertEquals("vfq", trackLanguage("Français (Canada) 5.1"))
        assertEquals("vff", trackLanguage("French (France)"))
        assertEquals("fr", trackLanguage("Piste 1 - [Français]"))
        assertEquals("vo", trackLanguage("English - [English]"))
        assertNull(trackLanguage("Track 2"))
    }

    @Test fun choisitLaVarianteDemandee() {
        val names = listOf("English", "French (France)", "French (Canada)")
        assertEquals(2, preferredTrack(names, "vfq"))
        assertEquals(1, preferredTrack(names, "vff"))
        assertEquals(0, preferredTrack(names, "vo"))
        assertEquals(1, preferredTrack(listOf("English", "French"), "vfq"))
        assertNull(preferredTrack(names, "auto"))
        assertNull(preferredTrack(listOf("English", "Spanish"), "vfq"))
    }
}
