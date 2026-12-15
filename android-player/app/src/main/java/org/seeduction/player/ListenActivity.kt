package org.seeduction.player

import android.Manifest
import android.content.pm.PackageManager
import android.media.audiofx.Visualizer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.MediaPlayer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/**
 * « Lecture en cours » : la station, l'épisode ou la piste d'un album, ce qui joue, le spectre avec ses effets, les dernières chansons (ou les pistes de l'album) et l'égaliseur.
 * Le spectre lit le son de l'application ; Android exige pour ça l'autorisation « micro », demandée ici seulement. Rien n'est enregistré ni envoyé.
 */
class ListenActivity : AppCompatActivity() {
    private lateinit var art: FrameLayout
    private lateinit var name: TextView
    private lateinit var song: TextView
    private lateinit var detail: TextView
    private lateinit var toggle: LinearLayout
    private lateinit var spectrum: SpectrumView
    private lateinit var allow: View
    private lateinit var effects: LinearLayout
    private lateinit var recent: LinearLayout
    private lateinit var recentBox: View
    private lateinit var trackBox: LinearLayout
    private lateinit var trackList: LinearLayout
    private lateinit var trackModes: LinearLayout
    private lateinit var skips: LinearLayout
    private lateinit var seekRow: LinearLayout
    private lateinit var seekBar: SeekBar
    private lateinit var elapsed: TextView
    private lateinit var total: TextView
    private var seeking = false
    private var shownTrack = -2
    private var shownAlbum: MusicAlbumPage? = null
    private val main = Handler(Looper.getMainLooper())
    private val clock = object : Runnable { override fun run() { progress(); main.postDelayed(this, 1000) } }
    private lateinit var presets: LinearLayout
    private lateinit var sliders: LinearLayout
    private lateinit var onOff: LinearLayout
    private var visualizer: Visualizer? = null
    private var eq = EqSettings()
    private var shownRecent: List<Song>? = null
    private var shownPlaying: Boolean? = null
    private val watcher: () -> Unit = { update() }

