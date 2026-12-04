package org.seeduction.player

/** Les décisions du partage et du ménage, sans dépendance à Android (testées par SharePolicyTest). */

/** Une application vidéo externe utilisable : pas la nôtre, ni les bouche-trous d'Android TV qui répondent « None ». */
fun isRealPlayer(pkg: String, own: String): Boolean = pkg != own && !pkg.contains("frameworkpackagestubs")

/** Un fichier d'un même torrent, tel que la décision le voit. */
class ShareItem(val stopped: Boolean, val complete: Boolean)

/**
 * Un torrent doit-il tourner ? Pendant une lecture, seul celui qu'on regarde : le partage ne doit nuire ni à la lecture ni au chargement.
 * Sinon, ce qui n'est pas arrêté : un téléchargement en cours, ou un partage (en Wi-Fi seulement si c'est le réglage).
 */
fun shouldRun(items: List<ShareItem>, isPlayed: Boolean, somethingPlaying: Boolean, seedingAllowed: Boolean): Boolean {
    val wanted = items.filter { !it.stopped }
    if (isPlayed) return true
    if (somethingPlaying || wanted.isEmpty()) return false
    return wanted.any { !it.complete } || seedingAllowed
}

/** Un fichier qu'on peut supprimer pour faire de la place. `owed` : son obligation de partage n'est pas remplie. */
class CleanupCandidate(val key: String, val bytes: Long, val lastUse: Long, val owed: Boolean)

/**
 * Quels fichiers supprimer pour que l'espace libre atteigne `needed` : les plus anciens d'abord, ceux dont le partage est encore dû en dernier.
 * Liste vide : il y a déjà assez de place. Null : même en supprimant tout, ça ne rentrerait pas (alors on ne supprime rien).
 */
fun pickForCleanup(free: Long, needed: Long, candidates: List<CleanupCandidate>): List<CleanupCandidate>? {
    if (free >= needed) return emptyList()
    var total = free
    val out = mutableListOf<CleanupCandidate>()
    for (c in candidates.sortedWith(compareBy({ it.owed }, { it.lastUse }))) {
        if (c.bytes <= 0) continue
        out.add(c)
        total += c.bytes
        if (total >= needed) return out
    }
    return null
}
