package org.seeduction.player

import android.graphics.Color
import android.view.Gravity
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity

// Les affiches sont compactes par défaut (on voit plusieurs rangées d'un coup) ; « grandes affiches » reste au choix dans les paramètres.

/** Nombre d'affiches par ligne d'une grille, d'après la largeur de l'écran en dp. */
fun posterColumns(widthDp: Int, tv: Boolean, big: Boolean): Int {
    val cell = if (big) (if (tv) 144 else 128) else (if (tv) 86 else 84)
    return ((widthDp - (if (tv) 96 else 22)) / cell).coerceIn(3, if (big) 8 else 12)
}

/** Largeur d'une affiche dans une rangée, en part de la largeur de l'écran. */
fun railPosterShare(wide: Boolean, big: Boolean): Float = if (wide) (if (big) 0.125f else 0.085f) else (if (big) 0.3f else 0.24f)

/** Largeur d'une carte « Continuer à regarder », en part de la largeur de l'écran. */
fun railCardShare(wide: Boolean, big: Boolean): Float = if (wide) (if (big) 0.27f else 0.18f) else (if (big) 0.62f else 0.46f)

/** « tous les titres » (null), les lettres, puis « # » pour ce qui commence autrement. */
val LETTERS: List<String?> = listOf<String?>(null) + ('A'..'Z').map { it.toString() } + "#"

/** La barre « A–Z » : un appui ne montre que les titres qui commencent par cette lettre. */
class LetterBar(private val act: AppCompatActivity, side: Int, initial: String?, private val onPick: (String?) -> Unit) {
    var selected: String? = initial
        private set
    private val cells = LETTERS.map { letter ->
        act.label(letter ?: "A–Z", 13f, Ui.TEXT, Ui.bold).apply {
            gravity = Gravity.CENTER; minWidth = act.dp(27); setPadding(act.dp(7), act.dp(5), act.dp(7), act.dp(5))
            isClickable = true; isFocusable = true; setOnClickListener { pick(letter) }; tvFocus(3f)
        }
    }
    val view: HorizontalScrollView = HorizontalScrollView(act).apply {
        isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false
        addView(LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; setPadding(side, act.dp(2), act.dp(16), act.dp(2)); cells.forEach { addView(it) } })
    }

    init { paint() }

    private fun pick(letter: String?) {
        if (letter == selected) return
        selected = letter
        paint()
        onPick(letter)
    }

    /** Revenir à tous les titres sans relancer la liste (l'appelant s'en charge). */
    fun clear() { selected = null; paint() }

    private fun paint() {
        cells.forEachIndexed { i, cell ->
            val on = LETTERS[i] == selected
            cell.setTextColor(if (on) Ui.INK else Ui.TEXT)
            cell.background = roundRect(if (on) Ui.GOLD else Color.TRANSPARENT, act.dpf(3f))
        }
    }
}
