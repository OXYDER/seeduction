package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SharePolicyTest {
    private val sharing = listOf(ShareItem(stopped = false, complete = true))
    private val downloading = listOf(ShareItem(stopped = false, complete = false))
    private val stopped = listOf(ShareItem(stopped = true, complete = true))

    @Test fun onlyTheWatchedTorrentRunsDuringPlayback() {
        assertTrue(shouldRun(downloading, isPlayed = true, somethingPlaying = true, seedingAllowed = false))
        assertFalse(shouldRun(sharing, isPlayed = false, somethingPlaying = true, seedingAllowed = true))
        assertFalse(shouldRun(downloading, isPlayed = false, somethingPlaying = true, seedingAllowed = true))
    }

    @Test fun sharingComesBackAfterPlayback() {
        assertTrue(shouldRun(sharing, isPlayed = false, somethingPlaying = false, seedingAllowed = true))
        assertFalse(shouldRun(sharing, isPlayed = false, somethingPlaying = false, seedingAllowed = false))
        assertTrue(shouldRun(downloading, isPlayed = false, somethingPlaying = false, seedingAllowed = false))
        assertFalse(shouldRun(stopped, isPlayed = false, somethingPlaying = false, seedingAllowed = true))
    }

    private fun c(key: String, bytes: Long, lastUse: Long, owed: Boolean = false) = CleanupCandidate(key, bytes, lastUse, owed)

    @Test fun nothingIsDeletedWhenThereIsRoom() {
        assertEquals(emptyList<CleanupCandidate>(), pickForCleanup(100, 100, listOf(c("a", 50, 1))))
    }

    @Test fun oldestFirstAndOnlyAsManyAsNeeded() {
        val picked = pickForCleanup(10, 100, listOf(c("recent", 60, 30), c("old", 50, 10), c("middle", 50, 20)))!!
        assertEquals(listOf("old", "middle"), picked.map { it.key })
    }

    @Test fun filesStillOwedGoLast() {
        val picked = pickForCleanup(0, 50, listOf(c("owed-old", 60, 1, owed = true), c("free-recent", 60, 99)))!!
        assertEquals(listOf("free-recent"), picked.map { it.key })
    }

    @Test fun nothingIsDeletedWhenItWouldStillNotFit() {
        assertNull(pickForCleanup(10, 500, listOf(c("a", 50, 1), c("b", 50, 2))))
    }
}
