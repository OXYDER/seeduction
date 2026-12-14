package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SoundTest {
    @Test fun streamTitleBecomesASong() {
        assertEquals(Song("Holly Jolly Christmas", "Michael Bublé", 5L), icySong("Michael Bublé - Holly Jolly Christmas", "CFNJ 99,1 Saint-Gabriel", 5L))
        assertEquals(Song("Love Me Again", "Little Mix", 5L), icySong("Little Mix - Love Me Again", "Mix 99,7 Beauce", 5L))
    }

    @Test fun slogansAndJunkAreNotSongs() {
        assertNull(icySong(null, "X", 0))
        assertNull(icySong("La vraie radio", "CFNJ 99,1", 0))
        assertNull(icySong("<?xml version=\"1.0\" - x", "CJSO 101,7", 0))
        assertNull(icySong("http://exemple.ca - radio", "CJSO 101,7", 0))
        assertNull(icySong("CFNJ - La radio du temps des fêtes", "CFNJ 99,1 Saint-Gabriel", 0))
        assertNull(icySong("Ici - 103.5 FM", "O 103,5 Joliette", 0))
        assertNull(icySong(" - ", "X", 0))
    }

    @Test fun heardSongsKeepTheirStartAndNewestComesFirst() {
        val first = mergeHeard(emptyList(), listOf(Song("A", "X", 100), Song("B", "Y", 200)))
        val again = mergeHeard(first, listOf(Song("b", "y", 900), Song("C", "Z", 300)))
        assertEquals(listOf("C", "B", "A"), again.map { it.title })
        assertEquals(200L, again[1].at)
        assertEquals(20, mergeHeard(emptyList(), (1..40).map { Song("t$it", "a", it.toLong()) }).size)
    }

    @Test fun equalizerSettingsSurviveARoundTrip() {
        val s = EqSettings(true, -1, 9f, listOf(1f, 2f, 3f, 4f, 5f, -1f, -2f, -3f, -4f, -5f))
        assertEquals(s, EqSettings.decode(s.encode()))
        assertEquals(EqSettings(), EqSettings.decode(null))
        assertEquals(EqSettings(), EqSettings.decode("1;2;abc"))
        assertEquals(EqSettings(), EqSettings.decode("1;0;12;1,2,3"))
    }

    @Test fun movingABandLeavesThePresetAndStaysInRange() {
        val s = EqSettings(on = true, preset = 3).band(2, 99f)
        assertEquals(-1, s.preset)
        assertEquals(EqSettings.RANGE, s.bands[2], 0f)
    }

    @Test fun spectrumShowsWhereTheSoundIs() {
        val fft = ByteArray(1024)
        fft[2 * 2] = 127 // une note grave
        val bars = spectrumBars(fft, 16)
        assertEquals(16, bars.size)
        assertTrue(bars.indexOfFirst { it > 0.5f } in 0..5)
        assertEquals(0f, bars.last(), 0f)
        assertTrue(spectrumBars(ByteArray(1024), 16).all { it == 0f })
        assertEquals(8, spectrumBars(ByteArray(0), 8).size)
    }

    @Test fun filterCounts() {
        fun station(id: String, band: String, vararg genres: String) = RadioStation(id, id, "https://x/$id", null, "CA", "QC", null, genres.toList(), band, null)
        val all = listOf(station("a", "fm", "Pop"), station("b", "fm", "Rock", "Pop"), station("c", "am", "Parlé"), station("d", "web", "Rock"))
        val facets = radioFacets(all, "fm", "Rock")
        assertEquals(1, facets.count)
        assertEquals(mapOf("fm" to 1, "web" to 1), facets.bands)
        assertEquals(mapOf("Pop" to 2, "Rock" to 1), facets.genres)
        assertEquals("Rock", withCount("Rock", null))
        assertEquals("Rock (3)", withCount("Rock", 3))
        assertEquals("1 station", countLine(1, "station", "stations"))
    }

    @Test fun frequencyLabels() {
        assertEquals("60 Hz", hertzLabel(60f))
        assertEquals("1 kHz", hertzLabel(1000f))
        assertEquals("16 kHz", hertzLabel(16000f))
    }
}
