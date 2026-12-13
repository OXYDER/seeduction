package org.seeduction.player

import android.app.Activity
import android.app.Application
import android.app.Dialog
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/** Section « XXX » : le NIP n'est pas (ou plus) saisi sur cet appareil. */
class AdultLockedException(message: String) : Exception(message)

/**
 * Le laissez-passer obtenu avec le NIP. Il ne vit qu'en mémoire et tombe dès que l'application n'est plus à l'écran
 * (après 30 secondes : le temps de répondre à un appel ou de passer d'un écran à l'autre).
 */
object AdultGate {
    private const val GRACE_MS = 30_000L
    @Volatile var pass: String? = null
        private set
    val isOpen: Boolean get() = pass != null

    private var visible = 0
    private var leftAt = 0L
    private val ui by lazy { Handler(Looper.getMainLooper()) }
    private val relock = Runnable { pass = null }

    fun open(newPass: String) { pass = newPass }
    fun lock() { pass = null }

    fun watch(app: Application) {
        app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityStarted(activity: Activity) {
                if (visible == 0 && leftAt > 0 && SystemClock.elapsedRealtime() - leftAt >= GRACE_MS) pass = null
                visible++; leftAt = 0; ui.removeCallbacks(relock)
            }
            override fun onActivityStopped(activity: Activity) {
                visible = (visible - 1).coerceAtLeast(0)
                if (visible == 0 && !activity.isChangingConfigurations) { leftAt = SystemClock.elapsedRealtime(); ui.postDelayed(relock, GRACE_MS) }
            }
            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
            override fun onActivityResumed(activity: Activity) {}
            override fun onActivityPaused(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        })
    }
}

class SeeductionApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Images.init(cacheDir)
        AdultGate.watch(this)
        ProfileGate.watch(this)
    }
}

/**
 * Clavier à quatre chiffres : au doigt, à la télécommande (flèches et OK) ou avec les touches chiffres.
 * `check` reçoit le NIP et renvoie le message à afficher, ou null quand il est accepté ; le clavier se ferme alors et `onDone` suit.
 */
