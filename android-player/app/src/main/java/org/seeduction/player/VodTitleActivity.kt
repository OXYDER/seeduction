package org.seeduction.player

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Outline
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * Fiche d'un titre : grande affiche, bande-annonce, titre, infos, « Lecture » (ou « Reprendre »), ma note et celle des membres, synopsis, équipe, distribution (touche une personne :
 * ses films et séries). Sous les boutons viennent tout de suite les versions (film) ou les saisons et épisodes (série : « Tout lire », « Lire la saison », épisodes manquants à demander),
 * puis « Où regarder », la fiche technique, la distribution, la saga et les titres du même genre. Le tout est serré : on doit pouvoir lancer sans défiler.
 * Jamais de nom de release : le titre et « Épisode 5 » suffisent. La disponibilité n'est que le nombre de seeders.
 */
class VodTitleActivity : AppCompatActivity() {
    private lateinit var content: LinearLayout
    private var data: VodTitle? = null
    private var season: Int? = null
    private var busy = false
    private var autoplayDone = false
    private val requested = mutableSetOf<String>()
    /** Épisodes dont le résumé est ouvert (bouton ⓘ) : conservés quand la fiche se redessine. */
    private val openEpisodes = mutableSetOf<String>()
    private var focusSeason = false
    private var community: VodCommunity? = null
    private var inList = false
    private var loadJob: Job? = null
    /** « Où regarder » : demandé une fois par fiche, après son affichage (elle n'attend pas TMDB). */
    private var watch: List<VodWatchGroup> = emptyList()
    private var watchAsked: String? = null
    private var watchBox: LinearLayout? = null
    private var askingPin = false
    private lateinit var scroll: ScrollView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; clipChildren = false }
        // noir uni : le décor se fond dedans, sans démarcation sous l'image
        scroll = ScrollView(this).apply { addView(content, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); setBackgroundColor(Ui.BG); isVerticalScrollBarEnabled = false; isFillViewport = true }
        setContentView(withNowBar(scroll))
        showLoader()
    }

    private fun showLoader() {
        content.removeAllViews()
        content.addView(seedLoader("Un instant", 120), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, screenH() * 3 / 4))
    }

    override fun onStart() { super.onStart(); Presence.enter(this) }
    override fun onStop() { super.onStop(); Presence.leave(); Prewarm.focus(this, null, 0, null, false) }

    override fun onResume() {
        super.onResume()
        if (backToProfileGate()) return
        // L'application a été quittée : la fiche d'un titre protégé se cache jusqu'au NIP.
        if (data?.adult == true && !AdultGate.isOpen) { data = null; showLoader() }
        load()
    }

    /** La page d'un titre déjà commencé prépare sa lecture (voir Prewarm) : l'épisode ou la version qui serait lancé par « Lecture ». */
    private fun prewarmFor(t: VodTitle) {
        if (t.adult) return
        if (t.kind == "serie" && t.episodes.isNotEmpty()) {
            val e = t.episodes.firstOrNull { it.percent != null && it.percent in 1..98 } ?: return
            val o = e.options.firstOrNull { it.percent != null && it.percent in 1..98 }
            Prewarm.focus(this, o?.torrentId ?: e.torrentId, o?.fileIndex ?: e.fileIndex, e.percent, true)
        } else {
            val v = t.versions.firstOrNull { it.percent != null && it.percent in 1..98 } ?: return
            Prewarm.focus(this, v.id, v.fileIndex, v.percent, true)
        }
    }

    private fun load() {
        if (askingPin) return
        val id = intent.getStringExtra(EXTRA_ID) ?: run { finish(); return }
        val prefs = Prefs(this)
        val token = prefs.vodToken ?: run { finish(); return }
        if (loadJob?.isActive == true) return
        loadJob = lifecycleScope.launch {
            try {
                // La connexion se mesure en arrière-plan (la fiche s'affiche sans attendre) : la mesure sert à la prochaine ouverture.
                val mbps = prefs.speedMbps
                lifecycleScope.launch { ConnectionSpeed.ensure(this@VodTitleActivity, prefs) }
                val t = VodApi.title(token, id, mbps, prefs.audioPref)
                val first = data == null
                data = t
                prewarmFor(t)
                community = t.community
                inList = t.inList
                if (season == null) season = (t.episodes.firstOrNull { it.percent != null && it.percent < 92 } ?: t.episodes.firstOrNull())?.season
                val y = scroll.scrollY
                render()
                if (!first) scroll.post { scroll.scrollTo(0, y) }
                if (intent.getBooleanExtra(EXTRA_AUTOPLAY, false) && !autoplayDone) { autoplayDone = true; playMain(t) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: VodAuthException) {
                sessionLost(e); finish()
            } catch (e: AdultLockedException) {
                data = null; content.removeAllViews()
                askingPin = true
                askAdultPin(onCancel = { askingPin = false; finish() }) { askingPin = false; showLoader(); load() }
            } catch (e: Exception) {
                Journal.log("fiche : " + e.message)
                // Un rafraîchissement raté laisse la fiche affichée.
                if (data == null) {
                    content.removeAllViews()
                    content.addView(errorPanel("Impossible d'ouvrir ce titre", userMessage(e)) { showLoader(); load() }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, screenH() * 3 / 4))
                }
            }
        }
    }

    private fun epSub(e: VodEpisode) = if (e.season != null && e.episode != null) "Saison ${e.season} · Épisode ${e.episode}" else e.label

    /** `scope` : « all » (toute la série à la suite) ou « season » (jusqu'à la fin de la saison) ; vide pour un seul épisode qui laisse l'application proposer le suivant. */
    private fun play(torrentId: String, fileIndex: Int, scope: String = "", sub: String = "") {
        if (busy) return
        val t = data
        playVod(torrentId, fileIndex, series = t?.kind == "serie", scope = scope, title = t?.title ?: "", sub = sub) { busy = it }
    }

    /** La durée de cette vidéo en minutes (l'épisode, sinon le titre). */
    private fun minutesOf(e: VodEpisode?): Int? = e?.runtime ?: data?.runtime

    /** Ce qu'on peut dire d'une version pour la connexion de cet appareil (rien si elle devrait bien se lire ou si elle est déjà sur l'appareil). */
    private fun adviceFor(o: VodOption, minutes: Int?): PlayAdvice? =
        if (completeCopy(Prefs(this).sessions(), o.torrentId, o.fileIndex) != null) null else playAdvice(o.size, minutes, Prefs(this).speedMbps)

    /** Avant de lancer une version trop lourde pour la connexion : le dire, et proposer celle qui passe. Une lecture déjà commencée reprend sans question. */
    private fun warnThenPlay(chosen: VodOption, others: List<VodOption>, minutes: Int?, start: (VodOption) -> Unit) {
        val go: (VodOption) -> Unit = { o -> onMobileData(o, start) }
        val advice = if (chosen.percent != null && chosen.percent in 1..98) null else adviceFor(chosen, minutes)
        if (advice == null || !advice.certain) { go(chosen); return }
        val lighter = lighterChoice(others, chosen, minutes, Prefs(this).speedMbps, { it.size }, { it.seeders })
        val builder = androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Cette version ne sera pas fluide")
            .setMessage(advice.detail)
            .setNeutralButton("Lire quand même") { _, _ -> go(chosen) }
            .setNegativeButton("Annuler", null)
        if (lighter != null) builder.setPositiveButton("Lire la ${lighter.quality.ifEmpty { "plus légère" }}") { _, _ -> go(lighter) }
        val dialog = builder.create()
        dialog.show()
        // à la télécommande, le choix sûr est déjà sélectionné
        dialog.getButton(if (lighter != null) android.content.DialogInterface.BUTTON_POSITIVE else android.content.DialogInterface.BUTTON_NEGATIVE)?.requestFocus()
    }

    /** Sur données mobiles, on dit ce que la lecture coûtera avant de la lancer (jamais pour une copie déjà sur l'appareil). */
    private fun onMobileData(o: VodOption, start: (VodOption) -> Unit) {
        val prefs = Prefs(this)
        if (prefs.mobileDataOk || completeCopy(prefs.sessions(), o.torrentId, o.fileIndex) != null || linkInfo(this).kind != LinkKind.MOBILE) { start(o); return }
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Tu es sur les données mobiles")
            .setMessage("Cette version pèse ${formatSize(o.size)} : la lecture sera comptée dans ton forfait.")
            .setPositiveButton("Lire") { _, _ -> start(o) }
            .setNeutralButton("Ne plus demander") { _, _ -> prefs.mobileDataOk = true; start(o) }
            .setNegativeButton("Annuler", null)
            .show()
    }

    /** Un épisode : si plusieurs releases existent (4K, 1080p, 720p…), on propose le choix avant de lire ; un épisode déjà commencé reprend là où il en était. */
    /** Appui long sur un épisode : en plus de la lecture et du « vu », le choix de la version et la suite de la série à partir d'ici. */
    private fun episodeMenu(e: VodEpisode) {
        val more = mutableListOf<Pair<String, () -> Unit>>()
        if (e.options.size > 1) more.add("Choisir la version (${e.options.size})" to {
            chooseQuality(epSub(e), e.options, minutesOf(e), always = true) { o -> if (o != null) warnThenPlay(o, e.options, minutesOf(e)) { play(it.torrentId, it.fileIndex, "", epSub(e)) } }
        })
        if ((data?.episodes?.size ?: 0) > 1) more.add("Lire à la suite à partir d'ici" to { playEpisode(e, if (season != null) "season" else "all") })
        val token = Prefs(this).vodToken
        if (token != null) more.add((if (e.favorite) "Retirer des épisodes favoris" else "Ajouter aux épisodes favoris") to {
            siteAction(if (e.favorite) "Retiré des épisodes favoris" else "Ajouté aux épisodes favoris", { load() }) { VodApi.setEpisodeFavorite(token, e.torrentId, e.fileIndex, e.season, e.episode, !e.favorite) }
        })
        playedMenu(epSub(e), e.torrentId, e.fileIndex, e.percent, more) { playEpisode(e) }
    }

    /** Appui long sur un épisode ou une version : lire, marquer comme vu, ou effacer la progression. `more` : les choix propres à l'élément. */
    private fun playedMenu(name: String, torrentId: String, fileIndex: Int, percent: Int?, more: List<Pair<String, () -> Unit>> = emptyList(), start: () -> Unit) {
        val token = Prefs(this).vodToken ?: return
        val actions = mutableListOf<Pair<String, () -> Unit>>((if (percent != null && percent in 1..91) "Reprendre" else "Lecture") to start)
        actions.addAll(more)
        if (percent == null || percent < 92) actions.add("Marquer comme vu" to { siteAction("Marqué comme vu", { load() }) { VodApi.markSeen(token, torrentId, fileIndex) } })
        if (percent != null && percent > 0) actions.add((if (percent >= 92) "Marquer comme non vu" else "Effacer ma progression") to { siteAction("C'est fait", { load() }) { VodApi.markSeen(token, torrentId, fileIndex, false) } })
        actionMenu(name, actions)
    }

    private fun playEpisode(e: VodEpisode, scope: String = "") {
        val started = e.options.firstOrNull { it.percent != null && it.percent in 1..98 }
        if (started != null) { play(started.torrentId, started.fileIndex, scope, epSub(e)); return }
        chooseQuality(epSub(e), e.options, minutesOf(e)) { o ->
            if (o == null) play(e.torrentId, e.fileIndex, scope, epSub(e))
            else warnThenPlay(o, e.options, minutesOf(e)) { play(it.torrentId, it.fileIndex, scope, epSub(e)) }
        }
    }

    private fun versionOptions(t: VodTitle) = t.versions.map {
        VodOption(it.id, it.fileIndex, it.size, it.seeders, it.health, it.quality.ifEmpty { it.label }, it.language, it.fit, it.recommended, it.percent, it.hdr,
            it.audioLanguages, it.subtitleNames, it.tech, it.startSeconds, it.fastest, it.remainingMin)
    }

    /** « Lecture » : le premier épisode à voir (série) ou le film, avec le choix de la qualité quand il y en a plusieurs. */
    private fun playMain(t: VodTitle) {
        if (t.kind == "serie" && t.episodes.isNotEmpty()) {
            val e = t.episodes.firstOrNull { it.percent != null && it.percent in 1..98 } ?: t.episodes.firstOrNull { it.percent == null || it.percent == 0 } ?: t.episodes.first()
            playEpisode(e)
        } else {
            val opts = versionOptions(t)
            val started = opts.firstOrNull { it.percent != null && it.percent in 1..98 }
            if (started != null) { play(started.torrentId, started.fileIndex); return }
            chooseQuality(t.title, opts, minutesOf(null)) { o -> (o ?: opts.firstOrNull())?.let { c -> warnThenPlay(c, opts, minutesOf(null)) { play(it.torrentId, it.fileIndex) } } }
        }
    }

    /** Une petite étiquette arrondie (« ★ Recommandé », « ⚡ Le plus rapide », « HDR »). */
    private fun badge(text: String, accent: Int) = label(text, 10.5f, Color.rgb((Color.red(accent) + 255 * 2) / 3, (Color.green(accent) + 255 * 2) / 3, (Color.blue(accent) + 255 * 2) / 3), Ui.black).apply {
        letterSpacing = 0.06f; setPadding(dp(11), dp(3), dp(8), dp(3)); background = sharpGlass(accent, 3f, 0.22f)
    }

    /** Ce qui décrit une release : langues en toutes lettres, taille et détails techniques, ce que permettent le torrent et la connexion, sous-titres. */
    private fun releaseDetails(o: VodOption, minutes: Int?): LinearLayout {
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(label(languagesText(o.audioLanguages, o.language), 14f, Ui.TEXT, Ui.bold).apply { maxLines = 2 })
        col.addView(label(listOfNotNull(formatSize(o.size), o.tech).joinToString("  ·  "), 12f, Ui.MUTED, Ui.medium).apply { setPadding(0, dp(2), 0, 0); maxLines = 2 })
        col.addView(label(listOfNotNull(fitText(o.fit, o.seeders), startText(o.startSeconds)).joinToString("  ·  "), 12f, fitColor(o.fit), Ui.bold).apply { setPadding(0, dp(3), 0, 0); maxLines = 2 })
        adviceFor(o, minutes)?.let { col.addView(label(it.short, 12f, if (it.certain) WARNING else Ui.GOLD2, Ui.bold).apply { setPadding(0, dp(3), 0, 0); maxLines = 2 }) }
        if (o.subtitleNames.isNotEmpty()) col.addView(label("Sous-titres : " + o.subtitleNames.joinToString(", "), 11.5f, Ui.MUTED).apply { setPadding(0, dp(2), 0, 0); maxLines = 2 })
        return col
    }

    private val screen4k by lazy { screenIs4k(this) }

    /** La version recommandée pour CET appareil : celle du serveur (débit, taille, partageurs), ajustée à ce que l'écran affiche. */
    private fun recommendedOf(options: List<VodOption>): VodOption? =
        options.getOrNull(recommendedIndex(options.map { it.quality }, options.map { it.fit }, options.map { it.recommended }, screen4k, options.map { it.audioLanguages }))

    /** Les étiquettes d'une release : recommandée (dorée), la plus rapide (verte), HDR, déjà commencée. */
    private fun releaseBadges(o: VodOption, recommended: Boolean): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.END }
        fun add(v: View) { box.addView(v, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(4) }) }
        if (recommended) add(badge("★ RECOMMANDÉ", Ui.GOLD))
        if (o.fastest) add(badge("⚡ LE PLUS RAPIDE", Color.parseColor("#34D399")))
        if (o.hdr) add(badge("HDR", Ui.GOLD2))
        return box
    }

    /**
     * Écran de choix de la qualité : toutes les releases du même contenu, la plus belle d'abord, avec les langues en toutes lettres, la taille, le détail technique et ce que permettent
     * le torrent et ta connexion (délai de démarrage estimé). La recommandée (la plus belle qui démarre vite et se lit sans coupure) et la plus rapide sont marquées.
     * Une seule release, ou le réglage « Toujours la recommandée » : on lit tout de suite (sauf quand on demande à choisir : `always`).
     */
    private fun chooseQuality(sub: String, options: List<VodOption>, minutes: Int?, always: Boolean = false, onPick: (VodOption?) -> Unit) {
        if (options.size <= 1) { onPick(options.firstOrNull()); return }
        val rec = recommendedOf(options) ?: options.first()
        val prefs = Prefs(this)
        if (!always && !prefs.askQuality) { onPick(rec); return }
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18), dp(16), dp(18), dp(8)); setBackgroundColor(Ui.SURFACE) }
        lateinit var dialog: androidx.appcompat.app.AlertDialog
        root.addView(label("Choisir la qualité", 19f, Ui.TEXT, Ui.black))
        root.addView(label(sub, 12.5f, Ui.MUTED).apply { setPadding(0, dp(2), 0, dp(8)) })
        // Ta liaison, ta mesure et la qualité qui convient : le choix se fait en connaissance de cause.
        val ideal = if (prefs.speedMbps > 0f) idealQuality(prefs.speedMbps, screen4k).let { "idéal : " + (if (it == "SD") "les petites versions" else it) } else null
        val connection = listOfNotNull(linkText(linkInfo(this)), if (prefs.speedMbps > 0f) speedText(prefs.speedMbps) else "débit pas encore mesuré", prefs.pingMs.takeIf { it > 0 }?.let { "$it ms" }, ideal).joinToString("  ·  ")
        root.addView(label(connection, 12f, Ui.GOLD2, Ui.bold).apply { setPadding(0, 0, 0, dp(10)) })
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        for (o in options) {
            val isRec = o === rec
            val rowBox = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; isClickable = true; isFocusable = true
                background = roundRect(if (isRec) Color.parseColor("#1F1B0C") else Ui.SURFACE2, dpf(12f), if (isRec) Ui.GOLD else Ui.LINE, if (isRec) 2 else 1)
                setPadding(dp(14), dp(12), dp(12), dp(12)); tvFocus(12f, 1.02f)
                setOnClickListener { dialog.dismiss(); onPick(o) }
            }
            rowBox.addView(label(o.quality.ifEmpty { "?" }, 21f, if (isRec) Ui.GOLD else Ui.TEXT, Ui.black), LinearLayout.LayoutParams(dp(76), ViewGroup.LayoutParams.WRAP_CONTENT))
            rowBox.addView(releaseDetails(o, minutes), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            rowBox.addView(releaseBadges(o, isRec), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(8) })
            list.addView(rowBox, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) })
        }
        root.addView(android.widget.ScrollView(this).apply { addView(list) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(label("Recommandé : la plus belle qualité qui démarre vite et se lit sans coupure sur cet appareil, d'après la taille du fichier, les partageurs, ta connexion et ton écran.", 11.5f, Ui.MUTED).apply { setPadding(0, dp(4), 0, dp(2)); setLineSpacing(0f, 1.15f) })
        dialog = androidx.appcompat.app.AlertDialog.Builder(this).setView(root).setNegativeButton("Annuler", null).create()
        dialog.show()
        // à la télécommande, le focus part sur le choix recommandé
        list.post { list.getChildAt(options.indexOf(rec))?.requestFocus() }
    }

    private fun side() = if (isTv()) dp(48) else dp(18)

    /** Assez large pour deux colonnes d'épisodes (télé, tablette, téléphone couché). */
    private fun roomy() = screenW() >= dp(640)

    private fun runtimeText(min: Int) = if (min >= 60) "${min / 60} h ${String.format("%02d", min % 60)}" else "$min min"

    // ------------------------------------------------------------------ en-tête

    private fun metaLine(t: VodTitle): String {
        val seasons = t.episodes.mapNotNull { it.season }.distinct().size
        return listOfNotNull(
            t.year?.toString(), t.ageRating, t.runtime?.let { runtimeText(it) }, if (t.kind == "serie" && seasons > 0) (if (seasons > 1) "$seasons saisons" else "1 saison") else null,
            t.rating?.let { "TMDB " + String.format(java.util.Locale.US, "%.1f", it) },
        ).joinToString("  ·  ")
    }

    private fun starRow(t: VodTitle): View {
        val box = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val stars = (1..5).map { n ->
            TextView(this).apply {
                text = "★"; textSize = if (isTv()) 20f else 23f; setPadding(dp(2), 0, dp(2), 0); includeFontPadding = false; isClickable = true; isFocusable = true; tvFocus(8f)
                setOnClickListener {
                    val cur = community?.mine ?: 0
                    val next = if (cur == n) 0 else n
                    val token = Prefs(this@VodTitleActivity).vodToken ?: return@setOnClickListener
                    community = VodCommunity(community?.average, community?.count ?: 0, if (next == 0) null else next); refreshStars(box)
                    lifecycleScope.launch {
                        try { community = VodApi.rate(token, t.id, next); refreshStars(box); Toast.makeText(this@VodTitleActivity, if (next == 0) "Note retirée" else "Merci ! $next ★ enregistré", Toast.LENGTH_SHORT).show() }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { Toast.makeText(this@VodTitleActivity, userMessage(e), Toast.LENGTH_SHORT).show() }
                    }
                }
            }
        }
        stars.forEach { box.addView(it) }
        box.addView(label("", 11.5f, Ui.MUTED, Ui.medium).apply { setPadding(dp(8), 0, 0, 0); maxLines = 1; tag = "info" })
        box.tag = stars
        refreshStars(box)
        return box
    }

    @Suppress("UNCHECKED_CAST")
    private fun refreshStars(box: LinearLayout) {
        val stars = box.tag as List<TextView>
        val mine = community?.mine ?: 0
        stars.forEachIndexed { i, tv -> tv.setTextColor(if (i < mine) Ui.GOLD2 else Color.parseColor("#3A435C")) }
        val c = community
        box.findViewWithTag<TextView>("info")?.text = when {
            mine > 0 && c != null && c.count > 0 -> "Ta note · ${fmt1(c.average)} (${c.count})"
            mine > 0 -> "Ta note"
            c != null && c.count > 0 -> "${fmt1(c.average)} ★ (${c.count})"
            else -> "Noter"
        }
    }

    private fun fmt1(v: Double?) = if (v == null) "" else String.format(java.util.Locale.US, "%.1f", v)

    private fun trailerButton(t: VodTitle): View? {
        val key = t.trailerKey ?: return null
        return pillButton("Bande-annonce", if (roomy()) R.drawable.ic_play else null, false, compact = true) { startActivity(Intent(this, TrailerActivity::class.java).putExtra(TrailerActivity.EXTRA_KEY, key).putExtra(TrailerActivity.EXTRA_TITLE, t.title)) }
    }

    private fun infoRows(t: VodTitle): View? {
        val rows = listOfNotNull(
            if (t.directors.isNotEmpty()) (if (t.kind == "serie") "Création" else "Réalisation") to t.directors.joinToString(", ") { it.name } else null,
            if (t.writers.isNotEmpty()) "Scénario" to t.writers.joinToString(", ") { it.name } else null,
            (t.studios - t.networks.toSet()).takeIf { it.isNotEmpty() }?.let { "Studios" to it.joinToString(", ") },
            if (t.countries.isNotEmpty()) "Pays" to t.countries.joinToString(", ") else null,
            if (t.languages.isNotEmpty()) "Langues" to t.languages.joinToString(", ") else null,
            t.released?.takeIf { it.length >= 10 }?.let { "Sortie" to it.substring(8, 10).trimStart('0') + "/" + it.substring(5, 7) + "/" + it.substring(0, 4) },
        )
        if (rows.isEmpty()) return null
        val text = android.text.SpannableStringBuilder()
        for ((k, v) in rows) {
            if (text.isNotEmpty()) text.append("   ·   ")
            val from = text.length
            text.append(k).setSpan(android.text.style.ForegroundColorSpan(Ui.MUTED), from, text.length, 0)
            text.append(" ").append(v)
        }
        return label("", 11f, Ui.TEXT).apply { this.text = text; maxLines = 4; setPadding(0, dp(5), 0, 0); setShadowLayer(8f, 0f, 1f, Color.BLACK) }
    }

    // ------------------------------------------------------------------ où regarder

    private fun whereToWatch(t: VodTitle): View {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        watchBox = box
        if (watchAsked == t.id) paintWatch(t) else {
            watch = emptyList(); watchAsked = t.id
            paintWatch(t)
            val token = Prefs(this).vodToken ?: return box
            lifecycleScope.launch {
                try { watch = VodApi.watch(token, t.id); paintWatch(t) }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { Journal.log("où regarder : " + e.message); watchAsked = null } // on réessaiera au prochain passage
            }
        }
        return box
    }

    private fun paintWatch(t: VodTitle) {
        val box = watchBox ?: return
        box.removeAllViews()
        // La chaîne connue de la fiche reste affichée, même quand on ne sait rien d'autre.
        val groups = if (watch.any { it.title == WATCH_ORIGIN } || t.networks.isEmpty()) watch
            else listOf(VodWatchGroup(WATCH_ORIGIN, t.networks.map { VodWatchPlace(it, null, null, "Chaîne d'origine") })) + watch
        if (groups.isEmpty()) return
        val title = if (groups.any { it.title.startsWith("Au Canada") }) "OÙ REGARDER AU CANADA" else "OÙ REGARDER"
        box.addView(label(title, 9.5f, Ui.GOLD2, Ui.bold).apply { letterSpacing = 0.2f; setPadding(0, dp(6), 0, 0) })
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(3), dp(3), dp(3), dp(3)); clipChildren = false; clipToPadding = false }
        for (p in mergeWatch(groups)) row.addView(watchTile(p), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT).apply { rightMargin = dp(6) })
        box.addView(HorizontalScrollView(this).apply { addView(row); isHorizontalScrollBarEnabled = false; clipChildren = false })
    }

    private fun watchTile(p: VodWatchPlace): View {
        val tile = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(5), dp(2), dp(8), dp(2))
            background = sharpGlass(Color.parseColor("#8A97B8"), 4f, 0.10f, false); isFocusable = true; tvFocus(4f, 1.05f)
        }
        if (p.logo != null) {
            val logo = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER; setBackgroundColor(Color.WHITE) }
            Images.load(logo, p.logo, dp(72))
            tile.addView(logo, LinearLayout.LayoutParams(dp(20), dp(20)).apply { rightMargin = dp(6) })
        }
        tile.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(label(p.name, 11f, Ui.TEXT, Ui.bold))
            addView(label(p.hint, 9f, Ui.MUTED))
        })
        p.url?.let { url -> tile.isClickable = true; tile.setOnClickListener { openLink(p.name, url) } }
        return tile
    }

    private fun browse(url: String): Boolean = try {
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).putExtra(Intent.EXTRA_REFERRER, Uri.EMPTY)); true // la plateforme ne sait pas d'où on vient
    } catch (e: ActivityNotFoundException) { false } catch (e: SecurityException) { false }

    /** Au doigt, le lien s'ouvre (l'application de la plateforme s'il y en a une). Sur télé, souvent sans navigateur : un code QR à scanner, et « Ouvrir sur la télé ». */
    private fun openLink(name: String, url: String) {
        if (!isTv()) { if (!browse(url)) Toast.makeText(this, "Aucune application ne peut ouvrir ce lien.", Toast.LENGTH_LONG).show(); return }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(24), dp(20), dp(24), dp(8)); setBackgroundColor(Ui.SURFACE) }
        box.addView(label(name, 19f, Ui.TEXT, Ui.black))
        box.addView(label("Scanne ce code avec ton téléphone.", 12.5f, Ui.MUTED).apply { setPadding(0, dp(4), 0, dp(12)) })
        box.addView(ImageView(this).apply { setImageBitmap(qrBitmap(url, dp(220))) }, LinearLayout.LayoutParams(dp(220), dp(220)))
        box.addView(label(Uri.parse(url).host ?: "", 12f, Ui.GOLD2, Ui.bold).apply { setPadding(0, dp(10), 0, 0) })
        androidx.appcompat.app.AlertDialog.Builder(this).setView(box)
            .setPositiveButton("Ouvrir sur la télé") { _, _ -> if (!browse(url)) Toast.makeText(this, "Aucune application sur cette télé ne peut ouvrir ce lien : scanne le code.", Toast.LENGTH_LONG).show() }
            .setNegativeButton("Fermer", null).show()
    }

    private fun openPerson(p: VodPerson) {
        startActivity(Intent(this, VodListActivity::class.java).putExtra(VodListActivity.EXTRA_TITLE, p.name).putExtra(VodListActivity.EXTRA_PERSON, p.id))
    }

    private fun castRail(t: VodTitle): View? {
        if (t.cast.isEmpty()) return null
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(section("Distribution"))
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(side(), 0, side(), dp(2)) }
        val size = dp(if (isTv()) 62 else 52)
        for (p in t.cast) {
            val cell = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(2), dp(3), dp(2), dp(3)); isClickable = true; isFocusable = true; setOnClickListener { openPerson(p) }; tvFocus(10f) }
            val img = ImageView(this).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP
                outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setOval(0, 0, view.width, view.height) } }
                clipToOutline = true
            }
            Images.load(img, p.photo, size * 2)
            cell.addView(img, LinearLayout.LayoutParams(size, size))
            cell.addView(label(p.name, 11f, Ui.TEXT, Ui.bold).apply { gravity = Gravity.CENTER; maxLines = 2; setPadding(0, dp(4), 0, 0) }, LinearLayout.LayoutParams(size + dp(20), ViewGroup.LayoutParams.WRAP_CONTENT))
            if (!p.character.isNullOrBlank()) cell.addView(label(p.character, 10f, Ui.MUTED).apply { gravity = Gravity.CENTER; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(size + dp(20), ViewGroup.LayoutParams.WRAP_CONTENT))
            row.addView(cell, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(4) })
        }
        box.addView(HorizontalScrollView(this).apply { addView(row); isHorizontalScrollBarEnabled = false })
        return box
    }

    private fun kindText(t: VodTitle) = if (t.adult) "XXX" else if (t.kind == "serie") "SÉRIE" else "FILM"

    /** Le nom du titre, son accroche (une ligne), puis ses infos et ses genres sur la même ligne. */
    private fun headTexts(box: LinearLayout, t: VodTitle, size: Float) {
        box.addView(label(kindText(t), 10f, Ui.GOLD2, Ui.bold).apply { letterSpacing = 0.4f })
        box.addView(label(t.title, size, Ui.TEXT, Ui.black).apply { maxLines = 2; setShadowLayer(18f, 0f, 3f, Color.BLACK); includeFontPadding = false; setPadding(0, dp(2), 0, 0) })
        t.tagline?.let { box.addView(label(it, 12f, Ui.GOLD2).apply { setPadding(0, dp(2), 0, 0); maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; typeface = android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.ITALIC); setShadowLayer(8f, 0f, 1f, Color.BLACK) }) }
        val meta = listOf(metaLine(t), t.genres.joinToString(", ")).filter { it.isNotEmpty() }.joinToString("  ·  ")
        if (meta.isNotEmpty()) box.addView(label(meta, 12f, Ui.TEXT, Ui.medium).apply { setPadding(0, dp(3), 0, 0); maxLines = 2; setShadowLayer(8f, 0f, 1f, Color.BLACK) })
    }

    /** La pochette, à côté du titre : films comme séries. */
    private fun posterView(t: VodTitle, width: Int): ImageView = ImageView(this).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP; setBackgroundColor(Ui.SURFACE2)
        outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, dpf(8f)) } }
        clipToOutline = true; elevation = dpf(10f); contentDescription = "Pochette de ${t.title}"
        Images.load(this, t.cover, width * 2)
    }

    /** « + Ma liste » : les favoris du site, retrouvés sur l'accueil. */
    private fun listButton(t: VodTitle): View {
        val button = pillButton(if (inList) "Dans ma liste" else "Ma liste", if (inList) R.drawable.ic_check else R.drawable.ic_add, false, compact = true) {} as LinearLayout
        fun paint() {
            (button.getChildAt(0) as ImageView).apply { setImageResource(if (inList) R.drawable.ic_check else R.drawable.ic_add); setColorFilter(if (inList) Ui.GOLD2 else Ui.TEXT) }
            (button.getChildAt(1) as TextView).text = if (inList) "Dans ma liste" else "Ma liste"
        }
        paint()
        button.setOnClickListener {
            val token = Prefs(this).vodToken ?: return@setOnClickListener
            button.isEnabled = false
            lifecycleScope.launch {
                try {
                    inList = VodApi.setList(token, t.id, !inList)
                    paint()
                    button.riseIn(0, 6)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Toast.makeText(this@VodTitleActivity, userMessage(e), Toast.LENGTH_SHORT).show()
                } finally { button.isEnabled = true }
            }
        }
        return button
    }

    private fun backButton(): View = icon(R.drawable.ic_back, 24, Ui.TEXT).apply {
        setPadding(dp(10), dp(10), dp(10), dp(10)); background = roundRect(Color.parseColor("#80000000"), dpf(24f)); isClickable = true; setOnClickListener { finish() }; contentDescription = "Retour"; tvFocus(24f)
        layoutParams = FrameLayout.LayoutParams(dp(44), dp(44)).apply { setMargins(dp(12), dp(10), 0, 0) }
    }

    private fun render() {
        val t = data ?: return
        content.removeAllViews()
        val w = screenW()
        val big = isTv() || wide()

        val v0 = t.versions.firstOrNull()
        // Ce qui est commencé : l'épisode (série) ou la version (film) entre 1 et 98 % (le site met 99 % à un épisode terminé : générique atteint, ou 95 % / 30 s avant la fin).
        val startedEpisode = if (t.kind == "serie") t.episodes.firstOrNull { it.percent != null && it.percent in 1..98 } else null
        val resume: Pair<Int, Int?>? = if (t.kind == "serie") startedEpisode?.let { it.percent!! to it.remainingMin }
            else t.versions.firstOrNull { it.percent != null && it.percent in 1..98 }?.let { it.percent!! to it.remainingMin }
        /** Sur la bannière : le pourcentage, le temps restant et la barre de progression. */
        fun bannerProgress(into: LinearLayout) {
            val (pct, left) = resume ?: return
            into.addView(label(progressLine(pct, left), 11.5f, Ui.GOLD2, Ui.bold).apply { setPadding(0, dp(5), 0, dp(2)); setShadowLayer(8f, 0f, 1f, Color.BLACK) })
            into.addView(progressStrip(pct), LinearLayout.LayoutParams(if (big) dp(300) else ViewGroup.LayoutParams.MATCH_PARENT, dp(5)))
        }

        val playText = if (resume == null) "Lecture" else "Reprendre" + (startedEpisode?.episode?.let { " É$it" } ?: "")
        val btn = pillButton(playText, R.drawable.ic_play, true, compact = true) { playMain(t) }
        // « Tout lire » : toute la série à la suite, depuis le premier épisode (ou celui qu'on avait commencé)
        val others = listOfNotNull(
            if (t.kind == "serie" && t.episodes.size > 1) pillButton("Tout lire", if (roomy()) R.drawable.ic_play else null, false, compact = true) { playAll(t, "all") } else null,
            listButton(t),
            trailerButton(t),
        )
        // boutons : une ligne sur un écran large ; au doigt, « Lecture » en largeur et les autres côte à côte dessous
        val actions = LinearLayout(this).apply { orientation = if (big) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false }
        if (big) (listOf(btn) + others).forEach { actions.addView(it, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(8) }) }
        else {
            actions.addView(btn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false }
            others.forEachIndexed { i, v -> line.addView(v, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply { if (i > 0) leftMargin = dp(6) }) }
            actions.addView(line, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) })
        }

        val best = if (t.kind == "serie") t.episodes.firstOrNull() else null
        val bestSeeders = best?.seeders ?: v0?.seeders ?: 0
        val bestHealth = best?.health ?: v0?.health

        val cta = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false }
        cta.addView(if (big) HorizontalScrollView(this).apply { addView(actions); isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false; setPadding(dp(4), dp(3), dp(4), dp(3)) } else actions)
        // la disponibilité et la note : sur la même ligne quand il y a la place
        val facts = LinearLayout(this).apply { orientation = if (big) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL; gravity = if (big) Gravity.CENTER_VERTICAL else Gravity.CENTER_HORIZONTAL; setPadding(0, dp(5), 0, 0) }
        facts.addView(label(healthText(bestHealth, bestSeeders), 11.5f, healthColor(bestHealth), Ui.bold))
        facts.addView(starRow(t), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { if (big) leftMargin = dp(16) else topMargin = dp(3) })
        cta.addView(facts)
        t.synopsis?.let { syn ->
            cta.addView(label(syn, 12f, Color.parseColor("#D5DAE8")).apply { setLineSpacing(0f, 1.08f); setPadding(0, dp(5), 0, 0); setShadowLayer(8f, 0f, 1f, Color.BLACK) })
        }
        infoRows(t)?.let { cta.addView(it) }
        if (!t.adult) cta.addView(whereToWatch(t), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        if (big) {
            // le décor sur toute la largeur, la pochette et le texte par-dessus, à gauche ; la bannière n'est pas plus haute que son contenu (ou presque la moitié de l'écran)
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(if (isTv()) 48 else 68), dp(if (isTv()) 24 else 14), dp(48), dp(8)); clipChildren = false; clipToPadding = false }
            val minH = screenH() * 46 / 100
            val hero = object : FrameLayout(this) {
                override fun onMeasure(widthSpec: Int, heightSpec: Int) {
                    row.measure(widthSpec, View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
                    super.onMeasure(widthSpec, View.MeasureSpec.makeMeasureSpec(maxOf(row.measuredHeight, minH), View.MeasureSpec.EXACTLY))
                }
            }.apply { clipChildren = false }
            val backdrop = t.backdrop
            if (backdrop != null) {
                val frame = FrameLayout(this).apply { outlineProvider = ViewOutlineProvider.BOUNDS; clipToOutline = true }
                val img = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
                Images.load(img, backdrop, w * 2); img.kenBurns()
                frame.addView(img, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                frame.addView(View(this).apply { background = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Fx.alpha(Ui.BG, 0.97f), Fx.alpha(Ui.BG, 0.86f), Fx.alpha(Ui.BG, 0.35f))) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                frame.addView(View(this).apply { background = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.BOTTOM_TOP, intArrayOf(Ui.BG, Color.TRANSPARENT)) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, screenH() / 5, Gravity.BOTTOM))
                hero.addView(frame, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            }
            val pw = minOf((w * 0.14f).toInt(), screenH() * 27 / 100)
            row.addView(posterView(t, pw), LinearLayout.LayoutParams(pw, pw * 3 / 2).apply { rightMargin = dp(16) })
            val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; clipChildren = false }
            headTexts(col, t, 24f)
            bannerProgress(col)
            col.addView(cta, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4) })
            row.addView(col, LinearLayout.LayoutParams(if (backdrop != null) (w * 0.70f).toInt() else 0, ViewGroup.LayoutParams.WRAP_CONTENT, if (backdrop != null) 0f else 1f))
            hero.addView(row, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            if (!isTv()) hero.addView(backButton())
            content.addView(hero, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            col.riseIn(60, 20)
        } else {
            val heroH = (w * 0.7f).toInt()
            val hero = FrameLayout(this)
            val frame = FrameLayout(this).apply { outlineProvider = ViewOutlineProvider.BOUNDS; clipToOutline = true }
            val img = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
            Images.load(img, t.backdrop ?: t.cover, w * 2); img.kenBurns()
            frame.addView(img, FrameLayout.LayoutParams(w, heroH))
            hero.addView(frame, FrameLayout.LayoutParams(w, heroH))
            hero.addView(View(this).apply { background = vGradient(Color.TRANSPARENT, Ui.BG) }, FrameLayout.LayoutParams(w, (heroH * 0.75f).toInt(), Gravity.BOTTOM))
            hero.addView(View(this).apply { background = vGradient(Color.parseColor("#B006080F"), Color.TRANSPARENT) }, FrameLayout.LayoutParams(w, dp(64), Gravity.TOP))
            hero.addView(backButton())
            // la pochette à gauche du titre, au bas de la grande image
            val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.BOTTOM; setPadding(dp(18), 0, dp(18), dp(4)) }
            val pw = (w * 0.24f).toInt()
            head.addView(posterView(t, pw), LinearLayout.LayoutParams(pw, pw * 3 / 2).apply { rightMargin = dp(12) })
            val texts = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            headTexts(texts, t, 21f)
            bannerProgress(texts)
            head.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            hero.addView(head, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
            content.addView(hero)
            cta.setPadding(dp(18), dp(6), dp(18), 0)
            content.addView(cta)
            cta.riseIn(60, 20)
        }
        if (isTv() && !focusSeason) btn.post { btn.requestFocus() }

        if (t.kind == "serie" && t.episodes.isNotEmpty()) renderEpisodes(t)
        else if (t.clips.isNotEmpty()) { renderClips(t); if (t.versions.size > 1) renderVersions(t) }
        else renderVersions(t)

        castRail(t)?.let { content.addView(it) }

        t.saga?.let { content.addView(railView(VodRail("saga", "Dans la saga « ${it.name} »", it.items, null))) }
        if (t.similar.isNotEmpty()) content.addView(railView(VodRail("similar", "Dans le même genre", t.similar, null), captions = t.adult))
        content.addView(label("Ce que tu regardes ici n'est pas compté dans ton ratio. Le titre se télécharge pendant la lecture, directement entre ton appareil et les seeders ; le partage reprend ensuite en arrière-plan (Wi-Fi seulement par défaut).", 11f, Ui.MUTED).apply { setPadding(side(), dp(14), side(), dp(20)); setLineSpacing(0f, 1.1f) })
    }

    /** Un pack de plusieurs vidéos (section XXX) : chacune se lance séparément. */
    private fun renderClips(t: VodTitle) {
        content.addView(section("Vidéos (${t.clips.size})"))
        for ((i, c) in t.clips.withIndex()) {
            val info = listOfNotNull(formatSize(c.size), c.percent?.takeIf { it > 0 }?.let { if (it >= 92) "déjà vue" else progressLine(it, c.remainingMin) }).joinToString("  ·  ")
            content.addView(row(c.name, info, Ui.MUTED, c.percent, (i + 1).toString()) { play(c.torrentId, c.fileIndex, sub = c.name) })
        }
    }

    /** « Tout lire » / « Lire la saison » : depuis l'épisode commencé s'il y en a un dans l'étendue, sinon depuis le premier. */
    private fun playAll(t: VodTitle, scope: String) {
        val pool = if (scope == "season") t.episodes.filter { it.season == season } else t.episodes
        val e = pool.firstOrNull { it.percent != null && it.percent in 1..98 } ?: pool.firstOrNull { it.percent == null || it.percent < 92 } ?: pool.firstOrNull() ?: return
        playEpisode(e, scope)
    }

    private fun section(t: String): View = LinearLayout(this).apply { setPadding(side(), dp(10), side(), dp(4)); addView(sectionTitle(t, 12.5f)) }

    private fun row(title: String, info: String, infoColor: Int, percent: Int?, num: String? = null, onClick: () -> Unit): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; background = sharpGlass(Color.parseColor("#8A97B8"), 4f, 0.10f, false); setPadding(dp(10), dp(6), dp(10), dp(6))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(side(), dp(2), side(), dp(2)) }
            isClickable = true; isFocusable = true; setOnClickListener { onClick() }; tvFocus(4f, 1.02f)
        }
        if (num != null) box.addView(label(num, 16f, Ui.GOLD, Ui.black).apply { gravity = Gravity.CENTER }, LinearLayout.LayoutParams(dp(40), ViewGroup.LayoutParams.WRAP_CONTENT))
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(label(title, 13f, Ui.TEXT, Ui.bold).apply { maxLines = 2 })
        col.addView(label(info, 12f, infoColor, Ui.medium).apply { setPadding(0, dp(2), 0, 0) })
        if (percent != null && percent > 0) col.addView(progressStrip(percent), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(5)).apply { topMargin = dp(7) })
        box.addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        box.addView(icon(R.drawable.ic_play, 22, Ui.GOLD))
        return box
    }

    private fun renderVersions(t: VodTitle) {
        if (t.versions.isEmpty()) { content.addView(label("Aucune version disponible pour l'instant.", 13f, Ui.MUTED).apply { setPadding(side(), dp(12), side(), 0) }); return }
        content.addView(section(if (t.versions.size > 1) "Versions" else "Version"))
        val options = versionOptions(t)
        val rec = if (options.size > 1) recommendedOf(options) else null
        for ((i, o) in options.withIndex()) {
            val v = t.versions[i]
            val isRec = o === rec
            val box = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                background = roundRect(if (isRec) Color.parseColor("#1F1B0C") else Ui.SURFACE, dpf(8f), if (isRec) Ui.GOLD else Ui.LINE, 1)
                setPadding(dp(10), dp(5), dp(8), dp(5))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(side(), dp(2), side(), dp(2)) }
                isClickable = true; isFocusable = true; setOnClickListener { warnThenPlay(o, options, minutesOf(null)) { play(it.torrentId, it.fileIndex) } }; tvFocus(8f, 1.015f)
                setOnLongClickListener { playedMenu(t.title, o.torrentId, o.fileIndex, o.percent) { warnThenPlay(o, options, minutesOf(null)) { play(it.torrentId, it.fileIndex) } }; true }
            }
            box.addView(label(o.quality.ifEmpty { "?" }, 15f, if (isRec) Ui.GOLD else Ui.TEXT, Ui.black), LinearLayout.LayoutParams(dp(58), ViewGroup.LayoutParams.WRAP_CONTENT))
            val mid = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            fun line(text: String, color: Int, face: android.graphics.Typeface) = mid.addView(label(text, 11.5f, color, face).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
            line(listOfNotNull(languagesText(o.audioLanguages, o.language), formatSize(o.size), o.tech, if (o.hdr && o.tech?.contains("HDR") != true) "HDR" else null,
                if (o.subtitleNames.isNotEmpty()) "Sous-titres : " + o.subtitleNames.joinToString(", ") else null).joinToString("  ·  "), Ui.TEXT, Ui.medium)
            val advice = adviceFor(o, minutesOf(null))
            if (advice != null) line(advice.short, if (advice.certain) WARNING else Ui.GOLD2, Ui.bold)
            else line(listOfNotNull(if (isRec) "★ Recommandé" else null, if (o.fastest) "⚡ Le plus rapide" else null, fitText(o.fit, o.seeders), startText(o.startSeconds)).joinToString("  ·  "), fitColor(o.fit), Ui.bold)
            if (o.percent != null && o.percent > 0) {
                if (o.percent in 1..98) line(progressLine(o.percent, o.remainingMin), Ui.GOLD2, Ui.bold)
                mid.addView(progressStrip(o.percent), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(4)).apply { topMargin = dp(3) })
            }
            box.addView(mid, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            box.addView(playCircle(o.percent), LinearLayout.LayoutParams(dp(30), dp(30)).apply { leftMargin = dp(8) })
            content.addView(box)
        }
    }

    /** Le bouton rond de lecture : or (à voir), blanc (commencé), discret (déjà vu). Pas d'icône de téléchargement : on lit directement. */
    private fun playCircle(percent: Int?): View {
        val seen = percent != null && percent >= 92
        val started = percent != null && percent in 1..98
        val bg = when { seen -> Ui.SURFACE2; started -> Color.parseColor("#F5F7FC"); else -> Ui.GOLD }
        val fg = when { seen -> Ui.MUTED; started -> Ui.INK; else -> Ui.INK }
        return FrameLayout(this).apply {
            background = roundRect(bg, dpf(20f))
            addView(icon(if (seen) R.drawable.ic_check else R.drawable.ic_play, 20, fg), FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER))
        }
    }

    /**
     * Une carte d'épisode, basse : image numérotée (progression, « déjà vu »), titre, durée · qualité · langues · taille, ce que permet la connexion.
     * Toucher la carte lance l'épisode. La date de diffusion et le résumé : à la télé ils s'ouvrent tout seuls quand la télécommande arrive sur la carte ;
     * sur téléphone et tablette, c'est le bouton ⓘ.
     */
    private fun episodeCell(e: VodEpisode): View {
        val n = e.episode
        val started = e.percent != null && e.percent in 1..98
        val cell = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundRect(if (started) Color.parseColor("#14151C") else Ui.SURFACE, dpf(8f), if (started) Ui.GOLD else Ui.LINE, 1)
        }
        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; clipChildren = false }
        var onCardFocus: (Boolean) -> Unit = {}
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(5), dp(5), dp(5), dp(5))
            isClickable = true; isFocusable = true; setOnClickListener { playEpisode(e) }; tvFocus(8f, 1.015f) { onCardFocus(it) }
            setOnLongClickListener { episodeMenu(e); true }
        }
        val tw = dp(if (roomy()) 100 else 92)
        val th = (tw * 0.5625f).toInt()
        val thumb = FrameLayout(this).apply {
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(view: View, outline: Outline) { outline.setRoundRect(0, 0, view.width, view.height, dpf(6f)) } }
            clipToOutline = true; setBackgroundColor(Ui.SURFACE2)
        }
        if (e.still != null) {
            val img = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
            Images.load(img, e.still, tw * 2)
            thumb.addView(img, FrameLayout.LayoutParams(tw, th))
        }
        if (n != null) thumb.addView(label(n.toString(), 15f, Ui.GOLD2, Ui.black).apply { setShadowLayer(8f, 0f, 1f, Color.BLACK); setPadding(dp(5), 0, 0, 0) }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
        if (e.percent != null && e.percent >= 92) thumb.addView(seenBadge(this).apply { visibility = View.VISIBLE }, FrameLayout.LayoutParams(dp(18), dp(18), Gravity.TOP or Gravity.END).apply { setMargins(0, dp(3), dp(3), 0) })
        if (e.percent != null && e.percent > 0) thumb.addView(progressStrip(e.percent), FrameLayout.LayoutParams(tw, dp(4), Gravity.BOTTOM))
        card.addView(thumb, LinearLayout.LayoutParams(tw, th).apply { rightMargin = dp(8) })
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fun line(text: String, size: Float, color: Int, face: android.graphics.Typeface) = col.addView(label(text, size, color, face).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
        line((if (e.favorite) "★ " else "") + (if (n != null) (e.name?.let { "$n. $it" } ?: "Épisode $n") else e.label), 12.5f, Ui.TEXT, Ui.bold)
        val quality = e.quality.ifEmpty { e.resolution ?: "" }
        line(listOfNotNull(e.runtime?.let { runtimeText(it) }, quality.ifEmpty { null }, languagesText(e.audioLanguages, e.language), formatSize(e.size)).joinToString("  ·  "), 10.5f, Ui.MUTED, Ui.medium)
        val fit = e.fit ?: "good"
        val chosen = recommendedOf(e.options) ?: e.options.firstOrNull()
        val advice = chosen?.let { adviceFor(it, minutesOf(e)) }
        if (started) line(progressLine(e.percent!!, e.remainingMin), 10.5f, Ui.GOLD2, Ui.bold)
        else if (advice != null) line(advice.short, 10.5f, if (advice.certain) WARNING else Ui.GOLD2, Ui.bold)
        else line(listOfNotNull(if (e.options.size > 1) "${e.options.size} versions" else null, fitText(fit, e.seeders), startText(e.startSeconds)).joinToString("  ·  "), 10.5f, fitColor(fit), Ui.bold)
        card.addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        top.addView(card, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        cell.addView(top)

        val more = listOfNotNull(airDateText(e.airDate)?.let { "Diffusé le $it" }, e.overview).joinToString("\n")
        if (more.isNotEmpty() && isTv()) {
            val details = label(more, 11.5f, Color.parseColor("#C3C9DB")).apply { setPadding(dp(8), 0, dp(8), dp(7)); setLineSpacing(0f, 1.1f); visibility = View.GONE }
            onCardFocus = { has ->
                details.visibility = if (has) View.VISIBLE else View.GONE
                // la carte vient de grandir : on fait défiler pour que le résumé soit à l'écran
                if (has) cell.post { cell.requestRectangleOnScreen(android.graphics.Rect(0, 0, cell.width, cell.height), false) }
            }
            cell.addView(details)
        } else if (more.isNotEmpty()) {
            val key = "${e.torrentId}:${e.fileIndex}"
            val details = label(more, 11.5f, Color.parseColor("#C3C9DB")).apply { setPadding(dp(8), 0, dp(8), dp(7)); setLineSpacing(0f, 1.1f); visibility = if (key in openEpisodes) View.VISIBLE else View.GONE }
            val info = icon(R.drawable.ic_info, 20, Ui.MUTED).apply {
                setPadding(dp(6), dp(6), dp(6), dp(6)); isClickable = true; isFocusable = true; contentDescription = "Résumé de l'épisode"; tvFocus(16f)
                setOnClickListener {
                    if (!openEpisodes.remove(key)) openEpisodes.add(key)
                    details.visibility = if (key in openEpisodes) View.VISIBLE else View.GONE
                }
            }
            top.addView(info, LinearLayout.LayoutParams(dp(32), dp(32)).apply { rightMargin = dp(4) })
            cell.addView(details)
        }
        return cell
    }

    /** Un épisode absent du site : la même carte, avec « Demander ». */
    private fun missingCell(t: VodTitle, s: Int, ep: Int): View {
        val key = "$s:$ep"
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; background = roundRect(Color.parseColor("#0E1322"), dpf(8f), Ui.LINE, 1); setPadding(dp(10), dp(8), dp(8), dp(8))
        }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(label("Épisode $ep", 12.5f, Ui.MUTED, Ui.bold))
        col.addView(label("Pas encore sur Seeduction", 10.5f, Color.parseColor("#FB923C"), Ui.medium))
        box.addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        box.addView(chip(if (key in requested) "Demandé ✓" else "Demander", false) { requestMissing(t, s, ep) })
        return box
    }

    private fun requestMissing(t: VodTitle, s: Int, ep: Int) {
        val token = Prefs(this).vodToken ?: return
        val anchor = t.episodes.firstOrNull() ?: return
        lifecycleScope.launch {
            try {
                val st = VodApi.requestEpisode(token, anchor.torrentId, s, ep)
                requested.add("$s:$ep")
                Toast.makeText(this@VodTitleActivity, when (st) {
                    "created" -> "Demande envoyée sur le site : tu seras prévenu quand l'épisode arrive."
                    "already-mine" -> "Tu as déjà demandé cet épisode : il est en attente sur le site."
                    else -> "Un autre membre a déjà demandé cet épisode : il sera disponible dès qu'il arrive."
                }, Toast.LENGTH_LONG).show()
                render()
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { Toast.makeText(this@VodTitleActivity, userMessage(e), Toast.LENGTH_LONG).show() }
        }
    }

    private fun renderEpisodes(t: VodTitle) {
        val seasons = t.episodes.mapNotNull { it.season }.distinct().sorted()
        val shown = t.episodes.filter { season == null || it.season == season || it.season == null }
        // saisons et « Lire la saison » sur une seule ligne
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(side(), dp(8), side(), dp(3)); clipChildren = false; clipToPadding = false }
        if (seasons.size > 1) {
            val chips = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false }
            for (s in seasons) {
                val c = chip("Saison $s", s == season) { season = s; focusSeason = true; render() }
                chips.addView(c, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(6) })
                // à la télécommande, la sélection reste sur la saison qu'on vient de choisir
                if (focusSeason && s == season) c.post { c.requestFocus(); focusSeason = false }
            }
            bar.addView(HorizontalScrollView(this).apply { addView(chips); isHorizontalScrollBarEnabled = false; clipChildren = false }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        } else bar.addView(sectionTitle(if (shown.size > 1) "Épisodes (${shown.size})" else "Épisode", 12.5f), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (shown.size > 1) bar.addView(chip(if (season != null) "Lire la saison" else "Tout lire", true) { playAll(t, if (season != null) "season" else "all") },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(8) })
        content.addView(bar)
        // Plusieurs versions : toucher l'épisode les propose ; l'appui long le permet aussi quand il est déjà commencé.
        if (shown.any { it.options.size > 1 }) content.addView(label(if (isTv()) "Plusieurs versions ? Maintiens OK sur l'épisode pour choisir, ou le marquer comme vu." else "Plusieurs versions ? Maintiens le doigt sur l'épisode pour choisir, ou le marquer comme vu.", 10.5f, Ui.MUTED).apply { setPadding(side(), 0, side(), dp(2)) })

        val cells = mutableListOf<View>()
        var prev = 0
        for (e in shown) {
            // les épisodes qui manquent entre deux épisodes disponibles : on le montre et on propose de les demander
            val s = e.season; val n = e.episode
            if (s != null && n != null) {
                if (n - prev in 2..13 && (prev > 0 || n <= 13)) for (m in (prev + 1) until n) if (m >= 1) cells.add(missingCell(t, s, m))
                prev = n
            }
            cells.add(episodeCell(e))
        }
        val cols = if (roomy()) 2 else 1
        for (line in cells.chunked(cols)) {
            val r = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(side(), dp(2), side(), dp(2)); clipChildren = false; clipToPadding = false }
            line.forEachIndexed { i, v -> r.addView(v, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { if (i > 0) leftMargin = dp(6) }) }
            repeat(cols - line.size) { r.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f).apply { leftMargin = dp(6) }) }
            content.addView(r)
        }
    }

    companion object {
        const val EXTRA_ID = "id"
        const val EXTRA_AUTOPLAY = "autoplay"
        private val WARNING = Color.parseColor("#FF7A6B")
    }
}
