package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Test

class WatchMergeTest {
    private fun place(name: String, url: String?, hint: String = "Recherche du titre") = VodWatchPlace(name, null, url, hint)

    @Test fun unServiceNApparaitQuUneFoisAvecToutesSesFacons() {
        val merged = mergeWatch(listOf(
            VodWatchGroup("Au Canada · Abonnement", listOf(place("Crave", "https://crave.ca"))),
            VodWatchGroup("Au Canada · Location", listOf(place("Apple TV Store", "https://tv.apple.com/a"))),
            VodWatchGroup("Au Canada · Achat", listOf(place("Apple TV Store", "https://tv.apple.com/a"))),
            VodWatchGroup("Liens", listOf(place("Toutes les offres", "https://justwatch.com/x", "Liens directs (JustWatch)"))),
        ))
        assertEquals(listOf("Crave", "Apple TV Store", "Toutes les offres"), merged.map { it.name })
        assertEquals(listOf("Abonnement", "Location, achat", "Liens directs (JustWatch)"), merged.map { it.hint })
    }

    @Test fun deuxAdressesDifferentesRestentDeuxChoix() {
        val merged = mergeWatch(listOf(
            VodWatchGroup("Au Canada · Location", listOf(place("Boutique", "https://a.example/louer"))),
            VodWatchGroup("Au Canada · Achat", listOf(place("Boutique", "https://a.example/acheter"))),
        ))
        assertEquals(listOf("Location", "Achat"), merged.map { it.hint })
    }
}
