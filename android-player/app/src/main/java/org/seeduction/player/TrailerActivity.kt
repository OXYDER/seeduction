package org.seeduction.player

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity

/** Bande-annonce d'un titre : la vidéo YouTube de la fiche, lue plein écran ; « Ouvrir dans YouTube » en secours si l'intégration est refusée. */
class TrailerActivity : AppCompatActivity() {
    private var web: WebView? = null
    private var custom: View? = null
    private var customCb: WebChromeClient.CustomViewCallback? = null
    private lateinit var root: FrameLayout

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val key = intent.getStringExtra(EXTRA_KEY)?.takeIf { Regex("^[\\w-]{6,20}$").matches(it) } ?: run { finish(); return }
        RadioService.stop(this)
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        val w = WebView(this)
        web = w
        w.settings.apply { javaScriptEnabled = true; mediaPlaybackRequiresUserGesture = false; domStorageEnabled = true; mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW }
        w.setBackgroundColor(Color.BLACK)
        // Le lecteur n'a le droit d'aller que chez YouTube : tout autre lien (publicité, redirection) est refusé.
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest): Boolean {
                val u = request.url
                val host = u.host?.lowercase() ?: return true
                val ok = u.scheme == "https" && (host == "youtube.com" || host.endsWith(".youtube.com") || host == "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com") || host.endsWith(".google.com") || host.endsWith(".gstatic.com"))
                return !ok
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View, cb: CustomViewCallback) {
                custom = view; customCb = cb
                root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                w.visibility = View.GONE
            }
            override fun onHideCustomView() {
                custom?.let { root.removeView(it) }; custom = null; customCb?.onCustomViewHidden(); customCb = null; w.visibility = View.VISIBLE
            }
        }
        // Lecteur YouTube par son API : une application doit se présenter à YouTube sous son NOM DE PAQUET (« https://org.seeduction.player »), comme le font les
        // bibliothèques de lecture YouTube pour Android ; avec l'adresse d'un site, YouTube refusait la lecture (« erreur 152-4 »).
        val origin = "https://$packageName"
        val html = "<html><body style='margin:0;background:#000'><div id='p' style='position:fixed;inset:0;width:100%;height:100%'></div>" +
            "<script src='https://www.youtube.com/iframe_api'></script>" +
            "<script>function onYouTubeIframeAPIReady(){new YT.Player('p',{width:'100%',height:'100%',videoId:'$key'," +
            "playerVars:{autoplay:1,playsinline:1,rel:0,modestbranding:1,origin:'$origin'}," +
            "events:{onReady:function(e){e.target.playVideo();},onError:function(e){AndroidTrailer.onError(e.data);}}});}</script></body></html>"
        w.addJavascriptInterface(object { @android.webkit.JavascriptInterface fun onError(code: Int) { runOnUiThread { embedRefused(key, code) } } }, "AndroidTrailer")
        w.loadDataWithBaseURL(origin, html, "text/html", "utf-8", null)
        root.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(8), dp(8), dp(12), dp(8)) }
        bar.addView(icon(R.drawable.ic_back, 24, Color.WHITE).apply { setPadding(dp(10), dp(10), dp(10), dp(10)); background = roundRect(Color.parseColor("#99000000"), dpf(24f)); isClickable = true; isFocusable = true; setOnClickListener { finish() }; tvFocus(24f) }, LinearLayout.LayoutParams(dp(46), dp(46)))
        bar.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        bar.addView(chip("Ouvrir dans YouTube", false) { openInYoutube(key) })
        root.addView(bar, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        setContentView(root)
    }

    /**
     * La lecture intégrée est refusée (vidéo non intégrable, restreinte, introuvable...). On n'envoie plus vers YouTube tout seul : sur une télé, l'écran « Qui regarde ? »
     * de YouTube faisait perdre le lien et on arrivait à son accueil. On l'explique et on laisse choisir.
     */
    private fun embedRefused(key: String, code: Int) {
        Journal.log("Bande-annonce $key : lecture intégrée refusée (code $code)")
        if (isFinishing) return
        androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle("Bande-annonce non lisible ici")
            .setMessage("YouTube refuse la lecture dans l'application (code $code).\n\nTu peux l'ouvrir dans YouTube. Si YouTube s'arrête sur « Qui regarde ? » puis sur son accueil, reviens ici et ouvre-la une deuxième fois : YouTube étant déjà lancé, la vidéo s'ouvre.")
            .setPositiveButton("Ouvrir dans YouTube") { _, _ -> openInYoutube(key) }
            .setNegativeButton("Retour") { _, _ -> finish() }
            .setOnCancelListener { finish() }
            .show()
    }

    /** Sur une télé : l'application YouTube pour télé, avec l'adresse complète de la vidéo ; ailleurs (ou si elle manque) : le lien YouTube habituel, puis le navigateur. */
    private fun openInYoutube(key: String) {
        val url = Uri.parse("https://www.youtube.com/watch?v=$key")
        val tries = mutableListOf<Intent>()
        if (isTv()) tries.add(Intent(Intent.ACTION_VIEW, url).setPackage("com.google.android.youtube.tv").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        tries.add(Intent(Intent.ACTION_VIEW, Uri.parse("vnd.youtube:$key")))
        tries.add(Intent(Intent.ACTION_VIEW, url))
        for (i in tries) {
            try { startActivity(i.putExtra(Intent.EXTRA_REFERRER, Uri.EMPTY)); return } catch (_: ActivityNotFoundException) { /* on essaie le suivant */ }
        }
        android.widget.Toast.makeText(this, "Aucune application ne peut ouvrir cette vidéo.", android.widget.Toast.LENGTH_LONG).show()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (custom != null) { web?.webChromeClient?.onHideCustomView(); return }
        @Suppress("DEPRECATION") super.onBackPressed()
    }

    override fun onPause() { super.onPause(); web?.onPause() }
    override fun onResume() { super.onResume(); web?.onResume() }
    override fun onDestroy() { web?.apply { stopLoading(); loadUrl("about:blank"); destroy() }; web = null; super.onDestroy() }

    companion object {
        const val EXTRA_KEY = "key"
        const val EXTRA_TITLE = "title"
    }
}
