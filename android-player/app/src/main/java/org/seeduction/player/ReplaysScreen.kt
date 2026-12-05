package org.seeduction.player

import android.content.Intent
import android.graphics.Color
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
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

private const val REPLAYS_MP = ViewGroup.LayoutParams.MATCH_PARENT
private const val REPLAYS_WC = ViewGroup.LayoutParams.WRAP_CONTENT

/** Les trois dernières diffusions archivées sur le relais, accessibles directement dans le lecteur Seeduction TV. */
class ReplaysScreen(private val act: VodHomeActivity) : VodScreen {
    override val view = FrameLayout(act)
    private val col = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false }
    private val scroller = ScrollView(act).apply { addView(col); isVerticalScrollBarEnabled = false; clipToPadding = false }
    private val veil = FrameLayout(act)
    private var items: List<LiveArchive> = emptyList()
    private var job: Job? = null
    private var error: String? = null
    private val tv = act.isTv()
    private val side = act.dp(if (tv) 44 else 14)

    init {
        view.addView(scroller, FrameLayout.LayoutParams(REPLAYS_MP, REPLAYS_MP))
        view.addView(veil, FrameLayout.LayoutParams(REPLAYS_MP, REPLAYS_MP))
    }

    override fun onShow() {
        if (job?.isActive == true) return
        val token = Prefs(act).vodToken ?: return
        if (items.isEmpty()) cover(act.seedLoader("Chargement des reprises", 132))
        job = act.lifecycleScope.launch {
            while (isActive && view.parent != null && act.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
                try {
                    items = SiteApi.liveArchives(token)
                    error = null
                    render()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    error = userMessage(e)
                    if (items.isEmpty()) render()
                    Journal.log("reprises indisponibles : " + e.message)
                }
                delay(30_000)
            }
        }
    }

    private fun cover(v: View?) {
        veil.removeAllViews()
        if (v != null) { v.setBackgroundColor(Ui.BG); veil.addView(v, FrameLayout.LayoutParams(REPLAYS_MP, REPLAYS_MP)) }
        veil.visibility = if (v == null) View.GONE else View.VISIBLE
        scroller.visibility = if (v == null) View.VISIBLE else View.INVISIBLE
    }

    private fun render() {
        val y = scroller.scrollY
        val hadFocus = col.hasFocus()
        col.removeAllViews()
        col.setPadding(side, act.dp(if (tv) 18 else 20), side, act.dp(30))
        col.addView(act.sectionTitle("Reprises des matchs", 15f), LinearLayout.LayoutParams(REPLAYS_WC, REPLAYS_WC).apply { bottomMargin = act.dp(8) })
        col.addView(act.label("Les trois dernières diffusions enregistrées sont conservées sur le serveur. Choisis un match pour le revoir.", 12.5f, Ui.MUTED).apply {
            setLineSpacing(0f, 1.2f); setPadding(0, 0, 0, act.dp(14))
        })
        cover(null)
        if (items.isEmpty()) {
            val message = error ?: "Aucune reprise disponible pour le moment. Les nouvelles diffusions apparaîtront ici une fois leur enregistrement terminé."
            col.addView(act.label(message, 13f, Ui.MUTED).apply { setPadding(0, act.dp(10), 0, act.dp(14)); setLineSpacing(0f, 1.25f) })
            col.addView(act.pillButton("↻ Actualiser", null, false) { job?.cancel(); job = null; onShow() }, LinearLayout.LayoutParams(REPLAYS_WC, REPLAYS_WC))
        } else {
            items.forEach { archive ->
                val card = LinearLayout(act).apply {
                    orientation = LinearLayout.VERTICAL
                    background = roundRect(Ui.SURFACE, act.dpf(10f), Ui.LINE, act.dp(1))
                    setPadding(act.dp(16), act.dp(14), act.dp(16), act.dp(14))
                    clipChildren = false
                    layoutParams = LinearLayout.LayoutParams(REPLAYS_MP, REPLAYS_WC).apply { bottomMargin = act.dp(10) }
                }
                card.addView(act.label(archive.title, if (tv) 18f else 16f, Ui.TEXT, Ui.bold).apply { maxLines = 2 })
                val date = archive.startedAt?.let { parseIso(it)?.let { ms -> gameDay(ms) + " · " + gameTime(ms) } } ?: "Date inconnue"
                val duration = if (archive.durationSeconds > 0) {
                    val mins = archive.durationSeconds / 60
                    if (mins >= 60) "${mins / 60} h ${mins % 60} min" else "${mins} min"
                } else "Durée inconnue"
                val size = if (archive.sizeBytes >= 1024L * 1024 * 1024) String.format(java.util.Locale.CANADA, "%.2f Go", archive.sizeBytes / (1024.0 * 1024 * 1024))
                    else String.format(java.util.Locale.CANADA, "%.0f Mo", archive.sizeBytes / (1024.0 * 1024))
                card.addView(act.label("$date  ·  $duration  ·  $size", 12f, Ui.MUTED).apply { setPadding(0, act.dp(5), 0, act.dp(12)) })
                card.addView(act.pillButton("Regarder la reprise", R.drawable.ic_play, true) {
                    act.startActivity(Intent(act, LiveActivity::class.java)
                        .putExtra(LiveActivity.EXTRA_ARCHIVE_URL, archive.playbackUrl)
                        .putExtra(LiveActivity.EXTRA_ARCHIVE_TITLE, archive.title))
                }, LinearLayout.LayoutParams(REPLAYS_WC, REPLAYS_WC))
                col.addView(card)
            }
        }
        if (hadFocus && tv) col.post { col.getChildAt(1)?.requestFocus() }
        else if (y > 0) scroller.post { scroller.scrollTo(0, y) }
    }
}