    private val ask = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) listen() else paintAllow("Autorisation refusée : le spectre reste éteint. L'égaliseur fonctionne quand même.")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        eq = EqSettings.decode(Prefs(this).equalizer)
        val tv = isTv()
        val two = wide()
        val side = dp(if (tv) 44 else 14)
        val left = column()
        val right = column()

        // ce qui joue
        art = FrameLayout(this)
        name = label("", 17f, Ui.TEXT, Ui.black).apply { maxLines = 2 }
        song = label("", 14f, Ui.GOLD2, Ui.bold).apply { maxLines = 2; setPadding(0, dp(3), 0, 0) }
        detail = label("", 11.5f, Ui.MUTED).apply { maxLines = 2; setPadding(0, dp(2), 0, 0) }
        left.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            addView(art, LinearLayout.LayoutParams(dp(84), dp(84)))
            addView(column().apply { setPadding(dp(12), 0, 0, 0); addView(name); addView(song); addView(detail) }, LinearLayout.LayoutParams(0, WRAP, 1f))
        })
        // où on en est dans la piste ou l'épisode
        elapsed = label("", 11f, Ui.MUTED)
        total = label("", 11f, Ui.MUTED).apply { gravity = Gravity.END }
        seekBar = SeekBar(this).apply {
            max = 1000; keyProgressIncrement = 20; contentDescription = "Position"
            progressTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD2)
            thumbTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD2)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(b: SeekBar?, value: Int, fromUser: Boolean) {
                    // À la télécommande, chaque appui déplace tout de suite ; au doigt, on attend qu'il lâche.
                    if (fromUser && !seeking) jump(value)
                }
                override fun onStartTrackingTouch(b: SeekBar?) { seeking = true }
                override fun onStopTrackingTouch(b: SeekBar?) { seeking = false; jump(progress) }
            })
        }
        seekRow = row().apply {
            setPadding(0, dp(8), 0, 0)
            addView(elapsed, LinearLayout.LayoutParams(dp(44), WRAP))
            addView(seekBar, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(total, LinearLayout.LayoutParams(dp(44), WRAP))
        }
        left.addView(seekRow)

        toggle = row()
        skips = row()
        left.addView(row().apply {
            setPadding(0, dp(10), 0, dp(10))
            addView(toggle)
            skips.addView(chip("⏮", false) { RadioService.previousTrack(this@ListenActivity) }.apply { contentDescription = "Piste précédente" }, spaced())
            skips.addView(chip("⏭", false) { RadioService.nextTrack(this@ListenActivity) }.apply { contentDescription = "Piste suivante" }, spaced())
            addView(skips)
            addView(chip("Arrêter", false) { RadioService.stop(this@ListenActivity) }, spaced())
            addView(chip("Retour", false) { finish() }, spaced())
        })

        // spectre
        spectrum = SpectrumView(this).apply {
            effect = Prefs(this@ListenActivity).spectrumEffect
            isClickable = true; isFocusable = true; contentDescription = "Spectre : appuie pour changer d'effet"
            setOnClickListener { pickEffect(effect + 1) }
            tvFocus(8f, 1.02f)
        }
        val stage = FrameLayout(this).apply {
            background = roundRect(Fx.alpha(Ui.SURFACE, 0.9f), dpf(10f), Ui.LINE, dp(1))
            setPadding(dp(8), dp(8), dp(8), dp(8))
            addView(spectrum, FrameLayout.LayoutParams(MATCH, MATCH))
        }
        allow = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(14), dp(10), dp(14), dp(10)) }
        stage.addView(allow, FrameLayout.LayoutParams(MATCH, MATCH))
        left.addView(stage, LinearLayout.LayoutParams(MATCH, dp(if (tv) 190 else 170)))
        effects = row()
        left.addView(scroller(effects))
        paintEffects()

        // dernières chansons
        recent = column()
        recentBox = column().apply { addView(sectionTitle("Dernières chansons").apply { setPadding(paddingLeft, dp(14), 0, dp(6)) }); addView(recent) }
        left.addView(recentBox)

        // les pistes de l'album
        trackModes = row()
        trackList = column()
        trackBox = column().apply {
            addView(sectionTitle("Pistes de l'album").apply { setPadding(paddingLeft, dp(14), 0, dp(6)) })
            addView(scroller(trackModes))
            addView(trackList)
        }
        left.addView(trackBox)

        // égaliseur
        right.addView(sectionTitle("Égaliseur").apply { setPadding(paddingLeft, if (two) 0 else dp(18), 0, dp(6)) })
        onOff = row()
        right.addView(onOff)
        presets = row()
        right.addView(scroller(presets))
        sliders = column()
        right.addView(sliders)
        paintEqualizer()

        val body = LinearLayout(this).apply {
            orientation = if (two) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
            setPadding(side, dp(if (tv) 24 else 40), side, dp(32)); clipChildren = false; clipToPadding = false
            if (two) {
                addView(left, LinearLayout.LayoutParams(0, WRAP, 1f))
                addView(right, LinearLayout.LayoutParams(0, WRAP, 1f).apply { marginStart = dp(24) })
            } else {
                addView(left, LinearLayout.LayoutParams(MATCH, WRAP)); addView(right, LinearLayout.LayoutParams(MATCH, WRAP))
            }
        }
        setContentView(ScrollView(this).apply { background = AmbientDrawable(); isFillViewport = true; clipChildren = false; addView(body) })
        toggle.requestFocus()
    }

    override fun onStart() {
        super.onStart()
        if (RadioService.idle) { finish(); return }
        RadioService.watch(watcher)
        update()
        main.post(clock)
        if (allowed()) listen() else paintAllow("Pour dessiner le spectre, Android demande l'autorisation « micro ». Seeduction ne lit que son propre son : rien n'est enregistré ni envoyé.")
    }

    override fun onStop() {
        RadioService.unwatch(watcher)
        main.removeCallbacks(clock)
        release()
        super.onStop()
    }

    private fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false }
    private fun row() = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; clipChildren = false; clipToPadding = false }
    private fun spaced() = LinearLayout.LayoutParams(WRAP, WRAP).apply { marginStart = dp(8) }
    // Le cadre coupe la rangée au bord de sa colonne : sans lui, à la télé, les boutons passaient par-dessus la colonne d'à côté.
    private fun scroller(inner: LinearLayout) = FrameLayout(this).apply {
        addView(HorizontalScrollView(this@ListenActivity).apply {
            isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false; setPadding(dp(3), dp(8), dp(3), dp(4)); addView(inner)
        })
    }

    // ------------------------------------------------------------------ ce qui joue

    private fun update() {
        val s = RadioService.station
        val e = RadioService.episode
        val page = RadioService.music
        val piece = RadioService.track
        if (RadioService.idle) { finish(); return }
        val id = s?.id ?: e?.id ?: page?.album?.id ?: return
        if (art.tag != id) { art.tag = id; artwork(this, art, s?.logo ?: e?.image ?: page?.album?.cover, s?.name ?: e?.showTitle ?: page!!.album.title, 84, s != null) }
        val air = RadioService.onAir.takeIf { s != null } ?: OnAir()
        name.text = s?.name ?: e?.showTitle ?: piece?.title ?: ""
        song.text = if (s != null) air.song?.let { "♪ " + songLine(it) } ?: air.show ?: "" else e?.title ?: page?.let { p -> piece?.let { p.artistOf(it) } } ?: ""
        song.visibility = if (song.text.isEmpty()) View.GONE else View.VISIBLE
        detail.text = when (RadioService.state) {
            RadioState.LOADING -> if (page != null) RadioService.musicNote.ifEmpty { "Chargement de la piste…" } else "Connexion…"
            RadioState.ERROR -> if (page != null) RadioService.musicNote.ifEmpty { "Impossible de lire la piste." } else if (s != null) "La station ne répond pas." else "Impossible de lire l'épisode."
            RadioState.PAUSED -> "En pause"
            else -> if (page != null) page.album.title else if (s == null) "Balado" else listOfNotNull(air.show.takeIf { air.song != null }, stationLine(s)).joinToString("  •  ")
        }
        skips.visibility = if (page == null) View.GONE else View.VISIBLE
        seekRow.visibility = if (s != null) View.GONE else View.VISIBLE
        paintTracks()
        progress()
        val playing = RadioService.active
        if (playing != shownPlaying) {
            shownPlaying = playing
            val had = toggle.hasFocus()
            toggle.removeAllViews()
            val button = chip(if (playing) "Pause" else "Écouter", true) { RadioService.toggle(this) }
            toggle.addView(button)
            if (had) button.requestFocus()
            if (!playing) spectrum.silence()
        }
        if (air.recent != shownRecent) {
            shownRecent = air.recent
            recent.removeAllViews()
            val clock = SimpleDateFormat("HH:mm", Locale.CANADA_FRENCH)
            air.recent.take(10).forEach { r ->
                recent.addView(label((if (r.at > 0) clock.format(Date(r.at)) + "   " else "") + songLine(r), 12.5f, Ui.TEXT).apply {
                    setPadding(dp(10), dp(6), dp(10), dp(6)); isFocusable = tvList(); maxLines = 2
                    if (isFocusable) tvFocus(6f, 1.02f)
                })
            }
            recentBox.visibility = if (air.recent.isEmpty()) View.GONE else View.VISIBLE
        }
    }

    private fun progress() {
        if (!::seekBar.isInitialized || RadioService.station != null || seeking) return
        val at = RadioService.position
        val length = RadioService.length
        elapsed.text = clockLabel(at)
        total.text = if (length > 0) clockLabel(length) else ""
        seekBar.progress = if (length > 0) (at * 1000 / length).toInt() else 0
        seekBar.isEnabled = length > 0
    }

    private fun jump(value: Int) {
        val length = RadioService.length
        if (length > 0) RadioService.seekTo(this, length * value / 1000)
    }

    /** La liste n'est refaite que si l'album change ; la piste en cours est seulement repeinte (la sélection de la télécommande reste). */
    private fun paintTracks() {
        val page = RadioService.music
        trackBox.visibility = if (page == null) View.GONE else View.VISIBLE
        val queue = RadioService.queue
        if (page == null || queue == null) { shownAlbum = null; return }
        val mixed = if (queue.shuffled) "Au hasard : oui" else "Au hasard : non"
        val again = when (RadioService.repeat) { Repeat.OFF -> "Répéter : non"; Repeat.ALL -> "Répéter : l'album"; Repeat.ONE -> "Répéter : la piste" }
        paintModes(listOf(mixed to queue.shuffled, again to (RadioService.repeat != Repeat.OFF)))
        if (page !== shownAlbum) {
            shownAlbum = page; shownTrack = -2
            trackList.removeAllViews()
            page.tracks.forEachIndexed { i, t ->
                trackList.addView(label("", 12.5f, Ui.TEXT).apply {
                    text = listOfNotNull((t.number ?: (i + 1)).toString() + ".", t.title, t.artist?.takeIf { it != page.album.artist }?.let { "· $it" }).joinToString(" ")
                    setPadding(dp(10), dp(8), dp(10), dp(8)); maxLines = 2
                    isClickable = true; isFocusable = true; tvFocus(6f, 1.02f)
                    setOnClickListener { RadioService.playTrack(this@ListenActivity, i) }
                })
            }
        }
        if (shownTrack != queue.current) {
            shownTrack = queue.current
            for (i in 0 until trackList.childCount) {
                val row = trackList.getChildAt(i) as TextView
                row.setTextColor(if (i == shownTrack) Ui.GOLD2 else Ui.TEXT)
                row.typeface = if (i == shownTrack) Ui.black else Ui.medium
            }
        }
    }

    /** Les deux boutons « au hasard » et « répéter », repeints sur place. */
    private fun paintModes(modes: List<Pair<String, Boolean>>) {
        if (trackModes.childCount == 0) {
            val clicks = listOf({ RadioService.toggleShuffle() }, { RadioService.cycleRepeat() })
            modes.forEachIndexed { i, (text, on) -> trackModes.addView(chip(text, on) { clicks[i]() }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginEnd = dp(8) }) }
        }
        modes.forEachIndexed { i, (text, on) ->
            val box = trackModes.getChildAt(i) as LinearLayout
            box.background = sharpGlass(if (on) Ui.GOLD else android.graphics.Color.parseColor("#8A97B8"), 3f, if (on) 0.30f else 0.10f)
            (box.getChildAt(0) as TextView).apply { this.text = text; setTextColor(if (on) Ui.GOLD2 else Ui.TEXT) }
        }
    }

    /** À la télécommande, on doit pouvoir descendre dans la liste pour la faire défiler. */
    private fun tvList() = isTv()

    // ------------------------------------------------------------------ spectre

    private fun allowed() = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun paintAllow(text: String) {
        val box = allow as LinearLayout
        box.removeAllViews()
        box.addView(label(text, 12f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(0, 0, 0, dp(10)) })
        box.addView(pillButton("Activer le spectre", null, false, true) { ask.launch(Manifest.permission.RECORD_AUDIO) }, LinearLayout.LayoutParams(WRAP, WRAP))
        box.visibility = View.VISIBLE
    }

    private fun listen() {
        allow.visibility = View.GONE
        release()
        val session = RadioService.audioSession(this)
        try {
            if (session <= 0) throw IllegalStateException("pas de session audio")
            val v = Visualizer(session)
            visualizer = v
            v.enabled = false
            v.captureSize = Visualizer.getCaptureSizeRange()[1].coerceAtMost(1024)
            v.setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
                override fun onWaveFormDataCapture(vis: Visualizer?, waveform: ByteArray?, rate: Int) { if (waveform != null && RadioService.active) spectrum.wave(waveform) }
                override fun onFftDataCapture(vis: Visualizer?, fft: ByteArray?, rate: Int) { if (fft != null && RadioService.active) spectrum.feed(fft) }
            }, Visualizer.getMaxCaptureRate(), true, true)
            v.enabled = true
        } catch (e: RuntimeException) {
            Journal.log("spectre : " + e.message)
            release()
            (allow as LinearLayout).removeAllViews()
            (allow as LinearLayout).addView(label("Cet appareil ne permet pas d'afficher le spectre.", 12f, Ui.MUTED).apply { gravity = Gravity.CENTER })
            allow.visibility = View.VISIBLE
        }
    }

    private fun release() {
        val v = visualizer ?: return
        visualizer = null
        try { v.enabled = false; v.release() } catch (e: RuntimeException) { Journal.log("spectre : " + e.message) }
    }

    private fun pickEffect(index: Int) {
        spectrum.effect = index
        Prefs(this).spectrumEffect = spectrum.effect
        paintEffects()
    }

    /** Les boutons sont repeints sur place : la sélection de la télécommande ne bouge pas. */
    private fun paintEffects() = paintChoices(effects, SPECTRUM_EFFECTS, spectrum.effect) { pickEffect(it) }

    private fun paintChoices(into: LinearLayout, names: List<String>, chosen: Int, onPick: (Int) -> Unit) {
        if (into.childCount != names.size) {
            into.removeAllViews()
            names.forEachIndexed { i, text -> into.addView(chip(text, i == chosen) { onPick(i) }, LinearLayout.LayoutParams(WRAP, WRAP).apply { marginEnd = dp(8) }) }
        }
        names.indices.forEach { i ->
            val box = into.getChildAt(i) as LinearLayout
            val on = i == chosen
            box.background = sharpGlass(if (on) Ui.GOLD else android.graphics.Color.parseColor("#8A97B8"), 3f, if (on) 0.30f else 0.10f)
            (box.getChildAt(0) as TextView).setTextColor(if (on) Ui.GOLD2 else Ui.TEXT)
        }
    }

    // ------------------------------------------------------------------ égaliseur

    /** Les fréquences et les préréglages viennent de la bibliothèque VLC (les mêmes que dans VLC). */
    private class Native(val frequencies: List<Float>, val presets: List<String>)

    private fun native(): Native? = try {
        LibVLC.loadLibraries()
        Native(
            (0 until MediaPlayer.Equalizer.getBandCount().coerceAtMost(EqSettings.BANDS)).map { MediaPlayer.Equalizer.getBandFrequency(it) },
            (0 until MediaPlayer.Equalizer.getPresetCount()).map { MediaPlayer.Equalizer.getPresetName(it) },
        )
    } catch (e: Throwable) {
        Journal.log("égaliseur : " + e.message); null
    }

    private fun apply(next: EqSettings) {
        eq = next
        Prefs(this).equalizer = next.encode()
        RadioService.equalize(this)
    }

    private fun choosePreset(index: Int) {
        val preset = MediaPlayer.Equalizer.createFromPreset(index)
        apply(EqSettings(true, index, preset.preAmp.coerceIn(-EqSettings.RANGE, EqSettings.RANGE), List(EqSettings.BANDS) { preset.getAmp(it).coerceIn(-EqSettings.RANGE, EqSettings.RANGE) }))
        paintEqualizer()
    }

    private fun paintEqualizer() {
        val lib = native()
        if (lib == null) {
            sliders.removeAllViews()
            sliders.addView(label("L'égaliseur n'est pas disponible sur cet appareil.", 12f, Ui.MUTED))
            return
        }
        paintChoices(onOff, listOf("Désactivé", "Activé"), if (eq.on) 1 else 0) { i -> apply(eq.copy(on = i == 1)); paintEqualizer() }
        paintChoices(presets, lib.presets, if (eq.on) eq.preset else -1) { choosePreset(it) }
        if (sliders.childCount == 0) {
            slider("Niveau", EqSettings.FLAT_PREAMP, { eq.preamp }) { eq.copy(preset = -1, preamp = it) }
            lib.frequencies.forEachIndexed { i, hz -> slider(hertzLabel(hz), 0f, { eq.bands[i] }) { eq.band(i, it) } }
        }
        for (i in 0 until sliders.childCount) {
            @Suppress("UNCHECKED_CAST")
            (sliders.getChildAt(i).tag as? () -> Unit)?.invoke()
        }
        sliders.alpha = if (eq.on) 1f else 0.45f
    }

    /** Un curseur de -15 à +15 dB autour de `zero`, par demi-décibel ; le toucher active l'égaliseur. */
    private fun slider(title: String, zero: Float, read: () -> Float, write: (Float) -> EqSettings) {
        val value = label("", 11f, Ui.GOLD2, Ui.bold).apply { gravity = Gravity.END }
        val bar = SeekBar(this).apply {
            max = 60; keyProgressIncrement = 2; contentDescription = title
            progressTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD2)
            thumbTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD2)
        }
        fun paint() {
            val db = read() - zero
            bar.progress = ((db + 15f) * 2).toInt().coerceIn(0, 60)
            value.text = String.format(Locale.CANADA_FRENCH, "%+.0f dB", db)
        }
        bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(b: SeekBar?, progress: Int, fromUser: Boolean) {
                if (!fromUser) return
                apply(write((progress / 2f - 15f + zero).coerceIn(-EqSettings.RANGE, EqSettings.RANGE)).copy(on = true))
                value.text = String.format(Locale.CANADA_FRENCH, "%+.0f dB", read() - zero)
                sliders.alpha = 1f
                paintChoices(onOff, listOf("Désactivé", "Activé"), 1) { i -> apply(eq.copy(on = i == 1)); paintEqualizer() }
                for (i in 0 until presets.childCount) {
                    val box = presets.getChildAt(i) as LinearLayout
                    box.background = sharpGlass(android.graphics.Color.parseColor("#8A97B8"), 3f, 0.10f)
                    (box.getChildAt(0) as TextView).setTextColor(Ui.TEXT)
                }
            }
            override fun onStartTrackingTouch(b: SeekBar?) {}
            override fun onStopTrackingTouch(b: SeekBar?) {}
        })
        val line = row().apply {
            setPadding(0, dp(3), 0, dp(3))
            addView(label(title, 11.5f, Ui.MUTED, Ui.medium), LinearLayout.LayoutParams(dp(58), WRAP))
            addView(bar, LinearLayout.LayoutParams(0, WRAP, 1f))
            addView(value, LinearLayout.LayoutParams(dp(50), WRAP))
            tag = { paint() }
        }
        sliders.addView(line)
    }
}
