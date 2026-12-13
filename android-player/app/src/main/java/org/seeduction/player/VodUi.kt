package org.seeduction.player

import java.util.WeakHashMap
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Job
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch

/** Le look de Seeduction TV : noir profond, or Seeduction, affiches nettes, textes blancs. */
object Ui {
    val BG = Color.parseColor("#06080F")
    val NAV = Color.parseColor("#0B0F19")
    val SURFACE = Color.parseColor("#11172A")
    val SURFACE2 = Color.parseColor("#1A2238")
    val LINE = Color.parseColor("#232B40")
    val TEXT = Color.parseColor("#F5F7FC")
    val MUTED = Color.parseColor("#9BA3BA")
    val GOLD = Color.parseColor("#E0B84A")
    val GOLD2 = Color.parseColor("#F3D78A")
    val OKGREEN = Color.parseColor("#34D399")
    val INK = Color.parseColor("#1C1404")
    val GLASS = Color.parseColor("#4D0B0F19")
    val black: Typeface get() = Typeface.create("sans-serif-black", Typeface.NORMAL)
    val bold: Typeface get() = Typeface.create("sans-serif-medium", Typeface.BOLD)
    val medium: Typeface get() = Typeface.create("sans-serif-medium", Typeface.NORMAL)
}

/** Télé ou box Android : détectée (mode télévision, pas d'écran tactile, Leanback) ou imposée dans les Paramètres. */
fun Context.isTv(): Boolean {
    when (Prefs(this).tvMode) { "on" -> return true; "off" -> return false }
    val ui = (getSystemService(Context.UI_MODE_SERVICE) as? android.app.UiModeManager)?.currentModeType == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
    // Une box Android n'a presque jamais d'écran multitouch (au mieux un « faux tactile ») : téléphones et tablettes, toujours.
    return ui || packageManager.hasSystemFeature("android.software.leanback") || !packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_TOUCHSCREEN) || !packageManager.hasSystemFeature("android.hardware.touchscreen.multitouch")
}

fun Context.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
fun Context.dpf(v: Float): Float = v * resources.displayMetrics.density
fun Context.screenW(): Int = resources.displayMetrics.widthPixels
fun Context.screenH(): Int = resources.displayMetrics.heightPixels
/** Écran en largeur (télé, box, tablette couchée) : affiches et grilles se dimensionnent comme sur une télé, jamais en tiers de la largeur. */
fun Context.wide(): Boolean = isTv() || screenW() > screenH()

/**
 * Style « ultra net » (le même que les pastilles du site) : verre sombre teinté de `color`, filet de 1 dp, barre pleine à gauche, angles courts.
 * `strength` : intensité de la teinte du fond (0,14 au repos, plus pour un élément sélectionné).
 */
fun Context.sharpGlass(color: Int, radiusDp: Float = 3f, strength: Float = 0.14f, bar: Boolean = true): android.graphics.drawable.Drawable {
    fun mix(a: Int, b: Int, t: Float) = Color.rgb(
        (Color.red(a) * t + Color.red(b) * (1 - t)).toInt(), (Color.green(a) * t + Color.green(b) * (1 - t)).toInt(), (Color.blue(a) * t + Color.blue(b) * (1 - t)).toInt())
    val base = GradientDrawable().apply {
        setColor(mix(color, Color.parseColor("#080B17"), strength)); cornerRadius = dpf(radiusDp)
        setStroke(dp(1), Color.argb(140, Color.red(color), Color.green(color), Color.blue(color)))
    }
    if (!bar) return base
    val strip = GradientDrawable().apply { setColor(color); cornerRadii = floatArrayOf(dpf(radiusDp), dpf(radiusDp), 0f, 0f, 0f, 0f, dpf(radiusDp), dpf(radiusDp)) }
    return android.graphics.drawable.LayerDrawable(arrayOf(base, strip)).apply { setLayerGravity(1, Gravity.START or Gravity.FILL_VERTICAL); setLayerWidth(1, dp(3)) }
}

/** Barre lumineuse à gauche (or vers émeraude, avec sa lueur) : marque un titre de rangée ou de section. */
fun Context.accentBar(color: Int = Ui.GOLD): android.graphics.drawable.Drawable {
    val halo = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Fx.alpha(color, 0.45f), Color.TRANSPARENT))
    val strip = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Ui.GOLD2, color, Fx.EMERALD)).apply { cornerRadius = dpf(2f) }
    return android.graphics.drawable.LayerDrawable(arrayOf(halo, strip)).apply {
        setLayerGravity(0, Gravity.START or Gravity.FILL_VERTICAL); setLayerWidth(0, dp(16))
        setLayerGravity(1, Gravity.START or Gravity.FILL_VERTICAL); setLayerWidth(1, dp(3))
    }
}

/** Titre de rangée ou de section « ultra net » : petites capitales espacées avec la barre lumineuse à gauche. */
fun Context.sectionTitle(text: String, sizeSp: Float = 14f): TextView = label(text, sizeSp, Ui.TEXT, Ui.black).apply {
    isAllCaps = true; letterSpacing = 0.08f; background = accentBar(); setPadding(dp(11), dp(3), 0, dp(3))
}

fun roundRect(color: Int, radiusPx: Float, stroke: Int? = null, strokePx: Int = 0) = GradientDrawable().apply {
    setColor(color); cornerRadius = radiusPx; if (stroke != null) setStroke(strokePx, stroke)
}

fun vGradient(top: Int, bottom: Int) = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(top, bottom))

fun Context.label(t: String, size: Float, color: Int = Ui.TEXT, face: Typeface? = null) = TextView(this).apply {
    text = t; textSize = size * (if (isTv()) 1.2f else 1f); setTextColor(color); if (face != null) typeface = face
}

fun Context.icon(res: Int, sizeDp: Int, tint: Int = Ui.TEXT) = ImageView(this).apply {
    setImageResource(res); setColorFilter(tint); layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
}

/** Bouton arrondi avec icône : plein or (action principale) ou verre (secondaire). `compact` : plus bas et plus serré (la fiche d'un titre). */
fun Context.pillButton(text: String, iconRes: Int?, gold: Boolean, compact: Boolean = false, onClick: () -> Unit): View {
    val fg = if (gold) Ui.INK else Ui.TEXT
    val box = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER
        if (compact) setPadding(dp(13), dp(7), dp(15), dp(7)) else setPadding(dp(22), dp(11), dp(24), dp(11))
        background = if (gold) GoldShineDrawable(dpf(3f), resources.displayMetrics.density) else sharpGlass(Color.parseColor("#B8C2DD"), 3f, 0.16f, false)
        isClickable = true; isFocusable = true; setOnClickListener { onClick() }
        tvFocus()
    }
    if (iconRes != null) box.addView(icon(iconRes, if (compact) 18 else 22, fg))
    box.addView(label(text, if (compact) 13f else 14.5f, fg, Ui.bold).apply { setPadding(dp(if (iconRes != null) 6 else 0), 0, 0, 0); letterSpacing = 0.03f; maxLines = 1 })
    return box
}

