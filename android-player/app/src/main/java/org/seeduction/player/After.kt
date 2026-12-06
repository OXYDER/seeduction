package org.seeduction.player

import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity

/**
 * « Et maintenant ? » : à la fin d'un film (ou du dernier épisode d'une série), quelques titres proches de ce qu'on vient de voir, chacun avec sa raison
 * (« Même saga que… », « Réalisé par… »). Le décor derrière change avec la sélection. Les titres viennent du serveur (`GET /vod/after`), qui ne propose que
 * ce que ce profil a le droit de voir ; le lecteur ne lance cet écran que s'il y a au moins un titre.
 */
class AfterActivity : AppCompatActivity() {
    override fun onStart() { super.onStart(); Presence.enter(this) }
    override fun onStop() { super.onStop(); Presence.leave() }
    override fun onResume() { super.onResume(); backToProfileGate() }

    private lateinit var backdrop: ImageView
    private var shownId: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val items = pending
        if (items.isEmpty()) { finish(); return }
        val tv = isTv()
        val root = FrameLayout(this).apply { setBackgroundColor(Ui.BG) }
        backdrop = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP; kenBurns() }
        root.addView(backdrop, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // Le décor se fond dans le noir : à gauche pour le texte, en bas pour les affiches.
        root.addView(View(this).apply { background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Ui.BG, Fx.alpha(Ui.BG, 0.7f), Fx.alpha(Ui.BG, 0.35f))) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(View(this).apply { background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(Ui.BG, Fx.alpha(Ui.BG, 0.85f), Color.TRANSPARENT)) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val side = dp(if (tv) 56 else 18)
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(side, dp(if (tv) 36 else 28), side, dp(if (tv) 28 else 20)) }
        col.addView(ShimmerText(this).apply { text = "Et maintenant ?"; textSize = if (tv) 30f else 26f; typeface = Ui.black })
        col.addView(label("Dans la même veine que ce que tu viens de regarder.", 13.5f, Ui.MUTED).apply { setPadding(0, dp(4), 0, dp(if (tv) 22 else 16)) })

        val cardW = if (tv) (screenW() * 0.17f).toInt() else (screenW() * 0.40f).toInt()
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(0, dp(8), dp(8), dp(8)) }
        var first: View? = null
        items.forEachIndexed { index, item ->
            val card = card(item, cardW)
            if (first == null) first = card
            row.addView(card, LinearLayout.LayoutParams(cardW, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(if (tv) 18 else 12) })
            card.riseIn(120L * index, 22)
        }
        col.addView(HorizontalScrollView(this).apply { addView(row); isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false })
        col.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))
        col.addView(pillButton("Retour au catalogue", R.drawable.ic_back, false) { finish() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)

        setBackdrop(items.first())
        first?.requestFocus()
    }

    private fun setBackdrop(item: VodItem) {
        if (shownId == item.id) return
        val firstTime = shownId == null
        shownId = item.id
        Images.load(backdrop, item.backdrop ?: item.cover, screenW() * 2)
        backdrop.animate().cancel(); backdrop.alpha = if (firstTime) 0f else 0.3f
        backdrop.animate().alpha(1f).setDuration(520).start()
    }

    /** Une affiche avec le titre et, en or, ce qui l'apparente à ce qu'on vient de voir. */
    private fun card(item: VodItem, width: Int): View {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; isClickable = true; isFocusable = true; contentDescription = item.title }
        val frame = FrameLayout(this).apply {
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, dpf(6f)) } }
            clipToOutline = true; setBackgroundColor(Ui.SURFACE2)
        }
        val img = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        frame.addView(img, FrameLayout.LayoutParams(width, (width * 1.5f).toInt()))
        Images.load(img, item.cover ?: item.backdrop, width * 2)
        if (item.cover == null && item.backdrop == null) frame.addView(label(item.title, 12f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER }, FrameLayout.LayoutParams(width, (width * 1.5f).toInt()))
        box.addView(frame)
        box.addView(label(item.title, 13f, Ui.TEXT, Ui.bold).apply { maxLines = 2; setPadding(0, dp(8), 0, 0) })
        box.addView(label(listOfNotNull(item.year?.toString(), item.quality).joinToString(" · "), 11f, Ui.MUTED).apply { maxLines = 1 })
        item.reason?.takeIf { it.isNotBlank() }?.let { box.addView(label(it, 11.5f, Ui.GOLD2, Ui.medium).apply { maxLines = 3; setPadding(0, dp(4), 0, 0) }) }
        box.tvFocus(6f, 1.07f, frame) { has -> if (has) setBackdrop(item) }
        box.setOnClickListener { openItem(item); finish() }
        return box
    }

    companion object {
        /** Les titres à montrer, posés par le lecteur juste avant d'ouvrir l'écran (même processus : rien à sérialiser). */
        @Volatile var pending: List<VodItem> = emptyList()
    }
}
