package org.seeduction.player

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/** Un onglet du catalogue : sa vue et ce qu'il fait quand on y revient. */
interface VodScreen {
    val view: View
    fun onShow() {}
    /** De combien de pixels l'écran est défilé vers le bas (0 : en haut) ; sert à « remonter en haut » avec Retour, Menu ou la pastille. */
    fun scrollOffset(): Int = 0
    fun scrollToTop() {}
    /** Retour : vrai si l'écran avait quelque chose à refermer. */
    fun onBack(): Boolean = false
}

private fun fill() = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

private fun metaOf(item: VodItem): String =
    (listOfNotNull(item.year?.toString(), item.quality) + item.genres.take(3)).joinToString("  •  ")

// ====================================================================== La grande image des télés

/**
 * Sur une télé : le décor de l'affiche choisie occupe le haut de l'écran, avec son titre, son année, ses genres et son résumé.
 * Elle change en fondu quand on se déplace avec la télécommande.
 */
private class Billboard(private val act: VodHomeActivity) {
    private val image = ImageView(act).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
    /** Le décor, derrière tout le reste. */
    val backdrop = FrameLayout(act).apply {
        outlineProvider = ViewOutlineProvider.BOUNDS; clipToOutline = true
        addView(image, fill())
        addView(View(act).apply { background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Ui.BG, Fx.alpha(Ui.BG, 0.55f), Color.TRANSPARENT)) }, fill())
        addView(View(act).apply { background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(Ui.BG, Fx.alpha(Ui.BG, 0.35f), Color.TRANSPARENT)) }, fill())
    }
    private val kind = act.label("", 11f, Ui.GOLD2, Ui.bold).apply { letterSpacing = 0.4f }
    private val title = act.label("", 28f, Ui.TEXT, Ui.black).apply { maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END; setShadowLayer(16f, 0f, 3f, Color.BLACK); includeFontPadding = false }
    private val meta = act.label("", 12.5f, Ui.GOLD2, Ui.medium).apply { maxLines = 1; setPadding(0, act.dp(5), 0, 0) }

    /** Affiches compactes : la grande image prend moins de place, les rangées plus. */
    fun fit(big: Boolean) { title.textSize = if (big) 28f else 23f; synopsis.maxLines = if (big) 3 else 2 }
    private val synopsis = act.label("", 12f, Color.parseColor("#D5DAE8")).apply { maxLines = 3; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, act.dp(5), 0, 0); setShadowLayer(8f, 0f, 1f, Color.BLACK) }
    val info = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.BOTTOM; setPadding(act.dp(48), 0, 0, act.dp(2))
        listOf(kind, title, meta, synopsis).forEach { addView(it, LinearLayout.LayoutParams((act.screenW() * 0.46f).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT)) }
    }
    private val handler = Handler(Looper.getMainLooper())
    private var pending: Runnable? = null
    private var shownId: String? = null

    init { image.kenBurns() }

    fun show(item: VodItem) {
        pending?.let { handler.removeCallbacks(it) }
        // Un court délai : en défilant vite, on ne charge pas le décor de chaque affiche survolée.
        val next = Runnable {
            if (shownId == item.id) return@Runnable
            val first = shownId == null
            shownId = item.id
            kind.text = if (item.adult) "XXX" else if (item.type == "saga") "SAGA" else if (item.kind == "serie") "SÉRIE" else "FILM"
            title.text = item.title
            meta.text = metaOf(item).ifEmpty { item.subtitle ?: "" }
            synopsis.text = item.synopsis ?: ""
            Images.load(image, item.backdrop ?: item.cover, act.screenW() * 2)
            image.animate().cancel(); image.alpha = if (first) 0f else 0.25f
            image.animate().alpha(1f).setDuration(520).start()
            info.animate().cancel(); info.alpha = 0f; info.translationX = -act.dpf(14f)
            info.animate().alpha(1f).translationX(0f).setDuration(300).start()
        }
        pending = next
        handler.postDelayed(next, if (shownId == null) 0L else 160L)
    }
}

// ====================================================================== Accueil (et accueil de la section XXX)

/**
 * L'accueil : sur télé, la grande image qui suit la sélection et les rangées dessous ; au doigt, les affiches qui défilent puis les rangées
 * (reprendre, ma liste, recommandations, Top 10, nouveautés, sagas, genres...). `xxx` : l'accueil de la section protégée par le NIP ; `kids` : la section Enfants.
 */