/** Pastille de filtre (genre, tri, saison...). */
fun Context.chip(text: String, selected: Boolean, withArrow: Boolean = false, onClick: () -> Unit): View {
    val box = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(14), dp(7), dp(if (withArrow) 8 else 14), dp(7))
        background = if (selected) sharpGlass(Ui.GOLD, 3f, 0.30f) else sharpGlass(Color.parseColor("#8A97B8"), 3f, 0.10f)
        setPadding(dp(16), dp(7), dp(if (withArrow) 8 else 14), dp(7))
        isClickable = true; isFocusable = true; setOnClickListener { onClick() }
        tvFocus(3f)
    }
    box.addView(label(text, 12f, if (selected) Ui.GOLD2 else Ui.TEXT, Ui.bold).apply { isAllCaps = true; letterSpacing = 0.06f })
    if (withArrow) box.addView(icon(R.drawable.ic_expand, 18, if (selected) Ui.GOLD2 else Ui.MUTED))
    return box
}

/** « Tout · Films · Séries » des recherches. Les boutons sont repeints sur place : la télécommande reste où elle est. `onPick` : « film », « serie » ou rien (tout). */
fun Context.kindTabs(current: String?, onPick: (String?) -> Unit): View {
    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(dp(4), dp(5), dp(4), dp(5)) }
    val choices = listOf(null to "Tout", "film" to "Films", "serie" to "Séries")
    var chosen = current
    fun paint() = choices.forEachIndexed { i, choice ->
        val box = row.getChildAt(i) as LinearLayout
        val on = choice.first == chosen
        box.background = sharpGlass(if (on) Ui.GOLD else Color.parseColor("#8A97B8"), 3f, if (on) 0.30f else 0.10f)
        (box.getChildAt(0) as TextView).setTextColor(if (on) Ui.GOLD2 else Ui.TEXT)
        box.isSelected = on
    }
    choices.forEach { (kind, name) ->
        row.addView(chip(name, kind == chosen) { if (kind != chosen) { chosen = kind; paint(); onPick(kind) } },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(8) })
    }
    paint()
    return row
}

/** Ouvre ce qui est touché : une saga (liste de ses films), une reprise directe (lecture), ou la fiche du titre. */
fun AppCompatActivity.openItem(item: VodItem) {
    when {
        item.type == "saga" -> startActivity(Intent(this, VodListActivity::class.java).putExtra(VodListActivity.EXTRA_TITLE, item.title).putExtra(VodListActivity.EXTRA_SAGA, item.id))
        item.playTorrentId != null -> playVod(item.playTorrentId, item.playFileIndex, series = item.kind == "serie", title = item.title, sub = playerSubtitle(item.subtitle))
        else -> startActivity(Intent(this, VodTitleActivity::class.java).putExtra(VodTitleActivity.EXTRA_ID, item.id))
    }
}

/** Sous le titre du lecteur : le repère d'épisode seulement, sans le pourcentage vu ni « Suite » écrits sur la carte. */
fun playerSubtitle(cardLine: String?): String = (cardLine ?: "").removePrefix("Suite · ").removePrefix("Continuer · ").replace(Regex("(^|\\s*·\\s*)\\d{1,3} %$"), "")

fun AppCompatActivity.openMore(title: String, more: VodMore) {
    startActivity(Intent(this, VodListActivity::class.java).putExtra(VodListActivity.EXTRA_TITLE, title)
        .putExtra(VodListActivity.EXTRA_KIND, more.kind).putExtra(VodListActivity.EXTRA_GENRE, more.genre).putExtra(VodListActivity.EXTRA_SORT, more.sort)
        .putExtra(VodListActivity.EXTRA_SAGAS, more.sagas).putExtra(VodListActivity.EXTRA_STUDIO, more.studio))
}

/**
 * Lance une lecture du catalogue : le site remet un jeton, le lecteur existant le prend en charge (téléchargement dans l'ordre, VLC, reprise, partage).
 * `series` : un épisode de série (le lecteur propose le bon épisode suivant) ; `scope` : « all » ou « season » pour enchaîner ; `title` et `sub` : ce qui s'affiche (jamais le nom de la release).
 * Un titre de la section XXX demande d'abord le NIP, puis la lecture démarre.
 */
