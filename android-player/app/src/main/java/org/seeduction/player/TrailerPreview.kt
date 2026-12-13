package org.seeduction.player

import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.DecelerateInterpolator
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * Aperçu au survol, comme YouTube : quand on s'arrête quelques secondes sur une affiche (télécommande), la bande-annonce YouTube du titre, si elle existe, s'ouvre dans un panneau
 * 16:9 qui déborde de l'affiche (la vidéo entière, sans recadrage), sans bouton ni commande, à partir de quelques secondes après le début pour tomber vite dans l'action.
 *
 * Réactivité : un seul lecteur YouTube, chargé et gardé au chaud dès l'arrivée sur l'accueil ; la clé de la vidéo est demandée dès que l'affiche est choisie et la vidéo démarre,
 * invisible, après 0,4 s. À 2,5 s le panneau apparaît en fondu avec l'image du titre par-dessus la vidéo ; quand l'interface de YouTube (titre, pause, logo, visibles quelques secondes au début de toute
 * lecture) a disparu, l'image s'efface sur la vidéo et le son monte. OK ouvre la fiche (la vidéo n'a jamais le focus) ; un autre mouvement, la fin de la vidéo ou 45 s ferment le panneau.
 * Réglage : Paramètres > Aperçu des bandes-annonces. Jamais pour la section adulte ni sur un téléphone (pas de focus).
 */
object TrailerPreview {
    const val WARM_MS = 400L      // la vidéo démarre (invisible) après ce délai sur la même affiche
    const val DWELL_MS = 2500L    // le panneau apparaît après ce délai
    const val UI_GONE_MS = 4500L  // lecture en cours depuis au moins ce temps : l'interface de YouTube (titre, pause, logo) a disparu
    const val START_AT_S = 12
    const val MAX_MS = 45_000L

    private var activity: AppCompatActivity? = null
    private var host: FrameLayout? = null
    private var panel: FrameLayout? = null
    private var web: WebView? = null
    private var label: TextView? = null
    private var cover: android.widget.ImageView? = null // l'image du titre : couvre la vidéo tant que l'interface de YouTube (titre, pause, logo) est affichée
    private var ready = false
    private var state = -1               // état du lecteur YouTube : 1 = lecture, 0 = fini, 3 = chargement…
    private var playingSince = 0L
    private var failed: String? = null   // identifiant dont la lecture a été refusée
    private var job: Job? = null
    private var shownFor: String? = null
    private var revealed = false
    private val keys = HashMap<String, String?>() // clé YouTube par titre (null : pas de bande-annonce) pour ne pas la redemander

    fun bind(a: AppCompatActivity, container: FrameLayout) {
        release(); activity = a; host = container
        if (Prefs(a).trailerPreview && a.isTv()) container.post { if (activity === a) warmUp(a) }
    }

    fun unbind(a: AppCompatActivity) { if (activity === a) { release(); activity = null; host = null } }

    /** À brancher sur le focus d'une affiche : `target` est la partie « image » de la carte. */
    fun focusChanged(item: VodItem, card: View, target: View, has: Boolean) {
        if (!item.adult) Prewarm.focus(card.context, item.playTorrentId, item.playFileIndex, item.percent, has)
        if (!has) { if (shownFor == item.id || job != null) stop(); return }
        stop()
        val act = activity ?: return
        val prefs = Prefs(act)
        if (!prefs.trailerPreview || RadioService.active || item.adult || item.type == "saga" || item.id.isEmpty() || !act.isTv()) return
        val token = prefs.vodToken ?: return
        shownFor = item.id
        val t0 = SystemClock.elapsedRealtime()
        fun focused() = card.isFocused && card.isAttachedToWindow
        job = act.lifecycleScope.launch {
            try {
                // 1. La clé de la vidéo, tout de suite (pendant que le membre regarde l'affiche).
                val key = if (keys.containsKey(item.id)) keys[item.id] else VodApi.trailerKey(token, item.id).also { keys[item.id] = it }
                if (key == null || failed == item.id) return@launch
                if (web == null) warmUp(act)
                // 2. La vidéo démarre, invisible, après WARM_MS.
                delay((WARM_MS - (SystemClock.elapsedRealtime() - t0)).coerceAtLeast(0))
                if (!focused()) return@launch
                val w = web ?: return@launch
                prepare(item, target)
                w.onResume()
                state = -1; playingSince = 0L
                if (!waitReady(5000)) return@launch
                w.evaluateJavascript("load('$key',$START_AT_S)", null)
                // 3. À DWELL_MS, le panneau apparaît en fondu avec l'IMAGE du titre par-dessus la vidéo (qui joue déjà dessous, à volume 0) : l'interface de YouTube s'affiche
                //    quelques secondes au début de toute lecture et on ne la montre jamais. Quand elle a disparu, l'image s'efface en fondu sur la vidéo et le son monte.
                var guard = 0
                while (guard < 120 && failed != item.id && focused()) {
                    if (SystemClock.elapsedRealtime() - t0 >= DWELL_MS && state == 1) break
                    delay(100); guard++
                }
                if (!focused() || state != 1 || failed == item.id) return@launch
                place(item, target)
                reveal()
                guard = 0
                while (guard < 150 && failed != item.id && focused() && state != 0) {
                    if (state == 1 && playingSince > 0 && SystemClock.elapsedRealtime() - playingSince >= UI_GONE_MS) break
                    delay(100); guard++
                }
                if (!focused() || state != 1 || failed == item.id) { stop(); return@launch }
                cover?.animate()?.alpha(0f)?.setDuration(450)?.start()
                // Le son n'arrive qu'avec la vidéo : elle tournait à volume 0 depuis le début (rallumer un son coupé en pleine lecture la met en pause).
                if (Prefs(act).trailerSound) w.evaluateJavascript("sound(true)", null)
                // 4. Tant que le membre reste dessus : jusqu'à la fin de la vidéo ou MAX_MS.
                var waited = 0L
                // Garde-fou : si la lecture n'est plus en cours (pause, chargement qui traîne), on ne laisse pas voir l'interface de YouTube.
                var badFor = 0L
                while (waited < MAX_MS && focused() && state != 0 && failed != item.id) {
                    delay(300); waited += 300
                    badFor = if (state == 1) 0L else badFor + 300
                    if (badFor >= 900) break
                }
                stop()
            } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("aperçu : " + e.message); stop() }
        }
    }

    /** Ferme le panneau (en fondu) et arrête la vidéo ; le lecteur reste chargé pour la prochaine affiche. */
    fun stop() {
        job?.cancel(); job = null
        shownFor = null
        val p = panel
        if (p != null && revealed) p.animate().alpha(0f).setDuration(140).withEndAction { if (!revealed) p.visibility = View.INVISIBLE }.start() else p?.alpha = 0f
        revealed = false
        if (ready) web?.evaluateJavascript("halt()", null)
        state = -1; playingSince = 0L
    }

    /** L'écran quitte le premier plan : tout s'arrête et le lecteur est mis en veille. */
    fun background() { stop(); web?.onPause() }

    /** Réglage coupé ou écran détruit : le lecteur est libéré. */
    fun release() {
        stop()
        panel?.let { (it.parent as? ViewGroup)?.removeView(it) }
        web?.let { try { it.stopLoading(); it.loadUrl("about:blank"); it.destroy() } catch (_: Exception) { /* déjà détruit */ } }
        panel = null; web = null; label = null; cover = null; ready = false; failed = null
    }

    private suspend fun waitReady(ms: Long): Boolean {
        var waited = 0L
        while (!ready && waited < ms) { delay(50); waited += 50 }
        return ready
    }

    private val ui = android.os.Handler(android.os.Looper.getMainLooper())

    @SuppressLint("SetJavaScriptEnabled")
    private fun warmUp(act: AppCompatActivity) {
        val h = host ?: return
        if (web != null) return
        val d = act.resources.displayMetrics.density
        val p = FrameLayout(act).apply {
            alpha = 0f; visibility = View.INVISIBLE; elevation = 30f * d
            isFocusable = false; isClickable = false; descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
            setBackgroundColor(Color.BLACK)
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) { o.setRoundRect(0, 0, v.width, v.height, 12f * d) } }
        }
        val w = WebView(act)
        w.settings.apply { javaScriptEnabled = true; mediaPlaybackRequiresUserGesture = false; domStorageEnabled = true; mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW }
        w.setBackgroundColor(Color.BLACK)
        // Jamais le focus ni les touches : OK reste à la carte et ouvre la fiche.
        w.isFocusable = false; w.isFocusableInTouchMode = false; w.isClickable = false; w.isLongClickable = false; w.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        w.overScrollMode = View.OVER_SCROLL_NEVER; w.isVerticalScrollBarEnabled = false; w.isHorizontalScrollBarEnabled = false
        // Le lecteur n'a le droit d'aller que chez YouTube.
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean {
                val u = request.url; val host = u.host?.lowercase() ?: return true
                return !(u.scheme == "https" && (host == "youtube.com" || host.endsWith(".youtube.com") || host == "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com") || host.endsWith(".google.com") || host.endsWith(".gstatic.com") || host.endsWith(".ytimg.com") || host.endsWith(".googlevideo.com")))
            }
        }
        val origin = "https://${act.packageName}"
        val html = "<html><body style='margin:0;background:#000;overflow:hidden'><div id='p' style='position:fixed;inset:0'></div>" +
            "<script src='https://www.youtube.com/iframe_api'></script><script>var pl=null,want=false,tried=false,forced=false;" +
            "function onYouTubeIframeAPIReady(){pl=new YT.Player('p',{width:'100%',height:'100%'," +
            "playerVars:{controls:0,disablekb:1,fs:0,modestbranding:1,rel:0,playsinline:1,iv_load_policy:3,origin:'$origin'}," +
            "events:{onReady:function(){pl.unMute();pl.setVolume(0);AndroidPreview.ready();},onStateChange:function(e){AndroidPreview.state(e.data);if(e.data==2&&want){if(!tried){tried=true;pl.playVideo();}else{pl.mute();forced=true;pl.playVideo();}}},onError:function(e){AndroidPreview.error(e.data);}}});}" +
            "function load(id,s){if(!pl)return;want=true;tried=false;pl.setVolume(0);pl.loadVideoById({videoId:id,startSeconds:s});}" +
            "function halt(){want=false;try{pl.setVolume(0);pl.stopVideo();}catch(e){}}function sound(on){try{if(forced)return;pl.setVolume(on?70:0);}catch(e){}}</script></body></html>"
        w.addJavascriptInterface(object {
            @android.webkit.JavascriptInterface fun ready() { ui.post { ready = true } }
            @android.webkit.JavascriptInterface fun state(s: Int) { ui.post { state = s; if (s == 1) { if (playingSince == 0L) playingSince = SystemClock.elapsedRealtime() } else if (s != 3) playingSince = 0L } }
            @android.webkit.JavascriptInterface fun error(code: Int) { ui.post { Journal.log("aperçu : lecture refusée (code $code)"); failed = shownFor; shownFor?.let { keys[it] = null } } }
        }, "AndroidPreview")
        p.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val cv = android.widget.ImageView(act).apply { scaleType = android.widget.ImageView.ScaleType.CENTER_CROP; setBackgroundColor(Color.BLACK) }
        p.addView(cv, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        cover = cv
        // Bas du panneau : un léger dégradé et le titre, rien d'autre (aucune commande).
        val shade = View(act).apply { background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.TRANSPARENT, Color.parseColor("#D9000000"))) }
        p.addView(shade, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (84 * d).toInt(), Gravity.BOTTOM))
        val t = TextView(act).apply {
            setTextColor(Color.WHITE); textSize = 17f; typeface = Typeface.DEFAULT_BOLD; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END
            setPadding((16 * d).toInt(), 0, (16 * d).toInt(), (12 * d).toInt()); setShadowLayer(6f, 0f, 1f, Color.BLACK)
        }
        p.addView(t, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        // Fin liseré doré : le panneau a la même allure que le focus des affiches.
        p.foreground = GradientDrawable().apply { setColor(Color.TRANSPARENT); cornerRadius = 12f * d; setStroke((2 * d).toInt(), Ui.GOLD2) }
        h.addView(p, FrameLayout.LayoutParams((320 * d).toInt(), (180 * d).toInt(), Gravity.TOP or Gravity.START))
        panel = p; web = w; label = t
        w.loadDataWithBaseURL(origin, html, "text/html", "utf-8", null)
    }

    /** Taille du panneau (16:9, plus large que l'affiche) : posée avant de lancer la vidéo pour que le lecteur ait sa taille définitive. */
    private fun prepare(item: VodItem, target: View) {
        val h = host ?: return; val p = panel ?: return
        val d = target.resources.displayMetrics.density
        val w = (target.width * 2.5f).coerceIn(300f * d, (h.width * 0.46f).coerceAtLeast(300f * d)).toInt()
        val lp = p.layoutParams as FrameLayout.LayoutParams
        if (lp.width != w) { lp.width = w; lp.height = w * 9 / 16; p.layoutParams = lp }
        label?.text = listOfNotNull(item.title, item.year?.toString()).joinToString("  ·  ")
        cover?.let { Images.load(it, item.backdrop ?: item.cover, 900, hold = null); it.animate().cancel(); it.alpha = 1f }
        p.alpha = 0f; p.visibility = View.INVISIBLE
    }

    /** Centre le panneau sur l'affiche (sans sortir de l'écran), à sa position du moment : l'affiche a pu défiler depuis le choix. */
    private fun place(item: VodItem, target: View) {
        val h = host ?: return; val p = panel ?: return
        val d = target.resources.displayMetrics.density
        val box = IntArray(2); val at = IntArray(2)
        target.getLocationInWindow(box); h.getLocationInWindow(at)
        val cx = box[0] - at[0] + target.width / 2f; val cy = box[1] - at[1] + target.height / 2f
        val w = p.layoutParams.width.toFloat(); val hh = p.layoutParams.height.toFloat()
        p.translationX = (cx - w / 2f).coerceIn(16f * d, (h.width - w - 16f * d).coerceAtLeast(16f * d))
        p.translationY = (cy - hh / 2f).coerceIn(12f * d, (h.height - hh - 12f * d).coerceAtLeast(12f * d))
    }

    private fun reveal() {
        val p = panel ?: return
        revealed = true
        p.visibility = View.VISIBLE; p.alpha = 0f; p.scaleX = 0.93f; p.scaleY = 0.93f
        p.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(260).setInterpolator(DecelerateInterpolator(1.6f)).start()
    }
}
