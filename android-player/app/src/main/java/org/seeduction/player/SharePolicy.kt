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

/** Ce qu'on tente quand un téléchargement attendu ne reçoit plus rien. */
enum class Rescue { NONE, RECONNECT, ANNOUNCE, RESTART }

/**
 * `ticks` : nombre de tours de surveillance (3 s) d'affilée sans rien recevoir. La lecture en cours est relancée vite (se reconnecter aux partageurs, redemander la liste
 * au tracker, puis redémarrer le torrent), les téléchargements de fond plus calmement. Le cycle recommence tant que rien n'arrive.
 */
fun rescueAt(ticks: Int, played: Boolean, peers: Int = -1): Rescue {
    if (ticks <= 0) return Rescue.NONE
    // Plus aucun partageur connecté pendant une lecture (souvent le seul qu'on avait) : on le recontacte à chaque tour (1 s), redemande la liste au tracker au 3e, redémarre le torrent au 6e (et TorrentService le remet à neuf au 10e).
    if (played && peers == 0) return when (ticks % 20) { 3 -> Rescue.ANNOUNCE; 6 -> Rescue.RESTART; else -> Rescue.RECONNECT }
    return if (played) when (ticks % 20) { 2, 8 -> Rescue.RECONNECT; 4 -> Rescue.ANNOUNCE; 12 -> Rescue.RESTART; else -> Rescue.NONE }
    else when (ticks % 200) { 10 -> Rescue.RECONNECT; 30 -> Rescue.ANNOUNCE; 60 -> Rescue.RESTART; else -> Rescue.NONE }
}

// ------------------------------------------------------------------ mémoire tampon intelligente (lecture qui rattrape le téléchargement)

enum class BufferAction { NONE, PAUSE, RESUME }

/**
 * Quand le téléchargement n'avance pas plus vite que la lecture, l'image rattrape les données et saccade sans fin. On préfère une vraie pause : on s'arrête quand il reste
 * moins de `LOW` secondes d'avance, et on ne repart que lorsque la réserve est confortable. `aheadSeconds` : secondes de film déjà reçues devant la position
 * (infini si tout est reçu jusqu'à la fin).
 */
object SmartBuffer {
    const val LOW = 8.0
    const val QUICK_HIGH = 15.0 // début de lecture ou après un saut : on ne fait pas attendre longtemps
    /** Après un « lecture » du membre, la pause automatique ne repasse pas avant ce délai : sinon la lecture repartait une seconde puis se remettait en pause. */
    const val GRACE_MS = 20_000L

    /** Ce qui manque devant la lecture, en mots simples : « il manque un morceau à 12 % du film, aucun des 3 pairs ne l'a ». */
    fun holeLabel(percent: Int, peersWith: Int, peers: Int): String = when {
        peersWith == 0 -> "il manque un morceau à $percent % du film, aucun des $peers pairs ne l'a"
        peersWith == 1 -> "il manque un morceau à $percent % du film, 1 pair l'a"
        peersWith > 1 -> "il manque un morceau à $percent % du film, $peersWith pairs l'ont"
        else -> "il manque un morceau à $percent % du film"
    }

    /** L'avance affichée dans les statistiques : « avance 42 s », « avance 3 min » ; rien quand tout est reçu jusqu'à la fin. */
    fun aheadLabel(aheadSeconds: Double): String? = when {
        aheadSeconds.isNaN() || aheadSeconds.isInfinite() -> null
        aheadSeconds < 90 -> "avance " + aheadSeconds.toInt() + " s"
        else -> "avance " + (aheadSeconds / 60).toInt() + " min"
    }

    /** Réserve à atteindre avant de repartir : plus grande quand la vitesse de téléchargement ne suffit pas au débit de la vidéo (moins de pauses, mais plus longues). */
    fun high(downBytesPerSec: Long, videoBytesPerSec: Double, peers: Int = 2): Double {
        val base = when {
            videoBytesPerSec <= 0 -> 45.0
            downBytesPerSec <= 0 -> 60.0
            else -> { val ratio = downBytesPerSec / videoBytesPerSec; when { ratio >= 1.5 -> 30.0; ratio >= 1.0 -> 45.0; ratio >= 0.6 -> 90.0; else -> 120.0 } }
        }
        // Un seul partageur (ou aucun pour l'instant) : une coupure de sa part n'a pas de relève, donc une réserve plus grande pour la traverser sans pause.
        return if (peers <= 1) maxOf(base, 75.0) else base
    }

    fun decide(playing: Boolean, smartPaused: Boolean, aheadSeconds: Double, highSeconds: Double): BufferAction = when {
        smartPaused && aheadSeconds >= highSeconds -> BufferAction.RESUME
        !smartPaused && playing && aheadSeconds < LOW -> BufferAction.PAUSE
        else -> BufferAction.NONE
    }
}