fun AppCompatActivity.playVod(torrentId: String, fileIndex: Int, series: Boolean = false, scope: String = "", title: String = "", sub: String = "", ask: Boolean = true, startAt: Int = -1, busy: (Boolean) -> Unit = {}) {
    val token = Prefs(this).vodToken ?: return
    // Le fichier complet est déjà sur l'appareil : la lecture n'a pas besoin du site (profil enfant : le site garde son filtre).
    val local = if (Prefs(this).kids) null else completeCopy(Prefs(this).sessions(), torrentId, fileIndex)
    if (local != null && (!local.adult || AdultGate.isOpen)) {
        startActivity(Intent(this, PlayerActivity::class.java).putExtra(PlayerActivity.EXTRA_SESSION, local.id).putExtra(PlayerActivity.EXTRA_SERIES, series)
            .putExtra(PlayerActivity.EXTRA_SCOPE, scope).putExtra(PlayerActivity.EXTRA_TITLE, title).putExtra(PlayerActivity.EXTRA_SUB, sub).putExtra(PlayerActivity.EXTRA_ASK, ask).apply { if (startAt > 0) putExtra(PlayerActivity.EXTRA_START, startAt) })
        return
    }
    busy(true)
    lifecycleScope.launch {
        try {
            var target = torrentId to fileIndex
            if (series) {
                // Une autre langue que les épisodes déjà vus : on le dit avant de commencer. Une panne ici ne bloque jamais la lecture.
                val warning = try { VodApi.languageCheck(token, torrentId, fileIndex, Prefs(this@playVod).audioPref) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                if (warning != null) target = askLanguage(warning, target) ?: return@launch
            }
            val play = VodApi.play(token, target.first, target.second)
            startActivity(Intent(this@playVod, PlayerActivity::class.java).putExtra(PlayerActivity.EXTRA_TOKEN, play).putExtra(PlayerActivity.EXTRA_SERIES, series)
                .putExtra(PlayerActivity.EXTRA_SCOPE, scope).putExtra(PlayerActivity.EXTRA_TITLE, title).putExtra(PlayerActivity.EXTRA_SUB, sub).putExtra(PlayerActivity.EXTRA_ASK, ask).apply { if (startAt > 0) putExtra(PlayerActivity.EXTRA_START, startAt) })
        } catch (e: CancellationException) {
            throw e
        } catch (e: VodAuthException) {
            sessionLost(e)
        } catch (e: AdultLockedException) {
            askAdultPin { playVod(torrentId, fileIndex, series, scope, title, sub, ask, startAt, busy) }
        } catch (e: Exception) {
            Toast.makeText(this@playVod, userMessage(e), Toast.LENGTH_LONG).show()
        } finally { busy(false) }
    }
}

/** « Autre langue » : prendre la version dans la langue d'avant, lire quand même, ou annuler (null). */
private suspend fun AppCompatActivity.askLanguage(w: LanguageWarning, current: Pair<String, Int>): Pair<String, Int>? = kotlinx.coroutines.suspendCancellableCoroutine { cont ->
    var picked: Pair<String, Int>? = null
    val builder = androidx.appcompat.app.AlertDialog.Builder(this).setTitle("Autre langue")
        .setMessage("Les épisodes que tu as vus étaient en ${w.previous}. Celui-ci est en ${w.current}." + if (w.other == null) " Aucune version de cet épisode n'est offerte en ${w.previous}." else "")
        .setNegativeButton("Annuler", null)
    val other = w.other
    if (other != null) builder.setPositiveButton("Prendre la version ${w.previous}") { _, _ -> picked = other }.setNeutralButton("Lire quand même") { _, _ -> picked = current }
    else builder.setPositiveButton("Lire quand même") { _, _ -> picked = current }
    val dialog = builder.setOnDismissListener { if (cont.isActive) cont.resumeWith(Result.success(picked)) }.show()
    dialog.getButton(android.content.DialogInterface.BUTTON_POSITIVE)?.requestFocus()
    cont.invokeOnCancellation { dialog.dismiss() }
}

/** La session de l'application n'est plus valable : retour à l'écran de connexion. */
fun AppCompatActivity.sessionLost(e: Exception) {
    Prefs(this).vodToken = null
    RadioService.stop(this)
    HockeyReminders.schedule(this)
    Opening.schedule(this)
    TvHome.clear(this)
    AdultGate.lock()
    Toast.makeText(this, userMessage(e), Toast.LENGTH_LONG).show()
    if (this is VodHomeActivity) recreate() else startActivity(Intent(this, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP))
}

/** Les affiches d'une liste montent l'une après l'autre à leur première apparition (pas quand on revient en arrière en défilant). */
private class Entrance {
    private var last = -1
    fun reset() { last = -1 }
    fun play(view: View, position: Int) {
        if (position <= last || position > 17) return
        last = position
        view.riseIn(35L * (position % 9), 14)
    }
}

/**
 * Une affiche nette, coins légers. `caption` : titre et année dessous (grilles) ; sinon l'image seule (rangées). Une pastille indique le démarrage
 * (⚡ rapide, ● lent) d'après le nombre de seeders ; une barre dorée montre ce qui est commencé ; une saga porte le nombre de ses films.
 */
/** Le crochet « déjà vu » posé en haut à droite d'une affiche : pastille or avec un ✓, bien lisible sur n'importe quelle image. */
fun seenBadge(c: Context): View = TextView(c).apply {
    text = "✓"; gravity = Gravity.CENTER; setTextColor(Ui.INK); typeface = Ui.black; textSize = 12f
    background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Ui.GOLD2); setStroke(c.dp(1), Fx.alpha(Ui.BG, 0.75f)) }
    elevation = c.dpf(3f); visibility = View.GONE; contentDescription = "Déjà vu"
}

