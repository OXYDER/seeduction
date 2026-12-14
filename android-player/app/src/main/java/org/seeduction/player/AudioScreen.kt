package org.seeduction.player

import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** Un onglet d'écoute (Radios ou Balados) : son écran, avec son titre au doigt. Sur une télé, le menu allumé suffit : la hauteur va à la liste. */
class AudioScreen(act: VodHomeActivity, val content: VodScreen, name: String) : VodScreen {
    override val view: View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; background = AmbientDrawable(); clipChildren = false
        val tv = act.isTv()
        val side = act.dp(if (tv) 44 else 14)
        if (!tv) addView(act.label(name, 23f, Ui.TEXT, Ui.black), LinearLayout.LayoutParams(WRAP, WRAP).apply { setMargins(side, act.dp(14), side, act.dp(8)) })
        addView(content.view, LinearLayout.LayoutParams(MATCH, 0, 1f).apply { if (tv) topMargin = act.dp(8) })
    }

    override fun onShow() { content.onShow() }
    override fun onBack(): Boolean = content.onBack()
    override fun scrollOffset() = content.scrollOffset()
    override fun scrollToTop() { content.scrollToTop() }
}
