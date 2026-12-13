package org.seeduction.player

import java.io.File
import java.security.MessageDigest

/**
 * Les images déjà téléchargées, gardées dans le cache de l'application (Android peut le vider s'il manque de place).
 * Les adresses d'affiches ne changent pas de contenu : on les relit telles quelles. Au-delà de `maxBytes`, les moins
 * récemment regardées partent en premier. Toute erreur de disque est ignorée : l'image est alors simplement retéléchargée.
 */
class ImageDisk(private val dir: File, private val maxBytes: Long = 200L * 1024 * 1024, private val trimEvery: Int = 50) {
    private var writes = 0

    private fun file(url: String) = File(dir, MessageDigest.getInstance("SHA-1").digest(url.toByteArray()).joinToString("") { "%02x".format(it) })

    fun read(url: String): ByteArray? = try {
        val f = file(url)
        if (f.isFile) f.readBytes().also { f.setLastModified(System.currentTimeMillis()) } else null
    } catch (_: Exception) { null }

    fun write(url: String, bytes: ByteArray) {
        try {
            dir.mkdirs()
            // écrit à côté puis renommé : une coupure ne laisse jamais une image à moitié écrite
            val part = File.createTempFile("img", ".part", dir)
            part.writeBytes(bytes)
            if (!part.renameTo(file(url))) part.delete()
            val due = synchronized(this) { writes++ % trimEvery == 0 }
            if (due) trim()
        } catch (_: Exception) { /* disque plein ou illisible */ }
    }

    fun remove(url: String) { try { file(url).delete() } catch (_: Exception) {} }

    @Synchronized
    fun trim() {
        val files = dir.listFiles()?.filter { it.isFile && !it.name.endsWith(".part") } ?: return
        var total = files.sumOf { it.length() }
        if (total <= maxBytes) return
        for (f in files.sortedBy { it.lastModified() }) {
            if (total <= maxBytes * 8 / 10) break
            val size = f.length()
            if (f.delete()) total -= size
        }
    }
}