class PosterAdapter(private val widthPx: Int, private val caption: Boolean, private val onFocus: ((VodItem, View) -> Unit)? = null,
                    /** Résultats de recherche : films et séries y sont mélangés, chaque affiche dit ce qu'elle est. */
                    private val showKind: Boolean = false, private val onClick: (VodItem) -> Unit) : RecyclerView.Adapter<PosterAdapter.Holder>() {
    /** La rangée d'origine (« continue », « mylist »...) et de quoi la rafraîchir après un choix du menu (appui long). */
    var rail: String? = null
    var onChanged: (() -> Unit)? = null
    private val entrance = Entrance()
    private var list: List<VodItem> = emptyList()
    var items: List<VodItem>
        get() = list
        set(v) { list = v; entrance.reset(); notifyDataSetChanged() }

    /** La page suivante s'ajoute à la suite : rien n'est reconstruit, la sélection reste sur son affiche. */
    fun append(more: List<VodItem>) { val start = list.size; list = list + more; notifyItemRangeInserted(start, more.size) }

    /** Une page arrive à sa place dans une liste déjà dimensionnée : les cases se remplissent sans que la sélection bouge. */
    fun fill(start: Int, page: List<VodItem>) {
        if (start >= list.size || page.isEmpty()) return
        val room = page.take(list.size - start)
        list = list.toMutableList().also { all -> room.forEachIndexed { i, item -> all[start + i] = item } }
        notifyItemRangeChanged(start, room.size, Unit)
    }

    class Holder(val box: LinearLayout, val frame: View, val img: ImageView, val fallback: TextView, val pill: TextView, val bar: ProgressBar, val seen: TextView, val sagaTag: TextView, val title: TextView, val info: TextView, val check: View) : RecyclerView.ViewHolder(box)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val c = parent.context
        val box = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; layoutParams = RecyclerView.LayoutParams(widthPx, ViewGroup.LayoutParams.WRAP_CONTENT) }
        val frame = FrameLayout(c).apply {
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, c.dpf(6f)) } }
            clipToOutline = true; setBackgroundColor(Ui.SURFACE2)
        }
        val img = ImageView(c).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        frame.addView(img, FrameLayout.LayoutParams(widthPx, (widthPx * 1.5f).toInt()))
        val fallback = c.label("", 12f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER; setPadding(c.dp(6), c.dp(6), c.dp(6), c.dp(6)); visibility = View.GONE }
        frame.addView(fallback, FrameLayout.LayoutParams(widthPx, (widthPx * 1.5f).toInt()))
        val pill = c.label("", 10f, Ui.TEXT, Ui.bold).apply { setPadding(c.dp(9), c.dp(2), c.dp(6), c.dp(2)); visibility = View.GONE }
        frame.addView(pill, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START).apply { setMargins(c.dp(5), c.dp(5), 0, 0) })
        val sagaTag = c.label("", 11f, Ui.INK, Ui.bold).apply { setPadding(c.dp(8), c.dp(3), c.dp(8), c.dp(3)); gravity = Gravity.CENTER; visibility = View.GONE; background = c.sharpGlass(Ui.GOLD, 3f, 0.34f); setTextColor(Ui.GOLD2) }
        frame.addView(sagaTag, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.START).apply { setMargins(c.dp(5), 0, 0, c.dp(6)) })
        val bar = c.progressStrip(0).apply { visibility = View.GONE }
        val seen = c.label("", 10f, Ui.TEXT, Ui.bold).apply { gravity = Gravity.CENTER; maxLines = 1; setPadding(c.dp(4), c.dp(2), c.dp(4), c.dp(2)); setBackgroundColor(Color.parseColor("#CC06080F")); visibility = View.GONE }
        frame.addView(seen, FrameLayout.LayoutParams(widthPx, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM).apply { bottomMargin = c.dp(5) })
        frame.addView(bar, FrameLayout.LayoutParams(widthPx, c.dp(5), Gravity.BOTTOM))
        val check = seenBadge(c)
        frame.addView(check, FrameLayout.LayoutParams(c.dp(22), c.dp(22), Gravity.TOP or Gravity.END).apply { setMargins(0, c.dp(5), c.dp(5), 0) })
        box.addView(frame)
        val dense = widthPx < c.dp(100)
        val title = c.label("", if (dense) 10.5f else 12f, Ui.TEXT, Ui.bold).apply { maxLines = if (dense) 1 else 2; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, c.dp(if (dense) 4 else 6), 0, 0); visibility = if (caption) View.VISIBLE else View.GONE }
        val info = c.label("", if (dense) 9.5f else 11f, Ui.MUTED).apply { maxLines = 1; visibility = if (caption) View.VISIBLE else View.GONE }
        box.addView(title); box.addView(info)
        val holder = Holder(box, frame, img, fallback, pill, bar, seen, sagaTag, title, info, check)
        // Posé une seule fois : le refaire à chaque affichage laisserait une affiche réutilisée grossie comme si elle était choisie.
        box.tvFocus(6f, 1.09f, frame) { has -> items.getOrNull(holder.bindingAdapterPosition)?.let { if (has) onFocus?.invoke(it, box); TrailerPreview.focusChanged(it, box, frame, has) } }
        return holder
    }

    override fun getItemCount() = items.size

    override fun onBindViewHolder(h: Holder, position: Int) {
        val it = items[position]
        Images.load(h.img, it.cover, widthPx * 2)
        h.fallback.visibility = if (it.cover == null && it.id.isNotEmpty()) View.VISIBLE else View.GONE
        h.fallback.text = it.title
        val saga = it.type == "saga"
        val kind = if (!showKind || saga) null else when (it.kind) { "serie" -> "SÉRIE"; "film" -> "FILM"; else -> null }
        h.sagaTag.visibility = if (saga || kind != null) View.VISIBLE else View.GONE
        h.sagaTag.text = kind ?: it.subtitle ?: ""
        // Les séries en vert et les films en or : on les distingue d'un coup d'œil. (L'affiche est réutilisée : les deux sont reposés à chaque fois.)
        val tone = if (kind == "SÉRIE") Fx.EMERALD else Ui.GOLD
        h.sagaTag.setTextColor(if (kind == "SÉRIE") Color.parseColor("#A7F3D0") else Ui.GOLD2)
        h.sagaTag.background = h.box.context.sharpGlass(tone, 3f, if (kind != null) 0.62f else 0.34f)
        // Au-dessus de la bande « x % » quand le titre est commencé.
        (h.sagaTag.layoutParams as FrameLayout.LayoutParams).bottomMargin = h.box.context.dp(if (it.percent != null && it.percent > 0) 26 else 6)
        when {
            saga || it.seeders <= 0 || it.play() -> h.pill.visibility = View.GONE
            it.health == "instant" -> { h.pill.visibility = View.VISIBLE; h.pill.text = "⚡ " + it.seeders; h.pill.setTextColor(Color.parseColor("#6EE7B7")); h.pill.background = h.box.context.sharpGlass(Color.parseColor("#10B981"), 3f, 0.30f) }
            it.health == "slow" -> { h.pill.visibility = View.VISIBLE; h.pill.text = "● " + it.seeders; h.pill.setTextColor(Color.parseColor("#FBBF24")); h.pill.background = h.box.context.sharpGlass(Color.parseColor("#F59E0B"), 3f, 0.30f) }
            else -> h.pill.visibility = View.GONE
        }
        h.bar.visibility = if (it.percent != null) View.VISIBLE else View.GONE
        h.bar.progress = it.percent ?: 0
        h.seen.visibility = if (it.percent != null && it.percent > 0) View.VISIBLE else View.GONE
        h.seen.text = listOfNotNull(it.percent?.let { p -> "$p %" }, it.remainingMin?.let { m -> if (m >= 60) "${m / 60} h ${String.format(java.util.Locale.US, "%02d", m % 60)}" else "$m min" }).joinToString(" · ")
        h.check.visibility = if (it.seen && !saga) View.VISIBLE else View.GONE
        h.box.contentDescription = if (it.seen && !saga) it.title + ", déjà vu" else it.title
        h.title.text = it.title
        h.info.text = if (saga) (it.subtitle ?: "") else listOfNotNull(it.year?.toString(), it.quality).joinToString(" · ")
        h.box.setOnClickListener { _ -> onClick(it) }
        h.box.setOnLongClickListener { v -> if (it.id.isNotEmpty()) v.context.host()?.cardMenu(it, rail) { onChanged?.invoke() ?: notifyItemChanged(h.bindingAdapterPosition, Unit) }; true }
        entrance.play(h.box, position)
    }

    private fun VodItem.play() = playTorrentId != null
}

/**
 * « Reprendre la lecture » : des cartes en largeur (image large du titre), barre de progression et, dessous, le repère d'épisode et le temps restant
 * (« S1:E3 • 45 min restantes »), puis le titre.
 */
class ResumeAdapter(private val widthPx: Int, private val onFocus: ((VodItem, View) -> Unit)? = null, private val onClick: (VodItem) -> Unit) : RecyclerView.Adapter<ResumeAdapter.Holder>() {
    /** La rangée d'origine (« continue », « mylist »...) et de quoi la rafraîchir après un choix du menu (appui long). */
    var rail: String? = null
    var onChanged: (() -> Unit)? = null
    var items: List<VodItem> = emptyList()
        set(v) { field = v; notifyDataSetChanged() }

