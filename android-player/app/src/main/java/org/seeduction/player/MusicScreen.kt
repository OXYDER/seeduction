package org.seeduction.player

import android.graphics.Color
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** Une pochette carrée : aussi haute que large. */
private class Square(context: android.content.Context) : FrameLayout(context) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) = super.onMeasure(widthMeasureSpec, widthMeasureSpec)
}

/**
 * L'onglet Musique : les albums des torrents de musique du site, par catégorie, genre et tri, avec la recherche (artiste, album ou titre
 * d'une chanson). Un appui ouvre l'album et ses pistes ; la lecture continue en arrière-plan, comme la radio.
 */
class MusicScreen(private val act: VodHomeActivity) : VodScreen {
    private val tv = act.isTv()
    private val side = act.dp(if (tv) 44 else 14)
    private val widthDp = (act.screenW() / act.resources.displayMetrics.density).toInt()
    private val columns = if (tv) 6 else (widthDp / 165).coerceIn(2, 6)

    private val albums = ArrayList<MusicAlbum>()
    private var facets: MusicFacets? = null
    private var category: String? = null
    private var genre: String? = null
    private var sort = MUSIC_SORTS[0].first
    private var query = ""
    private var page = 0
    private var more = false
    private var loading = false
    private var generation = 0
    private var listJob: Job? = null
    private var typing: Job? = null

    // ---- la page d'un album, par-dessus la grille
    private var openId: String? = null
    private var open: MusicAlbumPage? = null
    private var albumJob: Job? = null
    private var focusBefore: View? = null
    private val rows = ArrayList<TextView>()

