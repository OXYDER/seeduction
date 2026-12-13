package org.seeduction.player

import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val RADIO = "radio"
private const val PODCASTS = "balados"

/**
 * L'onglet Audio : les radios et les balados, avec une seule barre « à l'écoute » (en haut sur une télé, accessible à la télécommande ; en bas au doigt).
 */
class AudioScreen(private val act: VodHomeActivity) : VodScreen {
    companion object {
        /** La dernière partie visitée, gardée tant que l'application vit. */
        private var last: String? = null
    }

    private val tv = act.isTv()
    private val side = act.dp(if (tv) 44 else 14)
    private var mode: String? = null
    private val radio by lazy { RadioScreen(act) }
    private val podcasts by lazy { PodcastScreen(act) }
    private val current: VodScreen get() = if (mode == PODCASTS) podcasts else radio

    private val holder = FrameLayout(act)
    private val bar = NowBar(act, { RadioService.station?.let { radio.isFavorite(it) } }) { RadioService.station?.let { radio.toggleFavorite(it) } }
    private val titles = listOf(RADIO to "Radio", PODCASTS to "Balados").map { (key, name) -> key to title(name) { show(key) } }

    private fun title(name: String, click: () -> Unit): TextView = act.label(name, if (tv) 24f else 23f, Ui.MUTED, Ui.black).apply {
        setPadding(act.dp(10), act.dp(2), act.dp(10), act.dp(2))
        isClickable = true; isFocusable = true; setOnClickListener { click() }
        tvFocus(10f)
    }

    override val view: View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; background = AmbientDrawable(); clipChildren = false
        val row = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false }
        titles.forEach { row.addView(it.second, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(6) }) }
        addView(row, LinearLayout.LayoutParams(WRAP, WRAP).apply { setMargins((side - act.dp(10)).coerceAtLeast(0), act.dp(if (tv) 8 else 14), side, act.dp(6)) })
        if (tv) addView(bar, LinearLayout.LayoutParams(MATCH, WRAP).apply { setMargins(side, 0, side, act.dp(6)) })
        addView(holder, LinearLayout.LayoutParams(MATCH, 0, 1f))
        if (!tv) addView(bar, LinearLayout.LayoutParams(MATCH, WRAP).apply { setMargins(act.dp(8), act.dp(2), act.dp(8), act.dp(6)) })
    }

    private fun show(key: String) {
        if (mode != key) {
            mode = key; last = key
            holder.removeAllViews()
            val v = current.view
            (v.parent as? ViewGroup)?.removeView(v)
            holder.addView(v, FrameLayout.LayoutParams(MATCH, MATCH))
            titles.forEach { (k, t) ->
                t.setTextColor(if (k == key) Ui.GOLD2 else Ui.MUTED)
                if (k == key) t.setShadowLayer(16f, 0f, 0f, Fx.alpha(Ui.GOLD, 0.8f)) else t.setShadowLayer(0f, 0f, 0f, 0)
            }
        }
        current.onShow()
    }

    override fun onShow() {
        // Arrivé depuis la notification : on montre ce qui joue.
        val playing = when { RadioService.episode != null -> PODCASTS; RadioService.station != null -> RADIO; else -> null }
        show(mode ?: playing ?: last ?: RADIO)
        bar.update()
    }

    override fun onBack(): Boolean = current.onBack()
    override fun scrollOffset() = current.scrollOffset()
    override fun scrollToTop() { current.scrollToTop() }
}