    class Holder(val box: LinearLayout, val frame: View, val img: ImageView, val note: TextView, val bar: ProgressBar, val title: TextView) : RecyclerView.ViewHolder(box)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val c = parent.context
        val h = (widthPx * 0.5625f).toInt()
        val box = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; layoutParams = RecyclerView.LayoutParams(widthPx, ViewGroup.LayoutParams.WRAP_CONTENT) }
        val frame = FrameLayout(c).apply {
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, c.dpf(10f)) } }
            clipToOutline = true; setBackgroundColor(Ui.SURFACE2)
        }
        val img = ImageView(c).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        frame.addView(img, FrameLayout.LayoutParams(widthPx, h))
        frame.addView(View(c).apply { background = vGradient(Color.TRANSPARENT, Color.parseColor("#E606080F")) }, FrameLayout.LayoutParams(widthPx, (h * 0.55f).toInt(), Gravity.BOTTOM))
        val note = c.label("", 11.5f, Ui.TEXT, Ui.bold).apply { gravity = Gravity.END; setShadowLayer(6f, 0f, 1f, Color.BLACK) }
        frame.addView(note, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM).apply { setMargins(c.dp(10), 0, c.dp(10), c.dp(10)) })
        val bar = c.progressStrip(0)
        frame.addView(bar, FrameLayout.LayoutParams(widthPx - c.dp(20), c.dp(6), Gravity.BOTTOM).apply { setMargins(c.dp(10), 0, c.dp(10), c.dp(4)) })
        box.addView(frame)
        val title = c.label("", 13.5f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(c.dp(2), c.dp(7), 0, 0) }
        box.addView(title)
        val holder = Holder(box, frame, img, note, bar, title)
        box.tvFocus(10f, 1.07f, frame) { has -> items.getOrNull(holder.bindingAdapterPosition)?.let { if (has) onFocus?.invoke(it, box); TrailerPreview.focusChanged(it, box, frame, has) } }
        return holder
    }

    override fun getItemCount() = items.size

    override fun onBindViewHolder(h: Holder, position: Int) {
        val it = items[position]
        // image large du titre ; à défaut, l'affiche recadrée
        Images.load(h.img, it.backdrop ?: it.cover, widthPx * 2)
        h.bar.progress = it.percent ?: 0
        h.bar.visibility = if (it.percent != null) View.VISIBLE else View.GONE
        h.note.text = listOfNotNull(it.epLabel, it.percent?.let { p -> "$p %" }, it.remainingMin?.let { m -> remainingText(m) }).joinToString(" • ").ifEmpty { it.subtitle ?: "" }
        h.title.text = it.title
        h.box.contentDescription = it.title
        h.box.setOnClickListener { _ -> onClick(it) }
        h.box.setOnLongClickListener { v -> v.context.host()?.cardMenu(it, rail) { onChanged?.invoke() ?: notifyItemChanged(h.bindingAdapterPosition, Unit) }; true }
        if (position < 8) h.box.riseIn(45L * position, 14)
    }
}

/** Rangée horizontale d'affiches avec son titre et « Voir tout ». */
/** `onFocus` : la grande image de l'accueil télé suit l'affiche choisie (le second élément est la rangée, pour l'amener en haut). */
fun AppCompatActivity.railView(rail: VodRail, captions: Boolean = false, onFocus: ((VodItem, View) -> Unit)? = null, onListsChanged: (() -> Unit)? = null): View {
    val c = this
    val tv = c.isTv()
    val side = if (tv) c.dp(48) else c.dp(16)
    val big = Prefs(c).bigPosters
    val col = LinearLayout(c).apply { orientation = LinearLayout.VERTICAL; setPadding(0, c.dp(if (big) 18 else 9), 0, 0); clipChildren = false; clipToPadding = false }
    val head = LinearLayout(c).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(side, 0, c.dp(10), 0) }
    head.addView(c.sectionTitle(rail.title, 14.5f).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    // Sur télé, « Voir tout » est la dernière case de la rangée : en haut à droite, la sélection y sautait en montant ou en descendant.
    if (rail.more != null && !tv) {
        val more = LinearLayout(c).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; isClickable = true; setPadding(c.dp(12), c.dp(6), c.dp(6), c.dp(6)); background = c.sharpGlass(Ui.GOLD, 3f, 0.10f, false); setOnClickListener { openMore(rail.title, rail.more) }; tvFocus(3f) }
        more.addView(c.label("Voir tout", 12.5f, Ui.TEXT, Ui.bold)); more.addView(c.icon(R.drawable.ic_chevron, 18, Ui.GOLD))
        head.addView(more)
    }
    col.addView(head)
    // « Continuer à regarder » et « Ma liste » changent quand on agit sur une carte : l'accueil se recharge. Ailleurs, seule la carte se redessine.
    val refresh = if (rail.id == "continue" || rail.id == "mylist") onListsChanged else null
    if (rail.id == "continue") col.addView(c.label(if (tv) "Maintiens OK sur une carte : marquer comme vu, ajouter à ma liste..." else "Maintiens le doigt sur une carte : marquer comme vu, ajouter à ma liste...", 10.5f, Ui.MUTED).apply { setPadding(side, c.dp(2), side, 0) })
    val w = maxOf((c.screenW() * railPosterShare(c.wide(), big)).toInt(), c.dp(80))
    val wideCard = maxOf((c.screenW() * railCardShare(c.wide(), big)).toInt(), c.dp(150))
    val focus: ((VodItem, View) -> Unit)? = if (onFocus == null) null else { item, _ -> onFocus(item, col) }
    col.addView(RailView(c).apply {
        clipChildren = false
        layoutManager = LinearLayoutManager(c, LinearLayoutManager.HORIZONTAL, false)
        val wideCards = rail.style != "top10" && (rail.id == "continue" || rail.id == "featured")
        val cards: RecyclerView.Adapter<*> = if (rail.style == "top10") TopAdapter(w, focus) { openItem(it) }.also { a -> a.rail = rail.id; a.items = rail.items }
            else if (wideCards) ResumeAdapter(wideCard, focus) { openItem(it) }.also { a -> a.rail = rail.id; a.onChanged = refresh; a.items = rail.items }
            else PosterAdapter(w, captions, focus) { openItem(it) }.also { a -> a.rail = rail.id; a.onChanged = refresh; a.items = rail.items }
        adapter = if (tv && rail.more != null) androidx.recyclerview.widget.ConcatAdapter(cards, MoreAdapter(w, if (wideCards) (wideCard * 0.5625f).toInt() else (w * 1.5f).toInt()) { openMore(rail.title, rail.more) }) else cards
        setPadding(side, c.dp(if (big) 14 else 9), c.dp(14), c.dp(if (big) 14 else 9)); clipToPadding = false
        addItemDecoration(object : RecyclerView.ItemDecoration() { override fun getItemOffsets(outRect: android.graphics.Rect, view: View, parent: RecyclerView, state: RecyclerView.State) { outRect.right = c.dp(if (tv) 12 else 8) } })
        isNestedScrollingEnabled = false
    })
    return col
}

/**
 * Grille d'affiches qui charge la suite en défilant. `loader(page)` renvoie les titres de la page et s'il y en a une autre.
 * Un changement de filtre annule le chargement en cours sans rien afficher : seul le dernier chargement compte.
 */