    private val grid: RecyclerView = PosterGrid(act, columns).apply {
        layoutManager = GridLayoutManager(act, columns)
        adapter = Albums()
        itemAnimator = null; clipToPadding = false
        setPadding(side - act.dp(4), act.dp(4), side - act.dp(4), act.dp(72))
        addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                if (more && !loading && (rv.layoutManager as GridLayoutManager).findLastVisibleItemPosition() > albums.size - columns * 4) loadPage()
            }
        })
    }
    private val message = act.label("", 14f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(act.dp(24), act.dp(40), act.dp(24), 0); visibility = View.GONE }
    private val veil = FrameLayout(act)
    private val detail = FrameLayout(act).apply { visibility = View.GONE }
    private var detailScroll: ScrollView? = null

    private val categoryChips = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false }
    private val genreChip = act.chip("Genre", false, withArrow = true) { pickGenre() }
    private val sortChip = act.chip(MUSIC_SORTS[0].second, false, withArrow = true) { pickSort() }
    private var shownCategories: List<String> = emptyList()

    private val field = EditText(act).apply {
        hint = "Artiste, album, chanson…"; setHintTextColor(Ui.MUTED); setTextColor(Ui.TEXT); textSize = 15f; setSingleLine()
        inputType = InputType.TYPE_CLASS_TEXT; imeOptions = EditorInfo.IME_ACTION_SEARCH
        background = null; setPadding(act.dp(8), act.dp(11), act.dp(8), act.dp(11))
        addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                val text = s?.toString()?.trim() ?: ""
                if (text == query) return
                typing?.cancel()
                typing = act.lifecycleScope.launch { delay(450); query = text; reload() }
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
        val chips = LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(side, act.dp(4), side, act.dp(4))
            addView(categoryChips)
            addView(genreChip, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(8) })
            addView(sortChip)
        }
        addView(HorizontalScrollView(act).apply { isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false; addView(chips) }, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(total, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(FrameLayout(act).apply {
            addView(grid, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(message, FrameLayout.LayoutParams(MATCH, WRAP))
            addView(veil, FrameLayout.LayoutParams(MATCH, MATCH))
        }, LinearLayout.LayoutParams(MATCH, 0, 1f))
    }

    private val watcher: () -> Unit = { paintPlaying() }

    override val view: View = FrameLayout(act).apply {
        addView(column, FrameLayout.LayoutParams(MATCH, MATCH))
        addView(detail, FrameLayout.LayoutParams(MATCH, MATCH))
        addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) { RadioService.watch(watcher); paintPlaying() }
            override fun onViewDetachedFromWindow(v: View) { RadioService.unwatch(watcher) }
        })
    }

    override fun scrollOffset() = if (openId != null) detailScroll?.scrollY ?: 0 else grid.computeVerticalScrollOffset()
    override fun scrollToTop() { if (openId != null) detailScroll?.smoothScrollTo(0, 0) else grid.smoothScrollToPosition(0) }

    override fun onShow() {
        if (page == 0 && listJob?.isActive != true) reload() else paintPlaying()
    }

    override fun onBack(): Boolean {
        if (openId == null) return false
        close()
        return true
    }

    private fun cover(box: FrameLayout, v: View?) {
        box.removeAllViews()
        if (v != null) box.addView(v, FrameLayout.LayoutParams(MATCH, MATCH))
        box.visibility = if (v == null) View.GONE else View.VISIBLE
    }

    private fun failed(box: FrameLayout, e: Exception, retry: () -> Unit) {
        if (e is VodAuthException) { act.sessionLost(e); return }
        cover(box, act.errorPanel("La musique ne répond pas", userMessage(e), retry))
    }

    // ------------------------------------------------------------------ la grille

    /** Un filtre a changé : la liste repart du début. */
    private fun reload() {
        listJob?.cancel()
        generation++
        albums.clear(); page = 0; more = false; loading = false
        message.visibility = View.GONE; total.visibility = View.GONE
        grid.adapter?.notifyDataSetChanged()
        paintChips()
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
                val found = VodApi.music(token, mapOf("q" to query, "category" to category, "genre" to genre, "sort" to sort), next)
                if (asked != generation) return@launch
                found.facets?.let { facets = it; total.text = countLine(it.count, "album", "albums"); total.visibility = View.VISIBLE; paintChips() }
                val from = albums.size
                albums.addAll(found.items); page = next; more = found.hasMore
                if (from == 0) grid.adapter?.notifyDataSetChanged() else grid.adapter?.notifyItemRangeInserted(from, found.items.size)
                if (albums.isEmpty()) {
                    message.text = if (query.isNotEmpty() || category != null || genre != null) "Aucun album ne correspond. Essaie d'autres filtres." else "Aucun album disponible pour le moment."
                    message.visibility = View.VISIBLE
                }
                cover(veil, null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (asked != generation) return@launch
                if (albums.isEmpty()) failed(veil, e) { reload() } else Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            } finally {
                if (asked == generation) loading = false
            }
        }
    }

    private inner class Albums : RecyclerView.Adapter<Holder>() {
        override fun getItemCount() = albums.size

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
            val art = Square(act)
            val title = act.label("", if (tv) 12.5f else 13f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END; setPadding(0, act.dp(6), 0, 0) }
            val line = act.label("", 11f, Ui.MUTED).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
            val box = LinearLayout(act).apply {
                orientation = LinearLayout.VERTICAL; isClickable = true; isFocusable = true
                setPadding(act.dp(4), act.dp(4), act.dp(4), act.dp(10))
                layoutParams = RecyclerView.LayoutParams(MATCH, WRAP)
                addView(art, LinearLayout.LayoutParams(MATCH, WRAP)); addView(title); addView(line)
                tvFocus(10f, 1.06f)
            }
            return Holder(box, art, title, line)
        }

        override fun onBindViewHolder(holder: Holder, position: Int) {
            val album = albums[position]
            if (holder.art.tag != album.id) { holder.art.tag = album.id; holder.art.removeAllViews(); artwork(act, holder.art, album.cover, album.title, 110) }
            holder.title.text = album.title
            holder.line.text = album.artist ?: albumLine(album)
            holder.itemView.contentDescription = listOfNotNull(album.title, album.artist).joinToString(", ")
            holder.itemView.setOnClickListener { show(album.id) }
        }
    }

    private class Holder(box: View, val art: FrameLayout, val title: TextView, val line: TextView) : RecyclerView.ViewHolder(box)

    // ------------------------------------------------------------------ filtres

    private fun paint(chip: View, selected: Boolean, text: String? = null) {
        val box = chip as LinearLayout
        box.background = act.sharpGlass(if (selected) Ui.GOLD else Color.parseColor("#8A97B8"), 3f, if (selected) 0.30f else 0.10f)
        val label = box.getChildAt(0) as TextView
        label.setTextColor(if (selected) Ui.GOLD2 else Ui.TEXT)
        if (text != null) label.text = text
        box.isSelected = selected
    }

    /** Les pastilles des catégories viennent du site (« Tous », puis une par catégorie) ; elles sont repeintes sur place. */
    private fun paintChips() {
        val counts = facets
        val categories = counts?.categories ?: emptyList()
        if (categories.map { it.id } != shownCategories) {
            shownCategories = categories.map { it.id }
            categoryChips.removeAllViews()
            if (categories.size > 1) (listOf<String?>(null) + shownCategories).forEach { id ->
                categoryChips.addView(act.chip("Tous", false) { if (category != id) { category = id; reload() } }, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(8) })
            }
        }
        for (i in 0 until categoryChips.childCount) {
            val item = categories.getOrNull(i - 1)
            val name = if (i == 0) withCount("Tous", counts?.allCategories) else withCount(item?.name ?: "", item?.count)
            paint(categoryChips.getChildAt(i), category == item?.id, name)
        }
        paint(genreChip, genre != null, genre?.let { withCount(it, counts?.genres?.get(it) ?: 0) } ?: "Genre")
        paint(sortChip, sort != MUSIC_SORTS[0].first, MUSIC_SORTS.first { it.first == sort }.second)
    }

    private fun pickGenre() {
        val counts = facets ?: return
        val names = (counts.genres.entries.sortedByDescending { it.value }.map { it.key } + listOfNotNull(genre)).distinct()
        val entries = listOf(PickEntry("Tous les genres", counts.allGenres)) + names.map { PickEntry(it, counts.genres[it] ?: 0) }
        act.pickPanel("Genre", entries, genre?.let { names.indexOf(it) + 1 } ?: 0) { i -> genre = if (i == 0) null else names[i - 1]; reload() }
    }

    private fun pickSort() {
        act.pickPanel("Trier", MUSIC_SORTS.map { PickEntry(it.second) }, MUSIC_SORTS.indexOfFirst { it.first == sort }) { i -> sort = MUSIC_SORTS[i].first; reload() }
    }

    // ------------------------------------------------------------------ la page d'un album

    fun show(id: String) {
        if (openId == null) focusBefore = act.currentFocus
        openId = id; open = null; rows.clear()
        detail.background = AmbientDrawable()
        detail.visibility = View.VISIBLE
        column.visibility = View.INVISIBLE // la télécommande reste dans la page
        cover(detail, act.seedLoader("Ouverture de l'album", 96))
        val token = Prefs(act).vodToken ?: return
        albumJob?.cancel()
        albumJob = act.lifecycleScope.launch {
            try {
                val data = VodApi.musicAlbum(token, id)
                if (openId != id) return@launch
                open = data
                build(data)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (openId == id) failed(detail, e) { show(id) }
            }
        }
    }

    private fun close() {
        albumJob?.cancel()
        openId = null; open = null; rows.clear(); detailScroll = null
        cover(detail, null)
        column.visibility = View.VISIBLE
        if (page == 0) reload()
        focusBefore?.requestFocus()
    }

    private fun build(data: MusicAlbumPage) {
        val album = data.album
        val body = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(side, act.dp(if (tv) 8 else 4), side, act.dp(80)); clipChildren = false; clipToPadding = false }
        val art = FrameLayout(act)
        artwork(act, art, album.cover, album.title, 130)
        body.addView(LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            val size = act.dp(if (tv) 150 else 112)
            addView(art, LinearLayout.LayoutParams(size, size))
            addView(LinearLayout(act).apply {
                orientation = LinearLayout.VERTICAL; setPadding(act.dp(14), 0, 0, 0)
                addView(act.label(album.title, if (tv) 22f else 18f, Ui.TEXT, Ui.black).apply { maxLines = 3 })
                album.artist?.let { addView(act.label(it, 14f, Ui.GOLD2, Ui.bold).apply { setPadding(0, act.dp(3), 0, 0) }) }
                addView(act.label(albumLine(album), 12f, Ui.MUTED).apply { setPadding(0, act.dp(3), 0, 0) })
                addView(act.label(formatSize(album.size) + " · " + countLine(album.seeders, "seeder", "seeders"), 11.5f, Ui.MUTED))
            }, LinearLayout.LayoutParams(0, WRAP, 1f))
        })
        val play = act.pillButton("Écouter", R.drawable.ic_play, true) { RadioService.playAlbum(act, data, 0) }
        body.addView(LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(0, act.dp(12), 0, act.dp(12))
            addView(play)
            addView(act.pillButton("Au hasard", null, false) { RadioService.playAlbum(act, data, 0, shuffle = true) }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = act.dp(10) })
            addView(act.pillButton("Retour", null, false) { close() }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = act.dp(10) })
        })

        rows.clear()
        var disc: Int? = null
        data.tracks.forEachIndexed { i, t ->
            if (t.disc != null && t.disc != disc) { disc = t.disc; body.addView(act.sectionTitle("Disque " + t.disc, 12f).apply { }, LinearLayout.LayoutParams(WRAP, WRAP).apply { topMargin = act.dp(10); bottomMargin = act.dp(4) }) }
            val name = act.label(t.title, 13.5f, Ui.TEXT, Ui.medium).apply { maxLines = 2 }
            rows.add(name)
            body.addView(LinearLayout(act).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; isClickable = true; isFocusable = true
                setPadding(act.dp(10), act.dp(9), act.dp(10), act.dp(9))
                background = roundRect(Fx.alpha(Ui.SURFACE, 0.75f), act.dpf(8f))
                contentDescription = "Écouter " + t.title
                addView(act.label((t.number ?: (i + 1)).toString(), 12f, Ui.MUTED, Ui.bold), LinearLayout.LayoutParams(act.dp(30), WRAP))
                addView(LinearLayout(act).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(name)
                    t.artist?.takeIf { it != album.artist }?.let { addView(act.label(it, 11f, Ui.MUTED)) }
                }, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(act.label(formatSize(t.size), 11f, Ui.MUTED).apply { setPadding(act.dp(8), 0, 0, 0) })
                setOnClickListener {
                    if (RadioService.music?.album?.id == album.id) { if (RadioService.queue?.current == i) RadioService.toggle(act) else RadioService.playTrack(act, i) }
                    else RadioService.playAlbum(act, data, i)
                }
                tvFocus(8f, 1.02f)
            }, LinearLayout.LayoutParams(MATCH, WRAP).apply { bottomMargin = act.dp(5) })
        }
        val scroll = ScrollView(act).apply { clipToPadding = false; addView(body) }
        detailScroll = scroll
        cover(detail, scroll)
        paintPlaying()
        if (tv) play.post { play.requestFocus() }
    }

    /** La piste qui joue est en or dans la liste. */
    private fun paintPlaying() {
        val data = open ?: return
        val at = if (RadioService.music?.album?.id == data.album.id) RadioService.queue?.current else null
        rows.forEachIndexed { i, row ->
            row.setTextColor(if (i == at) Ui.GOLD2 else Ui.TEXT)
            row.typeface = if (i == at) Ui.black else Ui.medium
        }
    }
}
