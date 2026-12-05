package org.seeduction.player

import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * Le test de connexion : au premier démarrage, puis à la demande (Paramètres > Tester ma connexion). Type de lien, temps de réponse, débit, puis les
 * qualités qui conviennent à cet appareil. Le résultat sert à recommander la bonne version de chaque film.
 */
class NetworkActivity : AppCompatActivity() {
    private lateinit var linkValue: TextView
    private lateinit var pingValue: TextView
    private lateinit var speedValue: TextView
    private lateinit var progress: ProgressBar
    private lateinit var results: LinearLayout
    private lateinit var again: View
    private lateinit var done: View
    private lateinit var doneHolder: LinearLayout
    private var job: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        Prefs(this).networkTested = true // proposé une fois : « Retour » suffit pour passer
        val tv = isTv()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(24), dp(if (tv) 16 else 44), dp(24), dp(if (tv) 18 else 28)); clipChildren = false; clipToPadding = false }
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; clipChildren = false }
        body.addView(label("Ta connexion", if (tv) 26f else 24f, Ui.TEXT, Ui.black))
        body.addView(label("Pour te proposer la meilleure qualité sur cet appareil.", 13f, Ui.MUTED).apply { setPadding(0, dp(2), 0, dp(10)) })
        linkValue = row(body, "Liaison")
        pingValue = row(body, "Temps de réponse")
        speedValue = row(body, "Débit")
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = true
            indeterminateTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD)
        }
        body.addView(progress, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(6)).apply { topMargin = dp(10) })
        results = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; clipChildren = false }
        body.addView(results)
        val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; setPadding(0, dp(12), 0, 0); clipChildren = false; clipToPadding = false }
        doneHolder = LinearLayout(this).apply { clipChildren = false }
        again = pillButton("Refaire le test", R.drawable.ic_replay, false) { test() }
        done = pillButton("Passer", null, true) { finish() }
        doneHolder.addView(done)
        buttons.addView(doneHolder)
        buttons.addView(View(this), LinearLayout.LayoutParams(dp(14), 1))
        buttons.addView(again)
        body.addView(buttons)
        col.addView(body, LinearLayout.LayoutParams(minOf(screenW() - dp(48), dp(560)), ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(ScrollView(this).apply { background = AmbientDrawable(); isFillViewport = true; clipChildren = false; addView(col) })
        test()
    }

    private fun row(parent: LinearLayout, name: String): TextView {
        val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(14), dp(8), dp(14), dp(8)); background = roundRect(Fx.alpha(Ui.SURFACE, 0.92f), dpf(10f), Ui.LINE, dp(1)) }
        line.addView(label(name, 12.5f, Ui.MUTED, Ui.medium), LinearLayout.LayoutParams(dp(130), ViewGroup.LayoutParams.WRAP_CONTENT))
        val value = label("…", 14f, Ui.TEXT, Ui.bold)
        line.addView(value, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        parent.addView(line, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(7) })
        return value
    }

    private fun test() {
        if (job?.isActive == true) return
        val prefs = Prefs(this)
        results.removeAllViews()
        progress.visibility = View.VISIBLE
        again.isEnabled = false; again.alpha = 0.4f
        setDone("Passer")
        val link = linkInfo(this)
        linkValue.text = linkText(link)
        pingValue.text = "Mesure en cours…"; speedValue.text = "En attente"
        job = lifecycleScope.launch {
            try {
                val ping = measurePing()
                pingValue.text = ping?.let { "$it ms · " + (if (it <= 60) "excellent" else if (it <= 150) "bon" else "lent") } ?: "Pas de réponse"
                speedValue.text = "Mesure en cours…"
                val mbps = measureSpeed(speedBudget(full = true, mobile = link.kind == LinkKind.MOBILE)) { live -> runOnUiThread { speedValue.text = speedText(live) } }
                if (mbps > 0f) {
                    prefs.speedMbps = mbps; prefs.speedAt = System.currentTimeMillis(); prefs.speedLink = link.kind.name; prefs.pingMs = ping ?: 0
                    speedValue.text = speedText(mbps)
                    showResults(link, mbps, ping)
                } else speedValue.text = "Mesure impossible pour l'instant : réessaie dans un moment."
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("test de connexion : " + e.message)
                speedValue.text = userMessage(e)
            } finally {
                progress.visibility = View.INVISIBLE
                again.isEnabled = true; again.alpha = 1f
                setDone(if (results.childCount > 0) "Continuer" else "Passer")
            }
        }
    }

    private fun setDone(text: String) {
        val hadFocus = done.hasFocus() || !doneHolder.hasFocus() && currentFocus == null
        doneHolder.removeAllViews()
        done = pillButton(text, null, true) { finish() }
        doneHolder.addView(done)
        if (isTv() && (hadFocus || text == "Continuer")) done.post { done.requestFocus() }
    }

    private fun showResults(link: LinkInfo, mbps: Float, ping: Int?) {
        val screen4k = screenIs4k(this)
        val ideal = idealQuality(mbps, screen4k)
        results.addView(label("Idéal pour toi : " + (if (ideal == "SD") "les petites versions" else ideal), 18f, Ui.GOLD2, Ui.black).apply { setPadding(0, dp(8), 0, dp(8)) })
        val tiles = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        qualityVerdicts(mbps).forEachIndexed { i, q ->
            val color = when (q.verdict) { Verdict.PERFECT -> Color.parseColor("#34D399"); Verdict.POSSIBLE -> Color.parseColor("#E0B84A"); Verdict.NO -> Color.parseColor("#FB7185") }
            val tile = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(8), dp(10), dp(8), dp(10)); background = roundRect(Fx.alpha(color, 0.14f), dpf(10f), Fx.alpha(color, 0.7f), dp(1)) }
            tile.addView(label(q.quality, 20f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER })
            tile.addView(label(q.note, 11.5f, color, Ui.bold).apply { gravity = Gravity.CENTER })
            tiles.addView(tile, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { if (i > 0) leftMargin = dp(8) })
            tile.riseIn(70L * i, 12)
        }
        results.addView(tiles)
        for (tip in connectionTips(link, mbps, ping, screen4k)) results.addView(label("• $tip", 12.5f, Ui.MUTED).apply { setPadding(0, dp(8), 0, 0); setLineSpacing(0f, 1.15f) })
        results.addView(label("Mesuré avec un test de vitesse Internet. La vitesse d'un film dépend aussi du nombre de partageurs.", 11.5f, Ui.MUTED).apply { setPadding(0, dp(10), 0, 0) })
    }
}
