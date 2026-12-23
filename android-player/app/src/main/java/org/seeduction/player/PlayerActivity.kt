package org.seeduction.player

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.view.GestureDetector
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.ProgressBar
import android.widget.Toast
import android.widget.SeekBar
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.util.VLCVideoLayout
import java.io.File
import kotlin.coroutines.resume

/**
 * Le lecteur : reçoit le lien seeduction://stream/<jeton> du site, échange le jeton contre le .torrent du membre, télécharge le fichier dans l'ordre (le moteur du service), puis le lit avec VLC
 * (tous les formats, toutes les pistes audio et les sous-titres). Il signale « en train de regarder » et la position au site, comme le lecteur Windows.
 */
class PlayerActivity : AppCompatActivity() {
    private var service: TorrentService? = null
    private var connection: ServiceConnection? = null
    private var libVlc: LibVLC? = null
    private var player: MediaPlayer? = null

    private lateinit var video: VLCVideoLayout
    private lateinit var controls: View
    private lateinit var loading: View
    private lateinit var loadingText: TextView
    private lateinit var loadingSub: TextView
    private lateinit var spinner: View
    private lateinit var retry: TextView
    private lateinit var bufferSpinner: View
    private lateinit var seek: SeekBar
    private lateinit var timeText: TextView
    private lateinit var titleText: TextView
    private lateinit var statsText: TextView
    private lateinit var playPause: ImageView
    private lateinit var loadBar: ProgressBar
    private lateinit var loadTitle: TextView
    private lateinit var bgCover: ImageView
    private lateinit var seekToast: TextView

    private var info: SessionInfo? = null
    // Lecture qui bloque : où on en est, et l'écran qui l'explique
    private var resumeAt = 0
    private var audioChosen = false
    private var knownDuration = 0
    /** Position venue d'une autre version : (position, durée d'origine), convertie dès que la durée de celle-ci est connue. */
    private var convertFrom: Pair<Int, Int>? = null
    private var buffering = false
    private var lastPosMs = 0L
    private var troubleJob: Job? = null
    private var troubleDialog: android.app.Dialog? = null
    private var troubleQuietUntil = 0L
    /** Relances après une coupure sans lecture fluide entre-temps : au-delà de trois, le problème n'est pas la connexion. */
    private var restarts = 0
    private var loadJob: Job? = null
    private var tickJob: Job? = null
    private var hideJob: Job? = null
    private var lastEntryId: String? = null
    /** Regardé jusqu'au bout (le fichier reste alors téléchargé et partagé) ; sinon, quitter la lecture arrête son téléchargement. */
    private var watchedToEnd = false
    /** La lecture est confiée à une autre application vidéo : elle lit encore le flux, on ne coupe rien. */
    private var external = false
    /** Ce qui distingue cet écran de lecture des autres auprès du service. */
    private val owner = System.identityHashCode(this)

    /** Fin de la lecture en cours (sortie, épisode suivant) : arrête le téléchargement de ce qui n'a pas été regardé en entier. */
    private fun closeCurrent() {
        val id = lastEntryId ?: return
        if (!external) { service?.endPlayback(id, watchedToEnd, owner); service?.playerClosed(id, owner) }
        watchedToEnd = false
        lastEntryId = null
    }
    private var userSeeking = false
    /** Pause décidée par l'application (réserve épuisée) : reprise automatique quand la mémoire tampon est confortable. */
    private var smartPaused = false
    private var quickBuffer = true
    /** Moment du dernier « lecture » du membre (la pause automatique lui laisse un délai) et dernière avance mesurée, en secondes, pour les statistiques. */
    private var userPlayAt = 0L
    private var aheadSecondsShown = Double.POSITIVE_INFINITY
    private var lastFocusAt = 0L
    private var lastHoleAt = 0L
    /** Ce qui manque devant la lecture quand la réserve est courte (affiché sous les statistiques), sinon null. */
    private var holeShown: String? = null
    private var lengthMs = 0L
    private var skip: SkipSegments? = null
    // Chapitres du fichier : traits sur la barre, bande « Chapitres », aperçu pendant qu'on cherche un moment
    private var chapters: List<Chapter> = emptyList()
    private var chapterFolder: File? = null
    private var chapterMarks: ChapterMarks? = null
    private val chapterShotsTried = mutableSetOf<Int>()
    private var chapterPeek: LinearLayout? = null
    private var chapterPeekIndex = -1
    private val hidePeek = Runnable { chapterPeek?.visibility = View.GONE; chapterPeekIndex = -1 }
    private lateinit var skipBtn: TextView
    private var skipMode = 0 // 0 : aucun bouton, 1 : « Passer l'intro », 2 : « Passer le générique », 3 : « Avancer de 90 s » (aucun repère d'intro connu)
    /** Réglage « Passer automatiquement les intros » (lu au début de chaque lecture) ; `autoSkipped` : déjà fait pour cette lecture. */
    private var autoSkipIntro = false
    private var autoSkipped = false
    private var scaleIndex = 0
    /** Épisode de série : le lecteur propose le bon épisode suivant (jamais en sauter un) ; `scope` : « all », « season » ou vide. */
    private var series = false
    private var scope = ""
    private var showTitle = ""
    private var showSub = ""
    private var curSeason: Int? = null
    private var pendingNext: NextResult? = null
    /** La carte « épisode suivant » / « ça pourrait te plaire », offerte au début du générique (voir EndOffer). */
    private val endOffer by lazy { EndOffer(this, findViewById<View>(R.id.nextBanner).parent as ViewGroup, { r -> playNextRef(r) }, { item -> openItem(item) }) }
    private var nextJob: Job? = null
    private var rate = 1f
    private var brightness = -1f
    private val scales = listOf(MediaPlayer.ScaleType.SURFACE_BEST_FIT, MediaPlayer.ScaleType.SURFACE_FIT_SCREEN, MediaPlayer.ScaleType.SURFACE_FILL, MediaPlayer.ScaleType.SURFACE_16_9, MediaPlayer.ScaleType.SURFACE_4_3)

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* sans réponse : le partage marche, seule la notification manque */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        RadioService.stop(this) // la radio se tait dès qu'une vidéo démarre
        RemotePlay.dismiss(this) // lecture lancée depuis le site : la notification n'a plus lieu d'être
        setContentView(R.layout.activity_player)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        video = findViewById(R.id.video); controls = findViewById(R.id.controls); loading = findViewById(R.id.loading)
        loadingText = findViewById(R.id.loadingText); loadingSub = findViewById(R.id.loadingSub); spinner = findViewById<View>(R.id.spinner); retry = findViewById(R.id.retry)
        bufferSpinner = findViewById<View>(R.id.bufferSpinner); seek = findViewById(R.id.seek); timeText = findViewById(R.id.time); titleText = findViewById(R.id.title)
        statsText = findViewById(R.id.stats); playPause = findViewById(R.id.playPause); seekToast = findViewById(R.id.seekToast)
        loadBar = findViewById(R.id.loadBar); loadTitle = findViewById(R.id.loadTitle); bgCover = findViewById(R.id.bgCover)
        // « Passer l'intro » / « Passer le générique » : un bouton « ultra net » en bas à droite, au-dessus des commandes
        skipBtn = TextView(this).apply {
            isAllCaps = true; letterSpacing = 0.06f; textSize = 13f; setTextColor(Ui.GOLD2); typeface = Ui.bold; visibility = View.GONE; elevation = dpf(8f)
            setPadding(dp(20), dp(11), dp(18), dp(11)); background = sharpGlass(Ui.GOLD, 3f, 0.32f)
            isClickable = true; isFocusable = true; setOnClickListener { skipNow() }; tvFocus(3f)
        }
        findViewById<android.widget.FrameLayout>(R.id.root).addView(skipBtn, android.widget.FrameLayout.LayoutParams(android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.END or android.view.Gravity.BOTTOM).apply { setMargins(0, 0, dp(28), dp(112)) })
        hideSystemBars()

