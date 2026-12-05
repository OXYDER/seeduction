package org.seeduction.player

import android.content.Intent
import android.graphics.Color
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

private val RED = Color.parseColor("#FF6B7A")
private const val MP = ViewGroup.LayoutParams.MATCH_PARENT
private const val WC = ViewGroup.LayoutParams.WRAP_CONTENT

/**
 * L'onglet « Hockey » : le match du moment (décompte ou score en direct), l'accès à la diffusion du site, les prochains matchs et les résultats.
 * Tant qu'il est à l'écran : une demande au site toutes les 5 s pendant un match, toutes les 30 s sinon ; le décompte avance chaque seconde.
 */
class HockeyScreen(private val act: VodHomeActivity) : VodScreen {
    override val view = FrameLayout(act)
    private val col = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false }
    private val scroller = ScrollView(act).apply { addView(col); isVerticalScrollBarEnabled = false; clipToPadding = false }
    private val veil = FrameLayout(act)
    private var data: HockeyData? = null
    private var signature: String? = null
    private var job: Job? = null
    private var status: TextView? = null
    private var nextFetch = 0L
    private var nextArchiveFetch = 0L
    private var archives: List<LiveArchive> = emptyList()
    private var archiveError: String? = null
    private val tv = act.isTv()
    private val side = act.dp(if (tv) 44 else 14)

    init {
        view.addView(scroller, FrameLayout.LayoutParams(MP, MP))
        view.addView(veil, FrameLayout.LayoutParams(MP, MP))
    }

    override fun onShow() {
        nextFetch = 0
        if (job?.isActive == true) return
        val token = Prefs(act).vodToken ?: return
        if (data == null) cover(act.seedLoader("Chargement des matchs", 132))
        job = act.lifecycleScope.launch {
            // s'arrête dès que l'onglet ou l'application n'est plus à l'écran ; onShow relance
            while (isActive && view.parent != null && act.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
                if (SystemClock.elapsedRealtime() >= nextArchiveFetch) {
                    try {
                        archives = SiteApi.liveArchives(token)
                        archiveError = null
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        archiveError = userMessage(e)
                        Journal.log("reprises hockey : " + e.message)
                    }
                    nextArchiveFetch = SystemClock.elapsedRealtime() + 30_000
                    data?.let { render(it) }
                }
                if (SystemClock.elapsedRealtime() >= nextFetch) {
                    try {
                        val fresh = HockeyApi.load(token)
                        data = fresh
                        HockeyReminders.apply(act, fresh)
                        act.onHockey(fresh)
                        render(fresh)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        Journal.log("matchs : " + e.message)
                        if (data == null) cover(act.errorPanel("Matchs indisponibles", userMessage(e)) { signature = null; onShow() })
                    }
                    nextFetch = SystemClock.elapsedRealtime() + if (data?.featured?.state == "LIVE") 5_000 else 30_000
                }
                tick()
                delay(1_000)
            }
        }
    }

    private fun cover(v: View?) {
        veil.removeAllViews()
        if (v != null) { v.setBackgroundColor(Ui.BG); veil.addView(v, FrameLayout.LayoutParams(MP, MP)) }
        veil.visibility = if (v == null) View.GONE else View.VISIBLE
        scroller.visibility = if (v == null) View.VISIBLE else View.INVISIBLE
    }

    private fun open(gameId: Long) = act.startActivity(Intent(act, LiveActivity::class.java).setAction(LiveActivity.ACTION_MATCH).putExtra(LiveActivity.EXTRA_GAME, gameId))

    /** Ce qui bouge chaque seconde : le décompte ou le chrono. */
    private fun tick() {
        val d = data ?: return
        val g = d.featured ?: return
        val label = status ?: return
        val now = System.currentTimeMillis()
        label.text = when {
            g.state == "LIVE" -> listOfNotNull(g.period, clockLeft(g.clock, d.clockAgeMs + now - d.receivedAt).ifEmpty { null }, if (g.clock?.intermission == true) "entracte" else null).joinToString(" · ").ifEmpty { "En cours" }
            g.state == "FINAL" -> g.outcome ?: "Final"
            g.state == "PPD" -> "Match reporté"
            else -> countdownText(g.startMs - d.siteNow(now))
        }
    }

    private fun render(d: HockeyData) {
        val now = d.siteNow(System.currentTimeMillis())
        val g = d.featured
        val next = listOf(
            g?.let { "${it.id}:${it.state}:${it.home.score}:${it.away.score}:${it.broadcast}:${it.remindAtMs}:${waitingRoomOpen(it, now)}:${directIsFor(it, d.direct, now)}" },
            d.direct.live, d.direct.title, d.available, d.remindersAllowed, Prefs(act).hockeyReminders,
            d.upcoming.joinToString { "${it.id}:${it.startMs}:${it.broadcast}:${it.state}" }, d.past.joinToString { "${it.id}" },
            archives.joinToString { "${it.id}:${it.startedAt}:${it.durationSeconds}:${it.sizeBytes}" }, archiveError,
        ).joinToString("|")
        cover(null)
        if (next == signature) return
        val first = signature == null
        val hadFocus = col.hasFocus()
        val y = scroller.scrollY
        signature = next
        status = null
        col.removeAllViews()
        col.setPadding(side, act.dp(if (tv) 14 else 20), side, act.dp(28))
        col.addView(act.sectionTitle(d.teamName, 15f), LinearLayout.LayoutParams(WC, WC).apply { bottomMargin = act.dp(12) })
        if (!d.available) col.addView(note("Les données de la LNH sont momentanément indisponibles."))
        var main: View? = null
        if (g != null) main = featuredCard(d, g, now)
        else if (d.direct.live) main = act.pillButton("En direct : " + d.direct.title, R.drawable.ic_play, true) { open(0) }.also { col.addView(it, LinearLayout.LayoutParams(WC, WC)) }

        val upcoming = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; clipChildren = false }
        upcoming.addView(heading("Prochains matchs"))
        if (d.upcoming.isEmpty()) upcoming.addView(note("Aucun match à venir au calendrier pour l'instant."))
        d.upcoming.forEach { upcoming.addView(row(d, it, now)) }
        val past = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; clipChildren = false }
        past.addView(heading("Résultats"))
        if (d.past.isEmpty()) past.addView(note("Aucun match joué cette saison pour l'instant."))
        d.past.forEach { past.addView(row(d, it, now)) }
        // écran large : les deux listes côte à côte
        if (act.wide()) {
            val two = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; isBaselineAligned = false }
            two.addView(upcoming, LinearLayout.LayoutParams(0, WC, 1f).apply { rightMargin = act.dp(20) })
            two.addView(past, LinearLayout.LayoutParams(0, WC, 1f))
            col.addView(two, LinearLayout.LayoutParams(MP, WC))
        } else { col.addView(upcoming); col.addView(past) }
        col.addView(archiveSection(), LinearLayout.LayoutParams(MP, WC))
        tick()
        if (!first) scroller.post { scroller.scrollTo(0, y) }
        if (tv && (first || hadFocus)) main?.let { m -> m.post { if (m.isAttachedToWindow) m.requestFocus() } }
    }

    /** Les reprises des diffusions de hockey, directement sous les résultats. */
    private fun archiveSection(): View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL
        addView(heading("Reprises des matchs"))
        addView(note("Les trois dernières diffusions enregistrées sont conservées sur le serveur."))
        if (archives.isEmpty()) {
            addView(note(archiveError ?: "Aucune reprise disponible pour le moment. Les matchs enregistrés apparaîtront ici après leur diffusion."))
        } else {
            archives.forEach { archive ->
                val card = LinearLayout(act).apply {
                    orientation = LinearLayout.VERTICAL
                    background = roundRect(Ui.SURFACE, act.dpf(8f), Ui.LINE, act.dp(1))
                    setPadding(act.dp(14), act.dp(12), act.dp(14), act.dp(12))
                    clipChildren = false
                    layoutParams = LinearLayout.LayoutParams(MP, WC).apply { bottomMargin = act.dp(8) }
                }
                card.addView(act.label(archive.title, if (tv) 17f else 15f, Ui.TEXT, Ui.bold).apply { maxLines = 2 })
                val date = archive.startedAt?.let { parseIso(it)?.let { ms -> gameDay(ms) + " · " + gameTime(ms) } } ?: "Date inconnue"
                val duration = if (archive.durationSeconds > 0) {
                    val mins = archive.durationSeconds / 60
                    if (mins >= 60) "${mins / 60} h ${mins % 60} min" else "${mins} min"
                } else "Durée inconnue"
                val size = if (archive.sizeBytes >= 1024L * 1024 * 1024) String.format(java.util.Locale.CANADA, "%.2f Go", archive.sizeBytes / (1024.0 * 1024 * 1024))
                    else String.format(java.util.Locale.CANADA, "%.0f Mo", archive.sizeBytes / (1024.0 * 1024))
                card.addView(act.label("$date  ·  $duration  ·  $size", 11.5f, Ui.MUTED).apply { setPadding(0, act.dp(5), 0, act.dp(10)) })
                card.addView(act.pillButton("Regarder la reprise", R.drawable.ic_play, true) {
                    act.startActivity(Intent(act, LiveActivity::class.java)
                        .putExtra(LiveActivity.EXTRA_ARCHIVE_URL, archive.playbackUrl)
                        .putExtra(LiveActivity.EXTRA_ARCHIVE_TITLE, archive.title))
                }, LinearLayout.LayoutParams(WC, WC))
                addView(card)
            }
        }
    }

    private fun heading(text: String) = act.sectionTitle(text, 12.5f).apply { layoutParams = LinearLayout.LayoutParams(WC, WC).apply { topMargin = act.dp(20); bottomMargin = act.dp(8) } }

    private fun note(text: String) = act.label(text, 12.5f, Ui.MUTED).apply { setPadding(0, act.dp(4), 0, act.dp(4)); setLineSpacing(0f, 1.2f) }

    private fun logo(abbrev: String, sizeDp: Int): ImageView = ImageView(act).apply {
        scaleType = ImageView.ScaleType.FIT_CENTER
        Images.load(this, HockeyApi.logo(abbrev), act.dp(sizeDp) * 2)
        layoutParams = LinearLayout.LayoutParams(act.dp(sizeDp), act.dp(sizeDp * 2 / 3))
    }

    private fun team(s: HockeySide): View = LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
        addView(logo(s.abbrev, if (tv) 84 else 76))
        addView(act.label(s.name, 12.5f, Ui.TEXT, Ui.bold).apply { gravity = Gravity.CENTER; setPadding(0, act.dp(4), 0, 0); maxLines = 2 })
    }

    /** La grande carte : visiteur à gauche, domicile à droite, comme à la télé. Renvoie le bouton principal, s'il y en a un. */
    private fun featuredCard(d: HockeyData, g: HockeyGame, now: Long): View? {
        val card = LinearLayout(act).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; background = roundRect(Ui.SURFACE, act.dpf(6f), if (g.state == "LIVE") RED else Ui.LINE, act.dp(1))
            setPadding(act.dp(16), act.dp(14), act.dp(16), act.dp(16)); clipChildren = false
        }
        val kicker = listOf(when (g.state) { "LIVE" -> "● En direct"; "FINAL" -> "Dernier match"; "PPD" -> "Reporté"; else -> "Prochain match" }, kindLabel(g.kind)).filter { it.isNotEmpty() }.joinToString("  ·  ")
        card.addView(act.label(kicker, 11.5f, if (g.state == "LIVE") RED else Ui.GOLD2, Ui.black).apply { isAllCaps = true; letterSpacing = 0.1f })
        val teams = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; setPadding(0, act.dp(10), 0, act.dp(4)) }
        teams.addView(team(g.away), LinearLayout.LayoutParams(0, WC, 1f))
        val middle = if (g.state == "LIVE" || g.state == "FINAL") "${g.away.score ?: 0}  –  ${g.home.score ?: 0}" else "@"
        teams.addView(act.label(middle, if (g.state == "LIVE" || g.state == "FINAL") 34f else 20f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER; setPadding(act.dp(8), 0, act.dp(8), 0) })
        teams.addView(team(g.home), LinearLayout.LayoutParams(0, WC, 1f))
        card.addView(teams, LinearLayout.LayoutParams(MP, WC))
        status = act.label("", if (g.coming) 24f else 15f, if (g.coming) Ui.GOLD2 else Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER }
        card.addView(status)
        val info = listOfNotNull(gameDay(g.startMs - d.skewMs) + " à " + gameTime(g.startMs - d.skewMs), g.venue, g.tv.take(3).joinToString(", ").ifEmpty { null }).joinToString("  ·  ")
        card.addView(note(info).apply { gravity = Gravity.CENTER })

        var main: View? = null
        val watch = directIsFor(g, d.direct, now)
        if (watch) main = act.pillButton("Regarder en direct", R.drawable.ic_play, true) { open(g.id) }
        else if (g.broadcast && waitingRoomOpen(g, now)) main = act.pillButton("Salle d'attente du direct", R.drawable.ic_play, true) { open(g.id) }
        else if (d.direct.live) main = act.pillButton("En direct : " + d.direct.title, R.drawable.ic_play, false) { open(0) }
        main?.let { card.addView(it, LinearLayout.LayoutParams(WC, WC).apply { topMargin = act.dp(10) }) }

        val lines = mutableListOf<String>()
        if (g.state != "FINAL" && g.state != "PPD") {
            lines.add(if (!g.broadcast) "Aucune diffusion prévue sur Seeduction pour ce match." else if (watch) "La diffusion est commencée." else "Diffusé en direct sur Seeduction.")
            if (g.coming) lines.add(when {
                !d.remindersAllowed -> "Rappel coupé dans tes notifications sur le site."
                !Prefs(act).hockeyReminders -> "Rappels désactivés dans les Paramètres de l'application."
                g.remindAtMs == null -> "Pas de rappel prévu pour ce match."
                g.remindAtMs > now -> "🔔 Rappel prévu à " + gameTime(g.remindAtMs - d.skewMs) + "."
                else -> "🔔 Rappel envoyé."
            })
        }
        if (lines.isNotEmpty()) card.addView(note(lines.joinToString("\n")).apply { gravity = Gravity.CENTER; setPadding(0, act.dp(8), 0, 0) })
        col.addView(card, LinearLayout.LayoutParams(if (act.wide()) minOf(act.screenW() - side * 2, act.dp(620)) else MP, WC).apply { gravity = Gravity.CENTER_HORIZONTAL })
        return main
    }

    private fun row(d: HockeyData, g: HockeyGame, now: Long): View {
        val start = g.startMs - d.skewMs
        val final = g.state == "FINAL"
        val openable = !final && g.broadcast && waitingRoomOpen(g, now)
        val box = LinearLayout(act).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; background = roundRect(Ui.SURFACE, act.dpf(4f), Ui.LINE, act.dp(1))
            setPadding(act.dp(10), act.dp(8), act.dp(12), act.dp(8))
            // chaque ligne prend la sélection : à la télécommande, c'est ce qui fait défiler la liste
            isFocusable = true; isClickable = true; tvFocus(4f, 1.02f)
            if (openable) setOnClickListener { open(g.id) }
        }
        box.addView(act.label(gameDay(start), 11.5f, Ui.MUTED, Ui.bold).apply { maxLines = 2 }, LinearLayout.LayoutParams(act.dp(if (tv) 84 else 62), WC))
        box.addView(logo(g.other.abbrev, 40))
        val middle = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(act.dp(10), 0, act.dp(8), 0) }
        middle.addView(act.label((if (g.atHome) "vs " else "@ ") + g.other.name, 13f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
        val sub = if (final) listOf(kindLabel(g.kind), if (g.atHome) "à domicile" else "à l'étranger").filter { it.isNotEmpty() }.joinToString(" · ")
            else listOfNotNull(if (g.state == "PPD") "Reporté" else gameTime(start), kindLabel(g.kind).ifEmpty { null }, g.tv.take(2).joinToString(", ").ifEmpty { null }).joinToString(" · ")
        middle.addView(act.label(sub, 11f, Ui.MUTED).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
        if (!final && g.broadcast) middle.addView(act.label("● En direct sur Seeduction", 10.5f, Ui.OKGREEN, Ui.bold))
        box.addView(middle, LinearLayout.LayoutParams(0, WC, 1f))
        if (final) box.addView(act.label((if (g.won == true) "V  " else "D  ") + "${g.mine.score ?: 0}–${g.other.score ?: 0}" + overtimeSuffix(g.outcome), 13f, if (g.won == true) Ui.OKGREEN else RED, Ui.black))
        else if (g.state == "LIVE") box.addView(act.label("${g.mine.score ?: 0}–${g.other.score ?: 0}", 13f, RED, Ui.black))
        box.layoutParams = LinearLayout.LayoutParams(MP, WC).apply { bottomMargin = act.dp(6) }
        return box
    }
}
