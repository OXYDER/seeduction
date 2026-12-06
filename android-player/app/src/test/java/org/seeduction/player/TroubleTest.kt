package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TroubleTest {
    private val best = Alternative("b", 0, 4_000_000_000, 3, "1080p", "VFF")
    private val lighter = Alternative("l", 0, 1_000_000_000, 5, "720p", "VFF")
    private fun site(seeders: Int = 3, removed: Boolean = false, bitrate: Float = 6f) = Alternatives(removed, seeders, bitrate, best, lighter)

    private fun kind(internet: Boolean = true, s: Alternatives? = site(), receiving: Float = 0f, link: Float = 100f) = diagnose(internet, s, receiving, link)?.kind

    @Test fun findsTheCause() {
        assertEquals(TroubleKind.OFFLINE, kind(internet = false, s = null))
        assertEquals(TroubleKind.SITE_DOWN, kind(s = null))
        assertEquals(TroubleKind.REMOVED, kind(s = site(removed = true)))
        assertEquals(TroubleKind.NO_SEEDER, kind(s = site(seeders = 0)))
        assertEquals(TroubleKind.SLOW_LINK, kind(receiving = 2f, link = 4f))
        assertEquals(TroubleKind.SLOW_SOURCE, kind(receiving = 2f, link = 100f))
        assertEquals(TroubleKind.UNREACHABLE, kind())
        assertEquals(TroubleKind.UNREACHABLE, kind(s = Alternatives.UNKNOWN, link = 0f))
    }

    @Test fun saysNothingWhenDataArrivesFastEnough() {
        assertNull(diagnose(true, site(), 5.8f, 100f))
        assertNull(diagnose(true, site(seeders = 0), 8f, 100f))
    }

    @Test fun neverSaysNobodyWhileDataStillArrives() {
        assertEquals(TroubleKind.SLOW_SOURCE, kind(s = site(seeders = 0), receiving = 1f))
    }

    @Test fun offersTheRightVersion() {
        assertEquals("b", diagnose(true, site(seeders = 0), 0f, 100f)?.offer?.torrentId)
        assertEquals("l", diagnose(true, site(), 1f, 4f)?.offer?.torrentId)
        assertNull(diagnose(false, null, 0f, 0f)?.offer)
    }

    @Test fun writesTheButton() {
        assertEquals("Continuer à 1:02:35 en 1080p · VFF", offerText(best, 3755))
        assertEquals("Regarder en 1080p · VFF", offerText(best, 0))
        assertEquals(3750, switchStart(3755))
        assertEquals(0, switchStart(12))
    }

    @Test fun carriesThePositionAcrossReleases() {
        assertEquals(3600 to false, adjustPosition(3600, 7200, 7230))          // quelques secondes de logos : rien à changer
        assertEquals(3453 to false, adjustPosition(3600, 7200, 6905))          // version accélérée à 25 images/s
        assertEquals(3754 to false, adjustPosition(3600, 6905, 7200))          // et l'inverse
        assertEquals(3600 to true, adjustPosition(3600, 7200, 9000))           // version longue : approximatif
        assertEquals(3600 to false, adjustPosition(3600, 0, 9000))             // durée d'origine inconnue
        assertEquals(1170 to true, adjustPosition(3600, 7200, 1200))           // jamais après la fin
    }

    private fun session(id: String, torrent: String, done: Long, adult: Boolean = false, used: Long = 0) =
        SessionInfo(id = id, infoHash = id, name = id, torrentId = torrent, fileIndex = 0, coverImage = null, passkey = null, addedAt = 1, completedAt = done, adult = adult, usedAt = used)

    private fun StallCounter.run(seconds: Int, expected: Boolean, advanced: Boolean) = (1..seconds).map { second(expected, advanced) }

    @Test fun noticesAFrozenPicture() {
        val c = StallCounter(30)
        assertEquals(List(29) { Stall.NONE } + Stall.STUCK, c.run(30, expected = true, advanced = false))
    }

    @Test fun addsUpRepeatedStutters() {
        val c = StallCounter(30)
        c.run(20, true, false); c.run(2, true, true)
        assertEquals(Stall.STUCK, c.run(10, true, false).last())
    }

    @Test fun forgetsAfterRealRecoveryAndIgnoresPause() {
        val c = StallCounter(30)
        c.run(20, true, false)
        assertEquals(Stall.RECOVERED, c.run(10, true, true).last())
        assertEquals(0, c.waiting)
        assertEquals(List(100) { Stall.NONE }, c.run(100, expected = false, advanced = false))
    }

    @Test fun tellsACutFromTheRealEnd() {
        assertEquals(true, interrupted(false, 1_000_000, 7_000_000))
        assertEquals(true, interrupted(false, 0, 0))
        assertEquals(false, interrupted(false, 6_900_000, 7_000_000))
        assertEquals(false, interrupted(true, 1_000_000, 7_000_000))
    }

    @Test fun listsOnlyCompleteVideosOffline() {
        val all = listOf(session("a", "t1", 5, used = 10), session("b", "t2", 0), session("c", "t3", 5, adult = true), session("d", "t4", 5, used = 20))
        assertEquals(listOf("d", "a"), watchableOffline(all).map { it.id })
        assertEquals("a", completeCopy(all, "t1", 0)?.id)
        assertNull(completeCopy(all, "t2", 0))
        assertNull(completeCopy(all, "t1", 1))
    }
}
