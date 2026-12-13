package org.seeduction.player

import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** Quand offrir la suite : au début du générique s'il est connu, sinon un peu avant la fin (45 s pour un épisode, 2 min 30 pour un film). Jamais avant les trois quarts. */
fun offerTriggerMs(lengthMs: Long, creditsStartMs: Long?, series: Boolean): Long {
    if (lengthMs < 300_000) return Long.MAX_VALUE // trop court pour un épisode ou un film : rien à offrir
    val fallback = lengthMs - if (series) 45_000L else 150_000L
    val t = if (creditsStartMs != null && creditsStartMs > lengthMs * 4 / 10 && creditsStartMs < lengthMs - 5_000) creditsStartMs else fallback
    return maxOf(t, lengthMs * 3 / 4)
}

/**
 * Largeur d'une affiche de la carte « Ça pourrait te plaire » : la rangée entière tient dans la part de l'écran réservée à la carte (`panelFraction`),
 * et l'affiche (2:3) ne dépasse pas 36 % de la hauteur de l'écran. `padPx` : marges de la carte ; `gapPx` : espace entre deux affiches.
 */
fun filmCardWidth(screenW: Int, screenH: Int, count: Int, panelFraction: Float, padPx: Int, gapPx: Int): Int {
    val n = count.coerceAtLeast(1)
    val byWidth = ((screenW * panelFraction).toInt() - padPx - n * gapPx) / n
    val byHeight = (screenH * 0.36f / 1.5f).toInt()
    return minOf(byWidth, byHeight).coerceAtLeast(60)
}

/**
 * Carte offerte pendant la fin de la lecture, avant la fin du générique : pour un épisode, le suivant avec l'image de l'épisode ;
 * pour un film (ou le dernier épisode d'une série), quelques titres dans les goûts du membre. Les données sont demandées un peu avant, pour qu'elle apparaisse tout de suite.
 * Ne revient pas une fois fermée ; si le membre ne fait rien, la fin de lecture habituelle (compte à rebours, note, « Et maintenant ? ») suit comme avant.
 */
