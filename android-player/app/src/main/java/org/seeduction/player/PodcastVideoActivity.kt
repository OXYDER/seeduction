package org.seeduction.player

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.MediaController
import android.widget.ProgressBar
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT

/** Un épisode de balado filmé, en plein écran, avec la reprise là où on était. La vidéo vient directement de l'éditeur. */
class PodcastVideoActivity : AppCompatActivity(), MediaController.MediaPlayerControl {
    companion object {
        fun intent(c: Context, e: PodcastEpisode): Intent {
            val heard = PodcastMemory.of(c, e)
            return Intent(c, PodcastVideoActivity::class.java)
                .putExtra("id", e.id).putExtra("show", e.showId).putExtra("showTitle", e.showTitle).putExtra("title", e.title).putExtra("url", e.url)
                .putExtra("date", e.date).putExtra("duration", e.duration ?: 0).putExtra("position", heard.position).putExtra("done", heard.done)
        }
    }

    private lateinit var episode: PodcastEpisode
    private lateinit var video: VLCVideoLayout
    private lateinit var spinner: ProgressBar
    private var controls: MediaController? = null
    private var vlc: LibVLC? = null
    private var player: MediaPlayer? = null
    private var position = 0L
    private var length = 0L
    private var savedAt = 0L
    private var finished = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = intent.getStringExtra("url")?.takeIf { playableStream(it) }
        val id = intent.getStringExtra("id")
        if (url == null || id == null) { finish(); return }
        val duration = intent.getIntExtra("duration", 0).takeIf { it > 0 }
        episode = PodcastEpisode(id, intent.getStringExtra("show") ?: "", intent.getStringExtra("showTitle") ?: "", null, intent.getStringExtra("title") ?: "", null, url, true, duration, intent.getStringExtra("date") ?: "", 0, false)
        position = savedInstanceState?.getLong("position") ?: (resumeAt(intent.getIntExtra("position", 0), duration, intent.getBooleanExtra("done", false)) * 1000L)
        length = (duration ?: 0) * 1000L
        RadioService.stop(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        video = VLCVideoLayout(this)
        spinner = ProgressBar(this)
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(video, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(spinner, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.CENTER))
            setOnClickListener { controls?.show() }
        }
        setContentView(root)
        controls = MediaController(this).apply { setMediaPlayer(this@PodcastVideoActivity); setAnchorView(root) }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putLong("position", position)
    }

    override fun onStart() {
        super.onStart()
        if (!::video.isInitialized || player != null) return
        val lib = LibVLC(this, arrayListOf("--http-reconnect", "--network-caching=3000"))
        vlc = lib
        val p = MediaPlayer(lib)
        player = p
        p.attachViews(video, null, false, false)
        p.setEventListener { ev -> runOnUiThread { if (p === player) on(ev) } }
        val kept = PodcastDownloads.fileOf(this, episode.id)
        val media = Media(lib, if (kept != null) Uri.fromFile(kept) else Uri.parse(episode.url))
        media.setHWDecoderEnabled(true, false)
        if (position > 0) media.addOption(":start-time=${position / 1000}")
        p.media = media
        media.release()
        p.play()
    }

    private fun on(ev: MediaPlayer.Event) {
        when (ev.type) {
            MediaPlayer.Event.Playing -> { spinner.visibility = View.GONE; controls?.show() }
            MediaPlayer.Event.Buffering -> spinner.visibility = if (ev.buffering < 100f) View.VISIBLE else View.GONE
            MediaPlayer.Event.TimeChanged -> if (ev.timeChanged > 0) {
                position = ev.timeChanged
                val now = SystemClock.elapsedRealtime()
                if (now - savedAt >= 60_000) { savedAt = now; save() }
            }
            MediaPlayer.Event.LengthChanged -> if (ev.lengthChanged > 0) length = ev.lengthChanged
            MediaPlayer.Event.EndReached -> {
                if (reachedEnd(position, length)) { finished = true; PodcastMemory.save(this, episode, length.coerceAtLeast(position), length, true); chain() }
                else { Toast.makeText(this, "La lecture s'est interrompue. Relance l'épisode pour reprendre.", Toast.LENGTH_LONG).show(); finish() }
            }
            MediaPlayer.Event.EncounteredError -> { Toast.makeText(this, "Impossible de lire cet épisode.", Toast.LENGTH_LONG).show(); finish() }
        }
    }

    /** La fin d'un épisode filmé : le suivant s'ouvre, si l'enchaînement est activé. */
    private fun chain() {
        val prefs = Prefs(this)
        val token = prefs.vodToken
        if (!prefs.autoNext || token == null) { finish(); return }
        val older = episode.showId in prefs.olderShows
        lifecycleScope.launch {
            val next = try {
                VodApi.podcastNext(token, episode.id, older)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("balado (suivant) : " + e.message)
                nextKept(episode, PodcastDownloads.shelf(this@PodcastVideoActivity).list().map { it.episode }, older)
            }
            if (next != null && next.id != episode.id) startActivity(intent(this@PodcastVideoActivity, next))
            finish()
        }
    }

    private fun save() {
        if (!finished) PodcastMemory.save(this, episode, position, length, false)
    }

    override fun onStop() {
        super.onStop()
        val p = player ?: return
        save()
        player = null
        controls?.hide()
        p.setEventListener(null)
        p.stop(); p.detachViews(); p.release()
        vlc?.release(); vlc = null
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // À la télécommande : OK met en pause, les flèches reculent ou avancent.
        if (event.action == KeyEvent.ACTION_DOWN) {
            val handled = when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> { if (isPlaying) pause() else start(); true }
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { seekTo((position + RadioService.BACK_MS).toInt()); true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { seekTo((position + RadioService.FORWARD_MS).toInt()); true }
                else -> false
            }
            if (handled) { controls?.show(); return true }
        }
        return super.dispatchKeyEvent(event)
    }

    // ---- la barre de commandes d'Android
    override fun start() { player?.play() }
    override fun pause() { player?.pause(); save() }
    override fun getDuration(): Int = length.toInt()
    override fun getCurrentPosition(): Int = position.toInt()
    override fun seekTo(pos: Int) {
        val top = if (length > 2000) length - 2000 else Long.MAX_VALUE
        position = pos.toLong().coerceIn(0L, top)
        player?.time = position
    }
    override fun isPlaying(): Boolean = player?.isPlaying == true
    override fun getBufferPercentage(): Int = 0
    override fun canPause() = true
    override fun canSeekBackward() = true
    override fun canSeekForward() = true
    override fun getAudioSessionId() = 0
}
