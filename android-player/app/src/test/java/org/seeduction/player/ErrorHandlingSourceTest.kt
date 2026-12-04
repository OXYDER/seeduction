package org.seeduction.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import kotlin.coroutines.cancellation.CancellationException

/**
 * Empêche le retour de « Impossible de charger le catalogue : StandaloneCoroutine was cancelled » : un chargement annulé n'est pas une panne,
 * et l'utilisateur ne doit jamais lire le texte technique d'une exception.
 */
class ErrorHandlingSourceTest {
    private val sources: List<File> = File("src/main/java/org/seeduction/player").walkTopDown().filter { it.extension == "kt" }.toList()

    /** Ce qui attend (et peut donc être annulé en route). */
    private val waits = listOf("VodApi.", "SiteApi.", "loader(", "delay(", "ConnectionSpeed.", "DeviceSync.", "Updater.available(", "Updater.download(", "check(pin)")

    /** Le code sans les commentaires ni le contenu des chaînes (les accolades n'y comptent pas). */
    private fun bare(code: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < code.length) {
            val c = code[i]
            when {
                code.startsWith("//", i) -> { while (i < code.length && code[i] != '\n') i++ }
                code.startsWith("/*", i) -> { val end = code.indexOf("*/", i + 2).let { if (it < 0) code.length else it + 2 }; repeat(code.substring(i, end).count { it == '\n' }) { out.append('\n') }; i = end }
                code.startsWith("\"\"\"", i) -> { i = code.indexOf("\"\"\"", i + 3).let { if (it < 0) code.length else it + 3 }; out.append("\"\"") }
                c == '"' || c == '\'' -> {
                    var j = i + 1
                    while (j < code.length && code[j] != c && code[j] != '\n') j += if (code[j] == '\\') 2 else 1
                    out.append(c).append(c); i = j + 1
                }
                else -> { out.append(c); i++ }
            }
        }
        return out.toString()
    }

    /** L'indice qui suit l'accolade fermante du bloc ouvert en `open`. */
    private fun blockEnd(code: String, open: Int): Int {
        var depth = 0
        for (i in open until code.length) {
            if (code[i] == '{') depth++
            if (code[i] == '}' && --depth == 0) return i + 1
        }
        return code.length
    }

    private class Try(val file: String, val line: Int, val body: String, val caught: List<String>)

    private fun triesOf(file: File): List<Try> {
        val code = bare(file.readText())
        return Regex("\\btry\\s*\\{").findAll(code).map { m ->
            val open = m.range.last
            var end = blockEnd(code, open)
            val body = code.substring(open, end)
            val caught = mutableListOf<String>()
            val clause = Regex("\\s*catch\\s*\\(\\s*\\w+\\s*:\\s*([\\w.]+)\\s*\\)\\s*\\{")
            while (true) {
                val c = clause.find(code, end)?.takeIf { it.range.first == end } ?: break
                caught.add(c.groupValues[1].substringAfterLast('.'))
                end = blockEnd(code, c.range.last)
            }
            Try(file.name, code.substring(0, m.range.first).count { it == '\n' } + 1, body, caught)
        }.toList()
    }

    @Test
    fun `un chargement annule n'est jamais traite comme une erreur`() {
        assertTrue("sources introuvables", sources.size > 10)
        val faults = sources.flatMap { triesOf(it) }.filter { t -> waits.any { t.body.contains(it) } }.mapNotNull { t ->
            val broad = t.caught.indexOfFirst { it == "Exception" || it == "Throwable" || it == "IllegalStateException" || it == "RuntimeException" }
            val cancel = t.caught.indexOf("CancellationException")
            if (broad >= 0 && (cancel < 0 || cancel > broad)) "${t.file} ligne ${t.line}" else null
        }
        assertEquals("Ajoute « catch (e: CancellationException) { throw e } » en premier", emptyList<String>(), faults)
    }

    @Test
    fun `le message technique d'une exception n'est jamais montre`() {
        val shows = Regex("(Toast\\.makeText|showError|showLoginError|\\.text\\s*=|errorPanel)[^\\n]*\\b(e|ex|error)\\.(message|localizedMessage|toString\\(\\))")
        val faults = sources.flatMap { f -> bare(f.readText()).lines().mapIndexedNotNull { i, line -> if (shows.containsMatchIn(line)) "${f.name} ligne ${i + 1}" else null } }
        assertEquals("Utilise userMessage(e)", emptyList<String>(), faults)
    }

    @Test
    fun `les messages montres sont en francais`() {
        assertEquals("Chargement interrompu. Réessaie.", userMessage(CancellationException("StandaloneCoroutine was cancelled")))
        assertTrue(userMessage(IOException("Unable to resolve host")).startsWith("Connexion au site impossible"))
        assertTrue(userMessage(NullPointerException("x")).startsWith("Une erreur inattendue"))
        assertEquals("Ce titre n'est plus disponible.", userMessage(SiteException("Ce titre n'est plus disponible.")))
    }
}
