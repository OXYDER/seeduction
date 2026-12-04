package org.seeduction.player

import java.io.IOException
import java.net.SocketTimeoutException
import kotlin.coroutines.cancellation.CancellationException

/** Une réponse du site qui refuse ou échoue, avec son explication en français. */
class SiteException(message: String) : IllegalStateException(message)

private const val GENERIC = "Une erreur inattendue est survenue. Réessaie."

/**
 * Ce qu'on montre quand quelque chose échoue : une phrase en français, jamais le texte technique d'une exception.
 *
 * Règle de l'application (vérifiée par ErrorHandlingSourceTest) : un chargement ANNULÉ n'est pas une erreur. Tout `try` qui attend le site
 * commence ses `catch` par `catch (e: CancellationException) { throw e }`, sinon « StandaloneCoroutine was cancelled » s'affiche à l'écran.
 */
fun userMessage(e: Throwable): String = when (e) {
    is CancellationException -> "Chargement interrompu. Réessaie."
    is VodAuthException, is ApiError, is AdultLockedException, is IllegalStateException -> e.message?.takeIf { it.isNotBlank() } ?: GENERIC
    is SocketTimeoutException -> "Le site met trop de temps à répondre. Vérifie ta connexion puis réessaie."
    is IOException -> "Connexion au site impossible. Vérifie le Wi-Fi ou les données puis réessaie."
    else -> GENERIC
}
