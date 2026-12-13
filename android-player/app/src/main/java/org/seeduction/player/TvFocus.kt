package org.seeduction.player

import android.content.Context
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

/*
 * La sélection à la télécommande ne doit jamais partir ailleurs que là où la flèche l'envoie. Laissé à lui-même, Android cherche « la vue la plus proche » :
 * au bout d'une rangée il saute sur un bouton voisin, entre deux rangées le défilement de la page garde la sélection pour lui, et dans une grille il peut
 * changer de colonne. Ces deux listes décident elles-mêmes.
 */

/**
 * Le menu du haut : quand la sélection y monte depuis la page, elle arrive sur `entry` (Accueil) et non sur ce qui se trouve le plus près
 * (l'icône du profil, à droite). Une fois dans le menu, gauche et droite parcourent tout normalement.
 */
class NavBar(context: Context) : android.widget.LinearLayout(context) {
    var entry: View? = null

    override fun addFocusables(views: ArrayList<View>, direction: Int, focusableMode: Int) {
        val first = entry
        if (first != null && direction == View.FOCUS_UP && !hasFocus() && first.isFocusable) views.add(first) else super.addFocusables(views, direction, focusableMode)
    }
}

/** Une rangée d'affiches : gauche et droite restent dans la rangée, haut et bas passent à la rangée voisine, là où on l'avait laissée. */
class RailView(context: Context) : RecyclerView(context) {
    private var last = 0

    override fun requestChildFocus(child: View?, focused: View?) {
        super.requestChildFocus(child, focused)
        if (child != null) getChildAdapterPosition(child).let { if (it != NO_POSITION) last = it }
    }

    override fun focusSearch(focused: View, direction: Int): View? {
        val item = findContainingItemView(focused) ?: return super.focusSearch(focused, direction)
        val position = getChildAdapterPosition(item)
        val count = adapter?.itemCount ?: 0
        if ((direction == View.FOCUS_LEFT && position == 0) || (direction == View.FOCUS_RIGHT && position == count - 1)) return focused
        return super.focusSearch(focused, direction)
    }

    /** Traité ici, avant que la page qui défile ne s'empare des flèches haut et bas. */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (super.dispatchKeyEvent(event)) return true
        if (event.action != KeyEvent.ACTION_DOWN) return false
        val step = when (event.keyCode) { KeyEvent.KEYCODE_DPAD_UP -> -1; KeyEvent.KEYCODE_DPAD_DOWN -> 1; else -> return false }
        val rail = parent as? ViewGroup ?: return false
        val page = rail.parent as? ViewGroup ?: return false
        var i = page.indexOfChild(rail) + step
        while (i in 0 until page.childCount) {
            val other = page.getChildAt(i)
            val list = railOf(other)
            if (list != null && list.takeFocus()) return true
            // Autre chose de sélectionnable entre les deux (boutons) : Android s'en charge.
            if (list == null && other.hasFocusable()) return false
            i += step
        }
        // En bas de la page, on reste sur place ; en haut, la flèche monte vers le menu.
        return step > 0
    }

    private fun railOf(view: View): RailView? = (view as? ViewGroup)?.let { g -> (0 until g.childCount).map { g.getChildAt(it) }.filterIsInstance<RailView>().firstOrNull() }

    /** Prend la sélection sur l'affiche laissée la dernière fois (ou la première visible). */
    fun takeFocus(): Boolean {
        val lm = layoutManager as? LinearLayoutManager ?: return false
        val view = lm.findViewByPosition(last) ?: lm.findViewByPosition(lm.findFirstCompletelyVisibleItemPosition().coerceAtLeast(lm.findFirstVisibleItemPosition())) ?: getChildAt(0)
        return view?.requestFocus() == true
    }
}

/** La grille d'affiches : chaque flèche va à la case voisine, et on reste sur place au bord. */
class PosterGrid(context: Context, private val columns: Int) : RecyclerView(context) {
    /** La bande A–Z à droite de la grille, quand il y en a une. */
    var beside: (() -> View?)? = null

    override fun focusSearch(focused: View, direction: Int): View? {
        val item = findContainingItemView(focused) ?: return super.focusSearch(focused, direction)
        val position = getChildAdapterPosition(item)
        val count = adapter?.itemCount ?: 0
        if (position == NO_POSITION || count == 0) return focused
        val target = gridNeighbor(position, direction, columns, count) ?: return super.focusSearch(focused, direction)
        if (target == position) return (if (direction == View.FOCUS_RIGHT) beside?.invoke() else null) ?: focused
        val lm = layoutManager as GridLayoutManager
        lm.findViewByPosition(target)?.let { return it }
        // La rangée n'est pas encore dessinée : on y défile, puis on la sélectionne.
        scrollToPosition(target)
        post { lm.findViewByPosition(target)?.requestFocus() }
        return focused
    }
}

/**
 * La case voisine dans une grille de `columns` colonnes : la même position quand on est au bord (on ne bouge pas), null quand la flèche sort par le haut
 * (vers les filtres et le menu). Vers une dernière rangée incomplète, on va à sa dernière case.
 */
fun gridNeighbor(position: Int, direction: Int, columns: Int, count: Int): Int? = when (direction) {
    View.FOCUS_LEFT -> if (position % columns == 0) position else position - 1
    View.FOCUS_RIGHT -> if (position % columns == columns - 1 || position == count - 1) position else position + 1
    View.FOCUS_UP -> if (position < columns) null else position - columns
    View.FOCUS_DOWN -> if (position / columns >= (count - 1) / columns) position else minOf(position + columns, count - 1)
    else -> null
}

/** Sur télé, la dernière case d'une rangée : « Voir tout » (on y arrive simplement en allant au bout vers la droite). */
class MoreAdapter(private val widthPx: Int, private val heightPx: Int, private val onClick: () -> Unit) : RecyclerView.Adapter<MoreAdapter.Holder>() {
    class Holder(view: View) : RecyclerView.ViewHolder(view)

    override fun getItemCount() = 1

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val c = parent.context
        val box = android.widget.LinearLayout(c).apply {
            orientation = android.widget.LinearLayout.VERTICAL; gravity = android.view.Gravity.CENTER; isClickable = true; contentDescription = "Voir tout"
            background = c.sharpGlass(Ui.GOLD, 6f, 0.10f, false); layoutParams = RecyclerView.LayoutParams(widthPx, heightPx)
        }
        box.addView(c.icon(R.drawable.ic_chevron, 30, Ui.GOLD2))
        box.addView(c.label("Voir tout", 13f, Ui.TEXT, Ui.bold).apply { gravity = android.view.Gravity.CENTER; setPadding(0, c.dp(6), 0, 0) })
        box.tvFocus(6f, 1.07f)
        box.setOnClickListener { onClick() }
        return Holder(box)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {}
}