fun AppCompatActivity.pinPad(title: String, hint: String, onCancel: () -> Unit = {}, onDone: () -> Unit = {}, check: suspend (String) -> String?) {
    if (isFinishing || isDestroyed) return
    val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    var typed = ""
    var busy = false
    var done = false

    val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setBackgroundColor(Ui.BG); setPadding(dp(24), dp(16), dp(24), dp(16)) }
    root.addView(icon(R.drawable.ic_lock, 30, Ui.GOLD))
    root.addView(label(title, 22f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER; setPadding(0, dp(10), 0, dp(4)) })
    root.addView(label(hint, 13f, Ui.MUTED).apply { gravity = Gravity.CENTER })
    val dots = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; setPadding(0, dp(18), 0, dp(6)) }
    repeat(4) { dots.addView(View(this), LinearLayout.LayoutParams(dp(16), dp(16)).apply { setMargins(dp(9), 0, dp(9), 0) }) }
    root.addView(dots)
    val error = label(" ", 13f, Color.parseColor("#FF8A9B"), Ui.bold).apply { gravity = Gravity.CENTER; minLines = 2 }
    root.addView(error)

    fun paint() {
        for (i in 0 until 4) dots.getChildAt(i).background = if (i < typed.length) roundRect(Ui.GOLD, dpf(8f)) else roundRect(Color.TRANSPARENT, dpf(8f), Color.parseColor("#56618F"), dp(2))
    }

    fun submit() {
        val pin = typed
        busy = true
        error.setTextColor(Ui.MUTED); error.text = "Vérification…"
        lifecycleScope.launch {
            val message = try { check(pin) } catch (e: CancellationException) { throw e } catch (e: Exception) { userMessage(e) }
            busy = false
            if (message == null) {
                done = true
                dialog.dismiss()
                onDone()
            } else {
                typed = ""; paint()
                error.setTextColor(Color.parseColor("#FF8A9B")); error.text = message
                dots.animate().translationX(dpf(14f)).setDuration(60).withEndAction { dots.animate().translationX(-dpf(14f)).setDuration(90).withEndAction { dots.animate().translationX(0f).setDuration(60).start() }.start() }.start()
            }
        }
    }

    fun type(digit: Int) {
        if (busy || typed.length >= 4) return
        typed += digit.toString(); error.text = " "; paint()
        if (typed.length == 4) submit()
    }

    fun erase() { if (!busy && typed.isNotEmpty()) { typed = typed.dropLast(1); paint() } }

    val side = dp(if (screenH() < dp(640)) 54 else 68)
    var first: View? = null
    fun key(text: String, onClick: () -> Unit): View = TextView(this).apply {
        this.text = text; textSize = if (text.length == 1) 24f else 14f; typeface = Ui.black; setTextColor(Ui.TEXT); gravity = Gravity.CENTER
        background = roundRect(Ui.SURFACE, side / 2f, Ui.LINE, dp(1)); isClickable = true; setOnClickListener { onClick() }; tvFocus(side / resources.displayMetrics.density / 2f)
    }
    val rows = listOf(listOf("1", "2", "3"), listOf("4", "5", "6"), listOf("7", "8", "9"), listOf("✕", "0", "⌫"))
    for (r in rows) {
        val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; clipChildren = false }
        for (k in r) {
            val view = key(k) { when (k) { "✕" -> dialog.dismiss(); "⌫" -> erase(); else -> type(k.toInt()) } }
            if (k == "1") first = view
            line.addView(view, LinearLayout.LayoutParams(side, side).apply { setMargins(dp(9), dp(5), dp(9), dp(5)) })
        }
        root.addView(line)
    }
    paint()

    // défilable : sur un téléphone couché, le clavier est plus haut que l'écran
    dialog.setContentView(ScrollView(this).apply { setBackgroundColor(Ui.BG); isFillViewport = true; addView(root, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)) })
    dialog.setOnKeyListener { _, code, event ->
        val digit = when (code) {
            in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> code - KeyEvent.KEYCODE_0
            in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> code - KeyEvent.KEYCODE_NUMPAD_0
            else -> -1
        }
        when {
            digit >= 0 -> { if (event.action == KeyEvent.ACTION_DOWN) type(digit); true }
            code == KeyEvent.KEYCODE_DEL -> { if (event.action == KeyEvent.ACTION_DOWN) erase(); true }
            else -> false
        }
    }
    dialog.setOnDismissListener { if (!done) onCancel() }
    dialog.show()
    if (isTv()) first?.post { first?.requestFocus() }
}

/** Demande le NIP puis ouvre la section XXX. `onOpen` n'est appelé que si le site l'accepte. */
fun AppCompatActivity.askAdultPin(onCancel: () -> Unit = {}, onOpen: () -> Unit) {
    val token = Prefs(this).vodToken ?: return
    pinPad("Section XXX", "Entre ton NIP à quatre chiffres. Première fois ? Vois le Wiki du site.", onCancel, onOpen) { pin ->
        try {
            val (pass, isDefault) = VodApi.adultUnlock(token, pin)
            AdultGate.open(pass)
            if (isDefault) Toast.makeText(this, "Tu utilises encore le NIP de départ : change-le dans les Paramètres.", Toast.LENGTH_LONG).show()
            null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            userMessage(e)
        }
    }
}

/** Changer le NIP : le NIP actuel, puis le nouveau deux fois. */
fun AppCompatActivity.changeAdultPin() {
    val token = Prefs(this).vodToken ?: return
    var current = ""
    var next = ""
    fun confirm() = pinPad("Confirme le nouveau NIP", "Tape-le une deuxième fois.", onDone = { Toast.makeText(this, "NIP changé.", Toast.LENGTH_LONG).show() }) { again ->
        if (again != next) "Les deux NIP sont différents : recommence, ou ✕ pour annuler."
        else try {
            VodApi.adultChangePin(token, next, current)
            AdultGate.lock()
            null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            userMessage(e)
        }
    }
    fun choose() = pinPad("Nouveau NIP", "Quatre chiffres que toi seul connais.", onDone = { confirm() }) { pin -> next = pin; null }
    pinPad("NIP actuel", "Jamais changé ? Vois le Wiki du site. Oublié ? Change-le sur le site (Profil > Compte).", onDone = { choose() }) { pin ->
        try {
            val (pass, _) = VodApi.adultUnlock(token, pin)
            AdultGate.open(pass)
            current = pin
            null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            userMessage(e)
        }
    }
}
