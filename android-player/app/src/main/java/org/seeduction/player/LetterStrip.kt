package org.seeduction.player

import android.graphics.Color
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** Toute la bande, dans l'ordre. */
val STRIP_LETTERS: List<String> = listOf("#") + ('A'..'Z').map { it.toString() }

/** La lettre du titre à la position donnée : la dernière qui commence à cet endroit ou avant. `starts` : lettre et première position, dans l'ordre. */
fun letterAt(starts: List<Pair<String, Int>>, position: Int): String? = starts.lastOrNull { it.second <= position }?.first ?: starts.firstOrNull()?.first

/** Les pages (60 titres, à partir de 1) qui couvrent les positions `first` à `last` d'une liste de `total` titres. */
fun pagesFor(first: Int, last: Int, total: Int, size: Int = 60): IntRange =
    if (total <= 0) IntRange.EMPTY else (first.coerceIn(0, total - 1) / size + 1)..(last.coerceIn(0, total - 1) / size + 1)

/**
 * La bande A–Z à droite d'une liste triée par nom (comme Plex ou Jellyfin) : la lettre de l'endroit où on est reste allumée pendant
 * qu'on défile, et en choisir une y saute. Les lettres sans titre sont pâles. À la télécommande, « droite » depuis la dernière
 * colonne y entre sur la lettre courante, « gauche » revient aux affiches.
 */
class LetterStrip(private val act: AppCompatActivity, private val onPick: (position: Int) -> Unit) {
    private var starts: List<Pair<String, Int>> = emptyList()
    private var current: String? = null
    private val cells: List<TextView> = STRIP_LETTERS.map { letter ->
        act.label(letter, 10f, Ui.TEXT, Ui.bold).apply {
            gravity = Gravity.CENTER; includeFontPadding = false
            setOnClickListener { starts.firstOrNull { it.first == letter }?.let { onPick(it.second); show(letter) } }
            tvFocus(3f, 1.25f)
        }
    }

    val view: LinearLayout = object : LinearLayout(act) {
        // En arrivant des affiches, la télécommande tombe sur la lettre courante et non sur la plus proche à l'écran.
        override fun addFocusables(views: ArrayList<View>, direction: Int, focusableMode: Int) {
            val here = entry()
            if (!hasFocus() && here != null) views.add(here) else super.addFocusables(views, direction, focusableMode)
        }
    }.apply {
        orientation = LinearLayout.VERTICAL; visibility = View.GONE; clipChildren = false
        cells.forEach { addView(it, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)) }
    }

    /** La lettre où la télécommande arrive (null : bande cachée). */
    fun entry(): View? = if (view.visibility != View.VISIBLE) null else cells.getOrNull(STRIP_LETTERS.indexOf(current))?.takeIf { it.isFocusable }

    fun set(letters: List<Pair<String, Int>>) {
        starts = letters
        cells.forEachIndexed { i, cell ->
            val there = letters.any { it.first == STRIP_LETTERS[i] }
            cell.isFocusable = there; cell.isClickable = there
        }
        current = letters.firstOrNull()?.first
        paint()
        view.visibility = if (letters.isEmpty()) View.GONE else View.VISIBLE
    }

    fun hide() { starts = emptyList(); view.visibility = View.GONE }

    /** On est rendu à la position donnée de la liste. */
    fun follow(position: Int) { letterAt(starts, position)?.let { show(it) } }

    private fun show(letter: String) { if (letter != current) { current = letter; paint() } }

    private fun paint() {
        cells.forEachIndexed { i, cell ->
            val on = STRIP_LETTERS[i] == current
            cell.setTextColor(if (on) Ui.INK else if (cell.isFocusable) Ui.TEXT else Color.parseColor("#3A435C"))
            cell.background = roundRect(if (on) Ui.GOLD else Color.TRANSPARENT, act.dpf(3f))
        }
    }
}
