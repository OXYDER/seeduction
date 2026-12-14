package org.seeduction.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import java.util.concurrent.CopyOnWriteArraySet
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlin.concurrent.thread

enum class RadioState { IDLE, LOADING, PLAYING, PAUSED, ERROR }

/**
 * L'écoute (radio ou balado audio) continue quand on quitte l'application ou qu'on éteint l'écran : un service au premier plan avec sa notification (pause, arrêter),
 * les boutons des écouteurs, et la priorité audio d'Android (un appel ou une autre application met la radio en pause).
 * « Pause » coupe la connexion : pour une radio, reprendre veut dire se rebrancher au direct ; pour un épisode de balado, repartir d'où on était.
 */
class RadioService : Service() {
    companion object {
        private const val PLAY = "play"
        private const val TOGGLE = "toggle"
        private const val STOP = "stop"
        private const val SEEK = "seek"
        private const val BACK = "back"
        private const val FORWARD = "forward"
        private const val EQUALIZE = "equalize"
        private const val PREVIOUS = "previous"
        private const val NEXT = "next"
        private const val FOLLOW_EVERY = 2_000L
        private const val ASK_EVERY = 20_000L
        const val BACK_MS = -15_000L
        const val FORWARD_MS = 30_000L
        private const val SAVE_EVERY = 60_000L
        private const val NOTICE = 4100
        private const val CHANNEL = "radio"

        @Volatile var station: RadioStation? = null
            private set
        @Volatile var state = RadioState.IDLE
            private set
        /** L'épisode de balado en écoute (jamais en même temps qu'une station). */
        @Volatile var episode: PodcastEpisode? = null
            private set
        @Volatile var position = 0L // millisecondes, pour un épisode
            private set
        @Volatile var length = 0L
            private set
        /** L'album en écoute (jamais en même temps qu'une station ou un balado) et l'ordre de ses pistes. */
        @Volatile var music: MusicAlbumPage? = null
            private set
        @Volatile var queue: PlayQueue? = null
            private set
        @Volatile var repeat = Repeat.OFF
            private set
        /** Où en est le téléchargement de la piste, ou pourquoi elle ne joue pas. */
        @Volatile var musicNote = ""
            private set
        val track: MusicTrack? get() { val page = music ?: return null; val q = queue ?: return null; return page.tracks.getOrNull(q.current) }
        /** Rien à l'écoute : ni station, ni balado, ni album. */
        val idle: Boolean get() = station == null && episode == null && music == null

        /** Ce qui joue sur la station : la chanson, l'émission, les dernières chansons. */
        @Volatile var onAir = OnAir()
            private set
        private var audioId = 0

        /** La session audio de l'écoute : le spectre s'y branche, et n'entend que ce son-là. */
        @Synchronized fun audioSession(c: Context): Int {
            if (audioId <= 0) audioId = (c.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager).generateAudioSessionId()
            return audioId
        }

        /** L'égaliseur vient de changer : on l'applique à ce qui joue. */
        fun equalize(c: Context) {
            if (active) c.startService(Intent(c, RadioService::class.java).setAction(EQUALIZE))
        }

        /** Écouter un album, à partir d'une piste (position dans sa liste). */
        fun playAlbum(c: Context, page: MusicAlbumPage, start: Int, shuffle: Boolean = false) {
            if (page.tracks.isEmpty()) return
            remember(c)
            station = null; episode = null; onAir = OnAir()
            music = page
            queue = PlayQueue(page.tracks.size, if (shuffle) page.tracks.indices.random() else start, shuffle)
            restartTrack(c)
        }

        private fun restartTrack(c: Context) {
            position = 0L; length = 0L; musicNote = ""
            launch(c)
        }

        /** Une piste choisie dans l'album en cours. */
        fun playTrack(c: Context, at: Int) {
            val q = queue ?: return
            if (q.current == at && active) return
            q.jump(at); restartTrack(c)
        }

        fun nextTrack(c: Context) {
            val q = queue ?: return
            if (q.next(repeat) != null) restartTrack(c)
        }

        /** Après quelques secondes, « précédent » recommence d'abord la piste en cours. */
        fun previousTrack(c: Context) {
            val q = queue ?: return
            if (position < 4_000) q.previous()
            restartTrack(c)
        }

        fun toggleShuffle() { queue?.let { it.shuffle(!it.shuffled); changed() } }

        fun cycleRepeat() { repeat = Repeat.entries[(repeat.ordinal + 1) % Repeat.entries.size]; changed() }

        /** Aller à un moment précis d'un épisode ou d'une piste. */
        fun seekTo(c: Context, ms: Long) { seek(c, ms - position) }

        /** Une radio, un balado ou un album joue ou se connecte : on ne lance pas de bande-annonce par-dessus. */
        val active: Boolean get() = state == RadioState.LOADING || state == RadioState.PLAYING

        private val watchers = CopyOnWriteArraySet<() -> Unit>()
        fun watch(w: () -> Unit) { watchers.add(w) }
        fun unwatch(w: () -> Unit) { watchers.remove(w) }
        private fun changed() { watchers.forEach { it() } }

        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        fun play(c: Context, s: RadioStation) {
            if (!playableStream(s.url)) return
            remember(c)
            music = null; queue = null
            episode = null; station = s; onAir = OnAir()
            launch(c)
            // Retenu pour « Continuer à écouter » : une fois par station mise, jamais pendant l'écoute.
            val token = Prefs(c).vodToken ?: return
            scope.launch {
                try { VodApi.radioListened(token, s.id) }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { Journal.log("écoute (historique) : " + e.message) }
            }
        }

        fun playEpisode(c: Context, e: PodcastEpisode) {
            if (!playableStream(e.url)) return
            remember(c)
            music = null; queue = null
            station = null; episode = e; onAir = OnAir()
            val heard = PodcastMemory.of(c, e)
            position = resumeAt(heard.position, e.duration, heard.done) * 1000L
            length = (e.duration ?: 0) * 1000L
            launch(c)
        }

        private fun launch(c: Context) {
            state = RadioState.LOADING; changed()
            ContextCompat.startForegroundService(c, Intent(c, RadioService::class.java).setAction(PLAY))
        }

        fun toggle(c: Context) {
            if (idle) return
            if (active) c.startService(Intent(c, RadioService::class.java).setAction(TOGGLE)) else launch(c)
        }

        /** Avancer ou reculer dans un épisode ou une piste. */
        fun seek(c: Context, deltaMs: Long) {
            if (episode == null && music == null) return
            val top = if (length > 0) length - 2000 else Long.MAX_VALUE
            position = (position + deltaMs).coerceIn(0L, top.coerceAtLeast(0L))
            changed()
            if (active) c.startService(Intent(c, RadioService::class.java).setAction(SEEK))
        }

        /** Une vidéo démarre, le profil change, on se déconnecte : l'écoute se tait et sa notification disparaît. */
        fun stop(c: Context) {
            if (idle) return
            remember(c)
            station = null; episode = null; music = null; queue = null; state = RadioState.IDLE; onAir = OnAir(); changed()
            c.stopService(Intent(c, RadioService::class.java))
        }

        /** Retient où on est rendu dans l'épisode en cours. */
        private fun remember(c: Context, done: Boolean = false) {
            val e = episode ?: return
            PodcastMemory.save(c, e, position, length, done)
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private var vlc: LibVLC? = null
    private var player: MediaPlayer? = null
    private var session: MediaSession? = null
    private var focus: AudioFocusRequest? = null
    private var pausedByFocus = false
    private var retries = 0
    private var savedAt = 0L
    private var lostAt = 0L
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private val audio by lazy { getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    private var source: MusicSource? = null // le torrent derrière la piste écoutée
    private var loading: Job? = null
    @Volatile private var wanted = 0 // change dès qu'on demande autre chose : un chargement en retard ne fait plus rien
    private var airOf: String? = null // la station à laquelle se rapporte ce qui suit
    private var fromSite = OnAir() // ce que le site a trouvé chez le diffuseur
    private var fromStream: Song? = null // le titre glissé dans la diffusion
    private var streamText: String? = null
    private var heard = emptyList<Song>()
    private var misses = 0

    /** Tant qu'une station joue, on demande au site ce qui passe. */
    private val askSite = object : Runnable {
        override fun run() {
            main.removeCallbacks(this)
            val s = station ?: return
            if (state != RadioState.PLAYING) return
            main.postDelayed(this, ASK_EVERY)
            val token = Prefs(this@RadioService).vodToken ?: return
            scope.launch {
                val found = try { VodApi.radioNow(token, s.id) }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { null }
                main.post {
                    if (station?.id != s.id) return@post
                    // Un raté passager ne fait pas disparaître le titre ; trois de suite, si.
                    if (found != null) { fromSite = found; misses = 0 } else if (++misses >= 3) fromSite = OnAir()
                    refreshAir()
                }
            }
        }
    }

    /** Pendant qu'un album est à l'écoute : la piste suivante est préparée dès que la piste en cours est arrivée. */
    private val followTorrent = object : Runnable {
        override fun run() {
            main.removeCallbacks(this)
            val page = music ?: return
            val q = queue ?: return
            val from = source ?: return
            main.postDelayed(this, FOLLOW_EVERY)
            val asked = wanted
            val next = q.peek(repeat)?.let { page.tracks.getOrNull(it) }
            scope.launch {
                try { from.follow(page, next) { asked == wanted } }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { Journal.log("écoute (suite) : " + e.message) }
            }
        }
    }

    private val onFocus = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> pause(false)
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> if (active) pause(true)
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> player?.volume = 30
            AudioManager.AUDIOFOCUS_GAIN -> { player?.volume = 100; if (pausedByFocus) resume() }
        }
    }
    /** Écouteurs débranchés : on ne continue pas à tue-tête dans la pièce. */
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) { pause(false) }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT >= 26) {
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(
                NotificationChannel(CHANNEL, "Radio", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        }
        session = MediaSession(this, "seeduction-radio").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() { resume() }
                override fun onPause() { pause(false) }
                override fun onStop() { stop(this@RadioService) }
                override fun onRewind() { seek(this@RadioService, BACK_MS) }
                override fun onFastForward() { seek(this@RadioService, FORWARD_MS) }
                override fun onSeekTo(pos: Long) { seek(this@RadioService, pos - position) }
                override fun onSkipToPrevious() { previousTrack(this@RadioService) }
                override fun onSkipToNext() { nextTrack(this@RadioService) }
            })
            isActive = true
        }
        ContextCompat.registerReceiver(this, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
        wake = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "seeduction:radio").apply { setReferenceCounted(false) }
        @Suppress("DEPRECATION")
        wifi = (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "seeduction:radio").apply { setReferenceCounted(false) }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android exige la notification tout de suite après le démarrage.
        show()
        val playing = !idle
        if (!playing || intent?.action == STOP) { if (playing) stop(this) else stopSelf(); return START_NOT_STICKY }
        when (intent?.action) {
            PLAY -> { retries = 0; lostAt = 0L; start() }
            TOGGLE -> if (active) pause(false) else resume()
            SEEK -> { player?.time = position; show(); remember(this) }
            PREVIOUS -> previousTrack(this)
            NEXT -> nextTrack(this)
            EQUALIZE -> player?.let { equalizeNow(it) }
            BACK -> seek(this, BACK_MS)
            FORWARD -> seek(this, FORWARD_MS)
        }
        return START_NOT_STICKY
    }

    private fun resume() {
        if (idle) return
        pausedByFocus = false; retries = 0
        start()
    }

    private fun start() {
        val s = station
        val e = episode
        val asked = ++wanted
        loading?.cancel()
        if (music != null) { startTrack(asked); return }
        closeSource()
        val url = s?.url ?: e?.url ?: return
        closePlayer()
        if (!askFocus()) { set(RadioState.PAUSED); return }
        set(RadioState.LOADING)
        wake?.acquire(12 * 3600_000L); wifi?.acquire()
        // Un épisode téléchargé se lit sur l'appareil, avec ou sans réseau.
        val kept = e?.let { PodcastDownloads.fileOf(this, it.id) }
        open(if (kept != null) Uri.fromFile(kept) else Uri.parse(url), s, e != null)
    }

    /** La piste d'un album : le torrent d'abord (sur l'appareil ou à télécharger), puis VLC la lit sur le serveur local. */
    private fun startTrack(asked: Int) {
        val page = music ?: return
        val piece = track ?: return
        closePlayer()
        if (!askFocus()) { set(RadioState.PAUSED); return }
        musicNote = ""
        set(RadioState.LOADING)
        wake?.acquire(12 * 3600_000L); wifi?.acquire()
        val from = source ?: MusicSource(this).also { source = it }
        loading = scope.launch {
            try {
                val url = from.open(page, piece, { asked == wanted }) { note ->
                    main.post { if (asked == wanted && note != musicNote) { musicNote = note; changed() } }
                } ?: return@launch
                main.post {
                    if (asked != wanted || music !== page) return@post
                    musicNote = ""
                    open(Uri.parse(url), null, true)
                    followTorrent.run()
                }
            } catch (x: CancellationException) {
                throw x
            } catch (x: Exception) {
                Journal.log("écoute (piste) : " + x.message)
                main.post { if (asked == wanted && music === page) { musicNote = userMessage(x); set(RadioState.ERROR); rest() } }
            }
        }
    }

    /** `resumable` : on peut reprendre où on était (épisode, piste), pas pour une station en direct. */
    private fun open(uri: Uri, s: RadioStation?, resumable: Boolean) {
        try {
            val options = arrayListOf("--no-video", "--http-reconnect", "--network-caching=3000")
            audioSession(this).takeIf { it > 0 }?.let { options.add("--audiotrack-session-id=$it") }
            val lib = vlc ?: LibVLC(this, options).also { vlc = it }
            val p = MediaPlayer(lib)
            p.setAudioOutput("android_audiotrack") // la sortie qui respecte la session audio, donc le spectre
            equalizeNow(p)
            player = p
            savedAt = SystemClock.elapsedRealtime()
            p.setEventListener { ev ->
                if (p !== player) return@setEventListener
                when (ev.type) {
                    MediaPlayer.Event.Playing -> { if (station != null) retries = 0; set(RadioState.PLAYING); if (station != null) main.post(askSite) }
                    MediaPlayer.Event.TimeChanged -> if (station == null && ev.timeChanged > 0) tick(ev.timeChanged)
                    MediaPlayer.Event.LengthChanged -> if (station == null && ev.lengthChanged > 0) { length = ev.lengthChanged; main.post { if (player === p) { show(); changed() } } }
                    MediaPlayer.Event.EncounteredError -> main.post { lost(p) }
                    MediaPlayer.Event.EndReached -> main.post {
                        if (player !== p) return@post
                        when {
                            music != null && trackEnded(position, length) -> trackFinished()
                            episode != null && reachedEnd(position, length) -> finished()
                            else -> lost(p)
                        }
                    }
                }
            }
            val media = Media(lib, uri)
            media.addOption(":no-video")
            if (s != null) {
                if (airOf != s.id) { airOf = s.id; fromSite = OnAir(); heard = emptyList(); misses = 0 }
                fromStream = null; streamText = null
                media.setEventListener { ev ->
                    if (ev.type != IMedia.Event.MetaChanged || p !== player) return@setEventListener
                    val raw = media.getMeta(IMedia.Meta.NowPlaying)
                    if (raw == streamText) return@setEventListener
                    streamText = raw
                    fromStream = icySong(raw, s.name, System.currentTimeMillis())
                    refreshAir()
                }
            }
            if (resumable && position > 0) media.addOption(":start-time=${position / 1000}")
            p.media = media
            media.release()
            p.play()
        } catch (ex: Exception) {
            Journal.log("écoute : " + ex.message)
            set(RadioState.ERROR); rest()
        }
    }

    /** Réunit ce que disent le site et la diffusion ; l'affichage ne bouge que si quelque chose a changé. */
    private fun refreshAir() {
        if (station == null) return
        val now = System.currentTimeMillis()
        val song = (fromSite.song ?: fromStream)?.let { if (it.at > 0) it else it.copy(at = now) }
        heard = mergeHeard(heard, fromSite.recent + listOfNotNull(song))
        val current = song?.let { s -> heard.firstOrNull { songKey(it) == songKey(s) } ?: s }
        val next = OnAir(current, fromSite.show, heard.filter { current == null || songKey(it) != songKey(current) })
        if (next == onAir) return
        onAir = next
        show(); changed()
    }

    private fun equalizeNow(p: MediaPlayer) {
        try {
            val settings = EqSettings.decode(Prefs(this).equalizer)
            p.setEqualizer(if (!settings.on) null else MediaPlayer.Equalizer.create().apply {
                setPreAmp(settings.preamp)
                settings.bands.take(MediaPlayer.Equalizer.getBandCount()).forEachIndexed { i, v -> setAmp(i, v) }
            })
        } catch (e: Exception) {
            Journal.log("égaliseur : " + e.message)
        }
    }

    /** L'épisode avance : la position est retenue chaque minute (pas plus, pour ménager le serveur). */
    private fun tick(time: Long) {
        position = time
        if (retries > 0 && time > lostAt + 30_000) retries = 0
        val now = SystemClock.elapsedRealtime()
        if (now - savedAt >= SAVE_EVERY) { savedAt = now; remember(this) }
    }

    private fun trackFinished() {
        val q = queue ?: return
        if (q.advance(repeat) == null) { stop(this); return }
        position = 0L; length = 0L; retries = 0; lostAt = 0L
        start()
    }

    private fun finished() {
        val e = episode ?: return
        PodcastMemory.save(this, e, length.coerceAtLeast(position), length, true)
        position = 0L
        val prefs = Prefs(this)
        val token = prefs.vodToken
        if (!prefs.autoNext || token == null) { stop(this); return }
        val older = e.showId in prefs.olderShows
        closePlayer()
        set(RadioState.LOADING)
        thread(name = "balado-suivant") {
            // Le site choisit ; sans réseau, on prend parmi les épisodes téléchargés.
            val next = try {
                runBlocking { VodApi.podcastNext(token, e.id, older) }
            } catch (x: CancellationException) {
                throw x
            } catch (x: Exception) {
                Journal.log("balado (suivant) : " + x.message)
                nextKept(e, PodcastDownloads.shelf(this).list().map { it.episode }, older)
            }
            main.post {
                // Entre-temps le membre a pu arrêter ou choisir autre chose.
                if (episode?.id != e.id || state != RadioState.LOADING) return@post
                if (next == null || next.id == e.id || !playableStream(next.url)) { stop(this); return@post }
                episode = next
                val heard = PodcastMemory.of(this, next)
                position = resumeAt(heard.position, next.duration, heard.done) * 1000L
                length = (next.duration ?: 0) * 1000L
                retries = 0; lostAt = 0L
                start()
            }
        }
    }

    /** La diffusion s'est coupée : on se rebranche quelques fois avant de le dire. */
    private fun lost(p: MediaPlayer) {
        if (idle) return
        if (p !== player) return
        if (retries < 3) {
            retries++
            lostAt = position
            set(RadioState.LOADING)
            main.postDelayed({ if (player === p && state == RadioState.LOADING) start() }, 1500L * retries)
        } else {
            closePlayer(); set(RadioState.ERROR); rest()
        }
    }

    private fun pause(byFocus: Boolean) {
        if (idle) return
        pausedByFocus = byFocus
        remember(this)
        main.removeCallbacksAndMessages(null)
        wanted++; loading?.cancel()
        if (music != null) main.post(followTorrent) // le téléchargement de la piste continue : la suite de son suivi aussi
        closePlayer()
        set(RadioState.PAUSED)
        rest()
    }

    /** Rien ne joue : l'appareil peut dormir. */
    private fun rest() {
        try { wake?.release() } catch (_: RuntimeException) {}
        try { wifi?.release() } catch (_: RuntimeException) {}
    }

    /** Fermé à part : couper une diffusion qui ne répond plus peut prendre plusieurs secondes. */
    private fun closePlayer() {
        val p = player ?: return
        player = null
        p.setEventListener(null)
        thread { try { p.stop(); p.release() } catch (e: Exception) { Journal.log("écoute : " + e.message) } }
    }

    private fun askFocus(): Boolean {
        val result = if (Build.VERSION.SDK_INT >= 26) {
            val request = focus ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setOnAudioFocusChangeListener(onFocus).build().also { focus = it }
            audio.requestAudioFocus(request)
        } else {
            @Suppress("DEPRECATION") audio.requestAudioFocus(onFocus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        }
        return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }

    private fun closeSource() {
        main.removeCallbacks(followTorrent)
        source?.close(); source = null
    }

    private fun set(next: RadioState) {
        if (idle) return
        state = next
        show()
        changed()
    }

    private fun action(icon: Int, label: String, what: String, code: Int): Notification.Action {
        val pending = PendingIntent.getService(this, code, Intent(this, RadioService::class.java).setAction(what), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        @Suppress("DEPRECATION")
        return Notification.Action.Builder(icon, label, pending).build()
    }

    private fun show() {
        val s = station
        val e = episode
        val playing = active
        val piece = track
        val page = music
        val title = piece?.title ?: s?.name ?: e?.title ?: "Radio"
        val air = if (s != null && state == RadioState.PLAYING) onAir else OnAir()
        val text = if (page != null && piece != null) when (state) {
            RadioState.LOADING -> musicNote.ifEmpty { "Chargement de la piste…" }
            RadioState.ERROR -> musicNote.ifEmpty { "Impossible de lire la piste" }
            RadioState.PAUSED -> "En pause · " + page.artistOf(piece)
            else -> listOf(page.artistOf(piece), page.album.title).filter { it.isNotEmpty() }.joinToString(" · ")
        } else when (state) {
            RadioState.LOADING -> if (e == null) "Connexion à la station…" else "Chargement de l'épisode…"
            RadioState.ERROR -> if (e == null) "La station ne répond pas" else "Impossible de lire l'épisode"
            RadioState.PAUSED -> "En pause" + if (e == null) "" else " · " + e.showTitle
            else -> s?.let { air.song?.let(::songLine) ?: air.show ?: stationLine(it) } ?: e?.showTitle ?: "Radio"
        }
        // Montre, voiture, écran verrouillé : la chanson en titre quand on la connaît.
        val playingSong = air.song
        val metadata = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, playingSong?.title ?: title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, if (playingSong == null) text else listOf(playingSong.artist, title).filter { it.isNotEmpty() }.joinToString(" · "))
        if (page != null && piece != null) metadata.putString(MediaMetadata.METADATA_KEY_ARTIST, page.artistOf(piece)).putString(MediaMetadata.METADATA_KEY_ALBUM, page.album.title)
        if (s == null && length > 0) metadata.putLong(MediaMetadata.METADATA_KEY_DURATION, length)
        session?.setMetadata(metadata.build())
        var actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP
        if (e != null) actions = actions or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_REWIND or PlaybackState.ACTION_FAST_FORWARD
        if (page != null) actions = actions or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SKIP_TO_NEXT
        session?.setPlaybackState(PlaybackState.Builder()
            .setActions(actions)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, if (s == null) position else PlaybackState.PLAYBACK_POSITION_UNKNOWN, if (playing) 1f else 0f).build())
        val open = PendingIntent.getActivity(this, 4101, Intent(this, VodHomeActivity::class.java).putExtra(VodHomeActivity.EXTRA_TAB, if (page != null) "musique" else if (e != null) "balados" else "radio")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        @Suppress("DEPRECATION")
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
        builder
            .setSmallIcon(if (page != null) R.drawable.ic_music else R.drawable.ic_radio)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(playing)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (e != null) builder.addAction(action(R.drawable.ic_replay, "Reculer de 15 secondes", BACK, 4104))
        if (page != null) builder.addAction(action(R.drawable.ic_previous, "Piste précédente", PREVIOUS, 4106))
        builder.addAction(action(if (playing) R.drawable.ic_pause else R.drawable.ic_play, if (playing) "Pause" else "Écouter", TOGGLE, 4102))
        if (e != null) builder.addAction(action(R.drawable.ic_forward, "Avancer de 30 secondes", FORWARD, 4105))
        if (page != null) builder.addAction(action(R.drawable.ic_next, "Piste suivante", NEXT, 4107))
        builder.addAction(action(R.drawable.ic_close, "Arrêter", STOP, 4103))
        val compact = if (e != null || page != null) intArrayOf(0, 1, 2) else intArrayOf(0, 1)
        val notice = builder.setStyle(Notification.MediaStyle().setMediaSession(session?.sessionToken).setShowActionsInCompactView(*compact)).build()
        try {
            ServiceCompat.startForeground(this, NOTICE, notice, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        } catch (ex: Exception) {
            Journal.log("écoute (notification) : " + ex.message)
        }
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        wanted++; loading?.cancel()
        closeSource()
        closePlayer()
        rest()
        if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else @Suppress("DEPRECATION") audio.abandonAudioFocus(onFocus)
        try { unregisterReceiver(unplugged) } catch (_: IllegalArgumentException) {}
        session?.release(); session = null
        vlc?.let { lib -> thread { try { lib.release() } catch (_: Exception) {} } }
        vlc = null
        // Android a arrêté le service de lui-même : l'écran ne doit pas croire que ça joue encore.
        if (!idle) { remember(this); state = RadioState.PAUSED; changed() }
        super.onDestroy()
    }
}