class PagedGrid(private val act: AppCompatActivity, private val emptyText: String = "Rien à montrer ici pour l'instant : le catalogue ne propose que les titres qui ont au moins un seeder.",
                private val onLocked: (() -> Unit)? = null, private val showKind: Boolean = false,
                /** Liste triée par nom : la position de chaque lettre (null : autre tri, ou site pas à jour) — la bande A–Z apparaît alors à droite. */
                private val index: (suspend () -> VodLetters?)? = null, private val onStrip: ((Boolean) -> Unit)? = null,
                private val loader: suspend (Int) -> Pair<List<VodItem>, Boolean>) {
    private val tv = act.isTv()
    private val cols = posterColumns((act.screenW() / act.resources.displayMetrics.density).toInt(), tv, Prefs(act).bigPosters)
    private val gap = act.dp(if (Prefs(act).bigPosters) 5 else 4)
    private val cell = (act.screenW() - act.dp(if (tv) 96 else 22)) / cols
    private val adapter = PosterAdapter(cell - gap * 2, true, showKind = showKind, onFocus = { _, v -> followView(v) }) { if (it.id.isNotEmpty()) act.openItem(it) }
    private val strip = LetterStrip(act) { jump(it) }
    /** Avec la bande : la liste entière existe dès le départ (cases vides), et chaque page arrive quand on la regarde. */
    private var sparse = false
    private val asked = mutableSetOf<Int>()
    private var page = 0
    private var more = true
    private var loading = false
    private var generation = 0
    private var job: Job? = null
    private val message = act.label("", 14f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(act.dp(24), act.dp(40), act.dp(24), 0); visibility = View.GONE }
    private val loaderBox = FrameLayout(act)
    val recycler: RecyclerView = PosterGrid(act, cols).apply {
        beside = { strip.entry() }
        // Une rangée d'avance en haut et en bas : la case voisine existe toujours quand la flèche l'appelle.
        val lm = object : GridLayoutManager(act, cols) {
            override fun calculateExtraLayoutSpace(state: RecyclerView.State, extra: IntArray) { extra[0] = act.screenH() / 2; extra[1] = act.screenH() / 2 }
        }
        clipChildren = false
        layoutManager = lm
        adapter = this@PagedGrid.adapter
        setPadding(act.dp(if (tv) 43 else 11), act.dp(14), act.dp(if (tv) 43 else 11), act.dp(14)); clipToPadding = false
        addItemDecoration(object : RecyclerView.ItemDecoration() { override fun getItemOffsets(outRect: android.graphics.Rect, view: View, parent: RecyclerView, state: RecyclerView.State) { outRect.set(gap, gap, gap, act.dp(if (Prefs(act).bigPosters) 10 else 6)) } })
        addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                if (sparse) { visible(); return }
                if (dy > 0 && lm.findLastVisibleItemPosition() >= this@PagedGrid.adapter.itemCount - cols * 2) next()
            }
        })
    }
    val view: View = FrameLayout(act).apply {
        addView(recycler, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        addView(strip.view, FrameLayout.LayoutParams(act.dp(if (tv) 26 else 22), ViewGroup.LayoutParams.MATCH_PARENT, Gravity.END).apply { setMargins(0, act.dp(4), act.dp(if (tv) 12 else 1), act.dp(4)) })
        addView(message, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        addView(loaderBox, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    /** Repart de la première page (changement de filtre ou de tri). */
    fun reset() {
        clear()
        val letters = index ?: run { next(); return }
        loading = true
        val mine = generation
        loaderBox.addView(act.seedLoader(), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        job = act.lifecycleScope.launch {
            // Toute erreur ici (site plus ancien, accès expiré...) retombe sur le chargement habituel, qui sait la dire.
            val found = try { letters() } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
            if (mine != generation) return@launch
            loaderBox.removeAllViews(); loading = false
            if (found == null || found.total == 0 || found.letters.isEmpty()) { next(); return@launch }
            sparse = true; more = false
            adapter.items = List(found.total) { blankItem() }
            strip.set(found.letters); onStrip?.invoke(true)
            recycler.setPadding(recycler.paddingLeft, recycler.paddingTop, act.dp(if (tv) 46 else 24), recycler.paddingBottom)
            fetch(1, mine)
        }
    }

    private fun blankItem() = VodItem("", "", null, null, null, null, 0, null, null, null, null, 0)

    /** Charge les pages des cases à l'écran (et une rangée de chaque côté). */
    private fun visible() {
        val lm = recycler.layoutManager as GridLayoutManager
        val first = lm.findFirstVisibleItemPosition()
        val last = lm.findLastVisibleItemPosition()
        if (first < 0) return
        for (p in pagesFor(first - cols, last + cols, adapter.itemCount)) fetch(p, generation)
        // à la télécommande, la lettre suit la case choisie ; au doigt, le haut de l'écran (et la dernière lettre tout en bas)
        if (recycler.focusedChild == null) strip.follow(if (last == adapter.itemCount - 1) last else maxOf(lm.findFirstCompletelyVisibleItemPosition(), first))
    }

    private fun followView(v: View) { if (sparse) recycler.getChildAdapterPosition(v).let { if (it >= 0) strip.follow(it) } }

    private fun fetch(p: Int, mine: Int) {
        if (!asked.add(p)) return
        act.lifecycleScope.launch {
            try {
                val (items, _) = loader(p)
                if (mine == generation) adapter.fill((p - 1) * 60, items)
            } catch (e: CancellationException) {
                throw e
            } catch (e: VodAuthException) {
                act.sessionLost(e)
            } catch (e: Exception) {
                Journal.log("liste, page $p : " + e.message)
                if (mine == generation) asked.remove(p) // on la redemandera au prochain défilement
            }
        }
    }

    private fun jump(position: Int) {
        val lm = recycler.layoutManager as GridLayoutManager
        recycler.stopScroll()
        lm.scrollToPositionWithOffset(position, 0)
        recycler.post { visible(); if (tv) lm.findViewByPosition(position)?.requestFocus() }
    }

    /** Vide la grille sans rien charger (recherche effacée, section reverrouillée). */
    fun clear() {
        generation++
        job?.cancel(); page = 0; more = true; loading = false
        adapter.items = emptyList(); message.visibility = View.GONE; message.setOnClickListener(null); loaderBox.removeAllViews()
        sparse = false; asked.clear(); strip.hide(); onStrip?.invoke(false)
        recycler.setPadding(recycler.paddingLeft, recycler.paddingTop, recycler.paddingLeft, recycler.paddingBottom)
    }

    val isEmpty: Boolean get() = adapter.itemCount == 0 && !loading

    /** Un titre au hasard parmi ceux chargés, de préférence pas encore vu. */
    fun surprise(): VodItem? = adapter.items.filter { it.id.isNotEmpty() }.let { loaded -> loaded.filter { !it.seen }.ifEmpty { loaded } }.randomOrNull()

    /** De combien de pixels la grille est défilée, et retour immédiat au début (la liste peut compter des centaines de titres : pas d'animation). */
    fun offset(): Int = recycler.computeVerticalScrollOffset()
    fun toTop() { recycler.stopScroll(); recycler.scrollToPosition(0) }

    private fun say(text: String, retry: (() -> Unit)? = null) {
        message.text = text; message.visibility = View.VISIBLE
        message.setOnClickListener(if (retry == null) null else View.OnClickListener { retry() })
        if (retry != null) { message.tvFocus(4f); message.isClickable = true } else message.isFocusable = false
    }

    private fun next() {
        if (loading || !more) return
        loading = true
        val p = page + 1
        val mine = generation
        if (p == 1) loaderBox.addView(act.seedLoader(), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        job = act.lifecycleScope.launch {
            try {
                val (items, hasMore) = loader(p)
                if (mine != generation) return@launch
                page = p; more = hasMore
                if (p == 1) adapter.items = items else adapter.append(items)
                if (p == 1 && items.isEmpty()) say(emptyText)
            } catch (e: CancellationException) {
                throw e
            } catch (e: VodAuthException) {
                act.sessionLost(e)
            } catch (e: AdultLockedException) {
                if (mine != generation) return@launch
                more = false
                if (onLocked != null) onLocked.invoke()
                else act.askAdultPin(onCancel = { act.finish() }) { reset() }
            } catch (e: Exception) {
                Journal.log("liste : " + e.message)
                if (mine == generation && p == 1) say(userMessage(e) + "\n\nTouche ici pour réessayer.") { reset() }
            } finally {
                if (mine == generation) { loading = false; loaderBox.removeAllViews() }
            }
        }
    }
}


/** Palmarès : un gros chiffre derrière chaque affiche, façon « Top 10 ». */
class TopAdapter(private val posterW: Int, private val onFocus: ((VodItem, View) -> Unit)? = null, private val onClick: (VodItem) -> Unit) : RecyclerView.Adapter<TopAdapter.Holder>() {
    /** La rangée d'origine (« continue », « mylist »...) et de quoi la rafraîchir après un choix du menu (appui long). */
    var rail: String? = null
    var onChanged: (() -> Unit)? = null
    var items: List<VodItem> = emptyList()
        set(v) { field = v; notifyDataSetChanged() }

    class Holder(val root: LinearLayout, val num: TextView, val img: ImageView, val check: View) : RecyclerView.ViewHolder(root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
        val c = parent.context
        val numW = (posterW * 0.62f).toInt()
        val root = LinearLayout(c).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.BOTTOM; layoutParams = RecyclerView.LayoutParams(posterW + numW, ViewGroup.LayoutParams.WRAP_CONTENT) }
        val num = c.label("", (posterW / c.resources.displayMetrics.density * 0.76f).coerceAtMost(92f), Ui.GOLD2, Ui.black).apply {
            gravity = Gravity.END or Gravity.BOTTOM; includeFontPadding = false; translationX = c.dpf(16f); setShadowLayer(18f, 0f, 0f, Fx.alpha(Ui.GOLD, 0.55f))
            paint.shader = android.graphics.LinearGradient(0f, 0f, 0f, posterW * 1.5f, intArrayOf(Fx.GOLD_LIGHT, Ui.GOLD, Fx.EMERALD_DEEP), floatArrayOf(0.35f, 0.72f, 1f), android.graphics.Shader.TileMode.CLAMP)
        }
        root.addView(num, LinearLayout.LayoutParams(numW, (posterW * 1.5f).toInt()))
        val img = ImageView(c).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP; setBackgroundColor(Ui.SURFACE2)
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, c.dpf(6f)) } }
            clipToOutline = true; elevation = c.dpf(4f)
        }
        val check = seenBadge(c)
        val posterBox = FrameLayout(c).apply {
            addView(img, FrameLayout.LayoutParams(posterW, (posterW * 1.5f).toInt()))
            addView(check, FrameLayout.LayoutParams(c.dp(22), c.dp(22), Gravity.TOP or Gravity.END).apply { setMargins(0, c.dp(5), c.dp(5), 0) })
        }
        root.addView(posterBox, LinearLayout.LayoutParams(posterW, (posterW * 1.5f).toInt()))
        val holder = Holder(root, num, img, check)
        root.tvFocus(8f, 1.08f) { has -> items.getOrNull(holder.bindingAdapterPosition)?.let { if (has) onFocus?.invoke(it, root); TrailerPreview.focusChanged(it, root, img, has) } }
        return holder
    }

    override fun getItemCount() = items.size

    override fun onBindViewHolder(h: Holder, position: Int) {
        val it = items[position]
        h.num.text = (position + 1).toString()
        h.check.visibility = if (it.seen) View.VISIBLE else View.GONE
        Images.load(h.img, it.cover, posterW * 2)
        h.root.contentDescription = it.title
        h.root.setOnClickListener { _ -> onClick(it) }
        h.root.setOnLongClickListener { v -> v.context.host()?.cardMenu(it, rail) { onChanged?.invoke() ?: notifyItemChanged(h.bindingAdapterPosition, Unit) }; true }
    }
}