        findViewById<View>(R.id.back).setOnClickListener { finish() }
        // Télécommande : chaque commande reçoit le focus (anneau doré) ; la barre bouge par pas de 1 %.
        listOf(R.id.back, R.id.rewind, R.id.playPause, R.id.forward, R.id.audio, R.id.subs, R.id.aspect, R.id.next, R.id.transfer, R.id.retry, R.id.loadBack).forEach { findViewById<View>(it).tvFocus(12f) }
        findViewById<SeekBar>(R.id.seek).apply { keyProgressIncrement = 10; isFocusable = true; tvFocus(10f, 1f) }
        // Télécommande : la barre de défilement vient en premier, qu'on descende des boutons du centre ou qu'on remonte des boutons du bas.
        listOf(R.id.rewind, R.id.playPause, R.id.forward).forEach { findViewById<View>(it).nextFocusDownId = R.id.seek }
        listOf(R.id.chapters, R.id.audio, R.id.subs, R.id.aspect, R.id.next, R.id.transfer).forEach { findViewById<View>(it).nextFocusUpId = R.id.seek }
        seek.nextFocusUpId = R.id.playPause
        // « Passer l'intro » reste atteignable : à droite du bouton d'avance.
        skipBtn.id = View.generateViewId()
        findViewById<View>(R.id.forward).nextFocusRightId = skipBtn.id
        skipBtn.nextFocusLeftId = R.id.forward; skipBtn.nextFocusDownId = R.id.seek
        findViewById<View>(R.id.loadBack).setOnClickListener { finish() }
        retry.setOnClickListener { finish() }
        playPause.setOnClickListener { togglePause() }
        findViewById<View>(R.id.rewind).setOnClickListener { seekBy(-10_000) }
        findViewById<View>(R.id.forward).setOnClickListener { seekBy(10_000) }
        findViewById<View>(R.id.audio).setOnClickListener { showTracksPanel() }
        findViewById<View>(R.id.chapters).apply {
            tvFocus(12f)
            setOnClickListener {
                val mp = player ?: return@setOnClickListener
                showChapterStrip(chapterFolder, chapters, chapterIndexAt(chapters.map { it.startMs }, mp.time)) { c -> player?.time = c.startMs; flash(c.name) }
            }
        }
        seek.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ -> chapterMarks?.setBounds(0, 0, v.width, v.height) }
        findViewById<View>(R.id.subs).setOnClickListener { chooseSpeed() }
        findViewById<View>(R.id.next).setOnClickListener { resolveNext(auto = false) }
        findViewById<View>(R.id.transfer).setOnClickListener { chooseTransferTarget() }
        listOf(R.id.voteUp, R.id.voteDown).forEach { findViewById<View>(it).tvFocus(8f) }
        findViewById<View>(R.id.nextNow).apply { tvFocus(8f); setOnClickListener { pendingNext?.let { nextJob?.cancel(); playNextRef(it) } } }
        findViewById<View>(R.id.nextCancel).apply { tvFocus(8f); setOnClickListener { nextJob?.cancel(); findViewById<View>(R.id.nextBanner).visibility = View.GONE; finish() } }
        findViewById<View>(R.id.aspect).setOnClickListener {
            scaleIndex = (scaleIndex + 1) % scales.size
            player?.videoScale = scales[scaleIndex]
            flash(listOf("Ajusté", "Plein écran", "Étiré", "16:9", "4:3")[scaleIndex])
        }
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                if (fromUser && lengthMs > 0) {
                    val at = progress * lengthMs / 1000
                    timeText.text = timeLine(at)
                    peekChapter(at, progress / 1000f)
                }
                // Au clavier ou à la télécommande (pas de toucher) : on avance tout de suite.
                if (fromUser && !userSeeking && lengthMs > 0) { player?.time = progress.toLong() * lengthMs / 1000; showControls() }
            }
            override fun onStartTrackingTouch(sb: SeekBar?) { userSeeking = true; showControls() }
            override fun onStopTrackingTouch(sb: SeekBar?) {
                userSeeking = false
                hidePeek.run()
                if (lengthMs > 0) player?.time = (seek.progress.toLong() * lengthMs / 1000)
                showControls()
            }
        })

        val gestures = GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true
            override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
                if (e1 == null || Math.abs(dy) < Math.abs(dx) || video.height <= 0) return false
                val frac = dy / video.height
                if (e1.x < video.width / 2f) {
                    val cur = if (brightness >= 0) brightness else (window.attributes.screenBrightness.takeIf { it >= 0 } ?: 0.5f)
                    brightness = (cur + frac).coerceIn(0.02f, 1f)
                    window.attributes = window.attributes.also { it.screenBrightness = brightness }
                    flash("☀ " + (brightness * 100).toInt() + " %")
                } else {
                    val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                    val v = (am.getStreamVolume(AudioManager.STREAM_MUSIC) + Math.round(frac * max * 1.4f)).coerceIn(0, max)
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, v, 0)
                    flash("🔊 $v / $max")
                }
                return true
            }
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean { toggleControls(); return true }
            override fun onDoubleTap(e: MotionEvent): Boolean {
                val w = video.width.coerceAtLeast(1)
                when {
                    e.x < w / 3f -> seekBy(-10_000)
                    e.x > w * 2f / 3f -> seekBy(10_000)
                    else -> togglePause()
                }
                return true
            }
        })
        video.setOnTouchListener { _, ev -> gestures.onTouchEvent(ev); true }

        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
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

    // ------------------------------------------------------------------ démarrage d'une lecture

    private fun handleIntent(i: Intent) {
        // Profil pour enfants : un lien du site contournerait le filtre (il porte déjà le torrent) ; seule la lecture lancée dans l'application passe.
        if (i.action == Intent.ACTION_VIEW && Prefs(this).kids) { showError("Ce profil ne peut pas ouvrir un lien du site. Choisis le titre dans l'application."); return }
        val token = i.getStringExtra(EXTRA_TOKEN) ?: if (i.action == Intent.ACTION_VIEW) i.data?.lastPathSegment else null
        val existing = i.getStringExtra(EXTRA_SESSION)
        series = i.getBooleanExtra(EXTRA_SERIES, false)
        scope = i.getStringExtra(EXTRA_SCOPE) ?: ""
        showTitle = i.getStringExtra(EXTRA_TITLE) ?: ""
        showSub = i.getStringExtra(EXTRA_SUB) ?: ""
        curSeason = i.getIntExtra(EXTRA_SEASON, -1).takeIf { it >= 0 }
        pendingNext = null
        // Épisode enchaîné ou lecture lancée depuis le site : on ne demande rien, on continue.
        val ask = i.getBooleanExtra(EXTRA_ASK, true)
        // Changement de version : on repart au même moment, sans redemander.
        val forced = i.getIntExtra(EXTRA_START, -1).takeIf { it >= 0 }
        val forcedDuration = i.getIntExtra(EXTRA_OLD_DURATION, 0)
        findViewById<View>(R.id.next).visibility = if (series) View.VISIBLE else View.GONE
        findViewById<View>(R.id.nextBanner).visibility = View.GONE; findViewById<View>(R.id.voteBox).visibility = View.GONE; nextJob?.cancel(); endOffer.reset()
        if (token == null && existing == null) { showError("Aucune lecture à ouvrir : clique sur « Ouvrir dans le lecteur Seeduction » depuis le site."); return }
        loadJob?.cancel()
        releasePlayer()
        closeCurrent()
        resumeAt = 0; knownDuration = 0; convertFrom = null; lengthMs = 0L; lastPosMs = 0L; troubleQuietUntil = 0L; restarts = 0
        showLoading(if (token != null) "Connexion à Seeduction…" else "Ouverture…", "")
        loadJob = lifecycleScope.launch {
            try {
                val svc = ensureService()
                val entryInfo: SessionInfo = if (token != null) {
                    val play = SiteApi.session(token)
                    setLoading("Préparation du téléchargement…", showTitle)
                    withContext(Dispatchers.IO) { svc.addSession(play, owner) }
                } else withContext(Dispatchers.IO) { svc.open(existing!!, owner) } ?: throw IllegalStateException("Cette lecture n'existe plus : relance-la depuis Seeduction.")
                info = entryInfo
                lastEntryId = entryInfo.id
                // Jamais le nom de la release : le titre du catalogue (et « Saison 1 · Épisode 5 »), sinon un nom nettoyé.
                val pretty = if (showTitle.isNotEmpty()) (if (showSub.isNotEmpty()) "$showTitle · $showSub" else showTitle) else entryInfo.label ?: prettyTitle(entryInfo.name)
                if (showTitle.isNotEmpty() && !entryInfo.adult) entryInfo.label = pretty
                titleText.text = pretty; loadTitle.text = pretty
                Images.load(bgCover, entryInfo.coverImage, 900)
                withContext(Dispatchers.IO) { svc.resume(entryInfo.id) }
                // Une lecture déjà commencée : continuer, ou revoir du début (le téléchargement, lui, continue pendant qu'on choisit).
                var start = forced ?: startPosition(entryInfo)
                if (forced != null) {
                    Prefs(this@PlayerActivity).savePosition(entryInfo.torrentId, entryInfo.fileIndex, forced)
                    if (forcedDuration > 0) convertFrom = forced to forcedDuration
                }
                resumeAt = start
                // Reprise en cours de film : le téléchargement vise l'endroit où l'on en est, pas le début du fichier (pendant qu'on choisit, aussi).
                suspend fun aim(at: Int) { val total = convertFrom?.second ?: knownDuration; val f = if (at > 30 && total > 0) at.toDouble() / total else 0.0; withContext(Dispatchers.IO) { svc.aimAt(entryInfo.id, f) } }
                aim(start)
                if (ask && forced == null && start > 30) {
                    val choice = askResume(pretty, start)
                    if (choice == null) { finish(); return@launch }
                    if (choice == 0) Prefs(this@PlayerActivity).savePosition(entryInfo.torrentId, entryInfo.fileIndex, 0)
                    start = choice
                    resumeAt = choice
                    if (choice == 0) convertFrom = null
                    aim(start)
                }
                waitForBuffer(svc, entryInfo)
                // Réglage « Lecteur externe » : on confie la lecture à une autre application vidéo installée (le flux est prêt) ; sans application, on lit ici.
                if (Prefs(this@PlayerActivity).playerMode == PlayerMode.EXTERNAL && launchExternal(svc, entryInfo)) return@launch
                startPlayback(svc, entryInfo, start)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("lecture impossible : " + e.message)
                showError(userMessage(e))
            }
        }
    }

    private suspend fun ensureService(): TorrentService {
        service?.let { return it }
        val intent = Intent(this, TorrentService::class.java)
        ContextCompat.startForegroundService(this, intent)
        return suspendCancellableCoroutine { cont ->
            val conn = object : ServiceConnection {
                override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                    val s = (binder as TorrentService.LocalBinder).service
                    service = s
                    if (cont.isActive) cont.resume(s)
                }
                override fun onServiceDisconnected(name: ComponentName?) { service = null }
            }
            connection = conn
            bindService(intent, conn, Context.BIND_AUTO_CREATE)
            cont.invokeOnCancellation { try { unbindService(conn) } catch (_: Exception) { /* déjà détaché */ } }
        }
    }

    /** Attend le début du fichier (et sa fin, où se trouve souvent l'index) : la lecture démarre ensuite sans à-coups. */
    private suspend fun waitForBuffer(svc: TorrentService, info: SessionInfo) {
        val t0 = System.currentTimeMillis()
        var since = t0
        var from = withContext(Dispatchers.Default) { svc.stats(info.id) }?.progress ?: 0f
        while (true) {
            val ready = withContext(Dispatchers.Default) { svc.prebuffer(info.id) }
            val st = withContext(Dispatchers.Default) { svc.stats(info.id) }
            val waited = (System.currentTimeMillis() - t0) / 1000
            if (ready >= 0.999f || (waited > 90 && ready >= 0.5f)) { dismissTrouble(); return }
            val percent = (ready * 100).toInt()
            loadBar.visibility = View.VISIBLE; loadBar.progress = percent
            val receiving = (st?.downRate ?: 0) > 0
            setLoading(
                if (!receiving && waited > 8) "Recherche en cours…" else "Mise en mémoire tampon… $percent %",
                if (receiving) "↓ " + formatSpeed(st?.downRate ?: 0) else if (waited > 8) "Connexion… " + (svc.entry(info.id)?.handle?.let { svc.engine.waitingDetail(it) } ?: "") else "Connexion…",
            )
            // Longtemps sans être prêt : on cherche pourquoi (puis de nouveau toutes les 45 secondes).
            val elapsed = (System.currentTimeMillis() - since) / 1000
            if (elapsed >= TROUBLE_LOADING_S && st != null) {
                logState(svc, info)
                checkTrouble(info, (st.progress - from).coerceAtLeast(0f) * st.fileSize, elapsed)
                since = System.currentTimeMillis(); from = st.progress
            }
            delay(500)
        }
    }

    /** L'état du moteur dans le journal (pour le dépannage), jamais à l'écran. */
    private fun logState(svc: TorrentService, info: SessionInfo) {
        val h = svc.entry(info.id)?.handle ?: return
        val st = try { h.status() } catch (_: Exception) { null }
        val lines = mutableListOf<String>()
        if (st != null) lines.add("État : " + st.state().name + " · pairs connus : " + st.listPeers() + " · seeders vus : " + st.listSeeds())
        lines.addAll(svc.engine.trackerLines(h))
        lines.add("pairs : " + svc.engine.peerSummary(h))
        lines.addAll(svc.engine.recentEvents(2))
        Journal.log("diagnostic : " + lines.joinToString(" | "))
    }

    // ------------------------------------------------------------------ quand ça bloque

    private fun currentPosition(): Int = (lastPosMs / 1000).toInt().takeIf { it > 0 } ?: resumeAt

    private fun dismissTrouble() {
        troubleJob?.cancel(); troubleJob = null
        troubleDialog?.dismiss(); troubleDialog = null
    }

    /** Une seule vérification à la fois : l'extérieur d'abord, puis une demande au site, puis un écran en mots simples. La lecture, elle, continue d'essayer derrière. */
    private fun checkTrouble(info: SessionInfo, receivedBytes: Float, seconds: Long) {
        if (troubleJob?.isActive == true || troubleDialog != null || System.currentTimeMillis() < troubleQuietUntil) return
        if (info.completedAt > 0 || !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        val prefs = Prefs(this)
        troubleJob = lifecycleScope.launch {
            val token = prefs.vodToken
            // Le site qui répond prouve que la connexion marche : le test vers un serveur extérieur ne doit pas annoncer « connexion coupée » à tort.
            var site: Alternatives? = null
            if (token != null && info.torrentId != null) {
                site = try {
                    VodApi.alternatives(token, info.torrentId, info.fileIndex)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: java.io.IOException) {
                    null
                } catch (e: Exception) {
                    Journal.log("autres versions : " + e.message); Alternatives.UNKNOWN
                }
            }
            val internet = site != null || measurePing() != null
            if (site == null && internet) site = if (token == null || info.torrentId == null) Alternatives.UNKNOWN else null
            val receivingMbps = if (seconds > 0) receivedBytes * 8f / seconds / 1_000_000f else 0f
            val trouble = diagnose(internet, site, receivingMbps, prefs.speedMbps) ?: return@launch
            Journal.log("lecture bloquée : " + trouble.kind.name)
            showTrouble(info, trouble)
        }
    }

    /**
     * Avertit l'uploader tout seul quand la panne vient du partage : plus personne ne partage, ou le seul partageur est injoignable même par une connexion
     * directe depuis cet appareil. Le site confirme (un seul partageur, personne n'a réussi récemment) et n'envoie qu'une fois par jour ; `notice` le dit.
     */
    private fun warnSharer(info: SessionInfo, trouble: Trouble, notice: TextView) {
        val token = Prefs(this).vodToken ?: return
        val torrentId = info.torrentId ?: return
        val fromSharer = when (trouble.kind) {
            TroubleKind.NO_SEEDER -> true
            TroubleKind.UNREACHABLE -> service?.let { s -> s.entry(info.id)?.handle?.let { s.engine.seederUnreachable(it) } } == true
            else -> false
        }
        if (!fromSharer) return
        lifecycleScope.launch {
            val state = try {
                VodApi.stalled(token, torrentId)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("avis à l'uploader : " + e.message); return@launch
            }
            notice.text = when (state) {
                "sent" -> "L'uploader a été averti et un reseed est demandé."
                "already" -> "L'uploader a déjà été averti aujourd'hui."
                else -> return@launch
            }
            notice.visibility = View.VISIBLE
        }
    }

    private fun showTrouble(info: SessionInfo, trouble: Trouble) {
        if (isFinishing || isDestroyed) return
        val dialog = android.app.Dialog(this, android.R.style.Theme_Translucent_NoTitleBar_Fullscreen)
        fun close(quietMs: Long) { troubleQuietUntil = System.currentTimeMillis() + quietMs; troubleDialog = null; dialog.dismiss() }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(26), dp(22), dp(26), dp(24)); clipChildren = false; clipToPadding = false
            background = roundRect(Ui.SURFACE, dpf(14f), Ui.LINE, dp(1))
        }
        box.addView(TextView(this).apply { text = trouble.title; textSize = 20f; setTextColor(Ui.TEXT); typeface = Ui.black })
        box.addView(TextView(this).apply { text = trouble.detail; textSize = 13.5f; setTextColor(Ui.MUTED); setPadding(0, dp(6), 0, dp(18)) })
        val notice = TextView(this).apply { textSize = 12.5f; setTextColor(Ui.GOLD2); setPadding(0, 0, 0, dp(14)); visibility = View.GONE }
        box.addView(notice)
        warnSharer(info, trouble, notice)
        val buttons = mutableListOf<View>()
        // Le profil qui regarde par un lien du site n'a pas de catalogue : pas de changement de version.
        trouble.offer?.takeIf { Prefs(this).vodToken != null }?.let { offer ->
            buttons.add(pillButton(offerText(offer, currentPosition()), R.drawable.ic_play, true) { close(60_000); switchTo(offer) })
        }
        buttons.add(pillButton(if (trouble.retryable) "Réessayer" else "Attendre", R.drawable.ic_replay, buttons.isEmpty()) {
            close(if (trouble.retryable) 5_000 else 180_000)
            val svc = service
            if (svc != null) lifecycleScope.launch(Dispatchers.IO) { svc.resume(info.id) }
        })
        buttons.add(pillButton("Retour", null, false) { close(0); finish() })
        buttons.forEachIndexed { n, v -> box.addView(v, LinearLayout.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT).apply { if (n > 0) topMargin = dp(12) }) }
        val root = android.widget.FrameLayout(this).apply { setBackgroundColor(android.graphics.Color.parseColor("#D906080F")); clipChildren = false }
        root.addView(box, android.widget.FrameLayout.LayoutParams(minOf(dp(420), resources.displayMetrics.widthPixels - dp(32)), android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER))
        dialog.setContentView(root)
        dialog.setOnCancelListener { close(180_000) }
        troubleDialog = dialog
        dialog.show()
        buttons.first().let { b -> b.post { b.requestFocus() } }
    }

    /** L'autre version, au même moment. */
    private fun switchTo(offer: Alternative) {
        val token = Prefs(this).vodToken ?: return
        val position = currentPosition()
        val duration = if (lengthMs > 0) (lengthMs / 1000).toInt() else knownDuration
        lifecycleScope.launch {
            try {
                val play = VodApi.play(token, offer.torrentId, offer.fileIndex)
                handleIntent(Intent().putExtra(EXTRA_TOKEN, play).putExtra(EXTRA_SERIES, series).putExtra(EXTRA_SCOPE, scope).putExtra(EXTRA_TITLE, showTitle).putExtra(EXTRA_SUB, showSub)
                    .putExtra(EXTRA_SEASON, curSeason ?: -1).putExtra(EXTRA_ASK, false).putExtra(EXTRA_START, switchStart(position)).putExtra(EXTRA_OLD_DURATION, duration))
            } catch (e: CancellationException) {
                throw e
            } catch (e: AdultLockedException) {
                askAdultPin { switchTo(offer) }
            } catch (e: Exception) {
                Toast.makeText(this@PlayerActivity, userMessage(e), Toast.LENGTH_LONG).show()
                troubleQuietUntil = 0L
            }
        }
    }

    /** La position d'une autre version est convertie quand la durée de celle-ci est connue. */
    private fun convertPosition(newLengthMs: Long) {
        val (position, oldDuration) = convertFrom ?: return
        if (newLengthMs <= 0) return
        convertFrom = null
        val (converted, approximate) = adjustPosition(position, oldDuration, (newLengthMs / 1000).toInt())
        if (converted != position) player?.time = (converted - 5).coerceAtLeast(0) * 1000L
        if (approximate) Toast.makeText(this, "Cette version n'a pas tout à fait la même durée : la position est approximative.", Toast.LENGTH_LONG).show()
    }

    private suspend fun startPosition(info: SessionInfo): Int {
        val local = Prefs(this).position(info.torrentId, info.fileIndex)
        val remote = if (info.passkey != null && info.torrentId != null) SiteApi.serverPosition(info.passkey, info.torrentId, info.fileIndex, Prefs(this).profileId) else null
        knownDuration = remote?.duration ?: 0
        // Regardé plus récemment sur une autre version : c'est cette position qui compte.
        if (remote != null && remote.otherVersion && remote.position > 0) {
            if (remote.duration > 0) convertFrom = remote.position to remote.duration
            return remote.position
        }
        return maxOf(local, remote?.position ?: 0)
    }

    /**
     * Transférer le visionnement : on liste les autres appareils joignables du compte (télé du salon, téléphone…) ; au choix, l'autre appareil ouvre le même titre à
     * l'endroit exact où on en est (la même commande que « lancer un titre » du site) et cet écran se ferme.
     */
    private fun chooseTransferTarget() {
        val entry = info ?: return
        val torrentId = entry.torrentId ?: return
        val token = Prefs(this).vodToken ?: return
        val at = currentPosition()
        val title = titleText.text?.toString().orEmpty()
        player?.pause()
        lifecycleScope.launch {
            val others = try { VodApi.devices(token, Prefs(this@PlayerActivity).deviceKey).filter { it.online && !it.self } }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { flash(userMessage(e)); player?.play(); return@launch }
            if (others.isEmpty()) {
                Toast.makeText(this@PlayerActivity, "Aucun autre appareil joignable : ouvre Seeduction TV sur l'appareil où continuer.", Toast.LENGTH_LONG).show()
                player?.play(); return@launch
            }
            val names = others.map { (if (it.kind == "tv") "📺 " else "📱 ") + it.label }.toTypedArray()
            AlertDialog.Builder(this@PlayerActivity)
                .setTitle("Continuer sur…")
                .setItems(names) { _, which ->
                    val target = others[which]
                    lifecycleScope.launch {
                        try {
                            VodApi.transfer(token, target.id, torrentId, entry.fileIndex, title, at)
                            Toast.makeText(this@PlayerActivity, "Lecture transférée sur « ${target.label} »", Toast.LENGTH_LONG).show()
                            finish()
                        } catch (e: CancellationException) { throw e }
                        catch (e: Exception) { flash(userMessage(e)); player?.play() }
                    }
                }
                .setNegativeButton("Annuler") { _, _ -> player?.play() }
                .setOnCancelListener { player?.play() }
                .show()
        }
    }

    /** « Continuer à 23:10 » ou « Recommencer du début ». Renvoie la position de départ (0 : début), ou null si on renonce (Retour). */
    private suspend fun askResume(title: String, seconds: Int): Int? = suspendCancellableCoroutine { cont ->
        val dialog = android.app.Dialog(this, android.R.style.Theme_Translucent_NoTitleBar_Fullscreen)
        fun answer(v: Int?) { if (cont.isActive) cont.resume(v); dialog.dismiss() }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(26), dp(22), dp(26), dp(24)); clipChildren = false; clipToPadding = false
            background = roundRect(Ui.SURFACE, dpf(14f), Ui.LINE, dp(1))
        }
        box.addView(TextView(this).apply { text = "Reprendre la lecture ?"; textSize = 20f; setTextColor(Ui.TEXT); typeface = Ui.black })
        box.addView(TextView(this).apply { text = title; textSize = 13f; setTextColor(Ui.MUTED); maxLines = 2; setPadding(0, dp(4), 0, dp(18)) })
        val resume = pillButton("Continuer à " + formatClock(seconds.toLong()), R.drawable.ic_play, true) { answer(seconds) }
        val restart = pillButton("Recommencer du début", R.drawable.ic_replay, false) { answer(0) }
        box.addView(resume, LinearLayout.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT))
        box.addView(restart, LinearLayout.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) })
        val root = android.widget.FrameLayout(this).apply { setBackgroundColor(android.graphics.Color.parseColor("#D906080F")); clipChildren = false }
        root.addView(box, android.widget.FrameLayout.LayoutParams(dp(380), android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER))
        dialog.setContentView(root)
        dialog.setOnCancelListener { answer(null) }
        cont.invokeOnCancellation { runOnUiThread { dialog.dismiss() } }
        dialog.show()
        resume.post { resume.requestFocus() }
    }

    /** Ouvre le flux local dans une autre application vidéo (VLC, MX Player...). Renvoie faux s'il n'y en a aucune : on lit alors dans l'application. */
    private fun launchExternal(svc: TorrentService, info: SessionInfo): Boolean {
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(svc.streamUrl(info.id)), "video/*").putExtra("title", prettyTitle(info.name))
        val others = packageManager.queryIntentActivities(view, 0).filter { isRealPlayer(it.activityInfo.packageName, packageName) }
        if (others.isEmpty()) {
            Toast.makeText(this, "Aucune application vidéo externe trouvée : lecture dans l'application.", Toast.LENGTH_LONG).show()
            return false
        }
        return try {
            startActivity(Intent.createChooser(view, "Lire avec…"))
            external = true
            Journal.log("lecture confiée à une application externe")
            finish()
            true
        } catch (e: ActivityNotFoundException) { false }
    }

    private fun startPlayback(svc: TorrentService, info: SessionInfo, startSeconds: Int) {
        val args = arrayListOf("--http-reconnect", "--network-caching=3000", "--file-caching=3000")
        val vlc = LibVLC(this, args)
        libVlc = vlc
        val mp = MediaPlayer(vlc)
        player = mp
        mp.attachViews(video, null, false, false)
        mp.videoScale = scales[scaleIndex]
        mp.setEventListener { ev -> runOnUiThread { onVlcEvent(ev) } }
        val media = Media(vlc, Uri.parse(svc.streamUrl(info.id)))
        media.setHWDecoderEnabled(true, false)
        // Reprise : 5 secondes avant le dernier point connu, sauf si on avait quasiment fini.
        if (startSeconds > 10) media.addOption(":start-time=" + (startSeconds - 5))
        mp.media = media
        media.release()
        audioChosen = false
        mp.play()
        Journal.log("VLC lancé sur " + svc.streamUrl(info.id) + " (reprise à " + startSeconds + " s)")

        tickJob?.cancel()
        tickJob = lifecycleScope.launch { tick(svc, info) }
        loadSegments(info)
        if (info.passkey != null && info.torrentId != null) {
            lifecycleScope.launch {
                val subs = SiteApi.subtitles(info.passkey, info.torrentId, info.fileIndex, File(cacheDir, "sous-titres/" + info.id))
                val french = subs.firstOrNull { it.iso3 == "fra" }
                for (s in subs) player?.addSlave(IMedia.Slave.Type.Subtitle, Uri.fromFile(s.file), s === french)
                if (subs.isNotEmpty()) Journal.log(subs.size.toString() + " sous-titre(s) partagé(s) ajouté(s)")
            }
        }
    }

    private fun onVlcEvent(ev: MediaPlayer.Event) {
        when (ev.type) {
            MediaPlayer.Event.Playing -> { applyAudioPreference(); buffering = false; loading.visibility = View.GONE; bufferSpinner.visibility = View.GONE; playPause.setImageResource(R.drawable.ic_pause); showControls() }
            MediaPlayer.Event.Paused -> { buffering = false; playPause.setImageResource(R.drawable.ic_play) }
            MediaPlayer.Event.Buffering -> { buffering = ev.buffering < 100f; bufferSpinner.visibility = if (buffering && loading.visibility != View.VISIBLE) View.VISIBLE else View.GONE }
            MediaPlayer.Event.LengthChanged -> { lengthMs = ev.lengthChanged; convertPosition(lengthMs); applyAudioPreference() }
            MediaPlayer.Event.EndReached -> {
                if (resumeAfterCut()) return
                watchedToEnd = true
                endOffer.hide()
                info?.let { Prefs(this).savePosition(it.torrentId, it.fileIndex, 0) }
                sendPing(finalPosition = true, playing = false)
                if (series) resolveNext(auto = true) else endOfFilm()
            }
            MediaPlayer.Event.EncounteredError -> if (!resumeAfterCut()) showError("VLC n'arrive pas à lire ce fichier.")
        }
    }

    // ------------------------------------------------------------------ coupure : VLC a abandonné, on attend les données puis on relance

    /** Vrai si l'arrêt vient d'une coupure : la lecture reprendra seule au même endroit. */
    private fun resumeAfterCut(): Boolean {
        val current = info ?: return false
        val svc = service ?: return false
        val st = svc.stats(current.id) ?: return false
        if (!interrupted(st.finished, lastPosMs, lengthMs) || restarts >= 3) return false
        restarts++
        val position = currentPosition()
        resumeAt = position
        Prefs(this).savePosition(current.torrentId, current.fileIndex, position)
        Journal.log("lecture coupée à " + position + " s : attente des données (relance " + restarts + ")")
        // Hors du rappel de VLC : on ne libère pas le lecteur pendant qu'il nous parle.
        video.post {
            if (isFinishing || isDestroyed) return@post
            releasePlayer()
            showLoading("La lecture s'est interrompue", "Elle reprendra au même moment dès que les données reviennent.")
            troubleQuietUntil = 0L
            loadJob = lifecycleScope.launch { waitAfterCut(svc, current, position) }
        }
        return true
    }

    private suspend fun waitAfterCut(svc: TorrentService, info: SessionInfo, position: Int) {
        withContext(Dispatchers.IO) { svc.resume(info.id) }
        var from = withContext(Dispatchers.Default) { svc.stats(info.id) }?.progress ?: 0f
        val start = from
        var since = System.currentTimeMillis()
        checkTrouble(info, 0f, TROUBLE_PLAYING_S)
        while (true) {
            delay(1000)
            val st = withContext(Dispatchers.Default) { svc.stats(info.id) } ?: continue
            // Assez de neuf (ou tout le fichier) et l'écran est visible : on relance.
            val enough = st.finished || (st.progress - start) * st.fileSize >= RESTART_AFTER_BYTES
            if (enough && lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) break
            val elapsed = (System.currentTimeMillis() - since) / 1000
            if (elapsed >= TROUBLE_LOADING_S) {
                checkTrouble(info, (st.progress - from).coerceAtLeast(0f) * st.fileSize, elapsed)
                since = System.currentTimeMillis(); from = st.progress
            }
        }
        dismissTrouble()
        showLoading("Reprise…", "")
        startPlayback(svc, info, position)
    }

    // ------------------------------------------------------------------ boucle : barre de lecture, statistiques, « regarde » sur le site

    private suspend fun tick(svc: TorrentService, info: SessionInfo) {
        var n = 0
        var wasPlaying = false
        val stall = StallCounter(TROUBLE_PLAYING_S.toInt())
        var stuckSince = 0L
        var stuckFrom = 0f
        var previous = -1L
        while (true) {
            delay(1000)
            n++
            val mp = player ?: continue
            val pos = mp.time; val len = mp.length
            if (len > 0) { lengthMs = len; convertPosition(len) }
            // Image figée en attente de données (pas une pause) : après 30 secondes d'attente, on cherche pourquoi.
            val advanced = pos != previous && previous >= 0
            if (advanced && pos > 0) lastPosMs = pos
            val before = stall.waiting
            val state = stall.second(expected = !userSeeking && (mp.isPlaying || buffering), advanced = advanced)
            if (state == Stall.RECOVERED) { dismissTrouble(); restarts = 0 }
            if (before == 0 && (stall.waiting == 1 || state == Stall.STUCK)) {
                stuckSince = System.currentTimeMillis()
                stuckFrom = withContext(Dispatchers.Default) { svc.stats(info.id) }?.progress ?: 0f
            }
            if (state == Stall.STUCK) {
                val st = withContext(Dispatchers.Default) { svc.stats(info.id) }
                if (st != null && !st.finished) {
                    logState(svc, info)
                    checkTrouble(info, (st.progress - stuckFrom).coerceAtLeast(0f) * st.fileSize, ((System.currentTimeMillis() - stuckSince) / 1000).coerceAtLeast(1))
                }
            }
            previous = pos
            if (!userSeeking && lengthMs > 0) {
                seek.progress = (pos * 1000 / lengthMs).toInt().coerceIn(0, 1000)
                timeText.text = timeLine(pos)
            }
            if (previous >= 0 && Math.abs(pos - previous) > 4000) quickBuffer = true // saut dans le film : pas de longue attente
            smartBuffer(svc, info, mp, pos)
            updateSkip(pos)
            endOffer.update(info, series, pos, lengthMs, skip?.credits?.startMs) { r -> scope != "season" || curSeason == null || r.next?.season == curSeason }
            shootChapter(pos)
            if (controls.visibility == View.VISIBLE) {
                val st = withContext(Dispatchers.Default) { svc.stats(info.id) }
                if (st != null) statsText.text = (if (st.peers == 0 && !st.finished) "Reconnexion aux partageurs…" else "↓ " + formatSpeed(st.downRate) + " · ↑ " + formatSpeed(st.upRate) + " · " + st.peers + " pairs") + " · " + (st.progress * 100).toInt() + " %" + (SmartBuffer.aheadLabel(aheadSecondsShown)?.let { " · $it" } ?: "") + (holeShown?.let { "\n$it" } ?: "")
            }
            // Lecteur quitté (Accueil, autre application) : la lecture est en pause, plus rien à signaler au site.
            if (n % 3 == 0 && lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
                val playing = mp.isPlaying
                // En pause : un dernier envoi (position + retrait de « Regarde … »), puis plus rien tant que ça ne repart pas.
                if (playing || wasPlaying) sendPing(finalPosition = false, playing = playing)
                wasPlaying = playing
                deviceTick()
            }
        }
    }

    private fun sendPing(finalPosition: Boolean, playing: Boolean) {
        val i = info ?: return
        val mp = player ?: return
        val sec = if (finalPosition && lengthMs > 0) (lengthMs / 1000).toInt() else (mp.time / 1000).toInt()
        val dur = (lengthMs / 1000).toInt()
        if (sec > 0) Prefs(this).savePosition(i.torrentId, i.fileIndex, sec)
        if (i.passkey != null && i.torrentId != null && sec > 0) { val profile = Prefs(this).profileId; AppScope.scope.launch { SiteApi.watching(i.passkey, i.torrentId, i.fileIndex, sec, dur, profile, playing) }; Unit }
    }

    /**
     * Mémoire tampon intelligente : si la lecture rattrape le téléchargement, on met en pause (avec l'indicateur de chargement) et on repart quand une réserve confortable
     * est arrivée, au lieu de saccader. Seule la pause décidée ici est reprise automatiquement ; celle du membre n'est jamais touchée.
     */
    private suspend fun smartBuffer(svc: TorrentService, info: SessionInfo, mp: MediaPlayer, pos: Long) {
        if (lengthMs <= 0 || userSeeking || loading.visibility == View.VISIBLE || Prefs(this).playerMode == PlayerMode.EXTERNAL) return
        val st = withContext(Dispatchers.Default) { svc.stats(info.id) } ?: return
        val bytesPerSec = st.fileSize / (lengthMs / 1000.0)
        val filePos = (pos.toDouble() / lengthMs * st.fileSize).toLong().coerceIn(0, st.fileSize)
        val ahead = withContext(Dispatchers.Default) { svc.aheadBytes(info.id, filePos) }
        val aheadSeconds = if (ahead == Long.MAX_VALUE || st.finished) Double.POSITIVE_INFINITY else ahead / bytesPerSec
        val high = if (quickBuffer) SmartBuffer.QUICK_HIGH else SmartBuffer.high(st.downRate.toLong(), bytesPerSec, st.peers)
        aheadSecondsShown = aheadSeconds
        // Réserve courte : les morceaux juste devant la position passent en tête (en pause, la lecture ne les réclame plus et le moteur pouvait les laisser derrière le reste du fichier).
        val now = System.currentTimeMillis()
        if (aheadSeconds < high && now - lastFocusAt >= 2500) {
            lastFocusAt = now
            withContext(Dispatchers.Default) { svc.prioritizeAt(info.id, filePos) }
        }
        // Pourquoi la réserve est courte alors que le fichier se télécharge : on cherche le morceau qui manque juste devant la lecture. Si aucun partageur connecté ne l'a,
        // on relance la recherche de partageurs (la surveillance habituelle ne bouge que si plus rien n'arrive du tout, or le reste du fichier continue d'arriver).
        if (aheadSeconds >= SmartBuffer.LOW) holeShown = null
        else if (now - lastHoleAt >= 8000) {
            lastHoleAt = now
            val hole = withContext(Dispatchers.Default) { svc.holeAhead(info.id, filePos) }
            holeShown = hole?.let { SmartBuffer.holeLabel(it.percent, it.peersWith, st.peers) }
            if (hole != null) {
                Journal.log("réserve courte (" + aheadSeconds.toInt() + " s) : morceau " + hole.piece + " manquant à " + hole.percent + " %, pairs qui l'ont : " + hole.peersWith + " sur " + st.peers + ", " + (st.progress * 100).toInt() + " % reçu, débit " + st.downRate / 1024 + " Ko/s")
                if (hole.peersWith == 0) withContext(Dispatchers.Default) { svc.searchSeeders(info.id) }
            }
        }
        var action = SmartBuffer.decide(mp.isPlaying, smartPaused, aheadSeconds, high)
        // Le membre vient d'appuyer sur lecture : on le laisse regarder, la pause automatique ne repasse qu'après un délai.
        if (action == BufferAction.PAUSE && now - userPlayAt < SmartBuffer.GRACE_MS) action = BufferAction.NONE
        when (action) {
            BufferAction.PAUSE -> { smartPaused = true; mp.pause(); bufferSpinner.visibility = View.VISIBLE; flash("Mémoire tampon… la lecture reprend toute seule"); Journal.log("mémoire tampon : pause (avance " + aheadSeconds.toInt() + " s, débit " + st.downRate / 1024 + " Ko/s, pairs " + st.peers + ")") }
            BufferAction.RESUME -> { smartPaused = false; quickBuffer = false; mp.play(); Journal.log("mémoire tampon : reprise") }
            BufferAction.NONE -> if (smartPaused) bufferSpinner.visibility = View.VISIBLE else if (aheadSeconds > SmartBuffer.QUICK_HIGH) quickBuffer = false
        }
    }

    // ------------------------------------------------------------------ chapitres

    /** « 23:10 / 1:50:00 · La poursuite » (sans nom quand le fichier n'a pas de chapitres). */
    private fun timeLine(pos: Long): String {
        val base = formatClock(pos / 1000) + " / " + formatClock(lengthMs / 1000)
        val i = chapterIndexAt(chapters.map { it.startMs }, pos)
        return if (i >= 0) base + "  ·  " + chapters[i].name else base
    }

    private fun clearChapters() {
        chapters = emptyList(); chapterFolder = null; chapterShotsTried.clear()
        chapterMarks?.let { seek.overlay.remove(it) }; chapterMarks = null
        hidePeek.run()
        findViewById<View>(R.id.chapters).visibility = View.GONE
    }

    /** Les chapitres du fichier, s'il y en a au moins deux. */
    private fun showChapters(i: SessionInfo) {
        val found = try { player?.getChapters(-1) } catch (_: Exception) { null } ?: return
        val list = found.sortedBy { it.timeOffset }.mapIndexed { n, c -> Chapter(chapterTitle(c.name, n), c.timeOffset) }
        if (list.size < 2) return
        chapters = list
        val tid = i.torrentId
        chapterFolder = if (tid == null || i.adult) null else ChapterShots.folder(this, tid, i.fileIndex).also { it.mkdirs(); it.setLastModified(System.currentTimeMillis()); ChapterShots.prune(this) }
        chapterMarks = ChapterMarks(list.map { it.startMs }, lengthMs, seek.paddingStart, seek.paddingEnd, resources.displayMetrics.density).also { it.setBounds(0, 0, seek.width, seek.height); seek.overlay.add(it) }
        findViewById<View>(R.id.chapters).visibility = View.VISIBLE
        Journal.log("Chapitres : " + list.size)
    }

    /** L'image d'un chapitre se prend quelques secondes après son début, pendant la lecture, une seule fois. */
    private fun shootChapter(pos: Long) {
        val folder = chapterFolder ?: return
        val mp = player ?: return
        if (!mp.isPlaying || loading.visibility == View.VISIBLE || bufferSpinner.visibility == View.VISIBLE) return
        val n = chapterIndexAt(chapters.map { it.startMs }, pos)
        if (n < 0 || n in chapterShotsTried || pos - chapters[n].startMs !in 8_000L..90_000L) return
        chapterShotsTried.add(n)
        val target = ChapterShots.file(folder, n)
        if (!target.isFile) ChapterShots.surfaceIn(video)?.let { ChapterShots.capture(it, target) }
    }

    /** Pendant qu'on glisse sur la barre : l'image et le nom du chapitre visé, au-dessus du doigt. */
    private fun peekChapter(at: Long, fraction: Float) {
        val n = chapterIndexAt(chapters.map { it.startMs }, at)
        if (n < 0) return
        val root = findViewById<android.widget.FrameLayout>(R.id.root)
        val width = dp(160)
        val holder = chapterPeek ?: LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; background = roundRect(android.graphics.Color.parseColor("#F206080F"), dpf(8f)); setPadding(dp(6), dp(6), dp(6), dp(6)); elevation = dpf(10f)
        }.also {
            chapterPeek = it
            root.addView(it, android.widget.FrameLayout.LayoutParams(android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.BOTTOM or android.view.Gravity.START).apply { bottomMargin = dp(104) })
        }
        if (n != chapterPeekIndex) {
            chapterPeekIndex = n
            holder.removeAllViews()
            holder.addView(chapterCard(chapterFolder, chapters[n], n, width))
        }
        val lp = holder.layoutParams as android.widget.FrameLayout.LayoutParams
        val full = width + dp(12)
        lp.leftMargin = (root.width * fraction - full / 2f).toInt().coerceIn(dp(8), (root.width - full - dp(8)).coerceAtLeast(dp(8)))
        holder.layoutParams = lp
        holder.visibility = View.VISIBLE
        holder.removeCallbacks(hidePeek)
        holder.postDelayed(hidePeek, 2500)
    }

    // ------------------------------------------------------------------ passer l'intro / passer le générique

    /** Chapitres du fichier (« Intro », « Opening », « Credits », « Ending »...) : exacts à la seconde quand ils existent, donc prioritaires sur les repères du site. */
    private fun chapterSegments(): SkipSegments {
        val chapters = try { player?.getChapters(-1) } catch (_: Exception) { null }
        var intro: Seg? = null; var credits: Seg? = null
        for (c in chapters ?: emptyArray()) {
            val name = (c.name ?: "").lowercase(java.util.Locale.ROOT)
            val start = c.timeOffset; val end = c.timeOffset + c.duration
            if (intro == null && Regex("(^|[^a-z])(intro|opening|générique d'ouverture|generique d'ouverture)").containsMatchIn(name) && end - start in 5_000..360_000) intro = Seg(start, end)
            else if (credits == null && Regex("(credits|crédits|ending|outro|générique de fin|generique de fin)").containsMatchIn(name) && lengthMs > 0 && start > lengthMs * 4 / 10) credits = Seg(start, null)
        }
        return SkipSegments(intro, credits)
    }

    /** Une fois la durée connue : chapitres du fichier, puis repères du site (TheIntroDB, déjà gardés sur le serveur). Sans repère sûr, aucun bouton n'apparaît. */
    private fun loadSegments(i: SessionInfo) {
        skip = null; skipMode = 0; skipBtn.visibility = View.GONE
        autoSkipIntro = Prefs(this).autoSkipIntro; autoSkipped = false
        clearChapters()
        val token = Prefs(this).vodToken; val tid = i.torrentId
        lifecycleScope.launch {
            var waited = 0
            while (lengthMs <= 0 && waited < 40) { delay(1000); waited++ }
            if (lengthMs <= 0) return@launch
            showChapters(i)
            val own = chapterSegments()
            var remote: SkipSegments? = null
            if (token != null && tid != null && (own.intro == null || own.credits == null)) {
                remote = try { VodApi.segments(token, tid, i.fileIndex, lengthMs) } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
            }
            skip = SkipSegments(own.intro ?: remote?.intro, own.credits ?: remote?.credits)
            Journal.log("Repères : intro " + (skip?.intro?.let { it.startMs.toString() + "–" + it.endMs } ?: "aucune") + ", générique " + (skip?.credits?.startMs?.toString() ?: "aucun"))
        }
    }

    /** Chaque seconde : le bon bouton selon la position (intro, générique), ou aucun. */
    private fun updateSkip(pos: Long) {
        val s = skip
        val len = lengthMs
        val intro = s?.intro; val credits = s?.credits
        val mode = when {
            s == null || len <= 0 || loading.visibility == View.VISIBLE -> 0
            intro != null && pos >= intro.startMs && pos < (intro.endMs ?: 0L) - 1500 -> 1
            credits != null && pos >= credits.startMs && pos < len - 3000 && !endOffer.isShown -> 2 // la carte de fin prend la place du bouton
            // Aucun repère d'intro : un saut simple, proposé avec les commandes pendant les premières minutes (OK, puis haut, à la télécommande).
            intro == null && controls.visibility == View.VISIBLE && aheadOffered(pos, len) -> 3
            else -> 0
        }
        // « Passer automatiquement » : une fois par lecture, sans bouton.
        if (mode == 1 && autoSkipIntro && !autoSkipped) { autoSkipped = true; skipMode = 1; skipNow(); return }
        if (mode == skipMode) return
        skipMode = mode
        skipBtn.text = when (mode) { 1 -> "Passer l'intro"; 2 -> "Passer le générique"; else -> "Avancer de 90 s" }
        skipBtn.visibility = if (mode == 0) View.GONE else View.VISIBLE
    }

    /** Intro : on saute à sa fin. Générique : on va à la fin du fichier ; pour une série, l'épisode suivant démarre alors comme d'habitude (compte à rebours), pour un film le lecteur se ferme. */
    private fun skipNow() {
        val mp = player ?: return
        val s = skip ?: return
        when (skipMode) {
            1 -> s.intro?.endMs?.let { mp.time = it; flash("Intro passée") }
            2 -> if (lengthMs > 0) { lastPosMs = lengthMs; mp.time = lengthMs - 300 }
            3 -> seekBy(90_000)
        }
        skipMode = 0; skipBtn.visibility = View.GONE
    }

    // ------------------------------------------------------------------ commandes

    private fun togglePause() {
        val mp = player ?: return
        smartPaused = false // un geste du membre l'emporte sur la reprise automatique
        if (mp.isPlaying) mp.pause() else { userPlayAt = System.currentTimeMillis(); mp.play() }
        showControls()
    }

    private fun seekBy(deltaMs: Long) {
        val mp = player ?: return
        if (lengthMs <= 0) return
        mp.time = (mp.time + deltaMs).coerceIn(0, lengthMs - 1000)
        val sec = Math.abs(deltaMs) / 1000
        flash(if (deltaMs < 0) "⏪ $sec s" else "$sec s ⏩")
    }

    private fun flash(text: String) {
        seekToast.text = text
        seekToast.visibility = View.VISIBLE
        seekToast.removeCallbacks(hideToast)
        seekToast.postDelayed(hideToast, 700)
    }
    private val hideToast = Runnable { seekToast.visibility = View.GONE }

    /**
     * Télécommande et touches multimédia : OK = afficher les commandes (sélection sur « pause »), puis un deuxième OK active le bouton sélectionné (pause, ou ce qu'on a choisi) ;
     * gauche/droite = ±10 s (plus long en maintenant), haut = afficher les commandes, bas = les afficher sur la barre de défilement. Les touches multimédia pause/lecture agissent tout de suite.
     */
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        // Retour pendant que la carte de fin est affichée : on la ferme (elle ne revient pas pour cette lecture) au lieu de quitter le lecteur.
        if (keyCode == KeyEvent.KEYCODE_BACK && endOffer.isShown) { endOffer.dismiss(); return true }
        if (player == null || loading.visibility == View.VISIBLE) return super.onKeyDown(keyCode, event)
        val visible = controls.visibility == View.VISIBLE
        // un bouton « Passer… » est affiché : OK le déclenche tout de suite (comme sur les grandes plateformes)
        if ((keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) && !visible && skipBtn.visibility == View.VISIBLE && skipMode != 3) { skipNow(); return true }
        when (keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> { togglePause(); return true }
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { seekBy(30_000); return true }
            KeyEvent.KEYCODE_MEDIA_REWIND -> { seekBy(-30_000); return true }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (!visible) { showControls(); playPause.requestFocus(); return true }
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> if (!visible) {
                val step = if (event.repeatCount > 5) 30_000L else 10_000L
                seekBy(if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT) -step else step)
                return true
            }
            KeyEvent.KEYCODE_DPAD_UP -> if (!visible) { showControls(); playPause.requestFocus(); return true }
            KeyEvent.KEYCODE_DPAD_DOWN -> if (!visible) { showControls(); seek.requestFocus(); return true }
        }
        if (visible) showControls()
        return super.onKeyDown(keyCode, event)
    }

    private fun toggleControls() { if (controls.visibility == View.VISIBLE) controls.visibility = View.GONE else showControls() }

    private fun showControls() {
        val wasHidden = controls.visibility != View.VISIBLE
        controls.visibility = View.VISIBLE
        if (wasHidden && !controls.hasFocus()) playPause.requestFocus()
        hideJob?.cancel()
        hideJob = lifecycleScope.launch { delay(4000); if (player?.isPlaying == true && !userSeeking) controls.visibility = View.GONE }
    }

    // ------------------------------------------------------------------ audio, sous-titres, vitesse, épisode suivant

    private fun trackName(name: String?, id: Int): String = when {
        id < 0 || name.equals("Disable", true) -> "Désactivés"
        else -> (name ?: "Piste $id")
    }

    /** Un seul panneau pour la langue audio et les sous-titres, comme les grandes plateformes : deux colonnes, un choix par colonne, et le décalage des sous-titres. */
    private fun showTracksPanel() {
        val mp = player ?: return
        val audioTracks = mp.audioTracks ?: emptyArray()
        val subTracks = mp.spuTracks ?: emptyArray()
        if (audioTracks.isEmpty() && subTracks.isEmpty()) { flash("Aucune piste"); return }
        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(16), dp(20), dp(10)); setBackgroundColor(Ui.SURFACE) }
        val cols = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        lateinit var dialog: AlertDialog
        fun column(title: String, tracks: Array<MediaPlayer.TrackDescription>, current: () -> Int, set: (Int) -> Unit, rebuild: () -> Unit): View {
            val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            col.addView(TextView(this).apply { text = title; textSize = 13f; typeface = Ui.bold; setTextColor(Ui.GOLD); setPadding(dp(10), 0, 0, dp(6)); letterSpacing = 0.08f })
            tracks.forEach { t ->
                val on = t.id == current()
                col.addView(TextView(this).apply {
                    text = (if (on) "✓  " else "     ") + trackName(t.name, t.id); textSize = 15f; typeface = if (on) Ui.bold else Ui.medium; setTextColor(if (on) Ui.GOLD2 else Ui.TEXT)
                    setPadding(dp(10), dp(10), dp(14), dp(10)); isClickable = true; tvFocus(8f); setOnClickListener { set(t.id); rebuild() }
                })
            }
            if (tracks.isEmpty()) col.addView(TextView(this).apply { text = "Aucun"; textSize = 14f; setTextColor(Ui.MUTED); setPadding(dp(10), dp(10), 0, 0) })
            return ScrollView(this).apply { addView(col) }
        }
        fun build() {
            cols.removeAllViews()
            cols.addView(column("AUDIO", audioTracks, { mp.audioTrack }, { mp.audioTrack = it }, ::build), LinearLayout.LayoutParams(0, dp(260), 1f))
            cols.addView(column("SOUS-TITRES", subTracks, { mp.spuTrack }, { mp.spuTrack = it }, ::build), LinearLayout.LayoutParams(0, dp(260), 1f))
        }
        build()
        root.addView(cols)
        val delay = TextView(this).apply { textSize = 13f; setTextColor(Ui.MUTED); setPadding(dp(10), dp(12), dp(10), 0) }
        fun delayText() { delay.text = "Décalage des sous-titres : " + String.format(java.util.Locale.US, "%+.1f s", mp.spuDelay / 1_000_000.0) }
        delayText()
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER_VERTICAL }
        fun stepBtn(t: String, deltaUs: Long) = TextView(this).apply {
            text = t; textSize = 16f; typeface = Ui.bold; setTextColor(Ui.TEXT); gravity = android.view.Gravity.CENTER; setPadding(dp(18), dp(8), dp(18), dp(8)); isClickable = true
            background = android.graphics.drawable.GradientDrawable().apply { setColor(Ui.SURFACE2); cornerRadius = 8 * d }; tvFocus(8f)
            setOnClickListener { mp.spuDelay = mp.spuDelay + deltaUs; delayText() }
        }
        row.addView(delay, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(stepBtn("−", -500_000L)); row.addView(View(this), LinearLayout.LayoutParams(dp(8), 1)); row.addView(stepBtn("+", 500_000L))
        root.addView(row)
        dialog = AlertDialog.Builder(this).setView(root).setPositiveButton("Fermer", null).create()
        dialog.show()
    }

    private fun chooseSpeed() {
        val mp = player ?: return
        val rates = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
        val names = rates.map { (if (it == 1f) "Normale" else String.format(java.util.Locale.US, "%.2f", it).trimEnd('0').trimEnd('.') + "×") }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Vitesse de lecture").setSingleChoiceItems(names, rates.indexOfFirst { it == rate }.coerceAtLeast(0)) { d, i ->
            rate = rates[i]; mp.rate = rate
            ((findViewById<View>(R.id.subs) as LinearLayout).getChildAt(1) as TextView).text = if (rate == 1f) "Vitesse" else names[i]
            d.dismiss()
        }.setNegativeButton("Fermer", null).show()
    }

    // ------------------------------------------------------------------ épisode suivant (le bon, sans en sauter un)

    /** Demande au site quel épisode vient après celui-ci : le bon (lecture ou compte à rebours), ou un épisode manquant (avertissement et demande possible). */
    private fun resolveNext(auto: Boolean) {
        val i = info ?: return
        val tid = i.torrentId
        val token = Prefs(this).vodToken
        if (tid == null || token == null) { if (auto) finish(); return }
        nextJob?.cancel()
        nextJob = lifecycleScope.launch {
            try {
                val r = VodApi.next(token, tid, i.fileIndex, Prefs(this@PlayerActivity).audioPref)
                curSeason = r.curSeason ?: curSeason
                val n = r.next
                when {
                    r.status == "next" && n != null -> {
                        if (scope == "season" && curSeason != null && n.season != curSeason) { askNextSeason(r, n); return@launch }
                        if (auto) countdown(r, n) else playNextRef(r)
                    }
                    r.status == "end" -> if (auto) endOfFilm("C'est la fin : plus d'épisode après celui-ci.") else Toast.makeText(this@PlayerActivity, "C'est la fin : plus d'épisode après celui-ci.", Toast.LENGTH_LONG).show()
                    else -> showMissingDialog(r, auto, null)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: AdultLockedException) {
                askAdultPin(onCancel = { if (auto) finish() }) { resolveNext(auto) }
            } catch (e: Exception) {
                Toast.makeText(this@PlayerActivity, "Épisode suivant indisponible. " + userMessage(e), Toast.LENGTH_LONG).show()
                if (auto) finish()
            }
        }
    }

    /** Fin d'un film ou du dernier épisode : « Et maintenant ? » avec des titres proches s'il y en a, sinon on referme (avec le message, s'il y en a un). */
    private fun endOfFilm(message: String? = null) {
        val tid = info?.torrentId
        val token = Prefs(this).vodToken
        if (tid == null || token == null || isFinishing) { if (message != null) Toast.makeText(this, message, Toast.LENGTH_LONG).show(); finish(); return }
        nextJob?.cancel()
        nextJob = lifecycleScope.launch {
            askRating(token, tid, info?.fileIndex ?: 0)
            val items = try { VodApi.after(token, tid) } catch (e: CancellationException) { throw e } catch (_: Exception) { emptyList() }
            if (items.isNotEmpty()) { AfterActivity.pending = items; startActivity(Intent(this@PlayerActivity, AfterActivity::class.java)) }
            else if (message != null) Toast.makeText(this@PlayerActivity, message, Toast.LENGTH_LONG).show()
            finish()
        }
    }

    /** Pendant le compte à rebours : « As-tu aimé cet épisode ? » (pouce haut ou bas) si le membre n'a pas déjà répondu pour cet épisode. Compte aussi pour la note de la série sur le site. */
    private fun offerEpisodeVote() {
        val i = info ?: return
        val tid = i.torrentId ?: return
        val token = Prefs(this).vodToken ?: return
        val box = findViewById<View>(R.id.voteBox); val text = findViewById<TextView>(R.id.voteText)
        val up = findViewById<View>(R.id.voteUp); val down = findViewById<View>(R.id.voteDown)
        lifecycleScope.launch {
            val fb = try { VodApi.feeling(token, tid, i.fileIndex) } catch (e: CancellationException) { throw e } catch (_: Exception) { return@launch }
            if (fb.episode != null || findViewById<View>(R.id.nextBanner).visibility != View.VISIBLE) return@launch
            text.text = "As-tu aimé cet épisode ?"; up.visibility = View.VISIBLE; down.visibility = View.VISIBLE; box.visibility = View.VISIBLE
            fun vote(like: Boolean) {
                up.visibility = View.GONE; down.visibility = View.GONE; text.text = if (like) "Merci ! 👍" else "Merci, noté 👎"
                lifecycleScope.launch {
                    try { VodApi.episodeVote(token, tid, i.fileIndex, like) } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("vote d'épisode : " + e.message) }
                    delay(1500); box.visibility = View.GONE
                }
            }
            up.setOnClickListener { vote(true) }
            down.setOnClickListener { vote(false) }
        }
    }

    /**
     * Fin d'un film ou du dernier épisode : « Comment as-tu apprécié ce film / cette série ? » en 5 étoiles, une seule fois par titre (rien si le membre l'a déjà noté).
     * La note va aussi sur le site, sur la version regardée. Rend la main quand la question est fermée.
     */
    private suspend fun askRating(token: String, torrentId: String, fileIndex: Int) {
        val fb = try { VodApi.feeling(token, torrentId, fileIndex) } catch (e: CancellationException) { throw e } catch (_: Exception) { return }
        if (fb.mine != null || isFinishing) return
        suspendCancellableCoroutine<Unit> { cont ->
            val box = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER; setPadding(dp(16), dp(10), dp(16), dp(4)) }
            val dialog = AlertDialog.Builder(this)
                .setTitle(if (series) "Comment as-tu apprécié cette série ?" else "Comment as-tu apprécié ce film ?")
                .setView(box)
                .setNegativeButton("Plus tard", null)
                .create()
            dialog.setOnDismissListener { if (cont.isActive) cont.resume(Unit) }
            (1..5).forEach { n ->
                box.addView(TextView(this).apply {
                    text = "★"; textSize = 38f; setTextColor(Ui.GOLD2); setPadding(dp(8), 0, dp(8), 0); isClickable = true; isFocusable = true; tvFocus(8f)
                    setOnClickListener {
                        Toast.makeText(this@PlayerActivity, "Merci ! $n ★ enregistré", Toast.LENGTH_SHORT).show()
                        lifecycleScope.launch { try { VodApi.rate(token, torrentId, n) } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("note : " + e.message) } }
                        dialog.dismiss()
                    }
                })
            }
            cont.invokeOnCancellation { try { dialog.dismiss() } catch (_: Exception) { /* déjà fermé */ } }
            dialog.show()
            box.getChildAt(2).requestFocus()
        }
    }

    /** Fin d'un épisode : « Épisode 6 dans 6 s » avec « Lire maintenant » et « Annuler ». */
    private suspend fun countdown(r: NextResult, n: NextRef) {
        pendingNext = r
        val banner = findViewById<View>(R.id.nextBanner); val text = findViewById<TextView>(R.id.nextText)
        banner.visibility = View.VISIBLE
        findViewById<View>(R.id.nextNow).requestFocus()
        offerEpisodeVote()
        for (k in 6 downTo 1) { text.text = "Épisode ${n.episode} dans $k s"; delay(1000) }
        playNextRef(r)
    }

    private fun playNextRef(r: NextResult) {
        val n = r.next ?: return
        val token = Prefs(this).vodToken ?: return
        nextJob?.cancel()
        endOffer.hide()
        findViewById<View>(R.id.nextBanner).visibility = View.GONE
        findViewById<View>(R.id.voteBox).visibility = View.GONE
        val sub = "Saison ${n.season} · Épisode ${n.episode}"
        val title = showTitle.ifEmpty { r.show }
        showLoading("Épisode suivant…", sub)
        lifecycleScope.launch {
            try {
                val play = VodApi.play(token, n.torrentId, n.fileIndex)
                // Enchaînement automatique : on n'interrompt pas, on le signale.
                val warning = try { VodApi.languageCheck(token, n.torrentId, n.fileIndex, Prefs(this@PlayerActivity).audioPref) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                if (warning != null) Toast.makeText(this@PlayerActivity, "Attention : cet épisode est en ${warning.current}, les précédents étaient en ${warning.previous}.", Toast.LENGTH_LONG).show()
                handleIntent(Intent().putExtra(EXTRA_TOKEN, play).putExtra(EXTRA_SERIES, true).putExtra(EXTRA_SCOPE, scope).putExtra(EXTRA_TITLE, title).putExtra(EXTRA_SUB, sub).putExtra(EXTRA_SEASON, n.season).putExtra(EXTRA_ASK, false))
            } catch (e: CancellationException) { throw e }
            catch (e: AdultLockedException) { askAdultPin(onCancel = { finish() }) { playNextRef(r) } }
            catch (e: Exception) { showError(userMessage(e)) }
        }
    }

    private fun askNextSeason(r: NextResult, n: NextRef) {
        AlertDialog.Builder(this).setTitle("Fin de la saison ${curSeason}")
            .setMessage("Continuer avec la saison ${n.season} ?")
            .setPositiveButton("Continuer") { _, _ -> playNextRef(r) }
            .setNegativeButton("Terminer") { _, _ -> finish() }
            .setCancelable(false).show()
    }

    private fun epText(list: List<MissingEpisode>): String = if (list.size == 1) "L'épisode ${list[0].episode}" else "Les épisodes " + list.first().episode + " à " + list.last().episode

    /** Un épisode manque : on le dit (avec l'état de la demande déjà faite sur le site) et on propose de lire le suivant disponible ou de demander l'épisode manquant. */
    private fun showMissingDialog(r: NextResult, auto: Boolean, justRequested: String?) {
        val miss = r.missing
        if (miss.isEmpty()) { if (auto) finish(); return }
        val n = r.next
        val mine = miss.count { it.requestState == "mine" }
        val others = miss.count { it.requestState == "others" }
        val todo = miss.filter { it.requestState == null }
        val msg = StringBuilder()
        if (justRequested != null) msg.append(justRequested).append("\n\n")
        msg.append(epText(miss)).append(if (miss.size == 1) " est manquant" else " sont manquants").append(" sur Seeduction")
        if (n != null) msg.append(" ; le suivant disponible est l'épisode ${n.episode}") else msg.append(" pour l'instant")
        msg.append(".")
        if (todo.isEmpty() && justRequested == null) msg.append("\n\n").append(if (mine > 0 && others == 0) "Tu l'as déjà demandé sur le site : il sera disponible dès qu'un membre l'envoie." else if (mine == 0) "Un autre membre l'a déjà demandé sur le site : il sera disponible dès qu'il arrive." else "Il a déjà été demandé sur le site.")
        else if (todo.isNotEmpty() && (mine > 0 || others > 0)) msg.append("\n\nCertains ont déjà été demandés.")
        val b = AlertDialog.Builder(this).setTitle("Épisode manquant").setMessage(msg.toString()).setCancelable(!auto)
        if (n != null) b.setPositiveButton("Lire l'épisode ${n.episode}") { _, _ -> playNextRef(r) }
        if (todo.isNotEmpty()) b.setNeutralButton(if (todo.size == 1) "Demander l'épisode ${todo[0].episode}" else "Demander les ${todo.size} épisodes") { _, _ -> requestMissing(r, todo, auto) }
        b.setNegativeButton(if (auto) "Terminer" else "Fermer") { _, _ -> if (auto) finish() }
        b.show()
    }

    private fun requestMissing(r: NextResult, todo: List<MissingEpisode>, auto: Boolean) {
        val i = info ?: return
        val tid = i.torrentId ?: return
        val token = Prefs(this).vodToken ?: return
        lifecycleScope.launch {
            try {
                for (m in todo) VodApi.requestEpisode(token, tid, m.season, m.episode)
                val fresh = VodApi.next(token, tid, i.fileIndex, Prefs(this@PlayerActivity).audioPref)
                showMissingDialog(fresh, auto, "✓ Demande envoyée sur le site : tu seras prévenu quand " + (if (todo.size == 1) "l'épisode arrive." else "les épisodes arrivent."))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Toast.makeText(this@PlayerActivity, userMessage(e), Toast.LENGTH_LONG).show()
                showMissingDialog(r, auto, null)
            }
        }
    }

    // ------------------------------------------------------------------ cet appareil vu depuis le site (commandes à distance)

    /** Toutes les 3 s : dit au site ce qui joue et exécute ses commandes (pause, reprise, saut, arrêt, lancer un autre titre). */
    private fun deviceTick() {
        val i = info ?: return
        val mp = player ?: return
        val tid = i.torrentId ?: return
        val token = Prefs(this).vodToken ?: return
        val playing = org.json.JSONObject().put("torrentId", tid).put("fileIndex", i.fileIndex)
            .put("title", showTitle.ifEmpty { prettyTitle(i.name) }).put("subtitle", showSub).put("cover", i.coverImage ?: "")
            .put("position", (mp.time / 1000).toInt()).put("duration", (lengthMs / 1000).toInt()).put("paused", !mp.isPlaying)
        lifecycleScope.launch {
            try {
                val cmds = withContext(Dispatchers.IO) { DeviceSync.ping(applicationContext, token, playing) }
                for (c in cmds) applyCommand(c)
            } catch (_: CancellationException) { /* écran fermé */ } catch (_: Exception) { /* hors ligne : au prochain tour */ }
        }
    }

    private fun applyCommand(c: RemoteCommand) {
        val mp = player
        when (c.type) {
            "pause" -> { mp?.pause(); flash("⏸ depuis le site") }
            "play" -> { mp?.play(); flash("▶ depuis le site") }
            "seek" -> if (mp != null && lengthMs > 0) { mp.time = (c.value * 1000L).coerceIn(0, lengthMs - 1000); flash("⏩ " + formatClock(c.value.toLong())) }
            "seekBy" -> seekBy(c.value * 1000L)
            "stop" -> finish()
            "live" -> if (!Prefs(this).kids) { startActivity(Intent(this, LiveActivity::class.java).setAction(LiveActivity.ACTION_MATCH).putExtra(LiveActivity.EXTRA_GAME, 0L)); finish() }
            "start" -> if (c.torrentId != null) {
                val token = Prefs(this).vodToken ?: return
                lifecycleScope.launch {
                    try { handleIntent(Intent().putExtra(EXTRA_TOKEN, VodApi.play(token, c.torrentId, c.fileIndex)).putExtra(EXTRA_TITLE, c.title ?: "").apply { if (c.value > 0) putExtra(EXTRA_START, c.value) }) }
                    catch (e: CancellationException) { throw e }
                    catch (e: AdultLockedException) { player?.pause(); askAdultPin { applyCommand(c) } }
                    catch (e: Exception) { Toast.makeText(this@PlayerActivity, userMessage(e), Toast.LENGTH_LONG).show() }
                }
            }
        }
    }

    /** Fichier à plusieurs langues : la piste des Paramètres (VFQ...) est choisie d'elle-même, une fois par lecture (ensuite, ton choix reste). */
    private fun applyAudioPreference() {
        if (audioChosen) return
        val mp = player ?: return
        val tracks = (mp.audioTracks ?: return).filter { it.id >= 0 }
        val best = preferredTrack(tracks.map { it.name }, Prefs(this).audioPref) ?: return
        audioChosen = true
        if (mp.audioTrack != tracks[best].id) { mp.audioTrack = tracks[best].id; Journal.log("piste audio : " + tracks[best].name) }
    }

    private fun chooseTrack(audio: Boolean) {
        val mp = player ?: return
        val tracks = (if (audio) mp.audioTracks else mp.spuTracks) ?: emptyArray()
        if (tracks.isEmpty()) { flash(if (audio) "Une seule piste audio" else "Aucun sous-titre"); return }
        val current = if (audio) mp.audioTrack else mp.spuTrack
        val names = tracks.map { it.name ?: ("Piste " + it.id) }.toTypedArray()
        val checked = tracks.indexOfFirst { it.id == current }.coerceAtLeast(0)
        AlertDialog.Builder(this)
            .setTitle(if (audio) "Piste audio" else "Sous-titres")
            .setSingleChoiceItems(names, checked) { d, which ->
                if (audio) mp.audioTrack = tracks[which].id else mp.spuTrack = tracks[which].id
                d.dismiss()
            }
            .setNegativeButton("Fermer", null)
            .show()
    }

    // ------------------------------------------------------------------ états à l'écran

    private fun showLoading(text: String, sub: String) {
        loading.visibility = View.VISIBLE; spinner.visibility = View.VISIBLE; retry.visibility = View.GONE; loadBar.visibility = View.GONE
        loadingText.text = text; loadingSub.text = sub
    }
    private fun setLoading(text: String, sub: String) { loadingText.text = text; loadingSub.text = sub }

    private fun showError(message: String) {
        loading.visibility = View.VISIBLE; spinner.visibility = View.GONE; retry.visibility = View.VISIBLE; loadBar.visibility = View.GONE
        loadingText.text = message; loadingSub.text = ""
        bufferSpinner.visibility = View.GONE
    }

    private fun releasePlayer() {
        tickJob?.cancel(); hideJob?.cancel(); nextJob?.cancel()
        dismissTrouble()
        buffering = false
        try { player?.stop() } catch (_: Exception) { /* déjà arrêté */ }
        try { player?.detachViews() } catch (_: Exception) { /* déjà détaché */ }
        try { player?.release() } catch (_: Exception) { /* déjà libéré */ }
        try { libVlc?.release() } catch (_: Exception) { /* déjà libéré */ }
        player = null; libVlc = null
    }

    /** Une vidéo de la section XXX reprise après avoir quitté l'application : le NIP d'abord. */
    override fun onStart() {
        super.onStart()
        info?.let { service?.setPlayback(it.id, true) }
        if (info?.adult == true && !AdultGate.isOpen) { player?.pause(); askAdultPin(onCancel = { finish() }) {} }
    }

    override fun onStop() {
        super.onStop()
        if (player?.isPlaying == true) player?.pause()
        // Lecteur quitté des yeux : le partage peut reprendre (une application externe qui lit le flux le garde en retrait).
        info?.let { service?.setPlayback(it.id, false) }
        sendPing(finalPosition = false, playing = false)
        updateTvHome()
    }

    /** « Continuer à regarder » de la télé suit la lecture du catalogue (jamais la section XXX). */
    private fun updateTvHome() {
        val i = info ?: return
        val tid = i.torrentId ?: return
        val mp = player ?: return
        if (!i.vod || i.adult || lengthMs <= 0) return
        TvHome.playbackStopped(this, tid, i.fileIndex, showTitle, i.coverImage, mp.time, lengthMs)
    }

    override fun onDestroy() {
        val i = info
        sendPing(finalPosition = false, playing = false)
        if (i?.passkey != null) AppScope.scope.launch { SiteApi.stopWatching(i.passkey) }
        loadJob?.cancel()
        releasePlayer()
        closeCurrent()
        connection?.let { try { unbindService(it) } catch (_: Exception) { /* déjà détaché */ } }
        super.onDestroy()
    }

    companion object {
        const val EXTRA_SESSION = "session"
        /** Jeton de lecture remis par le catalogue (sans passer par un lien). */
        const val EXTRA_TOKEN = "token"
        /** Épisode de série : le lecteur propose le bon épisode suivant. */
        const val EXTRA_SERIES = "series"
        /** « all » (toute la série) ou « season » (jusqu'à la fin de la saison). */
        const val EXTRA_SCOPE = "scope"
        const val EXTRA_TITLE = "showTitle"
        const val EXTRA_SUB = "showSub"
        const val EXTRA_SEASON = "season"
        /** Faux : ne pas demander « continuer ou recommencer » (épisode enchaîné, lecture lancée depuis le site). */
        const val EXTRA_ASK = "ask"
        /** Changement de version : la seconde où reprendre et la durée de la version quittée. */
        const val EXTRA_START = "startAt"
        const val EXTRA_OLD_DURATION = "oldDuration"
        private const val TROUBLE_LOADING_S = 45L
        private const val TROUBLE_PLAYING_S = 30L
        private const val RESTART_AFTER_BYTES = 4f * 1024 * 1024
    }
}
