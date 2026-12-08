package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SearchHistoryTest {
    @Test fun newestFirstWithoutDuplicates() {
        assertEquals(listOf("Alien", "batman"), updatedHistory(listOf("batman", "alien"), "Alien"))
        assertEquals(listOf("batman"), updatedHistory(emptyList(), "  batman "))
    }

    @Test fun replacesTheBeginningsThatLeadToIt() {
        assertEquals(listOf("batman", "alien"), updatedHistory(listOf("bat", "alien"), "batman"))
        assertEquals(listOf("batman", "dog"), updatedHistory(listOf("ba", "dog", "b"), "batman")) // « b » et « ba » menaient à « batman »
    }

    @Test fun ignoresTooShortAndKeepsTenAtMost() {
        assertEquals(listOf("alien"), updatedHistory(listOf("alien"), "a"))
        val full = (1..10).map { "titre $it" }
        val next = updatedHistory(full, "nouveau")
        assertEquals(10, next.size)
        assertEquals("nouveau", next.first())
        assertTrue("titre 10" !in next)
    }

    @Test fun nothingTypedShowsTheRecentOnes() {
        val c = searchChoices("", listOf("batman", "alien"), listOf("x"))
        assertEquals(listOf("batman", "alien"), c.map { it.text })
        assertTrue(c.all { it.recent })
    }

    @Test fun typedLettersGiveRecentThenTitlesIgnoringAccents() {
        val c = searchChoices("ele", listOf("Éléphant blanc", "batman"), listOf("L'Éléphant", "Éléphant blanc", "Elektra"))
        assertEquals(listOf("Éléphant blanc", "L'Éléphant", "Elektra"), c.map { it.text }) // la recherche récente d'abord, et « Éléphant blanc » n'est pas répété
        assertTrue(c[0].recent && !c[1].recent)
    }

    @Test fun fallsBackToTheFoundTitlesAndNeverRepeatsWhatIsTyped() {
        val c = searchChoices("dog st", emptyList(), listOf("The Dog Stars", "Dog Soldiers"))
        assertEquals(listOf("The Dog Stars"), c.map { it.text }) // seul le premier contient « dog st »
        val other = searchChoices("zzz", emptyList(), listOf("Alpha", "Beta"))
        assertEquals(listOf("Alpha", "Beta"), other.map { it.text }) // aucun ne contient : on montre les premiers trouvés
        assertTrue(searchChoices("alien", listOf("alien"), listOf("Alien")).isEmpty())
    }
}