/** Les pastilles déjà à l'écran : elles se redessinent quand l'avatar arrive du site ou change. */
object Avatars {
    private val painters = WeakHashMap<View, () -> Unit>()
    fun register(view: View, paint: () -> Unit) { painters[view] = paint; paint() }
    fun refresh() { painters.values.toList().forEach { it() } }
}

/** Pastille ronde du membre : son avatar s'il en a un dans son compte, sinon son initiale. Ouvre les Paramètres (compte, lecteur, partages). */
fun AppCompatActivity.avatar(sizeDp: Int = 34): View {
    val prefs = Prefs(this)
    val initial = (prefs.vodUser?.trim()?.firstOrNull() ?: 'S').uppercaseChar().toString()
    val letter = TextView(this).apply { text = initial; gravity = Gravity.CENTER; textSize = sizeDp * 0.42f; typeface = Ui.black; setTextColor(Ui.INK) }
    val photo = ImageView(this).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP
        outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setOval(0, 0, view.width, view.height) } }
        clipToOutline = true
    }
    return FrameLayout(this).apply {
        background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Fx.GOLD_LIGHT, Ui.GOLD2, Ui.GOLD)).apply { shape = GradientDrawable.OVAL; setStroke(dp(2), Fx.alpha(Fx.EMERALD, 0.85f)) }
        addView(letter, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // l'avatar couvre l'initiale (qui reste visible tant qu'il n'est pas chargé), sans cacher l'anneau
        addView(photo, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT).apply { setMargins(dp(2), dp(2), dp(2), dp(2)) })
        elevation = dpf(8f)
        layoutParams = LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp))
        isClickable = true; tvFocus(sizeDp / 2f, 1.12f); contentDescription = "Paramètres"
        setOnClickListener { startActivity(Intent(this@avatar, VodSettingsActivity::class.java)) }
        Avatars.register(this) { Images.load(photo, prefs.vodAvatar, dp(sizeDp) * 2, hold = null) }
    }
}

/** Le haut de l'application : le statut qui donne accès (et jusqu'à quand), puis la pastille du membre. */
fun AppCompatActivity.accountBadge(sizeDp: Int = 34): View {
    val prefs = Prefs(this)
    val title = label("", if (isTv()) 12f else 10.5f, Ui.GOLD2, Ui.black).apply { gravity = Gravity.END; maxLines = 1 }
    val detail = label("", if (isTv()) 11f else 9.5f, Ui.MUTED, Ui.medium).apply { gravity = Gravity.END; maxLines = 1 }
    val text = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.END; setPadding(dp(8), 0, dp(8), 0)
        addView(title); addView(detail)
        setShadow(title, detail)
        Avatars.register(this) {
            title.text = prefs.vodStatus ?: ""; detail.text = prefs.vodStatusDetail ?: ""
            visibility = if (prefs.vodStatus == null) View.GONE else View.VISIBLE
        }
    }
    return LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; clipChildren = false; clipToPadding = false
        addView(text)
        addView(avatar(sizeDp))
    }
}

