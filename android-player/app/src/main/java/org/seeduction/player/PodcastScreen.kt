package org.seeduction.player

import android.graphics.Color
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
private const val QUEBEC = "qc"
private const val ALL = ""
private const val FAVORITES = "favorites"
private const val KEPT = "episodes"
private const val RESUME = "resume"
private const val DOWNLOADED = "downloaded"
private const val CHART = "chart"
private val KINDS = listOf(null to "Audio et vidéo", "audio" to "Audio", "video" to "Vidéo")

/** Une carte de la grille : un balado du répertoire (`id`) ou un résultat de la recherche mondiale (`piId`). */
private class Card(val id: String?, val piId: Int, val title: String, val line: String, val image: String?)

/**
 * L'onglet Balados : le Québec d'abord, tous les balados du répertoire, les balados et les épisodes favoris, « Reprendre » et « Téléchargés » (utilisable hors ligne) ; recherche (au répertoire, ou partout
 * dans le monde). Un appui ouvre le balado et ses épisodes, un appui long le met en favori (ou l'en retire) ; un épisode audio joue en arrière-plan, un épisode vidéo en plein écran.
 */
class PodcastScreen(private val act: VodHomeActivity) : VodScreen {
    private val tv = act.isTv()
    private val side = act.dp(if (tv) 44 else 14)
    private val widthDp = (act.screenW() / act.resources.displayMetrics.density).toInt()
    private val columns = when { tv || widthDp >= 900 -> 3; widthDp >= 600 -> 2; else -> 1 }

    private var home: PodcastHome? = null
    private var place = QUEBEC
    private var category: String? = null
    private var kind: String? = null
    private var chartCountry = "qc"
    private var chartGenre = "0"
    private var query = ""
    private var world = false

    private val cards = ArrayList<Card>()
    private val favorites = HashSet<String>()
    private val keptEpisodes = HashSet<String>()
    /** Les résultats de la recherche mondiale déjà entrés au répertoire (numéro mondial → balado). */
    private val opened = HashMap<Int, String>()
    private val resume = ArrayList<PodcastEpisode>()
    private var page = 0
    private var more = false
    private var loading = false
    private var generation = 0
    private var homeJob: Job? = null
    private var listJob: Job? = null
    private var typing: Job? = null
    private var facets: PodcastFacets? = null // les compteurs des filtres en cours

    // ---- la page d'un balado, par-dessus la liste
    private val episodes = ArrayList<PodcastEpisode>()
    private var open: PodcastPage? = null
    private var openId: String? = null
    private var openFavorite = false
    private var episodePage = 0
    private var moreEpisodes = false
    private var episodeJob: Job? = null
    private var expanded = false
    private var focusBefore: View? = null

    private val shows = Shows()
    private val resumeRows = EpisodeRows(resume, header = false)
    private val detailRows = EpisodeRows(episodes, header = true)

