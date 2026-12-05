package org.seeduction.player

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity

/**
 * Compte famille : à l'ouverture de l'application (et après une longue absence), on demande « Qui regarde ? » avant de montrer quoi que ce soit.
 * Les profils, leur NIP (facultatif) et « contenu pour enfants seulement » se règlent sur le site ; c'est le site qui filtre ce qu'un profil enfant reçoit.
 */
object ProfileGate {
    /** Le profil a été choisi depuis l'ouverture de l'application. */
    @Volatile var chosen = false

    private const val AWAY_MS = 30 * 60_000L
    private var started = 0
    private var leftAt = 0L

    /** L'application a-t-elle été quittée assez longtemps pour redemander qui regarde ? */
    fun awayTooLong(leftAt: Long, now: Long): Boolean = leftAt > 0 && now - leftAt >= AWAY_MS

    fun needed(connected: Boolean, family: Boolean, chosen: Boolean): Boolean = connected && family && !chosen

    /** Faut-il choisir un profil avant de continuer ? */
    fun pending(prefs: Prefs): Boolean = needed(prefs.vodToken != null, prefs.family, chosen)

    /** Un écran de l'application (catalogue, lecteur, direct…) est à l'affiche. */
    val onScreen: Boolean get() = started > 0

    /** Suit l'application entière (pas un seul écran) : regarder un long film ne compte pas comme une absence. */
    fun watch(app: Application) {
        app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityStarted(activity: Activity) {
                if (started == 0 && awayTooLong(leftAt, SystemClock.elapsedRealtime())) chosen = false
                started++; leftAt = 0
            }
            override fun onActivityStopped(activity: Activity) {
                started = (started - 1).coerceAtLeast(0)
                if (started == 0 && !activity.isChangingConfigurations) leftAt = SystemClock.elapsedRealtime()
            }
            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
            override fun onActivityResumed(activity: Activity) {}
            override fun onActivityPaused(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        })
    }
}

/** La mémoire d'une position de lecture est propre à chaque profil ; le profil principal (et un compte sans famille) garde l'ancienne clé. */
fun positionKey(profileId: String?, torrentId: String, fileIndex: Int): String =
    if (profileId == null) "pos:$torrentId:$fileIndex" else "pos@$profileId:$torrentId:$fileIndex"

/** Retient ce que le site dit du profil actif ; vrai quand le menu doit être redessiné. */
fun applyProfile(prefs: Prefs, me: VodMe): Boolean {
    val before = listOf(prefs.family, prefs.profileId, prefs.kids, prefs.kidsSection)
    prefs.family = me.family
    prefs.profileId = if (me.family && !me.master) me.profileId else null
    prefs.profileName = if (me.family) me.profileName else null
    prefs.kids = me.kids == true
    prefs.kidsSection = me.kids != null
    return before != listOf(prefs.family, prefs.profileId, prefs.kids, prefs.kidsSection)
}

/** Les écrans autres que l'accueil : quand il faut rechoisir un profil, on y retourne. Vrai : l'écran se ferme. */
fun AppCompatActivity.backToProfileGate(): Boolean {
    if (!ProfileGate.pending(Prefs(this))) return false
    startActivity(Intent(this, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    finish()
    return true
}

/** La carte d'un profil : sa pastille (initiale, puis avatar), son nom, et s'il est protégé ou pour les enfants. */
fun AppCompatActivity.profileCard(p: FamilyProfile, onPick: () -> Unit): LinearLayout {
    val size = dp(if (isTv()) 104 else 84)
    val disc = FrameLayout(this).apply {
        background = GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Fx.GOLD_LIGHT, Ui.GOLD2, Ui.GOLD)).apply { shape = GradientDrawable.OVAL; setStroke(dp(2), Fx.alpha(Fx.EMERALD, 0.85f)) }
        addView(label(p.name.take(1).uppercase(), if (isTv()) 38f else 32f, Ui.INK, Ui.black).apply { gravity = Gravity.CENTER }, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val photo = ImageView(context).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: android.graphics.Outline) = o.setOval(0, 0, v.width, v.height) }
            clipToOutline = true
        }
        addView(photo, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT).apply { setMargins(dp(3), dp(3), dp(3), dp(3)) })
        if (p.avatarUrl != null) Images.load(photo, p.avatarUrl, size * 2, hold = null)
    }
    return LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(12), dp(12), dp(12), dp(10))
        isClickable = true; isFocusable = true; contentDescription = p.name; tvFocus(14f, 1.1f)
        addView(disc, LinearLayout.LayoutParams(size, size))
        addView(label(p.name, if (isTv()) 17f else 15f, Ui.TEXT, Ui.bold).apply { gravity = Gravity.CENTER; maxLines = 1; setPadding(0, dp(10), 0, 0) })
        val tags = listOfNotNull(if (p.kids) "🧒 Enfant" else null, if (p.hasPin) "🔒 NIP" else null).joinToString("  ")
        addView(label(tags.ifEmpty { " " }, 12f, Ui.MUTED, Ui.medium).apply { gravity = Gravity.CENTER; maxLines = 1 })
        setOnClickListener { onPick() }
    }
}

/** L'écran « Qui regarde ? » : `fill` reçoit la rangée où poser les cartes et la ligne de message. */
fun AppCompatActivity.profileGateView(): Triple<View, LinearLayout, android.widget.TextView> {
    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; clipChildren = false; clipToPadding = false; setPadding(dp(24), dp(10), dp(24), dp(10)) }
    val message = label("", 13.5f, Ui.MUTED, Ui.medium).apply { gravity = Gravity.CENTER; setPadding(dp(28), dp(12), dp(28), dp(12)) }
    val view = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; clipChildren = false
        setBackgroundColor(Color.TRANSPARENT)
        addView(ImageView(context).apply { setImageBitmap(Fx.logo(context)) }, LinearLayout.LayoutParams(dp(60), dp(60)))
        addView(label("Qui regarde ?", if (isTv()) 30f else 26f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER; setPadding(0, dp(14), 0, dp(18)) })
        addView(HorizontalScrollView(context).apply { addView(row); isFillViewport = true; isHorizontalScrollBarEnabled = false; clipChildren = false }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        addView(message)
    }
    return Triple(view, row, message)
}