class CatalogScreen(private val act: VodHomeActivity, private val xxx: Boolean = false, private val kids: Boolean = false) : VodScreen {
    private val tv = act.isTv()
    private val col = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false }
    private val scroller = ScrollView(act).apply { addView(col); isVerticalScrollBarEnabled = false }
    private val billboard = if (tv) Billboard(act) else null
    private val veil = FrameLayout(act)
    /** Ce qui est sous le voile (chargement, panne) : caché tant que le voile est là, pour que la télécommande n'aille pas s'y perdre. */
    private var body: View = scroller
    override val view: View = FrameLayout(act).apply {
        val board = billboard
        // Le décor et les grandes affiches se fondent dans un noir uni : toute lueur derrière eux dessinerait une démarcation sur leurs bords.
        setBackgroundColor(Ui.BG)
        if (board != null) {
            addView(board.backdrop, FrameLayout.LayoutParams((act.screenW() * 0.72f).toInt(), (act.screenH() * 0.66f).toInt(), Gravity.TOP or Gravity.END))
            addView(LinearLayout(act).apply {
                body = this
                orientation = LinearLayout.VERTICAL
                if (xxx || kids) addView(sectionHeader())
                addView(board.info, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, if (xxx || kids) 0.40f else 0.43f))
                addView(scroller, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 0.57f))
            }, fill())
        } else addView(scroller, fill())
        addView(veil, fill())
    }
    private var loadedAt = 0L
    private var signature: String? = null
    private var shownBig: Boolean? = null
    private var job: Job? = null
    /** Les rangées d'écoute (accueil principal seulement, jamais sur un profil enfant). */
    private var listening: Listening? = null
    private var listenJob: Job? = null
    private var shownHome: VodHome? = null

    /** Le haut des sections XXX et Enfants : leur nom, puis les catégories, « Tout voir » et la recherche. */
    private fun sectionHeader(): View {
        val side = act.dp(if (tv) 48 else 16)
        val head = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(0, act.dp(if (tv) 10 else 16), 0, act.dp(4)) }
        val titleRow = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(side, 0, act.dp(14), act.dp(8)) }
        titleRow.addView(act.icon(if (xxx) R.drawable.ic_lock else R.drawable.ic_kids, 20, Ui.GOLD2))
        titleRow.addView(ShimmerText(act).apply { text = if (xxx) "XXX" else "Enfants"; textSize = if (tv) 20f else 24f; typeface = Ui.black; letterSpacing = if (xxx) 0.18f else 0.04f; setPadding(act.dp(8), 0, 0, 0) },
            if (tv) LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT) else LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (!tv) titleRow.addView(act.accountBadge(34))
        head.addView(titleRow)
        val chips = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; setPadding(side, act.dp(4), side, act.dp(4)); clipChildren = false; clipToPadding = false }
        fun add(v: View) { chips.addView(v, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = act.dp(8) }) }
        add(act.chip("Catégories", false, true) { pickCategory() })
        if (xxx) add(act.chip("Studios", false, true) { pickStudio() })
        if (xxx) add(act.chip("Tout voir", false) { act.openMore("XXX", VodMore("xxx", null, "new", false)) })
        else {
            add(act.chip("Films", false) { act.openMore("Films pour enfants", VodMore("enfants-film", null, "new", false)) })
            add(act.chip("Séries", false) { act.openMore("Séries pour enfants", VodMore("enfants-serie", null, "new", false)) })
        }
        add(act.chip("Rechercher", false) { act.startActivity(Intent(act, VodListActivity::class.java).putExtra(VodListActivity.EXTRA_TITLE, "Rechercher").putExtra(VodListActivity.EXTRA_KIND, section).putExtra(VodListActivity.EXTRA_SEARCH, true)) })
        if (xxx) add(act.chip("Verrouiller", false) { act.adultLocked() })
        val strip = HorizontalScrollView(act).apply { addView(chips); isHorizontalScrollBarEnabled = false; clipChildren = false }
        if (tv) {
            // sur télé, le titre et les choix tiennent sur une seule ligne : les affiches gardent toute leur place dessous
            titleRow.setPadding(side, 0, 0, 0); chips.setPadding(act.dp(18), act.dp(6), side, act.dp(6))
            titleRow.addView(strip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        } else head.addView(strip)
        return head
    }

    private val section get() = if (xxx) "xxx" else "enfants"

    private fun pickCategory() {
        val token = Prefs(act).vodToken ?: return
        act.lifecycleScope.launch {
            try {
                val gs = VodApi.genres(token, section)
                if (gs.isEmpty()) { Toast.makeText(act, "Aucune catégorie pour l'instant.", Toast.LENGTH_SHORT).show(); return@launch }
                act.pickPanel("Catégories", gs.map { PickEntry(it.name, it.count) }, 0) { i -> act.openMore(gs[i].name, VodMore(section, gs[i].name, "new", false)) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: AdultLockedException) {
                act.adultLocked()
            } catch (e: Exception) {
                Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            }
        }
    }

    /** Choisir un studio : ses titres s'ouvrent en liste. */
    private fun pickStudio() {
        val token = Prefs(act).vodToken ?: return
        act.lifecycleScope.launch {
            try {
                val studios = VodApi.studios(token)
                if (studios.isEmpty()) { Toast.makeText(act, "Aucun studio pour l'instant.", Toast.LENGTH_SHORT).show(); return@launch }
                act.pickPanel("Studios", studios.map { PickEntry(it.name, it.count) }, 0) { i -> act.openMore(studios[i].name, VodMore("xxx", null, "new", false, studios[i].name)) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: AdultLockedException) {
                act.adultLocked()
            } catch (e: Exception) {
                Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun show(v: View?) {
        veil.removeAllViews()
        if (v != null) veil.addView(v, fill())
        veil.visibility = if (v == null) View.GONE else View.VISIBLE
        body.visibility = if (v == null) View.VISIBLE else View.INVISIBLE
    }

    override fun scrollOffset() = scroller.scrollY
    override fun scrollToTop() { scroller.smoothScrollTo(0, 0) }

    /** Chargées à part : un site pas encore à jour ou une panne ne retient pas le catalogue. */
    private fun loadListening(token: String) {
        if (xxx || kids || Prefs(act).kids || listenJob?.isActive == true) return
        listenJob = act.lifecycleScope.launch {
            try {
                val found = VodApi.listening(token)
                if (found.signature == listening?.signature) return@launch
                listening = found
                shownHome?.let { signature = ""; render(it) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("accueil (écoute) : " + e.message)
            }
        }
    }

    override fun onShow() {
        Prefs(act).vodToken?.let { loadListening(it) }
        // Un chargement en cours se termine : le relancer l'annulerait pour rien.
        if (job?.isActive == true) return
        if (signature != null && shownBig == Prefs(act).bigPosters && System.currentTimeMillis() - loadedAt < 60_000) return
        val token = Prefs(act).vodToken ?: return
        if (signature == null) show(act.seedLoader(if (xxx || kids) "Ouverture de la section" else "Chargement du catalogue", 132).apply { setBackgroundColor(Ui.BG) })
        job = act.lifecycleScope.launch {
            try {
                val home = if (xxx) VodApi.adultHome(token) else if (kids) VodApi.kidsHome(token) else VodApi.home(token)
                loadedAt = System.currentTimeMillis()
                if (!xxx && !kids) { act.setAdultEnabled(home.adultEnabled); TvHome.sync(act, home) }
                render(home)
                show(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: VodAuthException) {
                act.sessionLost(e)
            } catch (e: AdultLockedException) {
                act.adultLocked()
            } catch (e: Exception) {
                Journal.log("catalogue : " + e.message)
                // Un rafraîchissement raté ne chasse pas ce qui est déjà affiché.
                if (signature == null) {
                    // Sans le site, ce qui est complet sur l'appareil reste à portée de la télécommande (jamais sur un profil enfant).
                    val local = if (xxx || kids || Prefs(act).kids) emptyList() else watchableOffline(Prefs(act).sessions())
                    val panel = if (local.isEmpty()) act.errorPanel("Catalogue indisponible", userMessage(e)) { onShow() } else act.offlinePanel(local) { onShow() }
                    show(panel.apply { setBackgroundColor(Ui.BG) })
                }
            }
        }
    }

    private fun render(home: VodHome) {
        val big = Prefs(act).bigPosters
        val next = "$big|" + (home.heroes.map { it.id } + home.rails.flatMap { r -> listOf(r.id) + r.items.map { it.id + ":" + it.percent } }).joinToString("|")
        if (next == signature) return
        val first = signature == null
        signature = next
        shownHome = home
        shownBig = big
        billboard?.let { b ->
            b.fit(big)
            val top = if (big) (if (xxx || kids) 0.40f else 0.43f) else (if (xxx || kids) 0.33f else 0.36f)
            (b.info.layoutParams as LinearLayout.LayoutParams).weight = top
            (scroller.layoutParams as LinearLayout.LayoutParams).weight = if (big) 0.57f else 0.64f
            b.backdrop.layoutParams.height = (act.screenH() * (if (big) 0.66f else 0.58f)).toInt()
            b.info.requestLayout()
        }
        // à la télécommande, on ne déplace la sélection que si elle était déjà dans les rangées (ou à la première ouverture)
        val refocus = first || col.hasFocus()
        col.removeAllViews()
        val board = billboard
        if (board == null) {
            if (xxx || kids) col.addView(sectionHeader())
            if (home.heroes.isNotEmpty()) col.addView(HeroCarousel(act, home.heroes, topBar = !xxx && !kids).view)
            else if (!xxx && !kids) col.addView(View(act), LinearLayout.LayoutParams(1, act.dp(56)))
        }
        val featured = if (board != null && home.heroes.isNotEmpty()) listOf(VodRail("featured", "À l'affiche", home.heroes, null)) else emptyList()
        val rails = featured + home.rails
        if (rails.isEmpty()) col.addView(act.label("Rien à regarder pour l'instant : le catalogue ne montre que les titres qui ont au moins un seeder.", 14f, Ui.MUTED).apply { setPadding(act.dp(if (tv) 48 else 16), act.dp(24), act.dp(16), 0) })
        val focus: ((VodItem, View) -> Unit)? = if (board == null) null else { item, rail ->
            board.show(item)
            // la rangée choisie se place en haut de la zone, la grande image reste visible
            scroller.post { scroller.smoothScrollTo(0, rail.top) }
        }
        var firstRail: View? = null
        rails.forEachIndexed { i, rail ->
            val v = act.railView(rail, captions = xxx, onFocus = focus, onListsChanged = { loadedAt = 0; onShow() })
            if (i == 0) firstRail = v
            col.addView(v)
            if (first && i < 3) v.riseIn(90L * i + 60, 30)
            // « Continuer à écouter » vient tout de suite après la première rangée.
            if (i == 0) listening?.news?.takeIf { it.isNotEmpty() }?.let { col.addView(act.listenRow("🔔 Nouveaux épisodes de balados", it)) }
            if (i == 0) listening?.resume?.takeIf { it.isNotEmpty() }?.let { col.addView(act.listenRow("Continuer à écouter", it)) }
        }
        listening?.let { l ->
            if (rails.isEmpty() && l.news.isNotEmpty()) col.addView(act.listenRow("🔔 Nouveaux épisodes de balados", l.news))
            if (rails.isEmpty() && l.resume.isNotEmpty()) col.addView(act.listenRow("Continuer à écouter", l.resume))
            if (l.forYou.isNotEmpty()) col.addView(act.listenRow("Pour toi à écouter", l.forYou))
            if (l.popular.isNotEmpty()) col.addView(act.listenRow("Populaires au Québec", l.popular))
        }
        col.addView(View(act), LinearLayout.LayoutParams(1, if (board != null) (act.screenH() * (if (big) 0.36f else 0.42f)).toInt() else act.dp(28)))
        rails.firstOrNull()?.items?.firstOrNull()?.let { board?.show(it) }
        if (tv && refocus) firstRail?.postDelayed({ if (view.isAttachedToWindow) (firstRail as? ViewGroup)?.getChildAt(1)?.requestFocus() }, 150)
    }
}

// ====================================================================== Affiche d'ouverture qui défile (au doigt)

/** Les grandes affiches de l'accueil : elles défilent toutes les 7 secondes (fondu et lent zoom), avec titre, genres, synopsis et boutons Lecture et Infos. */
class HeroCarousel(private val act: VodHomeActivity, private val heroes: List<VodItem>, topBar: Boolean) {
    /** Glisser du doigt à gauche ou à droite change d'affiche ; sur télé, gauche (sur Lecture) et droite (sur Infos). */
    val view: FrameLayout = object : FrameLayout(act) {
        private var downX = 0f
        private var downY = 0f
        private var swiping = false
        private val slop = ViewConfiguration.get(act).scaledTouchSlop

        private fun horizontal(e: MotionEvent) = Math.abs(e.x - downX) > slop * 2 && Math.abs(e.x - downX) > Math.abs(e.y - downY) * 1.5f

        override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = e.x; downY = e.y; swiping = false }
                MotionEvent.ACTION_MOVE -> if (!swiping && heroes.size > 1 && horizontal(e)) { swiping = true; parent?.requestDisallowInterceptTouchEvent(true); return true }
            }
            return false
        }

        override fun onTouchEvent(e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = e.x; downY = e.y; swiping = false }
                MotionEvent.ACTION_MOVE -> if (!swiping && heroes.size > 1 && horizontal(e)) { swiping = true; parent?.requestDisallowInterceptTouchEvent(true) }
                MotionEvent.ACTION_UP -> {
                    if (swiping && Math.abs(e.x - downX) > act.dp(56)) go(if (e.x < downX) 1 else -1)
                    swiping = false
                }
                MotionEvent.ACTION_CANCEL -> swiping = false
            }
            return true
        }
    }
    /** Tablette couchée : le décor sur toute la largeur et le texte à gauche. */
    private val wide = act.screenW() > act.screenH()
    private val big = Prefs(act).bigPosters
    private val img = ImageView(act).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
    private val kind = act.label("", 11f, Ui.GOLD2, Ui.bold).apply { letterSpacing = 0.4f }
    private val title = act.label("", 31f, Ui.TEXT, Ui.black).apply { maxLines = 2; setShadowLayer(18f, 0f, 3f, Color.BLACK) }
    private val genres = act.label("", 12.5f, Ui.TEXT, Ui.medium).apply { setShadowLayer(8f, 0f, 1f, Color.BLACK) }
    private val synopsis = act.label("", 12.5f, Color.parseColor("#D5DAE8")).apply { maxLines = 3; ellipsize = android.text.TextUtils.TruncateAt.END; setShadowLayer(8f, 0f, 1f, Color.BLACK) }
    private val dots = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL }
    private var index = 0
    private var roomForText = true

    init {
        val w = act.screenW()
        val heroH = when {
            big -> if (wide) minOf((w * 0.46f).toInt(), (act.screenH() * 0.74f).toInt()) else (w * 1.28f).toInt()
            wide -> maxOf(minOf((w * 0.34f).toInt(), (act.screenH() * 0.56f).toInt()), act.dp(230))
            else -> (w * 0.82f).toInt()
        }
        if (!big) { title.textSize = 24f; if (heroH < act.dp(300)) title.maxLines = 1 }
        roomForText = big || (wide && heroH >= act.dp(320))
        val info = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL }
        val frame = FrameLayout(act).apply { outlineProvider = ViewOutlineProvider.BOUNDS; clipToOutline = true; addView(img, fill()) }
        view.addView(frame, FrameLayout.LayoutParams(w, heroH))
        img.kenBurns()
        if (wide) {
            view.addView(View(act).apply { background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Fx.alpha(Ui.BG, 0.96f), Fx.alpha(Ui.BG, 0.5f), Color.TRANSPARENT)) }, FrameLayout.LayoutParams((w * 0.72f).toInt(), heroH))
            info.setPadding(act.dp(24), 0, act.dp(16), act.dp(16))
        } else {
            info.gravity = Gravity.CENTER_HORIZONTAL; info.setPadding(act.dp(20), 0, act.dp(20), act.dp(14))
            kind.gravity = Gravity.CENTER; title.gravity = Gravity.CENTER; genres.gravity = Gravity.CENTER; synopsis.gravity = Gravity.CENTER
        }
        view.addView(View(act).apply { background = vGradient(Color.TRANSPARENT, Ui.BG) }, FrameLayout.LayoutParams(w, (heroH * 0.6f).toInt(), Gravity.BOTTOM))
        view.addView(View(act).apply { background = vGradient(Color.parseColor("#C006080F"), Color.TRANSPARENT) }, FrameLayout.LayoutParams(w, act.dp(96), Gravity.TOP))
        title.setPadding(0, act.dp(2), 0, act.dp(4)); synopsis.setPadding(0, act.dp(8), 0, 0)
        info.addView(kind); info.addView(title); info.addView(genres); info.addView(synopsis)
        val buttons = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = if (wide) Gravity.START else Gravity.CENTER; setPadding(0, act.dp(14), 0, 0); clipChildren = false }
        val play = act.pillButton("Lecture", R.drawable.ic_play, true) { act.startActivity(Intent(act, VodTitleActivity::class.java).putExtra(VodTitleActivity.EXTRA_ID, heroes[index].id).putExtra(VodTitleActivity.EXTRA_AUTOPLAY, true)) }
        val infos = act.pillButton("Infos", R.drawable.ic_info, false) { act.openItem(heroes[index]) }
        // télécommande : gauche depuis Lecture = affiche précédente, droite depuis Infos = affiche suivante (entre les deux boutons, la flèche passe de l'un à l'autre)
        if (heroes.size > 1) {
            play.setOnKeyListener { _, code, ev -> if (code == KeyEvent.KEYCODE_DPAD_LEFT) { if (ev.action == KeyEvent.ACTION_DOWN) go(-1); true } else false }
            infos.setOnKeyListener { _, code, ev -> if (code == KeyEvent.KEYCODE_DPAD_RIGHT) { if (ev.action == KeyEvent.ACTION_DOWN) go(1); true } else false }
        }
        buttons.addView(play)
        buttons.addView(View(act), LinearLayout.LayoutParams(act.dp(12), 1))
        buttons.addView(infos)
        info.addView(buttons)
        if (heroes.size > 1) {
            dots.gravity = if (wide) Gravity.START else Gravity.CENTER
            dots.setPadding(0, act.dp(14), 0, 0)
            info.addView(dots)
        }
        view.addView(info, FrameLayout.LayoutParams(if (wide) (w * 0.56f).toInt() else ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.START))
        if (topBar) {
            val top = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(act.dp(14), act.dp(10), act.dp(14), 0); clipChildren = false }
            top.addView(ImageView(act).apply { setImageBitmap(Fx.logo(act)) }, LinearLayout.LayoutParams(act.dp(34), act.dp(34)).apply { rightMargin = act.dp(8) })
            top.addView(act.wordmark(17f), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (!act.isTv()) top.addView(act.accountBadge(34)) // sur la télé, l'icône du profil est déjà dans le menu juste au-dessus
            view.addView(top, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        }
        show(0, false)
        heroes.drop(1).forEach { Images.prefetch(imageOf(it), w * 2) }
        if (heroes.size > 1) rotate()
    }

    private val auto = Runnable { go(1, manual = false) }

    private fun schedule(ms: Long) { view.removeCallbacks(auto); if (heroes.size > 1 && view.isAttachedToWindow) view.postDelayed(auto, ms) }

    /** Affiche suivante (+1) ou précédente (−1), en boucle. Après un geste du membre, la prochaine rotation attend plus longtemps. */
    private fun go(dir: Int, manual: Boolean = true) {
        val n = heroes.size
        show(((index + dir) % n + n) % n, true, dir)
        schedule(if (manual) 12_000 else 7_000)
    }

    /** Les affiches ne défilent que lorsque le carrousel est à l'écran. */
    private fun rotate() {
        view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) { schedule(7_000) }
            override fun onViewDetachedFromWindow(v: View) { v.removeCallbacks(auto) }
        })
    }

    private fun imageOf(h: VodItem) = if (wide || !big) h.backdrop ?: h.cover else h.cover ?: h.backdrop

    private fun show(i: Int, fade: Boolean, dir: Int = 0) {
        index = i
        val h = heroes[i]
        if (fade) { img.animate().cancel(); img.alpha = 0f; img.translationX = dir * act.dp(48).toFloat() }
        Images.load(img, imageOf(h), act.screenW() * 2)
        if (fade) img.animate().alpha(1f).translationX(0f).setDuration(if (dir == 0) 700 else 450).start()
        kind.text = if (h.adult) "XXX" else if (h.kind == "serie") "SÉRIE" else "FILM"
        title.text = h.title
        genres.text = (h.genres.take(3) + listOfNotNull(h.year?.toString())).joinToString("  •  ")
        genres.visibility = if (genres.text.isEmpty()) View.GONE else View.VISIBLE
        synopsis.text = h.synopsis ?: ""
        synopsis.visibility = if (h.synopsis.isNullOrEmpty() || !roomForText) View.GONE else View.VISIBLE
        if (fade) { title.riseIn(0, 10); genres.riseIn(60, 10) }
        dots.removeAllViews()
        if (heroes.size > 1) heroes.indices.forEach { d ->
            dots.addView(View(act).apply { background = roundRect(if (d == i) Ui.GOLD2 else Color.parseColor("#55FFFFFF"), act.dpf(3f)) }, LinearLayout.LayoutParams(act.dp(if (d == i) 20 else 6), act.dp(5)).apply { setMargins(act.dp(3), 0, act.dp(3), 0) })
        }
    }
}

