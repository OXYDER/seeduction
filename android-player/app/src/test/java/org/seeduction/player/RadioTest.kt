package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RadioTest {
    @Test fun seulesLesAdressesWebPubliquesSontLues() {
        assertTrue(playableStream("http://stream.example.com:8000/;"))
        assertTrue(playableStream("https://a.example.com/live.m3u8"))
        for (bad in listOf("file:///sdcard/x.mp3", "rtsp://a.example.com/x", "http://localhost/a", "http://192.168.1.2/a", "http://10.0.0.1/a", "http://172.20.0.1/a", "http://[::1]/a", "http://nas/a", "http://box.local/a", "http://u:p@a.example.com/", "pas une adresse")) {
            assertFalse(bad, playableStream(bad))
        }
    }

    @Test fun laFrequenceSEcritCommeIci() {
        assertEquals("FM 96,9", frequencyLabel("fm", 96.9))
        assertEquals("AM 800", frequencyLabel("am", 800.0))
        assertNull(frequencyLabel("web", null))
        assertNull(frequencyLabel("fm", null))
    }

    @Test fun lesInitialesQuandIlNYAPasDeLogo() {
        assertEquals("CK", stationInitials("CKOI"))
        assertEquals("RQ", stationInitials("Radio Québec"))
        assertEquals("♪", stationInitials("  -- "))
    }
}
