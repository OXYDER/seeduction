package org.seeduction.player

import android.app.Activity
import android.content.Intent
import android.content.Context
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

/**
 * Un écran de navigation avec la barre « à l'écoute » : en haut sur une télé (accessible à la télécommande), en bas au doigt. La barre ne prend
 * de place que lorsqu'une station ou un épisode joue. (L'étoile des stations n'est offerte que dans l'écran principal, qui tient les favoris.)
 */
fun Activity.withNowBar(content: View): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL; background = AmbientDrawable(); clipChildren = false
    val tv = isTv()
    val bar = NowBar(this@withNowBar)
    val params = LinearLayout.LayoutParams(MATCH, WRAP).apply { setMargins(dp(if (tv) 44 else 8), dp(if (tv) 8 else 2), dp(if (tv) 44 else 8), dp(6)) }
    if (tv) addView(bar, params)
    addView(content, LinearLayout.LayoutParams(MATCH, 0, 1f))
    if (!tv) addView(bar, params)
    // À la télécommande, la sélection de départ va à l'écran, pas à la barre.
    if (tv) content.post { if (bar.hasFocus()) content.requestFocus() }
}

/** La barre « à l'écoute » : la station ou l'épisode, avec les boutons et, pour un épisode, la position. */
class NowBar(private val act: Activity, private val starred: () -> Boolean? = { null }, private val star: () -> Unit = {}) : LinearLayout(act) {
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
    private val backIcon = act.icon(R.drawable.ic_replay, 20, Ui.TEXT)
    private val back = button(backIcon, "Reculer") { if (RadioService.music != null) RadioService.previousTrack(act) else RadioService.seek(act, RadioService.BACK_MS) }
    private val toggleIcon = act.icon(R.drawable.ic_pause, 22, Ui.INK)
    private val toggle = button(toggleIcon, "Pause ou reprendre", gold = true) { RadioService.toggle(act) }
    private val forwardIcon = act.icon(R.drawable.ic_forward, 20, Ui.TEXT)
    private val forward = button(forwardIcon, "Avancer") { if (RadioService.music != null) RadioService.nextTrack(act) else RadioService.seek(act, RadioService.FORWARD_MS) }
    private val soundIcon = act.label("≋", 22f, Ui.GOLD2)
    private val soundButton = button(soundIcon, "Spectre et égaliseur") { open() }
    private val close = button(act.icon(R.drawable.ic_close, 20, Ui.TEXT), "Arrêter l'écoute") { RadioService.stop(act) }

    private val main = Handler(Looper.getMainLooper())
    private val watcher: () -> Unit = { update() }
    private val clock = object : Runnable {
        override fun run() { if (RadioService.episode != null || RadioService.music != null) position(); main.postDelayed(this, 1000) }
    }

    init {
        orientation = HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; visibility = View.GONE
        background = roundRect(Fx.alpha(Ui.SURFACE, 0.98f), act.dpf(12f), Fx.alpha(Ui.GOLD, 0.45f), act.dp(1))
        setPadding(act.dp(10), act.dp(7), act.dp(8), act.dp(7))
        addView(art, LayoutParams(act.dp(44), act.dp(44)))
        art.setOnClickListener { open() }
        addView(LinearLayout(act).apply {
            orientation = VERTICAL; setPadding(act.dp(10), 0, act.dp(6), 0)
            // Toucher le titre ouvre « Lecture en cours » : ce qui joue, le spectre et l'égaliseur.
            isClickable = true; isFocusable = true; contentDescription = "Ouvrir la lecture en cours"
            setOnClickListener { open() }
            tvFocus(8f, 1.02f)
            addView(name); addView(line); addView(progress, LayoutParams(MATCH, act.dp(3)).apply { topMargin = act.dp(3) })
        }, LayoutParams(0, WRAP, 1f))
        listOf(starButton, back, toggle, forward, soundButton, close).forEach { addView(it, LayoutParams(act.dp(40), act.dp(40)).apply { marginStart = act.dp(5) }) }
    }

    private fun open() = act.startActivity(Intent(act, ListenActivity::class.java))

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
        val page = RadioService.music
        val piece = RadioService.track
        visibility = if (RadioService.idle) View.GONE else View.VISIBLE
        if (RadioService.idle) return
        val id = s?.id ?: e?.id ?: page?.album?.id ?: return
        if (art.tag != id) { art.tag = id; artwork(act, art, s?.logo ?: e?.image ?: page?.album?.cover, s?.name ?: e?.showTitle ?: page!!.album.title, 44, s != null) }
        name.text = s?.name ?: e?.title ?: piece?.title ?: ""
        val status = when (RadioService.state) {
            RadioState.LOADING -> if (page != null) RadioService.musicNote.ifEmpty { "Chargement de la piste…" } else if (e == null) "Connexion à la station…" else "Chargement…"
            RadioState.ERROR -> if (page != null) RadioService.musicNote.ifEmpty { "Impossible de lire la piste." } else if (e == null) "La station ne répond pas. Appuie sur lecture pour réessayer." else "Impossible de lire l'épisode. Appuie sur lecture pour réessayer."
            else -> null
        }
        line.text = status ?: if (s != null) (if (RadioService.state == RadioState.PAUSED) "En pause" else onAirLine(s)) else line.text
        toggleIcon.setImageResource(if (RadioService.active) R.drawable.ic_pause else R.drawable.ic_play)
        val favorite = starred()
        starButton.visibility = if (favorite == null) View.GONE else View.VISIBLE
        starIcon.text = if (favorite == true) "★" else "☆"
        listOf(back, forward, progress).forEach { it.visibility = if (s != null) View.GONE else View.VISIBLE }
        backIcon.setImageResource(if (page != null) R.drawable.ic_previous else R.drawable.ic_replay)
        forwardIcon.setImageResource(if (page != null) R.drawable.ic_next else R.drawable.ic_forward)
        back.contentDescription = if (page != null) "Piste précédente" else "Reculer de 15 secondes"
        forward.contentDescription = if (page != null) "Piste suivante" else "Avancer de 30 secondes"
        if (s == null && status == null) position()
    }

    private fun onAirLine(s: RadioStation): String = RadioService.onAir.song?.let { "♪ " + songLine(it) } ?: RadioService.onAir.show ?: stationLine(s)

    private fun position() {
        val e = RadioService.episode
        val page = RadioService.music
        val piece = RadioService.track
        val from = e?.showTitle ?: if (page != null && piece != null) page.artistOf(piece).ifEmpty { page.album.title } else return
        if (RadioService.state == RadioState.LOADING || RadioService.state == RadioState.ERROR) return
        val at = RadioService.position
        val total = RadioService.length
        line.text = clockLabel(at) + (if (total > 0) " / " + clockLabel(total) else "") + " · " + from
        progress.progress = if (total > 0) (at * 1000 / total).toInt() else 0
    }
}

/** La pochette d'un balado ou le logo d'une station ; sans image (ou si elle ne se charge pas), les initiales restent. `light` : fond clair pour les logos transparents. */
fun artwork(act: Context, box: FrameLayout, url: String?, name: String, sizeDp: Int, light: Boolean = false) {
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
