package org.seeduction.player

import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Une liste complète d'affiches : « Tout voir » d'une rangée, un genre, une lettre de A à Z, les sagas, les films d'une saga, ou la section XXX et sa recherche. */
class VodListActivity : AppCompatActivity() {
    override fun onStart() { super.onStart(); Presence.enter(this) }
    override fun onStop() { super.onStop(); Presence.leave() }

    private var grid: PagedGrid? = null
    private var xxx = false
    private var asking = false
    private var query = ""
    private var debounce: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val token = Prefs(this).vodToken ?: run { finish(); return }
        val title = intent.getStringExtra(EXTRA_TITLE) ?: "Catalogue"
        val kind = intent.getStringExtra(EXTRA_KIND)
        val genre = intent.getStringExtra(EXTRA_GENRE)
        val sort = intent.getStringExtra(EXTRA_SORT)
        var letter = intent.getStringExtra(EXTRA_LETTER)
        val sagaId = intent.getStringExtra(EXTRA_SAGA)
        val sagas = intent.getBooleanExtra(EXTRA_SAGAS, false)
        val personId = intent.getStringExtra(EXTRA_PERSON)
        val studio = intent.getStringExtra(EXTRA_STUDIO)
        val search = intent.getBooleanExtra(EXTRA_SEARCH, false)
        xxx = kind == "xxx"
        // La recherche se limite aux films ou aux séries au choix (la section Enfants garde sa protection).
        val kidsSearch = kind?.startsWith("enfants") == true
        var wanted = kind
        // Une liste complète (« Voir tout ») : on peut sauter à une lettre. Pas pour une saga, une personne ni la recherche.
        val whole = !search && !sagas && sagaId == null && personId == null
        var letterRow: View? = null
        fun filters() = mapOf("kind" to wanted, "genre" to genre, "sort" to sort, "letter" to letter, "studio" to studio)

        val list = PagedGrid(this, onLocked = { unlockThenReload() }, showKind = search && !xxx,
            index = { if (whole && sort == "name" && letter == null) VodApi.letters(token, filters()) else null },
            onStrip = { shown -> letterRow?.visibility = if (shown) View.GONE else View.VISIBLE },
        ) { page ->
            when {
                personId != null -> if (page > 1) Pair(emptyList(), false) else Pair(VodApi.person(token, personId).items, false)
                sagaId != null -> if (page > 1) Pair(emptyList(), false) else Pair(VodApi.saga(token, sagaId).items, false)
                sagas -> if (page > 1) Pair(emptyList(), false) else Pair(VodApi.sagas(token), false)
                else -> VodApi.browse(token, filters() + ("q" to query.ifEmpty { null }), page)
            }
        }
        grid = list
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = AmbientDrawable() }
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(6), dp(10), dp(16), dp(6)) }
        val backArrow = icon(R.drawable.ic_back, 24, Ui.TEXT)
        bar.addView(backArrow.apply { setPadding(dp(10), dp(10), dp(10), dp(10)); layoutParams = LinearLayout.LayoutParams(dp(46), dp(46)); isClickable = true; setOnClickListener { finish() }; contentDescription = "Retour"; tvFocus(24f) })
        bar.addView(ShimmerText(this).apply { text = title; textSize = 21f; typeface = Ui.black; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
        col.addView(bar)
        if (whole) col.addView(LetterBar(this, dp(if (isTv()) 48 else 16), letter) { letter = it; list.reset() }.view.also { letterRow = it })
        if (search) {
            val field = EditText(this).apply {
                hint = "Rechercher…"; setHintTextColor(Ui.MUTED); setTextColor(Ui.TEXT); textSize = 16f; setSingleLine(); inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                imeOptions = EditorInfo.IME_ACTION_SEARCH or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING; background = roundRect(Ui.SURFACE, dpf(12f), Ui.GOLD, dp(1)); setPadding(dp(16), dp(13), dp(16), dp(13))
            }
            field.addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, st: Int, c: Int, a: Int) {}
                override fun onTextChanged(s: CharSequence?, st: Int, b: Int, c: Int) {
                    val typed = s?.toString()?.trim() ?: ""
                    debounce?.cancel()
                    debounce = lifecycleScope.launch { delay(350); val q = if (typed.length >= 2) typed else ""; if (q != query) { query = q; list.reset() } }
                }
                override fun afterTextChanged(s: android.text.Editable?) {}
            })
            col.addView(field, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(16), 0, dp(16), dp(4)) })
            if (!xxx) col.addView(kindTabs(if (kidsSearch) kind?.removePrefix("enfants")?.removePrefix("-")?.ifEmpty { null } else kind) { type ->
                wanted = if (kidsSearch) listOfNotNull("enfants", type).joinToString("-") else type
                list.reset()
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(12) })
            field.requestFocus()
        }
        col.addView(list.view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        // Une longue liste : Retour remonte d'abord au début (puis quitte la liste), et au doigt la pastille « Haut » fait de même.
        val far = { farFromTop(list.offset(), screenH()) }
        val pill = TopPill(this) { list.toTop() }
        list.recycler.addOnScrollListener(object : RecyclerView.OnScrollListener() { override fun onScrolled(rv: RecyclerView, dx: Int, dy: Int) { pill.update(far()) } })
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (far()) { list.toTop(); pill.update(false); if (isTv()) backArrow.requestFocus() } else { isEnabled = false; onBackPressedDispatcher.onBackPressed() }
            }
        })
        setContentView(withNowBar(FrameLayout(this).apply { addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)); pill.attachTo(this, 24) }))
        if (xxx && !AdultGate.isOpen) unlockThenReload() else list.reset()
    }

    override fun onResume() {
        super.onResume()
        if (backToProfileGate()) return
        // L'application a été quittée : la liste protégée se vide jusqu'au NIP.
        if (xxx && !AdultGate.isOpen) { grid?.clear(); unlockThenReload() }
    }

    private fun unlockThenReload() {
        if (asking) return
        asking = true
        askAdultPin(onCancel = { asking = false; finish() }) { asking = false; grid?.reset() }
    }

    companion object {
        const val EXTRA_TITLE = "title"
        const val EXTRA_KIND = "kind"
        const val EXTRA_GENRE = "genre"
        const val EXTRA_SORT = "sort"
        const val EXTRA_LETTER = "letter"
        const val EXTRA_SAGA = "saga"
        const val EXTRA_SAGAS = "sagas"
        const val EXTRA_PERSON = "person"
        const val EXTRA_STUDIO = "studio"
        const val EXTRA_SEARCH = "search"
    }
}
