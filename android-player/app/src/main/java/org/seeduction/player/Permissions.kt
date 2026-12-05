package org.seeduction.player

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat

/** Une autorisation dont Seeduction TV a besoin pour que toutes ses fonctions marchent. */
enum class Need(val title: String, val why: String) {
    NOTIFICATIONS("Notifications", "Annoncer une lecture lancée depuis le site, les matchs et la progression du partage."),
    OVERLAY("Ouverture automatique", "Un titre lancé depuis le site s'ouvre tout seul, même si une autre application est à l'écran. Android l'appelle « Superposition » ou « Afficher par-dessus les autres applications »."),
    INSTALL("Installer les mises à jour", "Les nouvelles versions de Seeduction TV s'installent depuis l'application."),
    FULL_SCREEN("Alerte plein écran", "Montrer la lecture lancée depuis le site même quand le téléphone est verrouillé."),
    BATTERY("Rester active", "Empêcher l'économie de batterie de couper l'écoute du site."),
}

/** Les autorisations qui existent sur ce type d'appareil. */
fun applicableNeeds(sdk: Int, tv: Boolean, overlayScreen: Boolean): List<Need> = Need.values().filter {
    when (it) {
        Need.NOTIFICATIONS -> true
        Need.OVERLAY -> sdk >= 23 && overlayScreen
        Need.INSTALL -> sdk >= 26
        Need.FULL_SCREEN -> sdk >= 34 && !tv
        Need.BATTERY -> sdk >= 23 && !tv
    }
}

object Permissions {
    private fun pkg(ctx: Context): Uri = Uri.parse("package:${ctx.packageName}")

    /** Certaines télés ont un écran « bidon » à la place du réglage : il ne compte pas. */
    private fun overlayScreen(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < 23) return false
        val found = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg(ctx)).resolveActivity(ctx.packageManager) ?: return false
        return !found.className.contains("Stub", ignoreCase = true)
    }

    fun applicable(ctx: Context): List<Need> = applicableNeeds(Build.VERSION.SDK_INT, ctx.isTv(), overlayScreen(ctx))

    fun granted(ctx: Context, need: Need): Boolean = when (need) {
        Need.NOTIFICATIONS -> NotificationManagerCompat.from(ctx).areNotificationsEnabled()
        Need.OVERLAY -> Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx)
        Need.INSTALL -> Updater.canInstall(ctx)
        Need.FULL_SCREEN -> Build.VERSION.SDK_INT < 34 || (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).canUseFullScreenIntent()
        Need.BATTERY -> Build.VERSION.SDK_INT < 23 || (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(ctx.packageName)
    }

    /** Ce qu'il reste à demander (sans ce que l'appareil ne propose pas). */
    fun missing(ctx: Context): List<Need> {
        val skipped = Prefs(ctx).skippedNeeds
        return applicable(ctx).filter { it.name !in skipped && !granted(ctx, it) }
    }

    /** Les écrans de réglage à essayer, du plus précis au plus général. */
    fun screens(ctx: Context, need: Need): List<Intent> {
        val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg(ctx))
        return when (need) {
            Need.NOTIFICATIONS -> listOfNotNull(if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName) else null, details)
            Need.OVERLAY -> listOf(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg(ctx)))
            Need.INSTALL -> listOfNotNull(if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkg(ctx)) else null, details)
            Need.FULL_SCREEN -> listOfNotNull(if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg(ctx)) else null, details)
            Need.BATTERY -> listOf(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg(ctx)), Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), details)
        }
    }
}

/**
 * Toutes les autorisations au même endroit : montrée à l'ouverture tant qu'il en manque, et depuis les Paramètres.
 * Android ne les accorde qu'une par une : chaque bouton ouvre la demande ou le réglage, et la liste se met à jour au retour.
 */
class PermissionsActivity : AppCompatActivity() {
    override fun onStart() { super.onStart(); Presence.enter(this) }
    override fun onStop() { super.onStop(); Presence.leave() }