    private val grid: RecyclerView = PosterGrid(act, columns).apply {
        layoutManager = GridLayoutManager(act, columns)
        adapter = shows
        itemAnimator = null; clipToPadding = false
        setPadding(side - act.dp(4), act.dp(4), side - act.dp(4), act.dp(72))
        addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                if (more && !loading && (rv.layoutManager as GridLayoutManager).findLastVisibleItemPosition() > cards.size - 15) loadPage()
            }
        })
    }
    private val resumeList = RecyclerView(act).apply {
        layoutManager = LinearLayoutManager(act); adapter = resumeRows; itemAnimator = null; clipToPadding = false
        setPadding(side - act.dp(4), act.dp(4), side - act.dp(4), act.dp(72)); visibility = View.GONE
    }
    private val detailList: RecyclerView = RecyclerView(act).apply {
        layoutManager = LinearLayoutManager(act); adapter = detailRows; itemAnimator = null; clipToPadding = false
        setPadding(side - act.dp(4), 0, side - act.dp(4), act.dp(72))
        addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                if (moreEpisodes && episodeJob?.isActive != true && (rv.layoutManager as LinearLayoutManager).findLastVisibleItemPosition() > episodes.size - 10) loadEpisodes()
            }
        })
    }
    private val message = act.label("", 14f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(act.dp(24), act.dp(40), act.dp(24), 0); visibility = View.GONE }
    private val veil = FrameLayout(act)
    private val detailVeil = FrameLayout(act)
    private val detail = FrameLayout(act).apply {
        visibility = View.GONE
        addView(detailList, FrameLayout.LayoutParams(MATCH, MATCH))
        addView(detailVeil, FrameLayout.LayoutParams(MATCH, MATCH))
    }

    private val places = listOf(QUEBEC to "Québec", ALL to "Tous", FAVORITES to "★ Favoris", KEPT to "★ Épisodes", RESUME to "▶ Reprendre", DOWNLOADED to "⬇ Téléchargés")
    private val placeChips = places.map { (key, name) -> act.chip(name, key == QUEBEC) { if (place != key || world) { place = key; world = false; reload() } } }
    private val categoryChip = act.chip("Catégorie", false, withArrow = true) { pickCategory() }
    private val kindChip = act.chip("Audio et vidéo", false, withArrow = true) { pickKind() }
    private val worldChip = act.chip("Chercher partout", false) { world = !world; reload() }.apply { visibility = View.GONE }
    private val chartChip = act.chip("🏆 Palmarès", false) { if (place != CHART || world) { place = CHART; world = false; category = null; reload() } }.apply { visibility = View.GONE }
    private val countryChip = act.chip("Québec", false, withArrow = true) { pickCountry() }.apply { visibility = View.GONE }
    private val genreChip = act.chip("Tous les genres", false, withArrow = true) { pickGenre() }.apply { visibility = View.GONE }

    private val field = EditText(act).apply {
        hint = "Titre, producteur, sujet…"; setHintTextColor(Ui.MUTED); setTextColor(Ui.TEXT); textSize = 15f; setSingleLine()
        inputType = InputType.TYPE_CLASS_TEXT; imeOptions = EditorInfo.IME_ACTION_SEARCH
        background = null; setPadding(act.dp(8), act.dp(11), act.dp(8), act.dp(11))
        addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                val text = s?.toString()?.trim() ?: ""
                if (text == query) return
                typing?.cancel()
                typing = act.lifecycleScope.launch {
                    delay(if (world) 800 else 450)
                    query = text
                    if (text.length < 2) world = false
                    if (onEpisodes()) place = ALL
                    reload()
                }
            }
        })
    }

    private val total = act.label("", 11.5f, Ui.MUTED).apply { setPadding(side, act.dp(2), side, act.dp(2)); visibility = View.GONE }

    private val column = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; clipChildren = false
        val search = LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(act.dp(12), 0, act.dp(8), 0)
            background = roundRect(Fx.alpha(Ui.SURFACE, 0.9f), act.dpf(12f), Ui.LINE, act.dp(1))
            addView(act.icon(R.drawable.ic_search, 20, Ui.GOLD))
            addView(field, LinearLayout.LayoutParams(0, WRAP, 1f))
        }
        field.setOnFocusChangeListener { _, has -> search.background = roundRect(Ui.SURFACE, act.dpf(12f), if (has) Ui.GOLD2 else Ui.LINE, act.dp(if (has) 2 else 1)) }
        addView(search, LinearLayout.LayoutParams(MATCH, WRAP).apply { setMargins(side, 0, side, act.dp(6)) })
        val chips = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(side, act.dp(4), side, act.dp(4)) }
        (listOf(worldChip, chartChip, countryChip, genreChip) + placeChips + categoryChip + kindChip).forEach { chips.addView(it, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(8) }) }
        addView(HorizontalScrollView(act).apply { isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false; addView(chips) }, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(total, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(FrameLayout(act).apply {
            addView(grid, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(resumeList, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(message, FrameLayout.LayoutParams(MATCH, WRAP))
            addView(veil, FrameLayout.LayoutParams(MATCH, MATCH))
        }, LinearLayout.LayoutParams(MATCH, 0, 1f))
    }

    private val watcher: () -> Unit = { refreshRows() }
    /** Un téléchargement avance, finit ou s'efface : les boutons suivent, et la liste « Téléchargés » aussi. */
    private val downloads: () -> Unit = {
        if (openId == null && place == DOWNLOADED && !world && PodcastDownloads.shelf(act).list().map { it.episode.id } != resume.map { it.id }) reload() else refreshRows()
    }
    private val windowFocus = ViewTreeObserver.OnWindowFocusChangeListener { has -> if (has) refreshRows() } // au retour d'une vidéo

    override val view: View = FrameLayout(act).apply {
        addView(column, FrameLayout.LayoutParams(MATCH, MATCH))
        addView(detail, FrameLayout.LayoutParams(MATCH, MATCH))
        addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) { RadioService.watch(watcher); PodcastDownloads.watch(downloads); v.viewTreeObserver.addOnWindowFocusChangeListener(windowFocus) }
            override fun onViewDetachedFromWindow(v: View) { RadioService.unwatch(watcher); PodcastDownloads.unwatch(downloads); v.viewTreeObserver.removeOnWindowFocusChangeListener(windowFocus) }
        })
    }

    override fun scrollOffset() = shownList().computeVerticalScrollOffset()
    override fun scrollToTop() { shownList().smoothScrollToPosition(0) }
    private fun shownList(): RecyclerView = if (openId != null) detailList else if (resumeList.visibility == View.VISIBLE) resumeList else grid

    override fun onShow() {
        if (home == null && place != DOWNLOADED) { if (homeJob?.isActive != true) loadHome(); return }
        if (openId == null && onEpisodes()) reload() else refreshRows()
    }

    override fun onBack(): Boolean {
        if (openId == null) return false
        close()
        return true
    }

    private fun refreshRows() {
        listOf(resumeRows, detailRows).forEach { if (it.itemCount > 0) it.notifyItemRangeChanged(0, it.itemCount, "etat") }
    }

    private fun cover(box: FrameLayout, v: View?) {
        box.removeAllViews()
        if (v != null) box.addView(v, FrameLayout.LayoutParams(MATCH, MATCH))
        box.visibility = if (v == null) View.GONE else View.VISIBLE
    }

    private fun failed(box: FrameLayout, e: Exception, retry: () -> Unit) {
        if (e is VodAuthException) { act.sessionLost(e); return }
        cover(box, act.errorPanel("Les balados ne répondent pas", userMessage(e), retry))
    }

    private fun loadHome() {
        val token = Prefs(act).vodToken ?: return
        cover(veil, act.seedLoader("Chargement des balados", 112))
        homeJob = act.lifecycleScope.launch {
            try {
                val data = VodApi.podcastHome(token)
                home = data
                favorites.clear(); favorites.addAll(data.favorites)
                keptEpisodes.clear(); keptEpisodes.addAll(data.favoriteEpisodes)
                PodcastMemory.sync(act)
                if (data.quebec == 0 && place == QUEBEC) place = ALL
                reload()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Pas de réseau, mais des épisodes sur l'appareil : on les montre.
                if (e !is VodAuthException && PodcastDownloads.shelf(act).list().isNotEmpty()) {
                    place = DOWNLOADED; world = false; reload()
                    Toast.makeText(act, "Pas de connexion au site : voici tes épisodes téléchargés.", Toast.LENGTH_LONG).show()
                } else failed(veil, e) { loadHome() }
            }
        }
    }

    /** Un filtre a changé : la liste repart du début. */
    private fun reload() {
        // « Téléchargés » ne demande rien au site ; le reste attend sa réponse.
        if (home == null && place != DOWNLOADED) { if (homeJob?.isActive != true) loadHome(); return }
        facets = null
        total.visibility = View.GONE
        paintChips()
        listJob?.cancel()
        generation++
        cards.clear(); resume.clear(); page = 0; more = false; loading = false
        message.visibility = View.GONE
        shows.notifyDataSetChanged(); resumeRows.notifyDataSetChanged()
        val resuming = onEpisodes() && !world
        grid.visibility = if (resuming) View.GONE else View.VISIBLE
        resumeList.visibility = if (resuming) View.VISIBLE else View.GONE
        if (place == DOWNLOADED && !world) {
            resume.addAll(PodcastDownloads.shelf(act).list().map { it.episode })
            resumeRows.notifyDataSetChanged()
            showTotal(resume.size, "épisode sur cet appareil", "épisodes sur cet appareil")
            cover(veil, null)
            if (resume.isEmpty()) say("Aucun épisode sur cet appareil. Touche ⬇ à côté d'un épisode pour l'écouter sans connexion.")
            return
        }
        cover(veil, act.seedLoader(null, 84))
        loadPage()
    }

    private fun loadPage() {
        val token = Prefs(act).vodToken ?: return
        val asked = generation
        val next = page + 1
        loading = true
        listJob = act.lifecycleScope.launch {
            try {
                if (world) {
                    val found = VodApi.podcastFind(token, query)
                    if (asked != generation) return@launch
                    cards.addAll(found.map { Card(null, it.piId, it.title, listOfNotNull(it.author, "${it.episodeCount} épisodes").joinToString(" · "), it.image) })
                    more = false
                    shows.notifyDataSetChanged()
                    showTotal(cards.size, "balado trouvé", "balados trouvés")
                    if (cards.isEmpty()) say("Aucun balado trouvé avec ces mots.")
                } else if (place == KEPT) {
                    val found = VodApi.podcastFavoriteEpisodes(token)
                    if (asked != generation) return@launch
                    resume.addAll(found)
                    keptEpisodes.addAll(found.map { it.id })
                    more = false
                    resumeRows.notifyDataSetChanged()
                    showTotal(resume.size, "épisode favori", "épisodes favoris")
                    paintChips()
                    if (resume.isEmpty()) say("Aucun épisode favori. Touche ☆ à côté d'un épisode pour le garder.")
                } else if (place == RESUME) {
                    val found = VodApi.podcastsInProgress(token)
                    if (asked != generation) return@launch
                    resume.addAll(found.filter { !PodcastMemory.of(act, it).done })
                    more = false
                    resumeRows.notifyDataSetChanged()
                    showTotal(resume.size, "épisode à reprendre", "épisodes à reprendre")
                    if (resume.isEmpty()) say("Rien à reprendre pour l'instant.")
                } else {
                    // Une recherche porte sur tout le répertoire (ou les favoris) : « Québec » ou un palmarès ne doit pas cacher ce qu'on cherche.
                    val shown = if ((place == QUEBEC || place == CHART) && query.isNotEmpty()) ALL else place
                    val asking = if (shown == CHART) mapOf("view" to CHART, "country" to chartCountry, "genre" to chartGenre) else mapOf("view" to shown, "q" to query, "category" to category, "kind" to kind)
                    val (found, hasMore, counts) = VodApi.podcasts(token, asking, next)
                    if (asked != generation) return@launch
                    if (counts != null) { facets = counts; paintChips(); showTotal(counts.count, "balado", "balados") }
                    val from = cards.size
                    cards.addAll(found.mapIndexed { i, it -> Card(it.id, 0, (if (shown == CHART) "${from + i + 1}. " else "") + it.title, listOfNotNull(it.author, if (it.video) "vidéo" else null, dateLabel(it.lastEpisodeAt).ifEmpty { null }).joinToString(" · "), it.image) })
                    page = next; more = hasMore
                    if (from == 0) shows.notifyDataSetChanged() else shows.notifyItemRangeInserted(from, found.size)
                    if (cards.isEmpty()) say(emptyText())
                }
                cover(veil, null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (asked != generation) return@launch
                if (cards.isEmpty()) failed(veil, e) { reload() } else Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            } finally {
                if (asked == generation) loading = false
            }
        }
    }

    private fun emptyText(): String = when {
        query.length >= 2 && home?.search == true -> "Rien au répertoire. « Chercher partout » fouille les balados du monde entier."
        place == CHART -> "Rien à ce palmarès pour ce genre."
        place == FAVORITES -> "Aucun favori. Un appui long sur un balado le garde."
        home?.total == 0 -> "Le répertoire des balados n'est pas encore prêt. Reviens un peu plus tard."
        else -> "Aucun balado ne correspond. Essaie d'autres filtres."
    }

    private fun say(text: String) { message.text = text; message.visibility = View.VISIBLE }

    private fun showTotal(n: Int, one: String, many: String) { total.text = countLine(n, one, many); total.visibility = View.VISIBLE }

    // ------------------------------------------------------------------ filtres

    private fun paint(chip: View, selected: Boolean, text: String? = null) {
        val box = chip as LinearLayout
        box.background = act.sharpGlass(if (selected) Ui.GOLD else Color.parseColor("#8A97B8"), 3f, if (selected) 0.30f else 0.10f)
        val label = box.getChildAt(0) as TextView
        label.setTextColor(if (selected) Ui.GOLD2 else Ui.TEXT)
        if (text != null) label.text = text
        box.isSelected = selected
    }

    private fun paintChips() {
        places.forEachIndexed { i, (key, name) -> paint(placeChips[i], !world && place == key, withCount(name, placeCount(key))) }
        val counts = facets
        paint(categoryChip, category != null, category?.let { withCount(it, counts?.let { c -> c.categories[category] ?: 0 }) } ?: "Catégorie")
        paint(kindChip, kind != null, withCount(KINDS.first { it.first == kind }.second, counts?.let { c -> kindCount(c, kind) }))
        worldChip.visibility = if (query.length >= 2 && home?.search == true) View.VISIBLE else View.GONE
        paint(worldChip, world)
        val data = home
        val ranking = place == CHART && !world && query.isEmpty()
        chartChip.visibility = if (data?.chartCountries.isNullOrEmpty()) View.GONE else View.VISIBLE
        paint(chartChip, place == CHART && !world)
        countryChip.visibility = if (ranking) View.VISIBLE else View.GONE
        genreChip.visibility = countryChip.visibility
        // Un palmarès a ses propres choix : la catégorie et « audio ou vidéo » ne s'y appliquent pas.
        categoryChip.visibility = if (ranking) View.GONE else View.VISIBLE
        kindChip.visibility = categoryChip.visibility
        if (data != null && ranking) {
            paint(countryChip, true, data.chartCountries.firstOrNull { it.id == chartCountry }?.name ?: "Québec")
            paint(genreChip, chartGenre != "0", data.chartGenres.firstOrNull { it.id == chartGenre }?.name ?: "Tous les genres")
        }
    }

    private fun placeCount(key: String): Int? = when (key) {
        QUEBEC -> home?.quebec
        ALL -> home?.total
        FAVORITES -> home?.let { favorites.size }
        KEPT -> home?.let { keptEpisodes.size }
        RESUME -> home?.resume
        DOWNLOADED -> PodcastDownloads.shelf(act).list().size
        else -> null
    }

    private fun kindCount(c: PodcastFacets, kind: String?): Int = when (kind) { "audio" -> c.audio; "video" -> c.video; else -> c.audio + c.video }

    private fun pickCountry() {
        val all = home?.chartCountries ?: return
        act.pickPanel("Palmarès de", all.map { PickEntry(it.name) }, all.indexOfFirst { it.id == chartCountry }) { i -> chartCountry = all[i].id; reload() }
    }

    private fun pickGenre() {
        val all = home?.chartGenres ?: return
        act.pickPanel("Genre", all.map { PickEntry(it.name) }, all.indexOfFirst { it.id == chartGenre }) { i -> chartGenre = all[i].id; reload() }
    }

    private fun pickCategory() {
        val all = home?.categories ?: return
        val counts = facets
        val entries = listOf(PickEntry("Toutes les catégories", counts?.allCategories)) + all.map { PickEntry(it, counts?.let { c -> c.categories[it] ?: 0 }) }
        act.pickPanel("Catégorie", entries, category?.let { all.indexOf(it) + 1 } ?: 0) { i ->
            category = if (i == 0) null else all[i - 1]
            leaveResume(); reload()
        }
    }

    private fun pickKind() {
        val counts = facets
        act.pickPanel("Audio ou vidéo", KINDS.map { PickEntry(it.second, counts?.let { c -> kindCount(c, it.first) }) }, KINDS.indexOfFirst { it.first == kind }) { i ->
            kind = KINDS[i].first
            leaveResume(); reload()
        }
    }

    /** Un filtre de balados n'a pas de sens sur les épisodes à reprendre : on revient à la grille. */
    private fun leaveResume() { if (onEpisodes()) place = ALL; world = false }

    /** Les listes faites d'épisodes, pas de balados. */
    private fun onEpisodes() = place == KEPT || place == RESUME || place == DOWNLOADED

    // ------------------------------------------------------------------ la page d'un balado

    private fun pick(card: Card) {
        val id = card.id
        if (id != null) { show(id); return }
        val token = Prefs(act).vodToken ?: return
        Toast.makeText(act, "Ouverture…", Toast.LENGTH_SHORT).show()
        act.lifecycleScope.launch {
            try {
                show(VodApi.podcastOpen(token, card.piId))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Toast.makeText(act, userMessage(e), Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun show(id: String) {
        focusBefore = act.currentFocus
        openId = id; open = null; expanded = false
        episodes.clear(); episodePage = 0; moreEpisodes = false
        detailRows.notifyDataSetChanged()
        detail.background = AmbientDrawable()
        detail.visibility = View.VISIBLE
        column.visibility = View.INVISIBLE // la télécommande reste dans la page
        cover(detailVeil, act.seedLoader("Recherche des épisodes", 96))
        loadEpisodes()
    }

    private fun close() {
        episodeJob?.cancel()
        openId = null; open = null
        detail.visibility = View.GONE
        column.visibility = View.VISIBLE
        if (shows.itemCount > 0) shows.notifyItemRangeChanged(0, shows.itemCount, "etat")
        if (place == FAVORITES || onEpisodes()) reload() else refreshRows()
        focusBefore?.requestFocus()
    }

    private fun loadEpisodes() {
        val token = Prefs(act).vodToken ?: return
        val id = openId ?: return
        val next = episodePage + 1
        episodeJob = act.lifecycleScope.launch {
            try {
                val data = VodApi.podcastShow(token, id, next)
                if (openId != id) return@launch
                val from = episodes.size
                episodes.addAll(data.episodes); episodePage = next; moreEpisodes = data.hasMore
                if (next == 1) {
                    open = data; openFavorite = data.favorite
                    mark(id, data.favorite)
                    detailRows.notifyDataSetChanged()
                    cover(detailVeil, null)
                    if (tv) detailList.post { detailList.findViewHolderForAdapterPosition(if (episodes.isEmpty()) 0 else 1)?.itemView?.requestFocus() }
                } else detailRows.notifyItemRangeInserted(from + 1, data.episodes.size)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (openId != id) return@launch
                if (next == 1) failed(detailVeil, e) { cover(detailVeil, act.seedLoader(null, 84)); loadEpisodes() }
                else { moreEpisodes = false; Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show() }
            }
        }
    }

    private fun toggleFavorite() {
        val token = Prefs(act).vodToken ?: return
        val id = openId ?: return
        val on = !openFavorite
        openFavorite = on
        mark(id, on)
        detailRows.notifyItemChanged(0, "etat")
        act.lifecycleScope.launch {
            try {
                VodApi.podcastFavorite(token, id, on)
                Toast.makeText(act, if (on) "Ajouté aux favoris" else "Retiré des favoris", Toast.LENGTH_SHORT).show()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                mark(id, !on)
                if (openId == id) { openFavorite = !on; detailRows.notifyItemChanged(0, "etat") }
                Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun mark(id: String, on: Boolean) { if (on) favorites.add(id) else favorites.remove(id) }

    private fun idOf(card: Card): String? = card.id ?: opened[card.piId]

    /** Appui long sur un balado, comme sur une station : le garder dans les favoris, ou l'en retirer, sans ouvrir sa page. */
    private fun toggleCardFavorite(card: Card) {
        val token = Prefs(act).vodToken ?: return
        act.lifecycleScope.launch {
            try {
                // Un résultat de la recherche mondiale entre d'abord au répertoire.
                val id = idOf(card) ?: VodApi.podcastOpen(token, card.piId).also { opened[card.piId] = it }
                val on = id !in favorites
                VodApi.podcastFavorite(token, id, on)
                mark(id, on)
                val i = cards.indexOf(card)
                if (i >= 0 && place == FAVORITES && !world && !on) {
                    cards.removeAt(i); shows.notifyItemRemoved(i)
                    if (cards.isEmpty()) say(emptyText())
                } else if (i >= 0) shows.notifyItemChanged(i, "etat")
                Toast.makeText(act, if (on) "Ajouté aux favoris" else "Retiré des favoris", Toast.LENGTH_SHORT).show()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            }
        }
    }

    /** Garder un épisode, ou le retirer de « ★ Épisodes ». */
    private fun toggleEpisodeFavorite(e: PodcastEpisode) {
        val token = Prefs(act).vodToken ?: return
        val on = e.id !in keptEpisodes
        act.lifecycleScope.launch {
            try {
                VodApi.podcastEpisodeFavorite(token, e.id, on)
                if (on) keptEpisodes.add(e.id) else keptEpisodes.remove(e.id)
                val i = resume.indexOfFirst { it.id == e.id }
                if (!on && openId == null && place == KEPT && i >= 0) {
                    resume.removeAt(i); resumeRows.notifyItemRemoved(i)
                    if (resume.isEmpty()) say("Aucun épisode favori.")
                } else refreshRows()
                Toast.makeText(act, if (on) "Épisode ajouté aux favoris" else "Épisode retiré des favoris", Toast.LENGTH_SHORT).show()
            } catch (ex: CancellationException) {
                throw ex
            } catch (ex: Exception) {
                Toast.makeText(act, userMessage(ex), Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun paintOrder(chip: View) {
        val older = openId in Prefs(act).olderShows
        chip.visibility = if (Prefs(act).autoNext) View.VISIBLE else View.GONE
        paint(chip, older, if (older) "Ensuite : plus ancien" else "Ensuite : plus récent")
    }

    /** Dans quel sens ce balado s'enchaîne (retenu sur l'appareil). */
    private fun toggleOrder() {
        val id = openId ?: return
        val prefs = Prefs(act)
        prefs.olderShows = if (id in prefs.olderShows) prefs.olderShows - id else prefs.olderShows + id
        detailRows.notifyItemChanged(0, "etat")
    }

    /** Ouvrir un balado depuis l'accueil. */
    fun openShow(id: String) {
        if (openId != null) close()
        show(id)
    }

    private fun play(e: PodcastEpisode) {
        when {
            e.video -> act.startActivity(PodcastVideoActivity.intent(act, e))
            RadioService.episode?.id == e.id -> RadioService.toggle(act)
            else -> RadioService.playEpisode(act, e)
        }
    }

    // ------------------------------------------------------------------ les balados

    private inner class ShowRow(val box: LinearLayout, val art: FrameLayout, val name: TextView, val line: TextView, val star: TextView) : RecyclerView.ViewHolder(box)

    private inner class Shows : RecyclerView.Adapter<ShowRow>() {
        override fun getItemCount() = cards.size

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ShowRow {
            val art = FrameLayout(act)
            val name = act.label("", 13.5f, Ui.TEXT, Ui.bold).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END }
            val line = act.label("", 11f, Ui.MUTED).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END; setPadding(0, act.dp(2), 0, 0) }
            val box = LinearLayout(act).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(act.dp(8), act.dp(8), act.dp(8), act.dp(8))
                background = roundRect(Fx.alpha(Ui.SURFACE, 0.72f), act.dpf(10f), Ui.LINE, act.dp(1))
                isClickable = true; isFocusable = true; isLongClickable = true
                tvFocus(10f)
            }
            box.addView(art, LinearLayout.LayoutParams(act.dp(66), act.dp(66)))
            box.addView(LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(act.dp(10), 0, 0, 0); addView(name); addView(line) }, LinearLayout.LayoutParams(0, WRAP, 1f))
            val star = act.label("★", 16f, Ui.GOLD2).apply { setPadding(act.dp(6), 0, act.dp(2), 0) }
            box.addView(star)
            box.layoutParams = RecyclerView.LayoutParams(MATCH, WRAP).apply { setMargins(act.dp(4), act.dp(4), act.dp(4), act.dp(4)) }
            return ShowRow(box, art, name, line, star)
        }

        override fun onBindViewHolder(holder: ShowRow, position: Int) {
            val c = cards[position]
            artwork(act, holder.art, c.image, c.title, 66)
            holder.name.text = c.title
            holder.line.text = c.line
            holder.box.setOnClickListener { pick(c) }
            holder.box.setOnLongClickListener { toggleCardFavorite(c); true }
            star(holder, c)
        }

        /** Un changement de favori ne redessine pas la carte : la sélection de la télécommande reste où elle est. */
        override fun onBindViewHolder(holder: ShowRow, position: Int, payloads: MutableList<Any>) {
            if (payloads.isEmpty()) onBindViewHolder(holder, position) else cards.getOrNull(position)?.let { star(holder, it) }
        }

        private fun star(holder: ShowRow, c: Card) {
            holder.star.visibility = if (idOf(c)?.let { it in favorites } == true) View.VISIBLE else View.GONE
        }
    }

    // ------------------------------------------------------------------ les épisodes (page d'un balado, et « Reprendre »)

    private inner class Header(
        val box: LinearLayout, val art: FrameLayout, val name: TextView, val line: TextView, val about: TextView, val star: View, val order: View,
    ) : RecyclerView.ViewHolder(box)

    private inner class EpisodeRow(val box: LinearLayout, val main: View, val art: FrameLayout, val name: TextView, val line: TextView, val about: TextView, val keep: TextView, val star: TextView) : RecyclerView.ViewHolder(box)

    private inner class EpisodeRows(private val list: List<PodcastEpisode>, private val header: Boolean) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        private val offset = if (header) 1 else 0
        override fun getItemCount() = if (header && open == null) 0 else list.size + offset
        override fun getItemViewType(position: Int) = if (header && position == 0) 0 else 1

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder = if (viewType == 0) header() else row()

        private fun header(): Header {
            val art = FrameLayout(act)
            val name = act.label("", 17f, Ui.TEXT, Ui.black).apply { maxLines = 3; ellipsize = TextUtils.TruncateAt.END }
            val line = act.label("", 11.5f, Ui.MUTED).apply { setPadding(0, act.dp(3), 0, 0) }
            val about = act.label("", 12.5f, Ui.MUTED).apply {
                ellipsize = TextUtils.TruncateAt.END; setPadding(act.dp(4), act.dp(6), act.dp(4), act.dp(6)); isFocusable = true; isClickable = true
                tvFocus(8f, 1.01f)
            }
            val star = act.chip("☆ Favori", false) { toggleFavorite() }
            val order = act.chip("Ensuite : plus récent", false) { toggleOrder() }
            val box = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(act.dp(4), act.dp(4), act.dp(4), act.dp(6)); clipChildren = false; clipToPadding = false }
            box.addView(LinearLayout(act).apply {
                orientation = LinearLayout.HORIZONTAL; clipChildren = false
                addView(act.chip("← Retour", false) { close() }, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(8) })
                addView(star, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(8) })
                addView(order, LinearLayout.LayoutParams(WRAP, WRAP))
            }, LinearLayout.LayoutParams(MATCH, WRAP).apply { bottomMargin = act.dp(10) })
            box.addView(LinearLayout(act).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                addView(art, LinearLayout.LayoutParams(act.dp(96), act.dp(96)))
                addView(LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(act.dp(12), 0, 0, 0); addView(name); addView(line) }, LinearLayout.LayoutParams(0, WRAP, 1f))
            })
            box.addView(about, LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = act.dp(6) })
            box.layoutParams = RecyclerView.LayoutParams(MATCH, WRAP)
            return Header(box, art, name, line, about, star, order)
        }

        private fun row(): EpisodeRow {
            val art = FrameLayout(act)
            val name = act.label("", 13.5f, Ui.TEXT, Ui.bold).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END }
            val line = act.label("", 11f, Ui.MUTED).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END; setPadding(0, act.dp(2), 0, 0) }
            val about = act.label("", 11.5f, Ui.MUTED).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END; setPadding(0, act.dp(3), 0, 0) }
            // Des cibles côte à côte (écouter, favori, télécharger) : à la télécommande, la flèche droite va aux boutons.
            val main = LinearLayout(act).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(act.dp(10), act.dp(9), act.dp(6), act.dp(9))
                isClickable = true; isFocusable = true
                tvFocus(10f, 1.02f)
            }
            main.addView(art, LinearLayout.LayoutParams(act.dp(56), act.dp(56)).apply { rightMargin = act.dp(10) })
            main.addView(LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; addView(name); addView(line); addView(about) }, LinearLayout.LayoutParams(0, WRAP, 1f))
            val keep = act.label("", 12f, Ui.TEXT, Ui.bold).apply {
                gravity = Gravity.CENTER; isClickable = true; isFocusable = true
                background = roundRect(Fx.alpha(Color.WHITE, 0.07f), act.dpf(22f), Fx.alpha(Color.WHITE, 0.12f), act.dp(1))
                tvFocus(22f)
            }
            val star = act.label("", 17f, Ui.TEXT, Ui.bold).apply {
                gravity = Gravity.CENTER; isClickable = true; isFocusable = true
                background = roundRect(Fx.alpha(Color.WHITE, 0.07f), act.dpf(22f), Fx.alpha(Color.WHITE, 0.12f), act.dp(1))
                tvFocus(22f)
            }
            val box = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; clipChildren = false; clipToPadding = false }
            box.addView(main, LinearLayout.LayoutParams(0, WRAP, 1f))
            box.addView(star, LinearLayout.LayoutParams(act.dp(44), act.dp(44)).apply { marginEnd = act.dp(8) })
            box.addView(keep, LinearLayout.LayoutParams(act.dp(44), act.dp(44)).apply { marginEnd = act.dp(8) })
            box.layoutParams = RecyclerView.LayoutParams(MATCH, WRAP).apply { setMargins(act.dp(4), act.dp(3), act.dp(4), act.dp(3)) }
            return EpisodeRow(box, main, art, name, line, about, keep, star)
        }

        override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
            if (holder is Header) { bind(holder); return }
            val row = holder as EpisodeRow
            val e = list[position - offset]
            // Dans la page d'un balado, la pochette est déjà en haut : on ne la répète pas à chaque épisode.
            row.art.visibility = if (header) View.GONE else View.VISIBLE
            if (!header) artwork(act, row.art, e.image, e.showTitle, 56)
            row.name.text = e.title
            row.about.text = if (header) e.description?.replace('\n', ' ') ?: "" else e.showTitle
            row.about.visibility = if (row.about.text.isEmpty()) View.GONE else View.VISIBLE
            row.main.setOnClickListener { play(e) }
            // L'appui long garde son sens dans « Reprendre » (retirer) et « Téléchargés » (effacer) ; ailleurs, il met en favori.
            row.main.setOnLongClickListener {
                when {
                    header || place == KEPT -> toggleEpisodeFavorite(e)
                    place == DOWNLOADED -> askDelete(e)
                    else -> forget(e)
                }
                true
            }
            row.star.setOnClickListener { toggleEpisodeFavorite(e) }
            row.keep.setOnClickListener { keep(e) }
            state(row, e)
        }

        /** Un changement d'état ne redessine pas la ligne : la sélection de la télécommande reste où elle est. */
        override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int, payloads: MutableList<Any>) {
            if (payloads.isEmpty()) { onBindViewHolder(holder, position); return }
            if (holder is Header) { paint(holder.star, openFavorite, if (openFavorite) "★ Favori" else "☆ Favori"); paintOrder(holder.order) }
            else if (holder is EpisodeRow) list.getOrNull(position - offset)?.let { state(holder, it) }
        }

        private fun bind(holder: Header) {
            val data = open ?: return
            val show = data.show
            artwork(act, holder.art, show.image, show.title, 96)
            holder.name.text = show.title
            holder.line.text = listOfNotNull(show.author, "${show.episodeCount} épisodes", show.categories.joinToString(", ").ifEmpty { null }).joinToString(" · ")
            holder.about.text = data.description ?: ""
            holder.about.maxLines = if (expanded) 40 else 3
            holder.about.visibility = if (data.description.isNullOrEmpty()) View.GONE else View.VISIBLE
            holder.about.setOnClickListener { expanded = !expanded; holder.about.maxLines = if (expanded) 40 else 3 }
            paint(holder.star, openFavorite, if (openFavorite) "★ Favori" else "☆ Favori")
            paintOrder(holder.order)
        }

        private fun state(holder: EpisodeRow, e: PodcastEpisode) {
            val playing = RadioService.episode?.id == e.id
            val heard = PodcastMemory.of(act, e)
            val at = if (playing) (RadioService.position / 1000).toInt() else heard.position
            holder.name.setTextColor(if (playing) Ui.GOLD2 else if (heard.done) Ui.MUTED else Ui.TEXT)
            holder.box.background = roundRect(Fx.alpha(Ui.SURFACE, if (playing) 1f else 0.72f), act.dpf(10f), if (playing) Ui.GOLD2 else Ui.LINE, act.dp(1))
            val kept = PodcastDownloads.shelf(act).get(e.id)
            val progress = PodcastDownloads.progressOf(e.id)
            holder.line.text = episodeLine(dateLabel(e.date), e.duration, at, heard.done && !playing, e.video) + (kept?.let { " · " + sizeText(it.bytes) } ?: "")
            val favorite = e.id in keptEpisodes
            holder.star.text = if (favorite) "★" else "☆"
            holder.star.setTextColor(if (favorite) Ui.GOLD2 else Ui.TEXT)
            holder.star.contentDescription = if (favorite) "Retirer des favoris" else "Mettre en favori"
            holder.keep.text = when {
                progress == -1 -> "…"
                progress != null -> "$progress %"
                kept != null -> "✓"
                else -> "⬇"
            }
            holder.keep.textSize = if (progress != null && progress >= 0) 10.5f else 17f
            holder.keep.setTextColor(if (kept != null) Ui.GOLD2 else Ui.TEXT)
            holder.keep.contentDescription = when {
                progress != null -> "Annuler le téléchargement"
                kept != null -> "Sur l'appareil : effacer"
                else -> "Télécharger l'épisode"
            }
        }
    }

    /** Le bouton d'un épisode : télécharger, annuler, ou effacer ce qui est sur l'appareil. */
    private fun keep(e: PodcastEpisode) {
        when {
            PodcastDownloads.progressOf(e.id) != null -> PodcastDownloads.cancel(act, e.id)
            PodcastDownloads.fileOf(act, e.id) != null -> askDelete(e)
            else -> PodcastDownloads.request(act, e)
        }
    }

    private fun askDelete(e: PodcastEpisode) {
        AlertDialog.Builder(act).setTitle("Effacer le téléchargement ?").setMessage(e.title)
            .setPositiveButton("Effacer") { _, _ ->
                if (RadioService.episode?.id == e.id) RadioService.stop(act)
                PodcastDownloads.delete(act, e.id)
            }
            .setNegativeButton("Garder", null).show()
    }

    /** Appui long dans « Reprendre » : l'épisode n'y revient plus. */
    private fun forget(e: PodcastEpisode) {
        PodcastMemory.save(act, e, 0, (e.duration ?: 0) * 1000L, true)
        val i = resume.indexOfFirst { it.id == e.id }
        if (i >= 0) { resume.removeAt(i); resumeRows.notifyItemRemoved(i) }
        if (resume.isEmpty()) say("Rien à reprendre pour l'instant.")
        Toast.makeText(act, "Retiré de « Reprendre »", Toast.LENGTH_SHORT).show()
    }
}