// ====================================================================== Films / Séries

private val SORTS = listOf("new" to "Nouveautés", "seeders" to "Les plus regardés", "name" to "Nom (A → Z)", "year" to "Année", "rating" to "Mieux notés")

private fun screenTitle(act: VodHomeActivity, text: String): TextView = ShimmerText(act).apply { this.text = text; textSize = if (act.isTv()) 28f else 27f; typeface = Ui.black }

/** Un onglet de liste complète (Films ou Séries) : catégories (genres), tri, grille infinie ; les sagas pour les films. */
class BrowseScreen(private val act: VodHomeActivity, private val kind: String, private val title: String) : VodScreen {
    private var genre: String? = null
    private var sort = "new"
    /** « Québec Only » : seulement les productions d'ici. */
    private var quebec = false
    /** Les fêtes en cours, et celle dont on regarde le catalogue (sa clé). */
    private var fetes: List<VodFete> = emptyList()
    private var fete: String? = null
    private val chips = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; setPadding(act.dp(if (act.isTv()) 48 else 16), act.dp(4), act.dp(16), act.dp(6)); clipChildren = false; clipToPadding = false }
    private val side = act.dp(if (act.isTv()) 48 else 16)
    private val letters = LetterBar(act, side, null) { grid.reset() }
    private var grid: PagedGrid = newGrid()
    private val gridBox = FrameLayout(act)
    private var started = false
    private var picking: Job? = null
    override val view: View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; background = AmbientDrawable()
        val head = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(side, act.dp(8), act.dp(14), act.dp(2)); clipChildren = false }
        val filters = HorizontalScrollView(act).apply { addView(chips); isHorizontalScrollBarEnabled = false; clipChildren = false }
        val name = screenTitle(act, title).apply { textSize = 22f }
        // En largeur, le titre et les filtres tiennent sur une seule ligne ; en hauteur (téléphone), les filtres passent dessous.
        if (act.wide()) {
            chips.setPadding(act.dp(16), act.dp(4), act.dp(8), act.dp(4))
            head.addView(name)
            head.addView(filters, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        } else head.addView(name, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (!act.isTv()) head.addView(act.accountBadge(34))
        addView(head)
        if (!act.wide()) addView(filters)
        addView(letters.view)
        gridBox.addView(grid.view, fill())
        addView(gridBox, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    }

    init { drawChips() }

    private fun query(): Map<String, String?> {
        val letter = letters.selected
        return mapOf("kind" to kind, "genre" to (fete?.let { "fete:$it" } ?: genre), "sort" to if (letter != null) "name" else sort, "letter" to letter, "quebec" to if (quebec) "1" else null)
    }

    // Trié par nom : la bande à droite remplace la rangée de lettres du haut (qui, elle, filtre).
    private fun newGrid(): PagedGrid = PagedGrid(act,
        index = { if (sort == "name" && letters.selected == null) VodApi.letters(Prefs(act).vodToken ?: "", query()) else null },
        onStrip = { shown -> letters.view.visibility = if (shown) View.GONE else View.VISIBLE },
    ) { page -> VodApi.browse(Prefs(act).vodToken ?: "", query(), page) }

    private fun toggleSize() {
        Prefs(act).bigPosters = !Prefs(act).bigPosters
        grid.clear()
        gridBox.removeAllViews()
        grid = newGrid()
        gridBox.addView(grid.view, fill())
        drawChips()
        if (act.isTv()) chips.getChildAt(chips.childCount - 3)?.requestFocus()
        grid.reset()
    }

    private fun drawChips() {
        chips.removeAllViews()
        // « Tous » : revenir d'un appui à la liste complète (ni catégorie, ni Québec Only).
        chips.addView(act.chip("Tous", genre == null && !quebec && fete == null) { showAll() })
        chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
        chips.addView(act.chip(genre ?: "Catégories", genre != null, true) { pickGenre() })
        chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
        chips.addView(act.chip(SORTS.first { it.first == sort }.second, false, true) { pickSort() })
        chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
        chips.addView(act.chip("⚜️ Québec Only", quebec) { toggleQuebec() })
        if (kind == "film") {
            chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
            chips.addView(act.chip("Sagas", false) { act.startActivity(Intent(act, VodListActivity::class.java).putExtra(VodListActivity.EXTRA_TITLE, "Sagas").putExtra(VodListActivity.EXTRA_SAGAS, true)) })
        }
        chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
        chips.addView(act.chip(if (Prefs(act).bigPosters) "Affiches : grandes" else "Affiches : petites", false) { toggleSize() })
        chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
        chips.addView(act.chip("🎲 Surprends-moi", false) { grid.surprise()?.let { act.openItem(it) } })
        // Les fêtes en dernier : les autres boutons gardent leur place (la télécommande y revient par leur position).
        fetes.forEach { f ->
            chips.addView(View(act), LinearLayout.LayoutParams(act.dp(8), 1))
            chips.addView(act.chip("${f.icon} ${f.name}", fete == f.key) { toggleFete(f.key) })
        }
    }

    private fun toggleFete(key: String) {
        fete = if (fete == key) null else key
        genre = null
        val at = chips.indexOfChild(chips.focusedChild)
        drawChips()
        if (act.isTv() && at >= 0) chips.getChildAt(at)?.requestFocus()
        grid.reset()
    }

    /** Les fêtes du moment : les boutons apparaissent seulement quand il y en a. */
    private fun loadFetes() {
        val token = Prefs(act).vodToken ?: return
        act.lifecycleScope.launch {
            val found = try { VodApi.fetes(token, kind) } catch (e: CancellationException) { throw e } catch (e: Exception) { return@launch } // un site plus ancien : pas de boutons
            if (found.map { it.key } == fetes.map { it.key }) return@launch
            fetes = found
            val at = chips.indexOfChild(chips.focusedChild)
            if (fete != null && found.none { it.key == fete }) { fete = null; grid.reset() } // la fête est finie
            drawChips()
            if (at >= 0) chips.getChildAt(at)?.requestFocus()
        }
    }

    private fun showAll() {
        if (genre == null && !quebec && fete == null && letters.selected == null) return
        genre = null; quebec = false; fete = null
        letters.clear()
        drawChips()
        if (act.isTv()) chips.getChildAt(0)?.requestFocus()
        grid.reset()
    }

    private fun toggleQuebec() {
        quebec = !quebec
        genre = null // les catégories ne sont pas les mêmes d'une liste à l'autre
        drawChips()
        // La rangée vient d'être redessinée : à la télécommande, le curseur reste sur le bouton (4e de la rangée, après les espaces : indice 6).
        if (act.isTv()) chips.getChildAt(6)?.requestFocus()
        grid.reset()
    }

    private fun pickSort() {
        act.pickPanel("Trier par", SORTS.map { PickEntry(it.second) }, SORTS.indexOfFirst { it.first == sort }) { i -> sort = SORTS[i].first; drawChips(); grid.reset() }
    }

    private fun pickGenre() {
        val token = Prefs(act).vodToken ?: return
        if (picking?.isActive == true) return
        picking = act.lifecycleScope.launch {
            try {
                val gs = VodApi.genres(token, kind, quebec)
                val entries = listOf(PickEntry("Toutes les catégories")) + gs.map { PickEntry(it.name, it.count) }
                act.pickPanel("Catégories", entries, gs.indexOfFirst { it.name == genre } + 1) { i -> genre = if (i == 0) null else gs[i - 1].name; fete = null; drawChips(); grid.reset() }
            } catch (e: CancellationException) {
                throw e
            } catch (e: VodAuthException) {
                act.sessionLost(e)
            } catch (e: Exception) {
                Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            }
        }
    }

    override fun scrollOffset() = grid.offset()
    override fun scrollToTop() = grid.toTop()

    override fun onShow() { if (!started) { started = true; grid.reset() }; loadFetes() }
}

// ====================================================================== Recherche

/** La recherche : avant de taper, les titres les plus regardés. */
class SearchScreen(private val act: VodHomeActivity) : VodScreen {
    private var query = ""
    /** « Films » ou « Séries » seulement ; rien : les deux. */
    private var type: String? = null
    private var asked: String? = null
    private val prefs = Prefs(act)
    /** Titres trouvés par le site pour ce qui est tapé : ils servent de choix sous la barre. */
    private var titles: List<String> = emptyList()
    private var hidePanel = false
    private var panelSignature = ""
    private var saveJob: Job? = null
    private val grid = PagedGrid(act, "Aucun titre trouvé. Essaie un autre mot.", showKind = true) { page ->
        val asking = query
        VodApi.browse(Prefs(act).vodToken ?: "", mapOf("q" to asking, "sort" to "seeders", "kind" to type), page).also { r ->
            if (page == 1 && asking == query) { titles = if (asking.isEmpty()) emptyList() else r.first.map { it.title }.distinct().take(12); refreshPanel() }
        }
    }
    /** Les choix sous la barre : recherches récentes (rien de tapé) ou ce qui correspond à ce qui est tapé. */
    private val panel = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; visibility = View.GONE
        background = roundRect(Fx.alpha(Ui.SURFACE, 0.97f), act.dpf(12f), Ui.LINE, act.dp(1))
        setPadding(act.dp(6), act.dp(6), act.dp(6), act.dp(6))
    }
    private val heading = act.sectionTitle("Les plus regardés", 13f)
    private val field = EditText(act).apply {
        hint = "Films, séries, sagas…"; setHintTextColor(Ui.MUTED); setTextColor(Ui.TEXT); textSize = 16f; setSingleLine(); inputType = InputType.TYPE_CLASS_TEXT; imeOptions = EditorInfo.IME_ACTION_SEARCH
        background = null; setPadding(act.dp(8), act.dp(13), act.dp(8), act.dp(13))
    }
    private var debounce: Job? = null
    override val view: View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; background = AmbientDrawable()
        val side = act.dp(if (act.isTv()) 48 else 16)
        val idle = roundRect(Fx.alpha(Ui.SURFACE, 0.9f), act.dpf(12f), Ui.LINE, act.dp(1))
        val active = roundRect(Ui.SURFACE, act.dpf(12f), Ui.GOLD2, act.dp(2))
        val bar = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; background = idle; setPadding(act.dp(12), 0, act.dp(8), 0) }
        field.setOnFocusChangeListener { _, has -> bar.background = if (has) active else idle }
        bar.addView(act.icon(R.drawable.ic_search, 22, Ui.GOLD))
        bar.addView(field, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(side, act.dp(16), side, act.dp(10)) })
        addView(panel, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(side, 0, side, act.dp(8)) })
        // Sous les suggestions, pour que la télécommande y arrive en descendant ; au large, sur la même ligne que le titre.
        val tabs = act.kindTabs(type) { type = it; grid.reset() }
        if (act.wide()) addView(LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; clipChildren = false; setPadding(side, 0, side, 0)
            addView(heading, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            addView(tabs)
        }) else {
            addView(tabs, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = side - act.dp(4) })
            addView(heading, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = side })
        }
        addView(grid.view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
    }

    init {
        field.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, st: Int, c: Int, a: Int) {}
            override fun onTextChanged(s: CharSequence?, st: Int, b: Int, c: Int) {
                val typed = s?.toString()?.trim() ?: ""
                debounce?.cancel(); saveJob?.cancel()
                hidePanel = false
                refreshPanel()
                debounce = act.lifecycleScope.launch {
                    delay(350); search(if (typed.length >= 2) typed else "")
                    // la recherche reste affichée 3 s avec des résultats : elle compte dans les recherches récentes
                    if (typed.length >= 2) saveJob = launch { delay(3000); if (asked == typed && titles.isNotEmpty()) prefs.addSearch(typed) }
                }
            }
            override fun afterTextChanged(s: android.text.Editable?) {}
        })
        field.setOnEditorActionListener { v, _, _ ->
            (act.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(v.windowToken, 0)
            val typed = field.text.toString().trim()
            if (typed.length >= 2) { prefs.addSearch(typed); hidePanel = true; refreshPanel() }
            true
        }
    }

    private fun refreshPanel() {
        val typed = field.text.toString().trim()
        val choices = if (hidePanel) emptyList() else searchChoices(typed, prefs.searchHistory(), if (typed.length >= 2) titles else emptyList())
        if (choices.isEmpty() || !(field.hasFocus() || panel.hasFocus())) { panel.visibility = View.GONE; return }
        val signature = typed + "|" + choices.joinToString("|") { it.text }
        if (signature != panelSignature) {
            panelSignature = signature
            panel.removeAllViews()
            if (typed.isEmpty()) panel.addView(act.label("Recherches récentes", 11.5f, Ui.MUTED, Ui.bold).apply { isAllCaps = true; letterSpacing = 0.1f; setPadding(act.dp(10), act.dp(4), 0, act.dp(4)) })
            choices.forEach { panel.addView(choiceRow(it)) }
            if (typed.isEmpty()) panel.addView(LinearLayout(act).apply {
                gravity = Gravity.END; isClickable = true; isFocusable = true; tvFocus(6f, 1.02f); setPadding(act.dp(10), act.dp(8), act.dp(10), act.dp(8))
                addView(act.label("Effacer l'historique", 12f, Ui.GOLD2, Ui.bold))
                setOnClickListener { prefs.clearSearches(); panelSignature = ""; refreshPanel(); field.requestFocus() }
            })
        }
        panel.visibility = View.VISIBLE
    }

    private fun choiceRow(c: SearchChoice): View = LinearLayout(act).apply {
        orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
        setPadding(act.dp(10), act.dp(10), act.dp(6), act.dp(10))
        isClickable = true; isFocusable = true; tvFocus(6f, 1.02f)
        addView(act.icon(R.drawable.ic_search, 18, if (c.recent) Ui.MUTED else Ui.GOLD))
        addView(act.label(c.text, 14.5f, Ui.TEXT, if (c.recent) Ui.medium else Ui.bold).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(act.dp(12), 0, act.dp(8), 0) }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (c.recent) addView(act.label("✕", 14f, Ui.MUTED, Ui.bold).apply {
            setPadding(act.dp(12), act.dp(4), act.dp(12), act.dp(4)); isClickable = true; isFocusable = true; tvFocus(6f, 1.1f); contentDescription = "Retirer de l'historique"
            setOnClickListener { prefs.removeSearch(c.text); panelSignature = ""; refreshPanel() }
        })
        setOnClickListener { pick(c.text) }
    }

    /** Un choix touché : il remplit la barre, la recherche part tout de suite et il rejoint les recherches récentes. */
    private fun pick(text: String) {
        debounce?.cancel(); saveJob?.cancel()
        field.setText(text); field.setSelection(text.length)
        hidePanel = true
        prefs.addSearch(text)
        (act.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(field.windowToken, 0)
        search(text)
        refreshPanel()
        field.requestFocus()
    }

    private fun search(q: String) {
        if (q == asked) return
        asked = q; query = q
        heading.text = if (q.isEmpty()) "Les plus regardés" else "Résultats"
        grid.reset()
    }

    override fun scrollOffset() = grid.offset()
    override fun scrollToTop() = grid.toTop()

    private var focusWatch: android.view.ViewTreeObserver.OnGlobalFocusChangeListener? = null

    override fun onShow() {
        if (asked == null || grid.isEmpty) { asked = null; search(query) }
        field.requestFocus()
        panelSignature = ""
        if (focusWatch == null) {
            // le panneau suit le focus : visible tant que la barre ou un de ses choix l'a, caché dès que la télécommande passe aux affiches
            val l = android.view.ViewTreeObserver.OnGlobalFocusChangeListener { _, _ -> view.post { refreshPanel() } }
            focusWatch = l
            view.viewTreeObserver.addOnGlobalFocusChangeListener(l)
        }
        view.post { refreshPanel() }
    }
}
