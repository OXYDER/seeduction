package org.seeduction.player

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.IBinder
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** « Mes téléchargements » : ce qui est téléchargé ou partagé en ce moment (lire, arrêter, reprendre, supprimer). On y arrive par les Paramètres. */
class MainActivity : AppCompatActivity() {
    private var service: TorrentService? = null
    private var connection: ServiceConnection? = null
    private lateinit var list: LinearLayout
    private lateinit var empty: android.widget.TextView
    private var refreshJob: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, 0, 0, dp(28)) }
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(6), dp(12), dp(16), dp(4)) }
        bar.addView(icon(R.drawable.ic_back, 24, Ui.TEXT).apply { setPadding(dp(10), dp(10), dp(10), dp(10)); layoutParams = LinearLayout.LayoutParams(dp(46), dp(46)); isClickable = true; setOnClickListener { finish() }; tvFocus(24f) })
        bar.addView(label("Mes téléchargements", 22f, Ui.TEXT, Ui.black))
        col.addView(bar)
        col.addView(label("Ce que tu as regardé reste partagé en arrière-plan pour aider les autres membres (rien d'obligatoire pour les lectures du catalogue) et se met en retrait pendant que tu regardes. S'il manque de place, les plus anciens fichiers sont supprimés tout seuls, comme ceux qui ne sont plus offerts.", 12.5f, Ui.MUTED).apply { setPadding(dp(18), dp(6), dp(18), dp(10)); setLineSpacing(0f, 1.2f) })
        empty = label("Rien pour l'instant.", 14f, Ui.MUTED).apply { setPadding(dp(18), dp(14), dp(18), 0) }
        col.addView(empty)
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(list)
        setContentView(ScrollView(this).apply { addView(col, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT); background = AmbientDrawable(); isVerticalScrollBarEnabled = false })
    }

    override fun onResume() {
        super.onResume()
        if (backToProfileGate()) return
        // « Mes téléchargements » montre tout ce que l'appareil a gardé : pas pour un profil pour enfants.
        if (Prefs(this).kids) { finish(); return }
        connect()
        refreshJob?.cancel()
        refreshJob = lifecycleScope.launch { while (true) { refresh(); delay(2000) } }
    }

    override fun onPause() {
        super.onPause()
        refreshJob?.cancel()
        connection?.let { try { unbindService(it) } catch (_: Exception) { /* déjà détaché */ } }
        connection = null; service = null
    }

    /** Se relie au service (démarré au besoin) quand il y a quelque chose à montrer. */
    private fun connect() {
        if (service != null || Prefs(this).sessions().isEmpty() || !TorrentService.engineAvailable) return
        TorrentService.resumeSharing(this)
        val conn = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) { service = (binder as TorrentService.LocalBinder).service }
            override fun onServiceDisconnected(name: ComponentName?) { service = null }
        }
        val ok = try { bindService(Intent(this, TorrentService::class.java), conn, Context.BIND_AUTO_CREATE) } catch (_: Exception) { false }
        if (ok) connection = conn
    }

    private suspend fun refresh() {
        val svc = service
        val rows = if (svc == null) emptyList() else withContext(Dispatchers.Default) { try { svc.all() } catch (_: Exception) { emptyList() } }
        list.removeAllViews()
        // Pas de « Rien pour l'instant » le temps que le service réponde.
        empty.visibility = if (rows.isEmpty() && (svc != null || Prefs(this).sessions().isEmpty())) View.VISIBLE else View.GONE
        // Les pistes d'un album de musique ne font qu'une ligne.
        val (music, videos) = rows.partition { it.first.album != null }
        for ((info, st) in videos) list.addView(row(svc!!, info, st))
        for (tracks in music.groupBy { it.first.infoHash }.values) list.addView(albumRow(svc!!, tracks))
    }

    /** Une action sur le service (elle touche au disque), puis la liste à jour. */
    private fun act(block: () -> Unit) {
        lifecycleScope.launch { withContext(Dispatchers.IO) { block() }; refresh() }
    }

    private fun row(svc: TorrentService, info: SessionInfo, st: SessionStats): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; background = roundRect(Ui.SURFACE, dpf(10f)); setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(16), dp(6), dp(16), dp(6)) }
        }
        val hidden = info.adult && !AdultGate.isOpen
        val shownName = if (hidden) "Vidéo privée" else prettyTitle(info.name)
        box.addView(label(shownName, 15f, Ui.TEXT, Ui.bold).apply { maxLines = 2 })
        val state = when {
            st.state.startsWith("CHECKING") -> "Vérification du fichier"
            svc.held(info.id) -> "En retrait pendant la lecture"
            st.paused && info.stopped -> if (st.finished) "Partage arrêté" else "Arrêté à " + (st.progress * 100).toInt() + " %"
            st.paused -> "En pause"
            st.finished -> "Partage en cours"
            else -> "Téléchargement " + (st.progress * 100).toInt() + " %"
        }
        box.addView(ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 1000; progress = (st.progress * 1000).toInt(); progressTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(4)).apply { topMargin = dp(8) })
        box.addView(label(state + " · ↓ " + formatSpeed(st.downRate) + " · ↑ " + formatSpeed(st.upRate) + " · " + st.peers + " pairs", 12f, Ui.MUTED).apply { setPadding(0, dp(6), 0, 0) })
        if (st.finished && !info.vod) {
            val hours = st.seedingSeconds / 3600
            box.addView(label(if (st.obligationDone) "✅ Obligation de partage remplie" else "Partage : " + hours + " h / " + Config.HNR_SEED_HOURS + " h · ratio " + String.format(java.util.Locale.US, "%.2f", st.ratio) + " / " + Config.HNR_RATIO.toInt(), 12f, if (st.obligationDone) Ui.OKGREEN else Ui.GOLD).apply { setPadding(0, dp(2), 0, 0) })
        }
        val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(10), 0, 0) }
        fun open() = startActivity(Intent(this, PlayerActivity::class.java).putExtra(PlayerActivity.EXTRA_SESSION, info.id))
        buttons.addView(chip("Lire", true) { if (info.adult && !AdultGate.isOpen) askAdultPin { open() } else open() })
        buttons.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        val off = info.stopped
        buttons.addView(chip(if (off) "Reprendre" else "Arrêter", false) { act { if (off) svc.resume(info.id) else svc.pause(info.id, true) } })
        buttons.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        buttons.addView(chip("Supprimer", false) {
            val warn = if (st.finished && !info.vod && !st.obligationDone) "\n\nAttention : l'obligation de partage (72 h ou ratio 1) n'est pas remplie : supprimer maintenant peut compter comme un « hit & run »." else ""
            AlertDialog.Builder(this).setTitle("Supprimer ?").setMessage("Arrêter le partage de « " + shownName + " » ?$warn")
                .setPositiveButton("Supprimer le fichier") { _, _ -> act { svc.remove(info.id, true) } }
                .setNeutralButton("Garder le fichier") { _, _ -> act { svc.remove(info.id, false) } }
                .setNegativeButton("Annuler", null).show()
        })
        box.addView(buttons)
        return box
    }

    /** Un album : ses pistes gardées sur l'appareil se reprennent, s'arrêtent et se suppriment ensemble. */
    private fun albumRow(svc: TorrentService, tracks: List<Pair<SessionInfo, SessionStats>>): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; background = roundRect(Ui.SURFACE, dpf(10f)); setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(16), dp(6), dp(16), dp(6)) }
        }
        val name = tracks.first().first.album ?: prettyTitle(tracks.first().first.name)
        val ids = tracks.map { it.first.id }
        val off = tracks.all { it.first.stopped }
        val waiting = tracks.filter { !it.second.finished && !it.first.stopped }
        box.addView(label("♪ $name", 15f, Ui.TEXT, Ui.bold).apply { maxLines = 2 })
        val state = when {
            off -> "Partage arrêté"
            waiting.any { !it.second.paused } -> "Téléchargement"
            else -> "Partage en cours"
        }
        val size = formatSize(tracks.sumOf { (it.second.fileSize * it.second.progress).toLong() })
        // Les débits sont ceux du torrent entier : les mêmes pour chaque piste.
        box.addView(label(state + " · " + countLine(tracks.size, "piste", "pistes") + " · " + size + " · ↓ " + formatSpeed(tracks.maxOf { it.second.downRate }) + " · ↑ " + formatSpeed(tracks.maxOf { it.second.upRate }), 12f, Ui.MUTED).apply { setPadding(0, dp(6), 0, 0) })
        val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(10), 0, 0) }
        buttons.addView(chip("Écouter", true) {
            startActivity(Intent(this, VodHomeActivity::class.java).putExtra(VodHomeActivity.EXTRA_TAB, "musique").putExtra(VodHomeActivity.EXTRA_ALBUM, tracks.first().first.torrentId)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK))
        })
        buttons.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        buttons.addView(chip(if (off) "Reprendre" else "Arrêter", false) { act { for (id in ids) if (off) svc.resume(id) else svc.pause(id, true) } })
        buttons.addView(View(this), LinearLayout.LayoutParams(dp(8), 1))
        buttons.addView(chip("Supprimer", false) {
            AlertDialog.Builder(this).setTitle("Supprimer ?").setMessage("Arrêter le partage de « $name » (" + countLine(tracks.size, "piste", "pistes") + ") ?")
                .setPositiveButton("Supprimer les fichiers") { _, _ ->
                    if (RadioService.music?.album?.id == tracks.first().first.torrentId) RadioService.stop(this)
                    act { svc.removeAll(ids, true) }
                }
                .setNeutralButton("Garder les fichiers") { _, _ -> act { svc.removeAll(ids, false) } }
                .setNegativeButton("Annuler", null).show()
        })
        box.addView(buttons)
        return box
    }

    companion object { const val EXTRA_NO_REDIRECT = "noRedirect" }
}
