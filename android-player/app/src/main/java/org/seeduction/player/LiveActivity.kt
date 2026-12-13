package org.seeduction.player

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout

/**
 * Le direct : reçoit le lien seeduction://live/<jeton> de la page « Canadiens en direct » du site, échange le jeton contre l'adresse du flux sur le relais, et le lit dans VLC
 * avec le son et l'image d'origine (AC3, E-AC3, 5.1… que le navigateur ne lit pas), toutes les pistes audio au choix. Aucun téléchargement ni partage : c'est un flux.
 */
class LiveActivity : AppCompatActivity() {
    private var libVlc: LibVLC? = null
    private var player: MediaPlayer? = null

    private lateinit var video: VLCVideoLayout
    private lateinit var bar: View
    private lateinit var loading: View
    private lateinit var loadingText: TextView
    private lateinit var loadingSub: TextView
    private lateinit var spinner: View
    private lateinit var retry: TextView
    private lateinit var bufferSpinner: View
    private lateinit var titleText: TextView
    private lateinit var toast: TextView

    private var job: Job? = null
    private var hideJob: Job? = null
    private var scaleIndex = 0
    private val scales = listOf(MediaPlayer.ScaleType.SURFACE_BEST_FIT, MediaPlayer.ScaleType.SURFACE_FIT_SCREEN, MediaPlayer.ScaleType.SURFACE_FILL, MediaPlayer.ScaleType.SURFACE_16_9, MediaPlayer.ScaleType.SURFACE_4_3)

    /** Adresse du direct sur le relais : sert aux nouvelles tentatives sans redemander un jeton (il n'est valable qu'une fois). */
    private var playbackUrl: String? = null
    private var retries = 0
    /** Une reprise est un fichier terminé : EndReached est normal et ne doit pas relancer le direct. */
    private var archiveMode = false

    // Mode match (section Hockey) : on suit le site et la salle d'attente démarre la diffusion toute seule. Rien n'est ajouté sur l'image : le relais y écrit déjà le pointage.
    private var matchJob: Job? = null
    private var match = false
    private var matchId = 0L
    private var hockey: HockeyData? = null
    private var offAirCount = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        RadioService.stop(this)
        setContentView(R.layout.activity_live)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        video = findViewById(R.id.video); bar = findViewById(R.id.bar); loading = findViewById(R.id.loading)
        loadingText = findViewById(R.id.loadingText); loadingSub = findViewById(R.id.loadingSub); spinner = findViewById<View>(R.id.spinner); retry = findViewById(R.id.retry)
        bufferSpinner = findViewById<View>(R.id.bufferSpinner); titleText = findViewById(R.id.title); toast = findViewById(R.id.toast)
        listOf(R.id.back, R.id.audio, R.id.aspect, R.id.transfer).forEach { findViewById<View>(it).isFocusable = true; findViewById<View>(it).tvFocus(4f) }
        retry.isFocusable = true; retry.tvFocus(4f)
        hideSystemBars()

