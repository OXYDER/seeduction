package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AirDateTest {
    @Test fun writesTheDateInFrench() {
        assertEquals("1er mars 2024", airDateText("2024-03-01"))
        assertEquals("15 août 1994", airDateText("1994-08-15"))
    }

    @Test fun saysNothingWithoutARealDate() {
        listOf(null, "", "2024", "2024-13-01", "2024-01-00").forEach { assertNull(airDateText(it)) }
    }
}