    private lateinit var col: LinearLayout
    /** Demandées pendant cette visite : si elles manquent encore au retour, on propose de les mettre de côté. */
    private val tried = mutableSetOf<String>()

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { render() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        savedInstanceState?.getStringArrayList("tried")?.let { tried.addAll(it) }
        col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(26), dp(20), dp(30)) }
        val frame = android.widget.FrameLayout(this)
        frame.addView(col, android.widget.FrameLayout.LayoutParams(minOf(screenW(), dp(640)), ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER_HORIZONTAL))
        setContentView(ScrollView(this).apply { background = AmbientDrawable(); addView(frame); isVerticalScrollBarEnabled = false })
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putStringArrayList("tried", ArrayList(tried))
    }

    override fun onResume() { super.onResume(); render() }

    private fun request(need: Need) {
        tried.add(need.name)
        val prefs = Prefs(this)
        if (need == Need.NOTIFICATIONS && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            // Refusée pour de bon, Android ne montre plus sa fenêtre : on passe alors par les réglages.
            if (!prefs.notificationsRequested || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                prefs.notificationsRequested = true
                askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
        }
        for (screen in Permissions.screens(this, need)) {
            try { startActivity(screen); return } catch (_: Exception) { /* écran absent : on essaie le suivant */ }
        }
        Toast.makeText(this, "Réglage introuvable sur cet appareil.", Toast.LENGTH_LONG).show()
        render()
    }

    private fun render() {
        col.removeAllViews()
        val prefs = Prefs(this)
        val needs = Permissions.applicable(this).filter { it.name !in prefs.skippedNeeds }
        val missing = needs.filter { !Permissions.granted(this, it) }
        col.addView(label(if (missing.isEmpty()) "Tout est prêt" else "Autorisations", 24f, Ui.TEXT, Ui.black))
        col.addView(label(
            if (missing.isEmpty()) "Seeduction TV a tout ce qu'il lui faut."
            else "Pour profiter de toutes ses fonctions, Seeduction TV a besoin de ceci. Tant qu'il en manque, la liste revient à chaque ouverture.",
            13.5f, Ui.MUTED,
        ).apply { setPadding(0, dp(6), 0, dp(14)); setLineSpacing(0f, 1.15f) })

        var first: View? = null
        for (need in needs) {
            val ok = Permissions.granted(this, need)
            val card = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; background = roundRect(Ui.SURFACE, dpf(10f)); setPadding(dp(16), dp(14), dp(16), dp(14)) }
            card.addView(label((if (ok) "✓ " else "") + need.title, 16f, if (ok) Ui.OKGREEN else Ui.TEXT, Ui.bold))
            if (!ok) {
                card.addView(label(need.why, 12.5f, Ui.MUTED).apply { setPadding(0, dp(4), 0, dp(10)); setLineSpacing(0f, 1.15f) })
                val button = pillButton("Autoriser", null, true) { request(need) }
                card.addView(button, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                if (first == null) first = button
                if (need.name in tried) {
                    if (need == Need.OVERLAY && Build.VERSION.SDK_INT >= 33 && !isTv()) {
                        card.addView(label("Si Android affiche « paramètre restreint » : réglages du téléphone > Applications > Seeduction TV > menu ⋮ > Autoriser les paramètres restreints, puis reviens ici.", 12f, Ui.GOLD2).apply { setPadding(0, dp(10), 0, 0) })
                    }
                    card.addView(pillButton("Mon appareil ne propose pas ce réglage", null, false) { prefs.skippedNeeds = prefs.skippedNeeds + need.name; render() },
                        LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
                }
            }
            col.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(10) })
        }
        val close = pillButton(if (missing.isEmpty()) "Continuer" else "Plus tard", null, missing.isEmpty()) { finish() }
        col.addView(close, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
        // Télécommande : le focus va sur la première autorisation à accorder.
        (first ?: close).let { target -> target.post { target.requestFocus() } }
    }
}
