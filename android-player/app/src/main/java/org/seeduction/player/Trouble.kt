package org.seeduction.player

/**
 * Quand la lecture n'avance plus alors qu'il manque des données : d'où ça vient, quoi dire, et quoi proposer. Logique pure (testée) : aucun mot technique à l'écran.
 */

/** Une autre version du même film ou du même épisode. */
data class Alternative(val torrentId: String, val fileIndex: Int, val size: Long, val seeders: Int, val quality: String, val language: String?)

/** Ce que le site dit de la version qui bloque. `seeders` : -1 quand le site ne sait pas répondre à la question. */
data class Alternatives(val removed: Boolean, val seeders: Int, val bitrateMbps: Float, val best: Alternative?, val lighter: Alternative?) {
    companion object { val UNKNOWN = Alternatives(removed = false, seeders = -1, bitrateMbps = 0f, best = null, lighter = null) }
}

enum class TroubleKind { OFFLINE, SITE_DOWN, REMOVED, NO_SEEDER, SLOW_LINK, SLOW_SOURCE, UNREACHABLE }

data class Trouble(val kind: TroubleKind, val title: String, val detail: String, val offer: Alternative? = null) {
    /** Rien ne changera tant que la connexion ou le site n'est pas revenu : on propose de réessayer, pas d'attendre. */
    val retryable: Boolean get() = kind == TroubleKind.OFFLINE || kind == TroubleKind.SITE_DOWN
}

/**
 * `internet` : l'extérieur répond-il ; `site` : la réponse de Seeduction (null : il ne répond pas) ; `receivingMbps` : ce qui est vraiment arrivé pendant l'attente ;
 * `linkMbps` : le débit mesuré de l'appareil (0 : inconnu). Null : les données arrivent assez vite, il n'y a rien à dire.
 */
fun diagnose(internet: Boolean, site: Alternatives?, receivingMbps: Float, linkMbps: Float): Trouble? {
    if (!internet) return Trouble(TroubleKind.OFFLINE, "Ta connexion Internet est coupée", "Vérifie le Wi-Fi ou le câble, puis réessaie.")
    if (site == null) return Trouble(TroubleKind.SITE_DOWN, "Seeduction ne répond pas", "Réessaie dans quelques minutes.")
    val none = "Aucune autre version pour le moment."
    val needed = site.bitrateMbps
    if (needed > 0 && receivingMbps >= needed * 0.9f) return null
    if (site.removed) return Trouble(TroubleKind.REMOVED, "Cette version n'est plus offerte", if (site.best == null) none else "Une autre version est disponible.", site.best)
    // Le site compte zéro partageur, mais des données arrivent encore : quelqu'un vient de partir ou d'arriver, on ne dit pas « plus personne ».
    if (site.seeders == 0 && receivingMbps <= 0.05f) return Trouble(TroubleKind.NO_SEEDER, "Plus personne ne partage cette version", if (site.best == null) none else "Une autre version est disponible.", site.best)
    if (needed > 0 && linkMbps > 0 && linkMbps < needed * 1.1f) return Trouble(
        TroubleKind.SLOW_LINK, "Ta connexion est trop lente pour cette qualité",
        if (site.lighter == null) "Aucune version plus légère : laisse le film prendre de l'avance." else "Une version plus légère devrait passer.", site.lighter,
    )
    if (receivingMbps > 0.05f) {
        val offer = site.lighter ?: site.best
        return Trouble(TroubleKind.SLOW_SOURCE, "Le partage est trop lent en ce moment", if (offer == null) none else "Tu peux attendre ou essayer une autre version.", offer)
    }
    return Trouble(TroubleKind.UNREACHABLE, "Les partageurs ne répondent pas", "Le problème peut venir d'eux ou de ton réseau.", site.best)
}

