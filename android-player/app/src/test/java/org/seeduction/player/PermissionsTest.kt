package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Test

class PermissionsTest {
    @Test fun recentPhoneAsksEverything() {
        assertEquals(listOf(Need.NOTIFICATIONS, Need.OVERLAY, Need.INSTALL, Need.FULL_SCREEN, Need.BATTERY), applicableNeeds(34, tv = false, overlayScreen = true))
    }

    @Test fun tvSkipsPhoneOnlySettings() {
        assertEquals(listOf(Need.NOTIFICATIONS, Need.OVERLAY, Need.INSTALL), applicableNeeds(34, tv = true, overlayScreen = true))
        assertEquals(listOf(Need.NOTIFICATIONS, Need.INSTALL), applicableNeeds(34, tv = true, overlayScreen = false))
    }

    @Test fun oldAndroidHasFewerSettings() {
        assertEquals(listOf(Need.NOTIFICATIONS, Need.OVERLAY, Need.BATTERY), applicableNeeds(24, tv = false, overlayScreen = true))
    }
}
