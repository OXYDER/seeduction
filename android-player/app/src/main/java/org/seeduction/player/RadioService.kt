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
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.concurrent.thread

enum class RadioState { IDLE, LOADING, PLAYING, PAUSED, ERROR }

/**
 * La radio continue quand on quitte l'application ou qu'on éteint l'écran : un service au premier plan avec sa notification (pause, arrêter),
 * les boutons des écouteurs, et la priorité audio d'Android (un appel ou une autre application met la radio en pause).
 * « Pause » coupe la connexion : en direct, reprendre veut dire se rebrancher, pas rejouer ce qu'on a manqué.
 */
class RadioService : Service() {
    companion object {
        private const val PLAY = "play"
        private const val TOGGLE = "toggle"
        private const val STOP = "stop"
        private const val NOTICE = 4100
        private const val CHANNEL = "radio"

        @Volatile var station: RadioStation? = null
            private set
        @Volatile var state = RadioState.IDLE
            private set
        /** Une radio joue ou se connecte : on ne lance pas de bande-annonce par-dessus. */
        val active: Boolean get() = state == RadioState.LOADING || state == RadioState.PLAYING

        private val watchers = CopyOnWriteArraySet<() -> Unit>()
        fun watch(w: () -> Unit) { watchers.add(w) }
        fun unwatch(w: () -> Unit) { watchers.remove(w) }
        private fun changed() { watchers.forEach { it() } }

        fun play(c: Context, s: RadioStation) {
            if (!playableStream(s.url)) return
            station = s; state = RadioState.LOADING; changed()
            ContextCompat.startForegroundService(c, Intent(c, RadioService::class.java).setAction(PLAY))
        }

        fun toggle(c: Context) {
            val s = station ?: return
            if (active) c.startService(Intent(c, RadioService::class.java).setAction(TOGGLE)) else play(c, s)
        }

        /** Une vidéo démarre, le profil change, on se déconnecte : la radio se tait et sa notification disparaît. */
        fun stop(c: Context) {
            if (station == null) return
            station = null; state = RadioState.IDLE; changed()
            c.stopService(Intent(c, RadioService::class.java))
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private var vlc: LibVLC? = null
    private var player: MediaPlayer? = null
    private var session: MediaSession? = null
    private var focus: AudioFocusRequest? = null
    private var pausedByFocus = false
    private var retries = 0
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private val audio by lazy { getSystemService(Context.AUDIO_SERVICE) as AudioManager }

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
        val s = station
        if (s == null || intent?.action == STOP) { if (s != null) stop(this) else stopSelf(); return START_NOT_STICKY }
        when (intent?.action) {
            PLAY -> { retries = 0; start(s) }
            TOGGLE -> if (active) pause(false) else resume()
        }
        return START_NOT_STICKY
    }

    private fun resume() {
        val s = station ?: return
        pausedByFocus = false; retries = 0
        start(s)
    }

    private fun start(s: RadioStation) {
        closePlayer()
        if (!askFocus()) { set(RadioState.PAUSED); return }
        set(RadioState.LOADING)
        wake?.acquire(12 * 3600_000L); wifi?.acquire()
        try {
            val lib = vlc ?: LibVLC(this, arrayListOf("--no-video", "--http-reconnect", "--network-caching=3000")).also { vlc = it }
            val p = MediaPlayer(lib)
            player = p
            p.setEventListener { e ->
                if (p !== player) return@setEventListener
                when (e.type) {
                    MediaPlayer.Event.Playing -> { retries = 0; set(RadioState.PLAYING) }
                    MediaPlayer.Event.EncounteredError, MediaPlayer.Event.EndReached -> main.post { lost(p) }
                }
            }
            val media = Media(lib, Uri.parse(s.url))
            media.addOption(":no-video")
            p.media = media
            media.release()
            p.play()
        } catch (e: Exception) {
            Journal.log("radio : " + e.message)
            set(RadioState.ERROR); rest()
        }
    }

    /** La diffusion s'est coupée : on se rebranche quelques fois avant de le dire. */
    private fun lost(p: MediaPlayer) {
        val s = station ?: return
        if (p !== player) return
        if (retries < 3) {
            retries++
            set(RadioState.LOADING)
            main.postDelayed({ if (player === p && station == s && state == RadioState.LOADING) start(s) }, 1500L * retries)
        } else {
            closePlayer(); set(RadioState.ERROR); rest()
        }
    }

    private fun pause(byFocus: Boolean) {
        if (station == null) return
        pausedByFocus = byFocus
        main.removeCallbacksAndMessages(null)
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
        thread { try { p.stop(); p.release() } catch (e: Exception) { Journal.log("radio : " + e.message) } }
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

    private fun set(next: RadioState) {
        if (station == null) return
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
        val playing = active
        val text = when (state) {
            RadioState.LOADING -> "Connexion à la station…"
            RadioState.ERROR -> "La station ne répond pas"
            RadioState.PAUSED -> "En pause"
            else -> s?.let { stationLine(it) } ?: "Radio"
        }
        session?.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, s?.name ?: "Radio").putString(MediaMetadata.METADATA_KEY_ARTIST, text).build())
        session?.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build())
        val open = PendingIntent.getActivity(this, 4101, Intent(this, VodHomeActivity::class.java).putExtra(VodHomeActivity.EXTRA_TAB, "radio")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        @Suppress("DEPRECATION")
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
        val notice = builder
            .setSmallIcon(R.drawable.ic_radio)
            .setContentTitle(s?.name ?: "Radio")
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(playing)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(if (playing) R.drawable.ic_pause else R.drawable.ic_play, if (playing) "Pause" else "Écouter", TOGGLE, 4102))
            .addAction(action(R.drawable.ic_close, "Arrêter", STOP, 4103))
            .setStyle(Notification.MediaStyle().setMediaSession(session?.sessionToken).setShowActionsInCompactView(0, 1))
            .build()
        try {
            ServiceCompat.startForeground(this, NOTICE, notice, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        } catch (e: Exception) {
            Journal.log("radio (notification) : " + e.message)
        }
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        closePlayer()
        rest()
        if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else @Suppress("DEPRECATION") audio.abandonAudioFocus(onFocus)
        try { unregisterReceiver(unplugged) } catch (_: IllegalArgumentException) {}
        session?.release(); session = null
        vlc?.let { lib -> thread { try { lib.release() } catch (_: Exception) {} } }
        vlc = null
        // Android a arrêté le service de lui-même : l'écran ne doit pas croire que ça joue encore.
        if (station != null) { state = RadioState.PAUSED; changed() }
        super.onDestroy()
    }
}
