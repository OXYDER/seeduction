package org.seeduction.player

/** La plus petite case du menu au doigt, en dp. */
private const val MIN_CELL = 55

/**
 * Menu au doigt : la largeur d'une case (en dp) et s'il doit défiler. Tout tient tant que chaque case a sa largeur minimale ;
 * sinon une demi-case dépasse au bord, pour qu'on voie qu'il y en a d'autres.
 */
internal fun phoneMenuCell(widthDp: Int, count: Int): Pair<Int, Boolean> {
    if (count * MIN_CELL <= widthDp) return minOf(widthDp / count.coerceAtLeast(1), 96) to false
    val visible = kotlin.math.floor(widthDp.toDouble() / MIN_CELL - 0.5) + 0.5
    return (widthDp / visible).toInt() to true
}
