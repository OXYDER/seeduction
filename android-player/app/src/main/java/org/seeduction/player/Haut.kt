package org.seeduction.player

import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity

/**
 * Remonter en haut d'un long défilement sans appuyer cinquante fois sur « haut » : la touche Retour (ou Menu) remonte d'un coup, et au doigt une pastille « Haut » apparaît.
 * La logique de décision est pure (testée) ; les vues plus bas la branchent aux écrans.
 */

/** Assez loin du haut pour qu'un retour en haut vaille la peine : plus d'un tiers d'écran de défilement. */
fun farFromTop(offsetPx: Int, screenHeightPx: Int): Boolean = offsetPx > screenHeightPx / 3

/** Le bouton « Avancer de 90 s » : pendant les premières minutes d'un film ou d'un épisode assez long, quand aucun repère d'intro n'est connu. */
fun aheadOffered(positionMs: Long, lengthMs: Long): Boolean = lengthMs >= 15 * 60_000L && positionMs in 8_000L..240_000L

/** Ce que fait la touche Retour de l'accueil : remonter, revenir à l'Accueil, ou passer en arrière-plan (l'application n'est jamais fermée par Retour : elle reste joignable pour les lectures lancées depuis le site). */
enum class BackStep { TOP, HOME, BACKGROUND }

fun backStep(farFromTop: Boolean, onHome: Boolean): BackStep = when {
    farFromTop -> BackStep.TOP
    !onHome -> BackStep.HOME
    else -> BackStep.BACKGROUND
}

/**
 * La pastille « Haut » des téléphones et tablettes tactiles (sur télé, la télécommande a Retour et Menu : une pastille n'y serait qu'un arrêt de plus
 * sur le chemin des flèches). Posée par-dessus l'écran, hors de la route des flèches.
 */
class TopPill(private val act: AppCompatActivity, private val onTop: () -> Unit) {
    val view: View = LinearLayout(act).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; isClickable = true; isFocusable = false
        setPadding(act.dp(12), act.dp(8), act.dp(16), act.dp(8)); background = act.sharpGlass(Ui.GOLD, 20f, 0.22f, false)
        contentDescription = "Remonter en haut"
        addView(act.icon(R.drawable.ic_up, 18, Ui.GOLD2))
        addView(act.label("Haut", 12.5f, Ui.TEXT, Ui.bold).apply { setPadding(act.dp(4), 0, 0, 0) })
        setOnClickListener { onTop() }
        visibility = View.GONE; alpha = 0f
    }
    private var shown = false

    /** Posée en bas à droite d'un conteneur, au-dessus de la barre du bas (`bottomDp`). */
    fun attachTo(parent: FrameLayout, bottomDp: Int) {
        parent.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { setMargins(0, 0, act.dp(14), act.dp(bottomDp)) })
    }

    fun update(far: Boolean) {
        if (act.isTv() || far == shown) return
        shown = far
        view.animate().cancel()
        if (far) { view.visibility = View.VISIBLE; view.animate().alpha(1f).setDuration(180).start() }
        else view.animate().alpha(0f).setDuration(140).withEndAction { if (!shown) view.visibility = View.GONE }.start()
    }
}