        findViewById<View>(R.id.back).setOnClickListener { finish() }
        retry.setOnClickListener { finish() }
        findViewById<View>(R.id.audio).setOnClickListener { chooseAudio() }
        findViewById<View>(R.id.transfer).setOnClickListener { chooseTransferTarget() }
        findViewById<View>(R.id.aspect).setOnClickListener {
            scaleIndex = (scaleIndex + 1) % scales.size
            player?.videoScale = scales[scaleIndex]
            flash(listOf("Ajusté", "Plein écran", "Étiré", "16:9", "4:3")[scaleIndex])
        }
        val gestures = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean { toggleBar(); return true }
        })
        video.setOnTouchListener { _, ev -> gestures.onTouchEvent(ev); true }
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun hideSystemBars() {
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) hideSystemBars() }

    private fun handleIntent(i: Intent) {
        matchJob?.cancel(); matchJob = null
        if (Prefs(this).kids) { showError("Le direct n'est pas offert à ce profil."); return }
        match = i.action == ACTION_MATCH
        archiveMode = false
        findViewById<View>(R.id.transfer).visibility = View.VISIBLE
        hockey = null; offAirCount = 0
        // mode match : la salle d'attente reste lisible par-dessus la dernière image d'un direct terminé
        loading.setBackgroundColor(if (match) android.graphics.Color.parseColor("#E606080F") else android.graphics.Color.TRANSPARENT)
        if (match) { startMatch(i.getLongExtra(EXTRA_GAME, 0)); return }
        val archiveUrl = i.getStringExtra(EXTRA_ARCHIVE_URL)
        if (!archiveUrl.isNullOrBlank() && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(archiveUrl)) {
            job?.cancel()
            releasePlayer()
            archiveMode = true
            findViewById<View>(R.id.transfer).visibility = View.GONE
            retries = 0
            playbackUrl = archiveUrl
            titleText.text = "▶ " + (i.getStringExtra(EXTRA_ARCHIVE_TITLE) ?: "Reprise")
            showLoading("Ouverture de la reprise…", "")
            job = lifecycleScope.launch {
                setLoading("Lecture de la reprise…", "Tu peux avancer, reculer ou mettre en pause.")
                start(archiveUrl)
            }
            return
        }
        val token = if (i.action == Intent.ACTION_VIEW) liveTokenOf(i.dataString) else null
        if (token == null) { showError("Aucun direct à ouvrir : touche « Ouvrir dans le lecteur Seeduction » sur la page « Canadiens en direct » du site."); return }
        job?.cancel()
        releasePlayer()
        retries = 0
        showLoading("Ouverture du direct…", "")
        job = lifecycleScope.launch {
            try {
                val live = SiteApi.live(token)
                playbackUrl = live.playbackUrl
                titleText.text = "🔴 " + live.title
                setLoading("Connexion au direct…", "La première connexion peut prendre quelques secondes.")
                start(live.playbackUrl)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("direct impossible : " + e.message)
                showError(userMessage(e))
            }
        }
    }

    private fun start(url: String) {
        releasePlayer()
        // Réseau : mémoire tampon de quelques secondes (un direct n'est jamais « chargé d'avance »), reconnexion automatique.
        val vlc = LibVLC(this, arrayListOf("--http-reconnect", "--network-caching=4000", "--live-caching=4000"))
        libVlc = vlc
        val mp = MediaPlayer(vlc)
        player = mp
        mp.attachViews(video, null, false, false)
        mp.videoScale = scales[scaleIndex]
        mp.setEventListener { ev -> runOnUiThread { onVlcEvent(ev) } }
        val media = Media(vlc, Uri.parse(url))
        media.setHWDecoderEnabled(true, false)
        mp.media = media
        media.release()
        mp.play()
        Journal.log("direct : VLC lancé")
    }

    private fun onVlcEvent(ev: MediaPlayer.Event) {
        when (ev.type) {
            MediaPlayer.Event.Playing -> { loading.visibility = View.GONE; bufferSpinner.visibility = View.GONE; retries = 0; showBar() }
            MediaPlayer.Event.Buffering -> bufferSpinner.visibility = if (ev.buffering < 100f && loading.visibility != View.VISIBLE) View.VISIBLE else View.GONE
            // Le relais met quelques secondes à se connecter au premier spectateur, et une coupure passagère est normale : on réessaie avant d'abandonner.
            MediaPlayer.Event.EncounteredError -> retry()
            MediaPlayer.Event.EndReached -> if (archiveMode) {
                playbackUrl = null
                showError("La reprise est terminée.")
            } else retry()
        }
    }

    private fun retry() {
        val url = playbackUrl ?: return
        if (retries >= MAX_RETRIES) {
            if (archiveMode) {
                showError("Impossible de lire cette reprise. Vérifie ta connexion et réessaie depuis l'onglet Reprises.")
                return
            }
            if (match) {
                // La salle d'attente reprend : la diffusion repartira dès que le site l'annonce.
                releasePlayer(); playbackUrl = null; retries = 0
                showLoading("Connexion au direct perdue", "Nouvelle tentative dès que la diffusion revient.")
                return
            }
            showError("Le direct n'est plus disponible (terminé ou interrompu). Reviens sur la page « Canadiens en direct » du site pour voir la suite du programme.")
            return
        }
        retries++
        showLoading("Reconnexion au direct…", "Tentative $retries sur $MAX_RETRIES")
        job?.cancel()
        job = lifecycleScope.launch { delay(3000); start(url) }
    }

    // ------------------------------------------------------------------ commandes

    private fun toggleBar() { if (bar.visibility == View.VISIBLE) bar.visibility = View.GONE else showBar() }

    private fun showBar() {
        bar.visibility = View.VISIBLE
        hideJob?.cancel()
        hideJob = lifecycleScope.launch { delay(4000); bar.visibility = View.GONE }
    }

    /** Transférer le direct : on liste les autres appareils joignables du compte ; celui qu'on choisit ouvre le match (comme le bouton du site) et cet écran se ferme. */
    private fun chooseTransferTarget() {
        val token = Prefs(this).vodToken
        if (token == null) { flash("Connecte d'abord Seeduction TV à ton compte"); return }
        lifecycleScope.launch {
            val others = try { VodApi.devices(token, Prefs(this@LiveActivity).deviceKey).filter { it.online && !it.self } }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { flash(userMessage(e)); return@launch }
            if (others.isEmpty()) {
                android.widget.Toast.makeText(this@LiveActivity, "Aucun autre appareil joignable : ouvre Seeduction TV sur l'appareil où continuer.", android.widget.Toast.LENGTH_LONG).show()
                return@launch
            }
            val names = others.map { (if (it.kind == "tv") "📺 " else "📱 ") + it.label }.toTypedArray()
            AlertDialog.Builder(this@LiveActivity)
                .setTitle("Continuer sur…")
                .setItems(names) { _, which ->
                    val target = others[which]
                    lifecycleScope.launch {
                        try {
                            VodApi.transferLive(token, target.id)
                            android.widget.Toast.makeText(this@LiveActivity, "Direct transféré sur « ${target.label} »", android.widget.Toast.LENGTH_LONG).show()
                            finish()
                        } catch (e: CancellationException) { throw e }
                        catch (e: Exception) { flash(userMessage(e)) }
                    }
                }
                .setNegativeButton("Annuler", null)
                .show()
        }
    }

    private fun chooseAudio() {
        val mp = player ?: return
        val tracks = mp.audioTracks ?: emptyArray()
        if (tracks.isEmpty()) { flash("Aucune piste audio détectée"); return }
        val names = tracks.map { it.name ?: ("Piste " + it.id) }.toTypedArray()
        val checked = tracks.indexOfFirst { it.id == mp.audioTrack }.coerceAtLeast(0)
        AlertDialog.Builder(this)
            .setTitle("Piste audio")
            .setSingleChoiceItems(names, checked) { d, which -> mp.audioTrack = tracks[which].id; d.dismiss() }
            .setNegativeButton("Fermer", null)
            .show()
    }

    private fun flash(text: String) {
        toast.text = text; toast.visibility = View.VISIBLE
        toast.removeCallbacks(hideToast); toast.postDelayed(hideToast, 1200)
    }
    private val hideToast = Runnable { toast.visibility = View.GONE }

    private fun showLoading(text: String, sub: String) {
        loading.visibility = View.VISIBLE; spinner.visibility = View.VISIBLE; retry.visibility = View.GONE
        loadingText.text = text; loadingSub.text = sub
    }
    private fun setLoading(text: String, sub: String) { loadingText.text = text; loadingSub.text = sub }

    private fun showError(message: String) {
        loading.visibility = View.VISIBLE; spinner.visibility = View.GONE; retry.visibility = View.VISIBLE
        loadingText.text = message; loadingSub.text = ""
    }

    private fun releasePlayer() {
        try { player?.stop(); player?.detachViews(); player?.release() } catch (_: Exception) { /* déjà libéré */ }
        try { libVlc?.release() } catch (_: Exception) { /* déjà libéré */ }
        player = null; libVlc = null
    }

    override fun onStop() {
        super.onStop()
        player?.pause() // on ne garde pas un direct en lecture en arrière-plan
    }

    override fun onStart() {
        super.onStart()
        // Retour à l'écran : un direct mis en pause est périmé, on se reconnecte au présent.
        val url = playbackUrl
        if (player != null && url != null) start(url)
    }

    // ------------------------------------------------------------------ mode match

    private fun startMatch(gameId: Long) {
        job?.cancel()
        releasePlayer()
        playbackUrl = null; retries = 0; matchId = gameId
        val token = Prefs(this).vodToken
        if (token == null) { showError("Connecte d'abord Seeduction TV à ton compte, puis rouvre le match."); return }
        titleText.text = "🏒 Match"
        showLoading("Match des Canadiens", "Chargement…")
        matchJob = lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                var next = 0L
                while (isActive) {
                    if (android.os.SystemClock.elapsedRealtime() >= next) {
                        try {
                            onHockey(HockeyApi.load(token))
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            Journal.log("match : " + e.message)
                            if (hockey == null && player == null) showLoading("Match des Canadiens", userMessage(e))
                        }
                        val busy = player != null || hockey?.featured?.state == "LIVE"
                        next = android.os.SystemClock.elapsedRealtime() + if (busy) 5_000 else 10_000
                    }
                    matchTick()
                    delay(1_000)
                }
            }
        }
    }

    /** Le match suivi : celui qu'on a demandé, sinon celui du moment. */
    private fun gameOf(d: HockeyData): HockeyGame? =
        if (matchId == 0L) d.featured else d.featured?.takeIf { it.id == matchId } ?: (d.upcoming + d.past).firstOrNull { it.id == matchId } ?: d.featured

    private fun onHockey(d: HockeyData) {
        hockey = d
        if (!d.enabled) { releasePlayer(); playbackUrl = null; showError("Les matchs ne sont pas offerts sur le site en ce moment."); return }
        val now = System.currentTimeMillis()
        val g = gameOf(d)
        if (g != null) titleText.text = "🏒 " + matchup(g)
        val url = d.direct.playbackUrl
        val ours = d.direct.live && url != null && (matchId == 0L || g == null || directIsFor(g, d.direct, d.siteNow(now)))
        if (ours) {
            offAirCount = 0
            if (url != playbackUrl || player == null) {
                playbackUrl = url; retries = 0
                if (g == null) titleText.text = "🔴 " + d.direct.title
                showLoading("Connexion au direct…", "La première connexion peut prendre quelques secondes.")
                start(url!!)
            }
        } else if (player != null && !d.direct.live && ++offAirCount >= 2) {
            // deux réponses de suite : la diffusion est bien terminée
            releasePlayer(); playbackUrl = null
        }
    }

    /** Chaque seconde : la salle d'attente (décompte) tant qu'il n'y a pas d'image. */
    private fun matchTick() {
        val d = hockey ?: return
        if (d.enabled && player == null) waitingRoom(d, System.currentTimeMillis())
    }

    private fun waitingRoom(d: HockeyData, now: Long) {
        val g = gameOf(d)
        if (g == null) { showLoading("Aucune diffusion en ce moment", "Cet écran démarrera tout seul quand le direct commencera."); return }
        val start = g.startMs - d.skewMs
        val score = "${g.away.name} ${g.away.score ?: 0}  –  ${g.home.score ?: 0} ${g.home.name}"
        val sub = when {
            g.state == "FINAL" -> (g.outcome ?: "Final") + "\n" + score
            g.state == "PPD" -> "Match reporté."
            !g.broadcast -> "Aucune diffusion prévue sur Seeduction pour ce match.\n" +
                if (g.state == "LIVE") score else "Mise au jeu " + gameDay(start) + " à " + gameTime(start)
            g.state == "LIVE" -> score + "\nEn attente de la diffusion : elle démarrera toute seule."
            else -> "Mise au jeu " + countdownText(g.startMs - d.siteNow(now)) + "\n" + gameDay(start) + " à " + gameTime(start) + "\nLa diffusion démarrera toute seule : tu peux rester ici."
        }
        val over = g.state == "FINAL" || g.state == "PPD" || !g.broadcast
        loading.visibility = View.VISIBLE; spinner.visibility = if (over) View.GONE else View.VISIBLE; retry.visibility = if (over) View.VISIBLE else View.GONE
        bufferSpinner.visibility = View.GONE
        loadingText.text = matchup(g); loadingSub.text = sub
    }

    /** À la télécommande : OK, haut ou menu font apparaître les commandes. */
    override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent): Boolean {
        val opens = keyCode == android.view.KeyEvent.KEYCODE_DPAD_CENTER || keyCode == android.view.KeyEvent.KEYCODE_ENTER || keyCode == android.view.KeyEvent.KEYCODE_DPAD_UP || keyCode == android.view.KeyEvent.KEYCODE_MENU
        if (opens && bar.visibility != View.VISIBLE && retry.visibility != View.VISIBLE) {
            showBar()
            findViewById<View>(R.id.audio).requestFocus()
            return true
        }
        if (bar.visibility == View.VISIBLE) showBar() // chaque touche garde la barre ouverte
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        job?.cancel()
        releasePlayer()
        super.onDestroy()
    }

    companion object {
        private const val MAX_RETRIES = 6
        const val ACTION_MATCH = "org.seeduction.player.MATCH"
        const val EXTRA_GAME = "game"
        const val EXTRA_ARCHIVE_URL = "archiveUrl"
        const val EXTRA_ARCHIVE_TITLE = "archiveTitle"
    }
}
