package org.seeduction.player

import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.Outline
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * Aperçu au survol, comme YouTube : quand on s'arrête quelques secondes sur une affiche (télécommande), la bande-annonce YouTube du titre, si elle existe, joue sans son
 * à la place de l'affiche, à partir de quelques secondes après le début pour tomber vite dans l'action. OK ouvre la fiche (la vidéo n'a jamais le focus), un autre mouvement
 * ou la fin de l'aperçu rend l'affiche. Réglage : Paramètres > Aperçu des bandes-annonces. Jamais pour la section adulte ni sur un téléphone (pas de focus).
 */
object TrailerPreview {
    const val DWELL_MS = 2500L
    const val START_AT_S = 12
    const val MAX_MS = 45_000L

    private var activity: AppCompatActivity? = null
    private var host: FrameLayout? = null
    private var job: Job? = null
    private var web: WebView? = null
    private var shownFor: String? = null
    private val keys = HashMap<String, String?>() // clé YouTube par titre (null : pas de bande-annonce) pour ne pas la redemander à chaque passage

    fun bind(a: AppCompatActivity, container: FrameLayout) { stop(); activity = a; host = container }
    fun unbind(a: AppCompatActivity) { if (activity === a) { stop(); activity = null; host = null } }

    /** À brancher sur le focus d'une affiche : `target` est la partie « image » de la carte, où la vidéo prend place. */
    fun focusChanged(item: VodItem, card: View, target: View, has: Boolean) {
        if (!has) { if (shownFor == item.id || job != null) stop(); return }
        stop()
        val act = activity ?: return
        val prefs = Prefs(act)
        if (!prefs.trailerPreview || item.adult || item.type == "saga" || !act.isTv()) return
        val token = prefs.vodToken ?: return
        shownFor = item.id
        job = act.lifecycleScope.launch {
            try {
                delay(DWELL_MS)
                if (!card.isFocused || !card.isAttachedToWindow) return@launch
                val key = if (keys.containsKey(item.id)) keys[item.id] else VodApi.trailerKey(token, item.id).also { keys[item.id] = it }
                if (key == null || !card.isFocused || !card.isAttachedToWindow) return@launch
                show(act, key, target)
                // Tant que l'aperçu joue : si la carte perd le focus ou disparaît, on rend l'affiche ; sinon fin au bout de MAX_MS.
                var waited = 0L
                while (waited < MAX_MS && card.isFocused && card.isAttachedToWindow) { delay(400); waited += 400 }
                stop()
            } catch (e: CancellationException) { throw e } catch (e: Exception) { Journal.log("aperçu : " + e.message); stop() }
        }
    }

    fun stop() {
        job?.cancel(); job = null
        shownFor = null
        web?.let { w -> (w.parent as? ViewGroup)?.removeView(w); try { w.stopLoading(); w.loadUrl("about:blank"); w.destroy() } catch (_: Exception) { /* déjà détruit */ } }
        web = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun show(act: AppCompatActivity, key: String, target: View) {
        val h = host ?: return
        val box = IntArray(2); val at = IntArray(2)
        target.getLocationInWindow(box); h.getLocationInWindow(at)
        val w = WebView(act)
        w.settings.apply { javaScriptEnabled = true; mediaPlaybackRequiresUserGesture = false; domStorageEnabled = true; mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW }
        w.setBackgroundColor(Color.BLACK)
        // Jamais le focus ni les touches : OK reste à la carte et ouvre la fiche.
        w.isFocusable = false; w.isFocusableInTouchMode = false; w.isClickable = false; w.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        w.setOnTouchListener { _, _ -> false }
        // Le lecteur n'a le droit d'aller que chez YouTube.
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean {
                val u = request.url; val host = u.host?.lowercase() ?: return true
                return !(u.scheme == "https" && (host == "youtube.com" || host.endsWith(".youtube.com") || host == "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com") || host.endsWith(".google.com") || host.endsWith(".gstatic.com") || host.endsWith(".ytimg.com") || host.endsWith(".googlevideo.com")))
            }
        }
        val radius = target.resources.displayMetrics.density * 8f
        w.clipToOutline = true
        w.outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) { o.setRoundRect(0, 0, v.width, v.height, radius) } }
        // La vidéo (16:9) est recadrée au centre pour remplir l'affiche ; muette, sans commandes, à partir de START_AT_S.
        val origin = "https://${act.packageName}"
        val html = "<html><body style='margin:0;background:#000;overflow:hidden'>" +
            "<div style='position:fixed;inset:0;overflow:hidden'><div id='p' style='position:absolute;top:0;height:100%;width:calc(100vh*16/9);left:50%;transform:translateX(-50%)'></div></div>" +
            "<script src='https://www.youtube.com/iframe_api'></script>" +
            "<script>function onYouTubeIframeAPIReady(){new YT.Player('p',{width:'100%',height:'100%',videoId:'$key'," +
            "playerVars:{autoplay:1,mute:1,controls:0,disablekb:1,fs:0,modestbranding:1,rel:0,playsinline:1,iv_load_policy:3,start:$START_AT_S,origin:'$origin'}," +
            "events:{onReady:function(e){e.target.mute();e.target.playVideo();},onError:function(e){AndroidPreview.onError(e.data);}}});}</script></body></html>"
        w.addJavascriptInterface(object { @android.webkit.JavascriptInterface fun onError(code: Int) { act.runOnUiThread { if (web === w) stop() } } }, "AndroidPreview")
        web = w
        h.addView(w, FrameLayout.LayoutParams(target.width, target.height).apply { leftMargin = box[0] - at[0]; topMargin = box[1] - at[1] })
        w.elevation = 40f * act.resources.displayMetrics.density
        w.loadDataWithBaseURL(origin, html, "text/html", "utf-8", null)
    }
}