/** « Continuer à 1:02:35 en 720p · VFF », ou « Regarder en 720p » quand rien n'avait été regardé. */
fun offerText(offer: Alternative, positionSeconds: Int): String {
    val version = "en " + offer.quality + (offer.language?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: "")
    return if (positionSeconds > 30) "Continuer à " + formatClock(positionSeconds.toLong()) + " " + version else "Regarder $version"
}

/** Où demander à reprendre sur l'autre version : un peu avant (le lecteur recule encore de 5 secondes), pour raccrocher. */
fun switchStart(positionSeconds: Int): Int = if (positionSeconds > 30) positionSeconds - 5 else 0

private const val PAL = 25.0 / (24000.0 / 1001)

/**
 * La même position sur une autre version : `second` vrai quand elle n'est qu'approximative. La résolution et le codec ne changent rien au temps ;
 * une version accélérée (25 images/s) se convertit ; des durées très différentes (version longue) ne se devinent pas.
 */
fun adjustPosition(position: Int, oldDuration: Int, newDuration: Int): Pair<Int, Boolean> {
    if (position <= 0 || oldDuration <= 0 || newDuration <= 0) return position to false
    val ratio = newDuration.toDouble() / oldDuration
    if (Math.abs(ratio - 1) <= 0.01) return position to false
    if (Math.abs(ratio - PAL) <= 0.006 || Math.abs(ratio - 1 / PAL) <= 0.006) return Math.round(position * ratio).toInt() to false
    return position.coerceAtMost((newDuration - 30).coerceAtLeast(0)) to (Math.abs(newDuration - oldDuration) > 90)
}

/** Les vidéos complètes qu'on peut regarder sans le site (jamais la section XXX : son NIP se vérifie en ligne). */
fun watchableOffline(sessions: List<SessionInfo>): List<SessionInfo> =
    sessions.filter { it.completedAt > 0 && !it.adult && it.album == null }.sortedByDescending { maxOf(it.usedAt, it.addedAt) }.distinctBy { (it.torrentId ?: it.id) to it.fileIndex }

/** Le fichier complet de ce titre déjà sur l'appareil, s'il y en a un : la lecture n'a alors pas besoin du site. */
fun completeCopy(sessions: List<SessionInfo>, torrentId: String, fileIndex: Int): SessionInfo? =
    sessions.firstOrNull { it.torrentId == torrentId && it.fileIndex == fileIndex && it.completedAt > 0 }

enum class Stall { NONE, STUCK, RECOVERED }

/**
 * L'attente pendant la lecture, seconde par seconde. Les saccades répétées s'additionnent ; seule une reprise de `recovery` secondes d'affilée remet à zéro.
 * Ne dépend pas du signal « mise en mémoire » de VLC, qu'il n'envoie pas forcément quand le flux tarit : il suffit que l'image devrait avancer et ne bouge pas.
 */
class StallCounter(private val limit: Int, private val recovery: Int = 10) {
    private var waited = 0
    private var smooth = 0

    /** `expected` : l'image devrait avancer (pas en pause) ; `advanced` : elle a bougé depuis la dernière seconde. STUCK : il est temps de chercher pourquoi. */
    fun second(expected: Boolean, advanced: Boolean): Stall {
        if (advanced) {
            if (++smooth != recovery) return Stall.NONE
            waited = 0
            return Stall.RECOVERED
        }
        if (!expected) return Stall.NONE
        smooth = 0
        if (++waited < limit) return Stall.NONE
        waited = 0
        return Stall.STUCK
    }

    /** Depuis combien de secondes on attend (0 : pas d'attente en cours). */
    val waiting: Int get() = waited
}

/** La lecture s'est arrêtée loin de la fin d'un fichier incomplet : une coupure, pas « regardé jusqu'au bout ». */
fun interrupted(fileComplete: Boolean, positionMs: Long, lengthMs: Long): Boolean = !fileComplete && (lengthMs <= 0 || positionMs < lengthMs * 9 / 10)