/** La barre « à l'écoute » : la station ou l'épisode, avec les boutons et, pour un épisode, la position. */
private class NowBar(private val act: VodHomeActivity, private val starred: () -> Boolean?, private val star: () -> Unit) : LinearLayout(act) {
    private val art = FrameLayout(act)
    private val name = act.label("", 13.5f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
    private val line = act.label("", 11f, Ui.MUTED).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
    private val progress = ProgressBar(act, null, android.R.attr.progressBarStyleHorizontal).apply {
        max = 1000
        progressTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD2)
        progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Fx.alpha(Color.WHITE, 0.18f))
    }
    private val starIcon = act.label("☆", 20f, Ui.GOLD2)
    private val starButton = button(starIcon, "Favori") { star(); update() }
    private val back = button(act.icon(R.drawable.ic_replay, 20, Ui.TEXT), "Reculer de 15 secondes") { RadioService.seek(act, RadioService.BACK_MS) }
    private val toggleIcon = act.icon(R.drawable.ic_pause, 22, Ui.INK)
    private val toggle = button(toggleIcon, "Pause ou reprendre", gold = true) { RadioService.toggle(act) }
    private val forward = button(act.icon(R.drawable.ic_forward, 20, Ui.TEXT), "Avancer de 30 secondes") { RadioService.seek(act, RadioService.FORWARD_MS) }
    private val close = button(act.icon(R.drawable.ic_close, 20, Ui.TEXT), "Arrêter l'écoute") { RadioService.stop(act) }

    private val main = Handler(Looper.getMainLooper())
    private val watcher: () -> Unit = { update() }
    private val clock = object : Runnable {
        override fun run() { if (RadioService.episode != null) position(); main.postDelayed(this, 1000) }
    }

    init {
        orientation = HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; visibility = View.GONE
        background = roundRect(Fx.alpha(Ui.SURFACE, 0.98f), act.dpf(12f), Fx.alpha(Ui.GOLD, 0.45f), act.dp(1))
        setPadding(act.dp(10), act.dp(7), act.dp(8), act.dp(7))
        addView(art, LayoutParams(act.dp(44), act.dp(44)))
        addView(LinearLayout(act).apply {
            orientation = VERTICAL; setPadding(act.dp(10), 0, act.dp(6), 0)
            addView(name); addView(line); addView(progress, LayoutParams(MATCH, act.dp(3)).apply { topMargin = act.dp(3) })
        }, LayoutParams(0, WRAP, 1f))
        listOf(starButton, back, toggle, forward, close).forEach { addView(it, LayoutParams(act.dp(40), act.dp(40)).apply { marginStart = act.dp(5) }) }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        RadioService.watch(watcher); main.post(clock); update()
    }

    override fun onDetachedFromWindow() {
        RadioService.unwatch(watcher); main.removeCallbacks(clock)
        super.onDetachedFromWindow()
    }

    private fun button(child: View, description: String, gold: Boolean = false, click: () -> Unit): View = FrameLayout(act).apply {
        contentDescription = description; isClickable = true; isFocusable = true
        background = if (gold) roundRect(Ui.GOLD2, act.dpf(20f)) else roundRect(Fx.alpha(Color.WHITE, 0.07f), act.dpf(20f))
        addView(child, FrameLayout.LayoutParams(if (child is TextView) WRAP else act.dp(22), if (child is TextView) WRAP else act.dp(22), Gravity.CENTER))
        setOnClickListener { click() }
        tvFocus(20f)
    }

    fun update() {
        val s = RadioService.station
        val e = RadioService.episode
        visibility = if (s == null && e == null) View.GONE else View.VISIBLE
        if (s == null && e == null) return
        val id = s?.id ?: e!!.id
        if (art.tag != id) { art.tag = id; artwork(act, art, s?.logo ?: e?.image, s?.name ?: e!!.showTitle, 44, s != null) }
        name.text = s?.name ?: e!!.title
        val status = when (RadioService.state) {
            RadioState.LOADING -> if (e == null) "Connexion à la station…" else "Chargement…"
            RadioState.ERROR -> if (e == null) "La station ne répond pas. Appuie sur lecture pour réessayer." else "Impossible de lire l'épisode. Appuie sur lecture pour réessayer."
            else -> null
        }
        line.text = status ?: if (s != null) (if (RadioService.state == RadioState.PAUSED) "En pause" else stationLine(s)) else line.text
        toggleIcon.setImageResource(if (RadioService.active) R.drawable.ic_pause else R.drawable.ic_play)
        val favorite = starred()
        starButton.visibility = if (favorite == null) View.GONE else View.VISIBLE
        starIcon.text = if (favorite == true) "★" else "☆"
        listOf(back, forward, progress).forEach { it.visibility = if (e == null) View.GONE else View.VISIBLE }
        if (e != null && status == null) position()
    }

    private fun position() {
        val e = RadioService.episode ?: return
        if (RadioService.state == RadioState.LOADING || RadioService.state == RadioState.ERROR) return
        val at = RadioService.position
        val total = RadioService.length
        line.text = clockLabel(at) + (if (total > 0) " / " + clockLabel(total) else "") + " · " + e.showTitle
        progress.progress = if (total > 0) (at * 1000 / total).toInt() else 0
    }
}

/** La pochette d'un balado ou le logo d'une station ; sans image (ou si elle ne se charge pas), les initiales restent. `light` : fond clair pour les logos transparents. */
fun artwork(act: VodHomeActivity, box: FrameLayout, url: String?, name: String, sizeDp: Int, light: Boolean = false) {
    if (box.childCount == 0) {
        box.background = roundRect(Color.parseColor("#1B2342"), act.dpf(8f))
        box.addView(act.label("", if (sizeDp > 60) 18f else if (sizeDp > 46) 15f else 13f, Ui.GOLD2, Ui.black).apply { gravity = Gravity.CENTER }, FrameLayout.LayoutParams(MATCH, MATCH))
        box.addView(LogoView(act), FrameLayout.LayoutParams(MATCH, MATCH))
    }
    (box.getChildAt(0) as TextView).text = stationInitials(name)
    val image = box.getChildAt(1) as LogoView
    image.light = light
    image.scaleType = if (light) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER_CROP
    val pad = if (light) act.dp(3) else 0
    image.setPadding(pad, pad, pad, pad)
    Images.load(image, url, act.dp(sizeDp) * 2, null)
}

/** Une image qui couvre les initiales dès qu'elle arrive ; un logo de radio est posé sur fond clair (beaucoup sont transparents ou sombres). */
private class LogoView(context: android.content.Context) : ImageView(context) {
    var light = false
    override fun setImageDrawable(drawable: android.graphics.drawable.Drawable?) {
        super.setImageDrawable(drawable)
        background = if (drawable == null) null else roundRect(Color.parseColor(if (light) "#E9ECF5" else "#1B2342"), context.resources.displayMetrics.density * 8f)
    }
}