/** Le texte reste lisible quand il passe sur la grande image de l'accueil. */
private fun setShadow(vararg views: TextView) = views.forEach { it.setShadowLayer(6f, 0f, 1f, Color.BLACK) }

/** Quand quelque chose échoue : la raison en français et un bouton pour recommencer. */
fun AppCompatActivity.errorPanel(title: String, message: String, retry: () -> Unit): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(40), dp(28), dp(40))
    addView(ImageView(context).apply { setImageBitmap(Fx.logo(context)); alpha = 0.55f }, LinearLayout.LayoutParams(dp(76), dp(76)))
    addView(label(title, 18f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER; setPadding(0, dp(14), 0, dp(6)) })
    addView(label(message, 13.5f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(0, 0, 0, dp(18)) })
    val button = pillButton("Réessayer", null, true) { retry() }
    addView(button, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    if (isTv()) button.post { button.requestFocus() }
    riseIn()
}

/** Le site ne répond pas : ce qui est complet sur l'appareil se regarde quand même, sans chercher dans les réglages. */
fun AppCompatActivity.offlinePanel(videos: List<SessionInfo>, retry: () -> Unit): View {
    val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(28), dp(26), dp(28), dp(30)); clipChildren = false; clipToPadding = false }
    col.addView(label("Pas de connexion à Seeduction", 18f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER })
    col.addView(label("Disponible sur cet appareil", 13.5f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(0, dp(6), 0, dp(14)) })
    val width = minOf(dp(460), resources.displayMetrics.widthPixels - dp(56))
    var first: View? = null
    for (video in videos.take(30)) {
        val button = pillButton(video.label ?: prettyTitle(video.name), R.drawable.ic_play, false) {
            startActivity(Intent(this, PlayerActivity::class.java).putExtra(PlayerActivity.EXTRA_SESSION, video.id).putExtra(PlayerActivity.EXTRA_TITLE, video.label ?: ""))
        }
        if (first == null) first = button
        col.addView(button, LinearLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) })
    }
    col.addView(pillButton("Réessayer la connexion", null, true) { retry() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    if (isTv()) first?.let { f -> f.post { f.requestFocus() } }
    return ScrollView(this).apply { addView(col); isFillViewport = true; clipChildren = false }
}

/** Une entrée d'un panneau de choix : son nom et, à droite, un nombre. */
class PickEntry(val label: String, val count: Int? = null)

/** Panneau de choix (catégories, tri) : il glisse depuis la droite sur un écran large, monte depuis le bas sur un téléphone. */
fun AppCompatActivity.pickPanel(title: String, entries: List<PickEntry>, selected: Int, onPick: (Int) -> Unit) {
    if (isFinishing || isDestroyed) return
    val wide = wide()
    val dialog = android.app.Dialog(this, android.R.style.Theme_Translucent_NoTitleBar_Fullscreen)
    val root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#B3000000")); setOnClickListener { dialog.dismiss() } }
    val panel = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; isClickable = true
        background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Color.parseColor("#14203A"), Color.parseColor("#0A0F1D"))).apply {
            val r = dpf(18f); cornerRadii = if (wide) floatArrayOf(r, r, 0f, 0f, 0f, 0f, r, r) else floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
            setStroke(dp(1), Fx.alpha(Ui.GOLD, 0.35f))
        }
        setPadding(dp(14), dp(18), dp(14), dp(10))
    }
    panel.addView(sectionTitle(title, 15f), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12); leftMargin = dp(4) })
    // la ligne choisie grandit un peu : la marge lui laisse la place, sans rogner son anneau
    val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(10), dp(6), dp(10), dp(20)); clipChildren = false; clipToPadding = false }
    entries.forEachIndexed { i, entry ->
        val on = i == selected
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(16), dp(12), dp(14), dp(12)); isClickable = true
            background = if (on) sharpGlass(Ui.GOLD, 4f, 0.26f) else sharpGlass(Color.parseColor("#8A97B8"), 4f, 0.07f, false)
            tvFocus(4f, 1.03f)
            setOnClickListener { dialog.dismiss(); onPick(i) }
        }
        row.addView(label(entry.label, 14.5f, if (on) Ui.GOLD2 else Ui.TEXT, Ui.bold), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        entry.count?.let { row.addView(label(java.text.NumberFormat.getIntegerInstance(java.util.Locale.CANADA_FRENCH).format(it), 13f, if (on) Ui.GOLD2 else Ui.MUTED, Ui.medium)) }
        list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(5) })
    }
    val scroll = android.widget.ScrollView(this).apply { addView(list); isVerticalScrollBarEnabled = false; clipChildren = false }
    panel.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    val params = if (wide) FrameLayout.LayoutParams(minOf(dp(420), screenW() * 3 / 5), ViewGroup.LayoutParams.MATCH_PARENT, Gravity.END)
        else FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, screenH() * 7 / 10, Gravity.BOTTOM)
    root.addView(panel, params)
    dialog.setContentView(root)
    dialog.show()
    if (wide) { panel.translationX = dpf(360f); panel.animate().translationX(0f).setDuration(260).setInterpolator(android.view.animation.DecelerateInterpolator(2f)).start() }
    else { panel.translationY = screenH() * 0.5f; panel.animate().translationY(0f).setDuration(280).setInterpolator(android.view.animation.DecelerateInterpolator(2f)).start() }
    list.post { list.getChildAt(selected.coerceIn(0, entries.size - 1))?.let { it.requestFocus(); scroll.scrollTo(0, (it.top - dp(120)).coerceAtLeast(0)) } }
}

/** QR code (noir sur blanc, marge comprise) généré sur l'appareil. */
fun qrBitmap(text: String, sizePx: Int): Bitmap {
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, sizePx, sizePx, mapOf(EncodeHintType.MARGIN to 1))
    val px = IntArray(sizePx * sizePx) { if (m.get(it % sizePx, it / sizePx)) Color.BLACK else Color.WHITE }
    return Bitmap.createBitmap(px, sizePx, sizePx, Bitmap.Config.ARGB_8888)
}

/** « 32 min restantes », « 1 h 05 restantes ». */
fun remainingText(minutes: Int): String = if (minutes >= 60) "${minutes / 60} h ${String.format(java.util.Locale.US, "%02d", minutes % 60)} restantes" else "$minutes min restantes"

/** « 45 % · 32 min restantes » : ce qui est vu et ce qui reste. */
fun progressLine(percent: Int, remainingMin: Int?): String = listOfNotNull("$percent %", remainingMin?.let { remainingText(it) }).joinToString(" · ")

fun Context.progressStrip(percent: Int): ProgressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
    max = 100; progress = percent
    progressTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD)
    progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#99FFFFFF"))
}
