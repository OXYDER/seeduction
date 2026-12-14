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
private const val FAVORITES = "fav"
private val BANDS = listOf(null to "Tout", "fm" to "FM", "am" to "AM", "web" to "Internet")

/**
 * L'onglet Radios : les stations près de la ville choisie d'abord (sinon le Québec), puis le reste du Canada et le monde ; filtres FM / AM / Internet et genres, recherche, favoris.
 * Un appui écoute, un appui long met en favori.
 */
class RadioScreen(private val act: VodHomeActivity) : VodScreen {
    private val tv = act.isTv()
    private val side = act.dp(if (tv) 44 else 14)
    private val widthDp = (act.screenW() / act.resources.displayMetrics.density).toInt()
    private val columns = when { tv || widthDp >= 900 -> 3; widthDp >= 600 -> 2; else -> 1 }

    private var home: RadioHome? = null
    private var city = Prefs(act).radioCity
    /** « p:QC » une province, « c:FR » un pays, « » le monde entier, ou les favoris. */
    private var place = startPlace()
    private var band: String? = null
    private var genre: String? = null
    private var query = ""

    private val items = ArrayList<RadioStation>()
    private val favorites = LinkedHashMap<String, RadioStation>()
    private var page = 0
    private var more = false
    private var loading = false
    private var generation = 0
    private var homeJob: Job? = null
    private var listJob: Job? = null
    private var typing: Job? = null
    private var facets: RadioFacets? = null // les compteurs des filtres en cours

