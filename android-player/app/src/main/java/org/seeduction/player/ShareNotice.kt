package org.seeduction.player

/**
 * Quand la notification du partage doit être à l'écran. Android l'impose pour continuer application fermée : on ne la montre donc
 * que lorsqu'il se passe quelque chose (lecture, ou des données qui circulent), jamais pour des partages qui attendent.
 */
object ShareNotice {
    /** En dessous, ce ne sont que les échanges de service entre clients : on considère que rien ne circule. */
    const val MIN_RATE = 10_000

    /** Après le dernier transfert, la notification reste un moment ; plus longtemps s'il reste un téléchargement à finir. */
    private const val IDLE_MS = 2 * 60_000L
    private const val UNFINISHED_MS = 10 * 60_000L

    fun moving(down: Int, up: Int): Boolean = down >= MIN_RATE || up >= MIN_RATE

    fun wanted(playing: Boolean, unfinished: Boolean, now: Long, lastTraffic: Long): Boolean =
        playing || (lastTraffic > 0 && now - lastTraffic < if (unfinished) UNFINISHED_MS else IDLE_MS)

    fun text(down: Int, up: Int, unfinished: Boolean, playing: Boolean, speed: (Int) -> String): String = when {
        down >= MIN_RATE -> "Téléchargement · ↓ " + speed(down) + if (up >= MIN_RATE) " · ↑ " + speed(up) else ""
        up >= MIN_RATE -> "Partage en cours · ↑ " + speed(up)
        playing -> "Lecture en cours"
        unfinished -> "Téléchargement en attente de partageurs"
        else -> "Partage en attente"
    }
}