class EndOffer(
    private val act: AppCompatActivity, private val host: ViewGroup,
    private val playNext: (NextResult) -> Unit, private val openFilm: (VodItem) -> Unit,
) {
    private var key: String? = null
    private var job: Job? = null
    private var next: NextResult? = null
    private var films: List<VodItem>? = null
    private var dismissed = false
    private var card: View? = null

    val isShown: Boolean get() = card != null

    fun reset() { job?.cancel(); job = null; hide(); key = null; next = null; films = null; dismissed = false }

    fun hide() { card?.let { host.removeView(it) }; card = null }

    /** Fermée par le membre : elle ne revient pas pour cette lecture. */
    fun dismiss() { dismissed = true; hide() }

    /** Chaque seconde pendant la lecture. `acceptNext` : le suivant peut-il s'enchaîner tel quel (pas de changement de saison à confirmer) ? */
    fun update(info: SessionInfo, series: Boolean, pos: Long, len: Long, creditsStartMs: Long?, acceptNext: (NextResult) -> Boolean) {
        val tid = info.torrentId ?: return
        val k = tid + ":" + info.fileIndex
        if (key != k) { reset(); key = k }
        val trigger = offerTriggerMs(len, creditsStartMs, series)
        if (trigger == Long.MAX_VALUE) return
        if (pos < trigger - 15_000) { if (card != null) hide(); dismissed = false } // retour en arrière : la carte repart
        if (pos >= trigger - 120_000 && job == null && next == null && films == null) fetch(tid, info.fileIndex, series)
        if (pos < trigger || pos > len - 1500 || dismissed || card != null) return
        val n = next
        when {
            series && n != null && n.status == "next" && n.next != null && acceptNext(n) -> showEpisode(n)
            films?.isNotEmpty() == true -> showFilms(films!!)
        }
    }

    private fun fetch(torrentId: String, fileIndex: Int, series: Boolean) {
        val token = Prefs(act).vodToken ?: return
        job = act.lifecycleScope.launch {
            try {
                if (series) {
                    val r = VodApi.next(token, torrentId, fileIndex, Prefs(act).audioPref)
                    if (r.status == "next" && r.next != null) {
                        next = r
                        Images.prefetch(r.next.still ?: r.cover, act.screenW() / 2)
                        return@launch
                    }
                    next = r
                    if (r.status != "end") return@launch // épisode manquant : le dialogue habituel s'en charge à la fin
                }
                val items = VodApi.after(token, torrentId)
                films = items
                items.forEach { Images.prefetch(it.cover ?: it.backdrop, act.screenW() / 6) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) { /* rien à offrir : la fin habituelle suit */ }
        }
    }

    private fun panel(width: Int): LinearLayout = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL
        background = roundRect(Ui.SURFACE, act.dpf(14f), Ui.LINE, act.dp(1))
        setPadding(act.dp(14), act.dp(12), act.dp(14), act.dp(14))
        layoutParams = FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply { setMargins(act.dp(24), act.dp(24), act.dp(24), act.dp(96)) } // le bas reste libre pour les commandes (audio, vitesse, format...)
        alpha = 0f
        elevation = act.dpf(10f)
    }

    private fun place(v: View, focus: View?) {
        host.addView(v)
        card = v
        v.animate().alpha(1f).setDuration(280).start()
        focus?.requestFocus()
    }

    private fun showEpisode(r: NextResult) {
        val n = r.next ?: return
        val box = panel(if (act.wide()) minOf((act.screenW() * 0.34f).toInt(), (act.screenH() * 0.6f).toInt()) else (act.screenW() * 0.62f).toInt())
        box.addView(act.label("ÉPISODE SUIVANT", 11f, Ui.GOLD2, Ui.bold).apply { letterSpacing = 0.12f; setPadding(0, 0, 0, act.dp(8)) })
        val frame = FrameLayout(act).apply {
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, act.dpf(8f)) } }
            clipToOutline = true; setBackgroundColor(Ui.SURFACE2)
        }
        val img = ImageView(act).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        frame.addView(img, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        Images.load(img, n.still ?: r.cover, act.screenW() / 2)
        // Le bas de l'image s'assombrit sous le texte.
        frame.addView(View(act).apply { background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(Fx.alpha(Ui.BG, 0.92f), android.graphics.Color.TRANSPARENT)) },
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT, Gravity.BOTTOM))
        val text = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(act.dp(12), 0, act.dp(12), act.dp(10)) }
        text.addView(act.label("Saison ${n.season} · Épisode ${n.episode}", 12f, Ui.GOLD2, Ui.medium))
        text.addView(act.label(n.name ?: r.show, 16f, Ui.TEXT, Ui.black).apply { maxLines = 2 })
        frame.addView(text, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        box.addView(frame, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0).also { it.height = ((box.layoutParams.width - act.dp(28)) * 9 / 16) })
        val buttons = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, act.dp(12), 0, 0) }
        val play = act.pillButton("Lire maintenant", R.drawable.ic_play, true) { hide(); playNext(r) }
        buttons.addView(play)
        buttons.addView(act.pillButton("Rester sur le générique", null, false) { dismiss() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = act.dp(10) })
        box.addView(buttons)
        place(box, play)
    }

    private fun showFilms(items: List<VodItem>) {
        val shown = items.take(4)
        val cardW = filmCardWidth(act.screenW(), act.screenH(), shown.size, if (act.wide()) 0.5f else 0.92f, act.dp(28) + act.dp(6), act.dp(12))
        val box = panel(ViewGroup.LayoutParams.WRAP_CONTENT)
        box.addView(act.label("ÇA POURRAIT TE PLAIRE", 11f, Ui.GOLD2, Ui.bold).apply { letterSpacing = 0.12f; setPadding(0, 0, 0, act.dp(10)) })
        val row = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(0, act.dp(6), act.dp(6), act.dp(6)) }
        var first: View? = null
        for (item in shown) {
            val c = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; isClickable = true; isFocusable = true; contentDescription = item.title }
            val frame = FrameLayout(act).apply {
                outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, act.dpf(6f)) } }
                clipToOutline = true; setBackgroundColor(Ui.SURFACE2)
            }
            val img = ImageView(act).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
            frame.addView(img, FrameLayout.LayoutParams(cardW, (cardW * 1.5f).toInt()))
            Images.load(img, item.cover ?: item.backdrop, cardW * 2)
            c.addView(frame)
            c.addView(act.label(item.title, 12f, Ui.TEXT, Ui.bold).apply { maxLines = 2; setPadding(0, act.dp(6), 0, 0) })
            item.reason?.takeIf { it.isNotBlank() }?.let { c.addView(act.label(it, 10.5f, Ui.GOLD2, Ui.medium).apply { maxLines = 2 }) }
            c.tvFocus(6f, 1.06f, frame)
            c.setOnClickListener { hide(); openFilm(item) }
            if (first == null) first = c
            row.addView(c, LinearLayout.LayoutParams(cardW, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = act.dp(12) })
        }
        box.addView(row)
        box.addView(act.pillButton("Fermer", null, false) { dismiss() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = act.dp(6) })
        place(box, first)
    }
}