    private val adapter = Stations()
    private val recycler: RecyclerView = PosterGrid(act, columns).apply {
        layoutManager = GridLayoutManager(act, columns)
        adapter = this@RadioScreen.adapter
        itemAnimator = null; clipToPadding = false
        setPadding(side - act.dp(4), act.dp(4), side - act.dp(4), act.dp(72))
        addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) {
                if (more && !loading && (rv.layoutManager as GridLayoutManager).findLastVisibleItemPosition() > items.size - 15) loadPage()
            }
        })
    }
    private val message = act.label("", 14f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(act.dp(24), act.dp(40), act.dp(24), 0); visibility = View.GONE }
    private val veil = FrameLayout(act)

    private val bandChips = BANDS.map { (key, name) -> act.chip(name, key == null) { if (band != key) { band = key; reload() } } }
    private val cityChip = act.chip("📍 Ma ville", false, withArrow = true) { pickCity() }
    private val placeChip = act.chip("Québec", true, withArrow = true) { pickPlace() }
    private val genreChip = act.chip("Genre", false, withArrow = true) { pickGenre() }
    private val favoriteChip = act.chip("★ Favoris", false) { place = if (place == FAVORITES) startPlace() else FAVORITES; reload() }

    private val field = EditText(act).apply {
        hint = "Nom, ville, indicatif, fréquence…"; setHintTextColor(Ui.MUTED); setTextColor(Ui.TEXT); textSize = 15f; setSingleLine()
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

    private val watcher: () -> Unit = { nowPlaying() }

    override val view: View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; background = AmbientDrawable(); clipChildren = false
        val search = LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(act.dp(12), 0, act.dp(8), 0)
            background = roundRect(Fx.alpha(Ui.SURFACE, 0.9f), act.dpf(12f), Ui.LINE, act.dp(1))
            addView(act.icon(R.drawable.ic_search, 20, Ui.GOLD))
            addView(field, LinearLayout.LayoutParams(0, WRAP, 1f))
        }
        field.setOnFocusChangeListener { _, has -> search.background = roundRect(Ui.SURFACE, act.dpf(12f), if (has) Ui.GOLD2 else Ui.LINE, act.dp(if (has) 2 else 1)) }
        addView(search, LinearLayout.LayoutParams(MATCH, WRAP).apply { setMargins(side, 0, side, act.dp(6)) })
        val chips = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(side, act.dp(4), side, act.dp(4)) }
        (listOf(cityChip, placeChip, favoriteChip) + bandChips + genreChip).forEach { chips.addView(it, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = act.dp(8) }) }
        addView(HorizontalScrollView(act).apply { isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false; addView(chips) }, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(total, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(FrameLayout(act).apply {
            addView(recycler, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(message, FrameLayout.LayoutParams(MATCH, WRAP))
            addView(veil, FrameLayout.LayoutParams(MATCH, MATCH))
        }, LinearLayout.LayoutParams(MATCH, 0, 1f))
        addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) { RadioService.watch(watcher); nowPlaying() }
            override fun onViewDetachedFromWindow(v: View) { RadioService.unwatch(watcher) }
        })
    }

    override fun scrollOffset() = recycler.computeVerticalScrollOffset()
    override fun scrollToTop() { recycler.smoothScrollToPosition(0) }

    override fun onShow() {
        nowPlaying()
        if (home == null && homeJob?.isActive != true) loadHome()
    }

    private fun cover(v: View?) {
        veil.removeAllViews()
        if (v != null) veil.addView(v, FrameLayout.LayoutParams(MATCH, MATCH))
        veil.visibility = if (v == null) View.GONE else View.VISIBLE
        recycler.visibility = if (v == null) View.VISIBLE else View.INVISIBLE
    }

    private fun failed(e: Exception, retry: () -> Unit) {
        if (e is VodAuthException) { act.sessionLost(e); return }
        cover(act.errorPanel("La radio ne répond pas", userMessage(e), retry))
    }

    private fun loadHome() {
        val token = Prefs(act).vodToken ?: return
        cover(act.seedLoader("Chargement des radios", 112))
        homeJob = act.lifecycleScope.launch {
            try {
                val data = VodApi.radioHome(token)
                home = data
                favorites.clear(); data.favorites.forEach { favorites[it.id] = it }
                reload()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                failed(e) { loadHome() }
            }
        }
    }

    /** Un filtre a changé : la liste repart du début. */
    private fun reload() {
        facets = if (place == FAVORITES && query.isEmpty()) radioFacets(favorites.values, band, genre) else null
        paintChips()
        listJob?.cancel()
        generation++
        items.clear(); page = 0; more = false; loading = false
        message.visibility = View.GONE
        adapter.notifyDataSetChanged()
        if (place == FAVORITES && query.isEmpty()) {
            items.addAll(favorites.values.filter { (band == null || it.band == band) && (genre == null || genre in it.genres) })
            adapter.notifyDataSetChanged(); cover(null)
            if (items.isEmpty()) say("Aucun favori ici. Un appui long sur une station la garde.")
            return
        }
        cover(act.seedLoader(null, 84))
        loadPage()
    }

    private fun loadPage() {
        val token = Prefs(act).vodToken ?: return
        val asked = generation
        val next = page + 1
        loading = true
        // Une recherche porte sur le monde entier : le lieu choisi ne doit pas cacher ce qu'on cherche.
        val where = if (query.isEmpty()) place else ""
        val params = mapOf(
            "q" to query, "band" to band, "genre" to genre,
            "province" to where.removePrefix("p:").takeIf { where.startsWith("p:") },
            "country" to where.removePrefix("c:").takeIf { where.startsWith("c:") },
            "city" to city,
        )
        listJob = act.lifecycleScope.launch {
            try {
                val (found, hasMore, counts) = VodApi.radioStations(token, params, next)
                if (asked != generation) return@launch
                if (counts != null) { facets = counts; paintChips() }
                val from = items.size
                items.addAll(found); page = next; more = hasMore
                if (from == 0) adapter.notifyDataSetChanged() else adapter.notifyItemRangeInserted(from, found.size)
                cover(null)
                if (items.isEmpty()) say(if (home?.total == 0) "La liste des radios n'est pas encore prête. Reviens un peu plus tard." else "Aucune station ne correspond. Essaie d'autres filtres.")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (asked != generation) return@launch
                if (items.isEmpty()) failed(e) { reload() } else Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            } finally {
                if (asked == generation) loading = false
            }
        }
    }

    private fun say(text: String) { message.text = text; message.visibility = View.VISIBLE }

    // ------------------------------------------------------------------ filtres

    private fun paint(chip: View, selected: Boolean, text: String? = null) {
        val box = chip as LinearLayout
        box.background = act.sharpGlass(if (selected) Ui.GOLD else Color.parseColor("#8A97B8"), 3f, if (selected) 0.30f else 0.10f)
        val label = box.getChildAt(0) as TextView
        label.setTextColor(if (selected) Ui.GOLD2 else Ui.TEXT)
        if (text != null) label.text = text
        box.isSelected = selected
    }

    private fun placeName(code: String): String = when {
        code == FAVORITES -> "Québec"
        code.isEmpty() -> "Monde entier"
        code == "c:CA" -> "Tout le Canada"
        code.startsWith("c:") -> countryLabel(code.removePrefix("c:"))
        else -> home?.provinces?.firstOrNull { it.code == code.removePrefix("p:") }?.name ?: "Québec"
    }

    private fun paintChips() {
        paint(cityChip, city != null, city?.let { "📍 $it" } ?: "📍 Ma ville")
        val shownPlace = if (place == FAVORITES) startPlace() else place
        paint(placeChip, place != FAVORITES && query.isEmpty(), if (query.isEmpty()) withCount(placeName(place), placeCount(shownPlace)) else withCount("Monde entier", placeCount("")))
        paint(favoriteChip, place == FAVORITES && query.isEmpty(), withCount("★ Favoris", home?.let { favorites.size }))
        val counts = facets
        BANDS.forEachIndexed { i, (key, name) -> paint(bandChips[i], band == key, withCount(name, counts?.let { c -> if (key == null) c.allBands else c.bands[key] ?: 0 })) }
        paint(genreChip, genre != null, genre?.let { withCount(it, counts?.let { c -> c.genres[genre] ?: 0 }) } ?: "Genre")
        total.text = counts?.let { countLine(it.count, "station", "stations") } ?: ""
        total.visibility = if (counts == null) View.GONE else View.VISIBLE
    }

    /** Le nombre de stations du lieu choisi, tous filtres confondus. */
    private fun placeCount(code: String): Int? = home?.let { data ->
        when {
            code.isEmpty() -> data.total
            code.startsWith("c:") -> data.countries.firstOrNull { it.code == code.removePrefix("c:") }?.count
            else -> data.provinces.firstOrNull { it.code == code.removePrefix("p:") }?.count
        }
    }

    /** Avec une ville, tout le Canada classé par distance (Ottawa est tout près de Gatineau) ; sans ville, le Québec. */
    private fun startPlace() = if (city == null) "p:QC" else "c:CA"

    private fun pickCity() {
        val cities = home?.cities?.takeIf { it.isNotEmpty() } ?: return
        val entries = listOf(PickEntry("Aucune (les plus écoutées d'abord)")) + cities.map { PickEntry(it) }
        act.pickPanel("Ma ville", entries, city?.let { cities.indexOf(it) + 1 } ?: 0) { i ->
            city = if (i == 0) null else cities[i - 1]
            Prefs(act).radioCity = city
            place = startPlace()
            typing?.cancel(); query = ""; field.setText("")
            reload()
        }
    }

    private fun pickPlace() {
        val data = home ?: return
        val choices = ArrayList<Pair<String, PickEntry>>()
        data.provinces.firstOrNull { it.code == "QC" }?.let { choices.add("p:QC" to PickEntry("Québec", it.count)) }
        choices.add("c:CA" to PickEntry("Tout le Canada", data.countries.firstOrNull { it.code == "CA" }?.count))
        data.provinces.filter { it.code != "QC" }.forEach { choices.add("p:${it.code}" to PickEntry(it.name, it.count)) }
        choices.add("" to PickEntry("Monde entier", data.total))
        data.countries.filter { it.code != "CA" }.forEach { choices.add("c:${it.code}" to PickEntry(countryLabel(it.code), it.count)) }
        act.pickPanel("Où écouter", choices.map { it.second }, choices.indexOfFirst { it.first == place }) { i ->
            place = choices[i].first
            typing?.cancel(); query = ""; field.setText("")
            reload()
        }
    }

    private fun pickGenre() {
        val genres = home?.genres ?: return
        val counts = facets
        val entries = listOf(PickEntry("Tous les genres", counts?.allGenres)) + genres.map { PickEntry(it, counts?.let { c -> c.genres[it] ?: 0 }) }
        act.pickPanel("Genre", entries, genre?.let { genres.indexOf(it) + 1 } ?: 0) { i ->
            genre = if (i == 0) null else genres[i - 1]
            reload()
        }
    }

    // ------------------------------------------------------------------ écoute et favoris

    /** Les rangées suivent ce qui joue et les favoris. */
    private fun nowPlaying() {
        if (adapter.itemCount > 0) adapter.notifyItemRangeChanged(0, adapter.itemCount, "etat")
    }

    /** Faux tant que les favoris n'ont pas été reçus du site. */
    val loaded: Boolean get() = home != null

    fun isFavorite(s: RadioStation) = s.id in favorites

    fun toggleFavorite(s: RadioStation) {
        val token = Prefs(act).vodToken ?: return
        val on = s.id !in favorites
        if (on) favorites[s.id] = s else favorites.remove(s.id)
        if (place == FAVORITES && query.isEmpty() && !on) reload() else { paintChips(); nowPlaying() }
        act.lifecycleScope.launch {
            try {
                VodApi.radioFavorite(token, s.id, on)
                Toast.makeText(act, if (on) "Ajoutée aux favoris" else "Retirée des favoris", Toast.LENGTH_SHORT).show()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (on) favorites.remove(s.id) else favorites[s.id] = s
                nowPlaying()
                Toast.makeText(act, userMessage(e), Toast.LENGTH_SHORT).show()
            }
        }
    }

    private inner class Row(val box: LinearLayout, val art: FrameLayout, val name: TextView, val line: TextView, val star: TextView) : RecyclerView.ViewHolder(box)

    private inner class Stations : RecyclerView.Adapter<Row>() {
        override fun getItemCount() = items.size

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Row {
            val art = FrameLayout(act)
            val name = act.label("", 13.5f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
            val line = act.label("", 11f, Ui.MUTED).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END; setPadding(0, act.dp(2), 0, 0) }
            val star = act.label("★", 16f, Ui.GOLD2).apply { setPadding(act.dp(6), 0, act.dp(2), 0) }
            val box = LinearLayout(act).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(act.dp(8), act.dp(8), act.dp(8), act.dp(8))
                isClickable = true; isFocusable = true; isLongClickable = true
                tvFocus(10f)
            }
            box.addView(art, LinearLayout.LayoutParams(act.dp(52), act.dp(52)))
            box.addView(LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(act.dp(10), 0, 0, 0); addView(name); addView(line) }, LinearLayout.LayoutParams(0, WRAP, 1f))
            box.addView(star)
            box.layoutParams = RecyclerView.LayoutParams(MATCH, WRAP).apply { setMargins(act.dp(4), act.dp(4), act.dp(4), act.dp(4)) }
            return Row(box, art, name, line, star)
        }

        override fun onBindViewHolder(holder: Row, position: Int) {
            val s = items[position]
            artwork(act, holder.art, s.logo, s.name, 52, light = true)
            holder.name.text = s.name
            holder.box.setOnClickListener { if (RadioService.station?.id == s.id) RadioService.toggle(act) else RadioService.play(act, s) }
            holder.box.setOnLongClickListener { toggleFavorite(s); true }
            state(holder, s)
        }

        /** Un changement d'état ou de favori ne redessine pas la ligne : la sélection de la télécommande reste où elle est. */
        override fun onBindViewHolder(holder: Row, position: Int, payloads: MutableList<Any>) {
            if (payloads.isEmpty()) onBindViewHolder(holder, position) else items.getOrNull(position)?.let { state(holder, it) }
        }

        private fun state(holder: Row, s: RadioStation) {
            val on = RadioService.station?.id == s.id
            val song = if (on && RadioService.state == RadioState.PLAYING) RadioService.onAir.song else null
            holder.line.text = song?.let { "♪ " + songLine(it) } ?: stationLine(s)
            holder.name.setTextColor(if (on) Ui.GOLD2 else Ui.TEXT)
            holder.box.background = roundRect(Fx.alpha(Ui.SURFACE, if (on) 1f else 0.72f), act.dpf(10f), if (on) Ui.GOLD2 else Ui.LINE, act.dp(1))
            holder.star.visibility = if (s.id in favorites) View.VISIBLE else View.GONE
        }
    }
}
