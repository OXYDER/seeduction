package org.seeduction.player

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ImageDiskTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test fun relitCeQuiAEteGarde() {
        val disk = ImageDisk(tmp.newFolder("a"))
        assertNull(disk.read("https://x/1"))
        disk.write("https://x/1", byteArrayOf(1, 2, 3))
        assertArrayEquals(byteArrayOf(1, 2, 3), disk.read("https://x/1"))
        disk.remove("https://x/1")
        assertNull(disk.read("https://x/1"))
    }

    @Test fun enleveLesMoinsRecentesQuandCestPlein() {
        val dir = tmp.newFolder("b")
        val disk = ImageDisk(dir, maxBytes = 250, trimEvery = 1000)
        for (i in 1..3) {
            disk.write("https://x/$i", ByteArray(100))
            dir.listFiles()!!.filter { it.lastModified() > 10_000 * 1000L }.forEach { it.setLastModified(i * 1000L) }
        }
        disk.trim()
        assertNull(disk.read("https://x/1"))
        assertNotNull(disk.read("https://x/3"))
    }
}
