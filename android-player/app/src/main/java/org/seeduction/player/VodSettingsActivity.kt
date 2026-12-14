package org.seeduction.player

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/** Paramètres de Seeduction TV : lecteur intégré ou externe, partage en Wi-Fi, compte, partages en cours, diagnostic, mise à jour. */
class VodSettingsActivity : AppCompatActivity() {
    override fun onStart() { super.onStart(); Presence.enter(this) }
    override fun onStop() { super.onStop(); Presence.leave() }

    private lateinit var prefs: Prefs
    private lateinit var col: LinearLayout
    /** Un autre écran (réglage d'Android, test de connexion) vient d'être ouvert : on redessine au retour pour montrer ce qui a changé. */
    private var leftForSystem = false

    override fun onResume() { super.onResume(); if (backToProfileGate()) return; if (leftForSystem) { leftForSystem = false; render() } }

    private fun permissionsSummary(): String {
        val n = Permissions.missing(this).size
        return if (n == 0) "✓ Tout ce qu'il faut est accordé." else if (n == 1) "Une autorisation à accorder." else "$n autorisations à accorder."
    }

    private fun openSystem(vararg intents: Intent) {
        for (i in intents) try { startActivity(i); leftForSystem = true; return } catch (_: Exception) { /* écran absent : on essaie le suivant */ }
        Toast.makeText(this, "Réglage indisponible sur cet appareil.", Toast.LENGTH_LONG).show()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        prefs = Prefs(this)
        col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, 0, 0, dp(30)) }
        setContentView(withNowBar(ScrollView(this).apply { addView(col); isVerticalScrollBarEnabled = false }))
        render()
    }

    private fun section(t: String): View = LinearLayout(this).apply { setPadding(dp(18), dp(24), dp(18), dp(8)); addView(sectionTitle(t, 12.5f)) }

    private fun card(vararg views: View) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; background = roundRect(Ui.SURFACE, dpf(10f))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(16), 0, dp(16), 0) }
        views.forEach { addView(it) }
    }

    /** Une ligne à choix unique (bouton radio dessiné) avec titre et explication. */
    private fun choice(title: String, desc: String, selected: Boolean, onClick: () -> Unit): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(16), dp(14), dp(14), dp(14)); isClickable = true; isFocusable = true
            setOnClickListener { onClick() }
            tvFocus(10f, 1f)
        }
        val txt = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        txt.addView(label(title, 15f, Ui.TEXT, Ui.bold))
        txt.addView(label(desc, 12.5f, Ui.MUTED).apply { setPadding(0, dp(3), 0, 0); setLineSpacing(0f, 1.15f) })
        row.addView(txt, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val dot = View(this).apply {
            background = if (selected) roundRect(Ui.GOLD, dpf(11f)) else roundRect(android.graphics.Color.TRANSPARENT, dpf(11f), Ui.MUTED, dp(2))
            layoutParams = LinearLayout.LayoutParams(dp(22), dp(22)).apply { leftMargin = dp(12) }
        }
        if (selected) { val chk = icon(R.drawable.ic_check, 16, Ui.INK); val fl = android.widget.FrameLayout(this).apply { layoutParams = LinearLayout.LayoutParams(dp(22), dp(22)).apply { leftMargin = dp(12) }; background = roundRect(Ui.GOLD, dpf(11f)) }; chk.layoutParams = android.widget.FrameLayout.LayoutParams(dp(16), dp(16), Gravity.CENTER); fl.addView(chk); row.addView(fl) }
        else row.addView(dot)
        return row
    }

    private fun divider() = View(this).apply { setBackgroundColor(Ui.LINE); layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1).apply { leftMargin = dp(16) } }

    private fun action(title: String, desc: String?, color: Int = Ui.TEXT, onClick: () -> Unit): View {
        val row = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(14), dp(16), dp(14)); isClickable = true; isFocusable = true; setOnClickListener { onClick() }; tvFocus(10f, 1f) }
        row.addView(label(title, 15f, color, Ui.bold))
        if (desc != null) row.addView(label(desc, 12.5f, Ui.MUTED).apply { setPadding(0, dp(3), 0, 0) })
        return row
    }

    private fun externalPlayers(): List<String> {
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse("http://127.0.0.1/stream/x"), "video/*")
        return packageManager.queryIntentActivities(view, 0).filter { isRealPlayer(it.activityInfo.packageName, packageName) }.map { it.loadLabel(packageManager).toString() }.distinct()
    }

    private fun render() {
        col.removeAllViews()
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(6), dp(12), dp(16), dp(4)) }
        bar.addView(icon(R.drawable.ic_back, 24, Ui.TEXT).apply { setPadding(dp(10), dp(10), dp(10), dp(10)); layoutParams = LinearLayout.LayoutParams(dp(46), dp(46)); isClickable = true; setOnClickListener { finish() }; tvFocus(24f) })
        bar.addView(label("Paramètres", 22f, Ui.TEXT, Ui.black))
        col.addView(bar)

        // --- Lecture
        col.addView(section("Lecture"))
        val externals = externalPlayers()
        col.addView(card(
            choice("Lecteur intégré", "Lit la vidéo dans l'application : reprise là où tu t'es arrêté, sous-titres partagés par les membres, pistes audio, statut « en train de regarder » sur le site. Recommandé.", prefs.playerMode == PlayerMode.INTERNAL) { prefs.playerMode = PlayerMode.INTERNAL; render() },
            divider(),
            choice("Lecteur externe", "Ouvre une autre application vidéo installée (VLC, MX Player…) à chaque lecture. La reprise et le statut sur le site ne sont pas suivis par l'application." +
                (if (externals.isEmpty()) "\nAucune application vidéo externe détectée : la lecture se fera dans l'application." else "\nDétectées : " + externals.take(4).joinToString(", ") + "."), prefs.playerMode == PlayerMode.EXTERNAL) { prefs.playerMode = PlayerMode.EXTERNAL; render() },
        ))

        // --- Qualité
        col.addView(section("Qualité"))
        col.addView(card(
            choice("Me demander la qualité", "Quand un film ou un épisode existe en plusieurs versions (4K, 1080p, 720p…), tu choisis avant de lire. La recommandée est marquée, la plus rapide aussi.", prefs.askQuality) { prefs.askQuality = true; render() },
            divider(),
            choice("Toujours la recommandée", "Lit tout de suite la plus belle qualité qui démarre vite et se lit sans coupure, d'après la taille, les partageurs et ta connexion.", !prefs.askQuality) { prefs.askQuality = false; render() },
        ))

        // --- Intros
        col.addView(section("Intros"))
        col.addView(card(
            choice("Me proposer de passer", "Le bouton « Passer l'intro » apparaît quand l'intro est connue : tu décides. Sinon, un bouton « Avancer de 90 s » est proposé au début.", !prefs.autoSkipIntro) { prefs.autoSkipIntro = false; render() },
            divider(),
            choice("Passer automatiquement", "Quand l'intro est connue, l'application la saute toute seule (une fois par lecture). Les génériques de fin restent à toi.", prefs.autoSkipIntro) { prefs.autoSkipIntro = true; render() },
        ))

        // --- Aperçu des bandes-annonces
        col.addView(section("Aperçu des bandes-annonces"))
        col.addView(card(
            choice("Avec le son", "Quand tu t'arrêtes quelques secondes sur une affiche, sa bande-annonce YouTube joue à la place de l'affiche, avec le son. OK ouvre la fiche. Sur télé seulement.", prefs.trailerPreview && prefs.trailerSound) { prefs.trailerPreview = true; prefs.trailerSound = true; render() },
            divider(),
            choice("Sans le son", "Même chose, mais en silence.", prefs.trailerPreview && !prefs.trailerSound) { prefs.trailerPreview = true; prefs.trailerSound = false; render() },
            divider(),
            choice("Désactivé", "Les affiches restent fixes.", !prefs.trailerPreview) { prefs.trailerPreview = false; TrailerPreview.release(); render() },
        ))

        // --- Langue et connexion
        col.addView(section("Langue et connexion"))
        fun setLang(v: String) { prefs.audioPref = v; render() }
        col.addView(card(
            choice("Automatique", "Pas de préférence : la recommandation ne regarde que la qualité et la vitesse.", prefs.audioPref == "auto") { setLang("auto") },
            divider(),
            choice("Français (France)", "Les releases en version française de France passent avant les autres.", prefs.audioPref == "vff") { setLang("vff") },
            divider(),
            choice("Français (Québec)", "Les releases en version québécoise passent avant les autres.", prefs.audioPref == "vfq") { setLang("vfq") },
            divider(),
            choice("Français (International)", "Les releases en français international passent avant les autres.", prefs.audioPref == "vfi") { setLang("vfi") },
            divider(),
            choice("Version originale", "Les releases en version originale (avec ou sans sous-titres) passent avant les autres.", prefs.audioPref == "vo") { setLang("vo") },
        ))
        val speedLine = linkText(linkInfo(this)) + "\n" + (if (prefs.speedMbps > 0f) "Mesurée : " + speedText(prefs.speedMbps) + (if (prefs.pingMs > 0) " · réponse en " + prefs.pingMs + " ms" else "") + " (" + java.text.SimpleDateFormat("HH:mm", java.util.Locale.FRANCE).format(java.util.Date(prefs.speedAt)) + ")" else "Pas encore mesurée")
        col.addView(card(action("Tester ma connexion", speedLine + ". Sert à recommander la qualité qui démarre vite chez toi ; mesurée de temps en temps avec un test de vitesse Internet, sans rien demander à Seeduction.") { leftForSystem = true; startActivity(Intent(this, NetworkActivity::class.java)) }).apply { (layoutParams as LinearLayout.LayoutParams).topMargin = dp(10) })

        // --- Affichage
        col.addView(section("Affichage"))
        fun setTv(v: String) {
            prefs.tvMode = v
            startActivity(Intent(this, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)); finish()
        }
        col.addView(card(
            choice("Automatique", "L'application détecte si elle tourne sur une télé ou une box et adapte l'affichage.", prefs.tvMode == "auto") { setTv("auto") },
            divider(),
            choice("Mode TV", "Navigation à la télécommande, grandes affiches, menu en haut, connexion par code affiché à l'écran.", prefs.tvMode == "on") { setTv("on") },
            divider(),
            choice("Mode téléphone", "Écran tactile : menu en bas, affiches plus petites.", prefs.tvMode == "off") { setTv("off") },
        ))

        fun setSize(big: Boolean) {
            prefs.bigPosters = big
            startActivity(Intent(this, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)); finish()
        }
        col.addView(card(
            choice("Affiches compactes", "Plusieurs rangées et environ dix films par ligne à la télé.", !prefs.bigPosters) { setSize(false) },
            divider(),
            choice("Grandes affiches", "Moins de titres à la fois, plus faciles à lire de loin.", prefs.bigPosters) { setSize(true) },
        ).apply { (layoutParams as LinearLayout.LayoutParams).topMargin = dp(10) })

        // --- Partage
        col.addView(section("Partage"))
        val wifi = Switch(this).apply {
            text = "Partager seulement en Wi-Fi"; setTextColor(Ui.TEXT); textSize = 15f; typeface = Ui.bold; isChecked = prefs.wifiOnlySeed; setPadding(dp(16), dp(14), dp(16), dp(4))
            setOnCheckedChangeListener { _, on -> prefs.wifiOnlySeed = on }
        }
        col.addView(card(wifi, label("Après la lecture, le partage continue en arrière-plan pour aider les autres membres. Sur données mobiles, il se met en pause si ce réglage est actif ; une lecture en cours n'est jamais coupée.", 12.5f, Ui.MUTED).apply { setPadding(dp(16), 0, dp(16), dp(14)); setLineSpacing(0f, 1.15f) },
            *(if (!prefs.mobileDataOk) emptyArray() else arrayOf(divider(), action("Redemander avant de lire sur données mobiles", "Tu avais choisi de ne plus être prévenu.") { prefs.mobileDataOk = false; render() })),
            *(if (prefs.kids) emptyArray() else arrayOf(divider(), action("Mes téléchargements", "Ce qui est téléchargé et partagé : lire, arrêter, supprimer.") { startActivity(Intent(this, MainActivity::class.java).putExtra(MainActivity.EXTRA_NO_REDIRECT, true)) }))))

        // --- Lecture lancée depuis le site (application fermée ou en arrière-plan)
        col.addView(section("Lecture lancée depuis le site"))
        val reach = Switch(this).apply {
            text = "Toujours joignable"; setTextColor(Ui.TEXT); textSize = 15f; typeface = Ui.bold; isChecked = prefs.alwaysReachable; setPadding(dp(16), dp(14), dp(16), dp(4))
            setOnCheckedChangeListener { _, on -> prefs.alwaysReachable = on; Reachable.sync(this@VodSettingsActivity) }
        }
        val rows = mutableListOf<View>(reach, label("Seeduction TV écoute le site même fermée, y compris après le redémarrage de l'appareil : « Jouer dans Seeduction TV » y arrive à tout moment. Android impose une petite notification permanente.", 12.5f, Ui.MUTED).apply { setPadding(dp(16), 0, dp(16), dp(14)); setLineSpacing(0f, 1.15f) })
        if (RemotePlay.canAskPermission(this)) {
            rows.add(divider())
            rows.add(action(if (RemotePlay.canOpenAlone(this)) "✓ Ouverture automatique autorisée" else "Autoriser l'ouverture automatique",
                "La lecture lancée depuis le site s'ouvre toute seule. Sans cette autorisation, une notification s'affiche : touche-la pour regarder.") {
                openSystem(Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            })
        }
        if (!isTv()) {
            val free = (getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager).isIgnoringBatteryOptimizations(packageName)
            rows.add(divider())
            rows.add(action(if (free) "✓ Économie de batterie sans effet sur Seeduction TV" else "Ne pas laisser la batterie couper l'écoute",
                "Certains téléphones ferment les applications pour économiser la batterie : autorise Seeduction TV à rester active. Écran éteint sur batterie, une lecture peut arriver avec du retard.") {
                if (!free) openSystem(Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")), Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            })
        }
        col.addView(card(*rows.toTypedArray()))

        // --- Accueil de la télé (Google TV, Android TV)
        if (TvHome.supported(this) && prefs.vodToken != null) {
            col.addView(section("Accueil de la télé"))
            col.addView(card(
                Switch(this).apply {
                    text = "Proposer mes films sur l'accueil"; setTextColor(Ui.TEXT); textSize = 15f; typeface = Ui.bold; isChecked = prefs.tvHome; setPadding(dp(16), dp(14), dp(16), dp(4))
                    setOnCheckedChangeListener { _, on -> prefs.tvHome = on; if (!on) TvHome.clear(this@VodSettingsActivity) }
                },
                label("Envoie à ta télé ce que tu as commencé (« Continuer à regarder ») et une rangée de nouveautés Seeduction TV. Ces rangées sont faites pour l'accueil d'Android TV : celui de Google TV ne les affiche pas. Jamais rien de la section XXX. Toute la maison voit cet accueil.", 12.5f, Ui.MUTED)
                    .apply { setPadding(dp(16), 0, dp(16), dp(if (prefs.tvStatus.isEmpty()) 14 else 6)); setLineSpacing(0f, 1.15f) },
                label(prefs.tvStatus, 12.5f, Ui.GOLD2).apply { setPadding(dp(16), 0, dp(16), dp(14)); visibility = if (prefs.tvStatus.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE },
            ))
        }

        // --- Hockey (seulement si le site suit les matchs)
        if (prefs.hockeyEnabled && prefs.vodToken != null) {
            col.addView(section("Hockey"))
            fun toggle(title: String, checked: Boolean, change: (Boolean) -> Unit) = Switch(this).apply {
                text = title; setTextColor(Ui.TEXT); textSize = 15f; typeface = Ui.bold; isChecked = checked; setPadding(dp(16), dp(14), dp(16), dp(4))
                setOnCheckedChangeListener { _, on -> change(on) }
            }
            fun explain(text: String) = label(text, 12.5f, Ui.MUTED).apply { setPadding(dp(16), 0, dp(16), dp(14)); setLineSpacing(0f, 1.15f) }
            val parts = mutableListOf<View>(
                toggle("Afficher la section Hockey", prefs.hockeyShow) { prefs.hockeyShow = it; HockeyReminders.schedule(this); render() },
                explain("Les matchs des Canadiens dans le menu : prochains matchs, résultats et diffusion en direct. Masquée, elle ne t'envoie aucun rappel."),
            )
            if (prefs.hockeyShow) {
                parts.add(divider())
                parts.add(toggle("Me prévenir avant les matchs", prefs.hockeyReminders) { on -> prefs.hockeyReminders = on; if (on) askNotificationPermission(); HockeyReminders.schedule(this); render() })
                parts.add(explain("Un rappel sur cet appareil, aux mêmes moments que sur le site. Il suit aussi tes préférences de notification du site."))
                if (prefs.hockeyReminders && !notificationsAllowed()) {
                    parts.add(divider())
                    parts.add(action("Autoriser les notifications", "Android les bloque pour Seeduction TV : sans elles, aucun rappel n'apparaît.") { openNotificationSettings() })
                }
            }
            col.addView(card(*parts.toTypedArray()))
        }

        // --- Balados
        if (prefs.vodToken != null && !prefs.kids) {
            col.addView(section("Balados"))
            col.addView(card(
                Switch(this).apply {
                    text = "Enchaîner les épisodes"; setTextColor(Ui.TEXT); textSize = 15f; typeface = Ui.bold; isChecked = prefs.autoNext; setPadding(dp(16), dp(14), dp(16), dp(4))
                    setOnCheckedChangeListener { _, on -> prefs.autoNext = on }
                },
                label("À la fin d'un épisode, le suivant plus récent que tu n'as pas écouté démarre, puis on redescend vers les plus vieux. La page d'un balado permet d'inverser l'ordre.", 12.5f, Ui.MUTED)
                    .apply { setPadding(dp(16), 0, dp(16), dp(14)); setLineSpacing(0f, 1.15f) },
            ))
        }

        // --- Accès libre (freeleech, événements)
        if (prefs.vodToken != null && !prefs.kids) {
            col.addView(section("Accès libre"))
            val rows = mutableListOf<View>(
                Switch(this).apply {
                    text = "Me prévenir quand c'est ouvert à tous"; setTextColor(Ui.TEXT); textSize = 15f; typeface = Ui.bold; isChecked = prefs.openingNotify; setPadding(dp(16), dp(14), dp(16), dp(4))
                    setOnCheckedChangeListener { _, on -> prefs.openingNotify = on; if (on) askNotificationPermission(); Opening.schedule(this@VodSettingsActivity); render() }
                },
                label("Pendant un freeleech ou un événement spécial : une notification dit jusqu'à quand, puis un rappel dans les dernières heures. Aucune si tu as déjà accès en tout temps.", 12.5f, Ui.MUTED)
                    .apply { setPadding(dp(16), 0, dp(16), dp(14)); setLineSpacing(0f, 1.15f) },
            )
            if (prefs.openingNotify && !notificationsAllowed()) {
                rows.add(divider())
                rows.add(action("Autoriser les notifications", "Android les bloque pour Seeduction TV : sans elles, aucun avis n'apparaît.") { openNotificationSettings() })
            }
            col.addView(card(*rows.toTypedArray()))
        }

        // --- Section XXX (seulement si le contenu pour adultes est activé dans le compte)
        if (prefs.adultEnabled && prefs.vodToken != null) {
            col.addView(section("Section XXX"))
            col.addView(card(
                action("NIP de la section XXX", "Quatre chiffres demandés pour ouvrir la section. Première fois ? Vois le Wiki du site. Oublié ? Change-le sur le site : Profil > Compte.") { changeAdultPin() },
            ))
        }

        // --- Compte
        col.addView(section("Compte"))
        val accountRows = mutableListOf<View>()
        if (prefs.family && prefs.vodToken != null) {
            accountRows.add(action("Changer de profil", "Profil actuel : " + (prefs.profileName ?: prefs.vodUser ?: "") + (if (prefs.kids) " (contenu pour enfants)" else "") + ". Les profils se règlent sur le site, page Famille.", Ui.GOLD2) {
                ProfileGate.chosen = false
                startActivity(Intent(this, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK))
                finish()
            })
        } else accountRows.add(action("Connecté" + (prefs.vodUser?.let { " : $it" } ?: ""), "Le catalogue est réservé aux donateurs (VIP) et ouvert à tous pendant les freeleechs et certains événements.") {})
        // Un profil pour enfants ne peut ni déconnecter l'appareil ni ouvrir le site.
        if (!prefs.kids) {
            accountRows.add(divider())
            accountRows.add(action("Déconnecter le catalogue", "Il faudra un nouveau code d'association depuis le site.", Ui.TEXT) {
                AlertDialog.Builder(this).setTitle("Déconnecter ?").setMessage("L'application oubliera ta session. Tes partages en cours ne sont pas touchés.")
                    .setPositiveButton("Déconnecter") { _, _ -> RadioService.stop(this); prefs.vodToken = null; prefs.vodUser = null; prefs.forgetOpening(); Opening.schedule(this); Reachable.sync(this); HockeyReminders.schedule(this); TvHome.clear(this); startActivity(Intent(this, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)); finish() }
                    .setNegativeButton("Annuler", null).show()
            })
            accountRows.add(divider())
            accountRows.add(action("Ouvrir Seeduction", Config.SITE.removePrefix("https://")) { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Config.SITE))) })
        }
        col.addView(card(*accountRows.toTypedArray()))

        // --- Application
        col.addView(section("Application"))
        col.addView(card(
            action("Autorisations", permissionsSummary(), if (Permissions.missing(this).isEmpty()) Ui.TEXT else Ui.GOLD2) { leftForSystem = true; startActivity(Intent(this, PermissionsActivity::class.java)) },
            divider(),
            action("Rechercher une mise à jour", "Seeduction TV (SDTV) · version " + Config.APP_VERSION + ". L'application vérifie aussi à chaque démarrage.") { checkUpdate() },
            divider(),
            action("Partager le journal de diagnostic", "Utile si une lecture ne démarre pas.") {
                val log = try { java.io.File(filesDir, "lecteur.log").readText().takeLast(20000) } catch (_: Exception) { "(journal vide)" }
                startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, "Journal de Seeduction TV").putExtra(Intent.EXTRA_TEXT, log), "Envoyer le journal"))
            },
        ))
    }

    private fun notificationsAllowed() = androidx.core.app.NotificationManagerCompat.from(this).areNotificationsEnabled()

    private val askNotifications = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { render() }

    private fun askNotificationPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            askNotifications.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun openNotificationSettings() {
        if (android.os.Build.VERSION.SDK_INT >= 26) openSystem(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName),
            Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        else openSystem(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
    }

    private fun checkUpdate() {
        lifecycleScope.launch {
            try {
                val rel = Updater.available(this@VodSettingsActivity)
                if (rel == null) Toast.makeText(this@VodSettingsActivity, "Ton application est à jour (version " + Config.APP_VERSION + ").", Toast.LENGTH_LONG).show()
                else showUpdate(rel)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Toast.makeText(this@VodSettingsActivity, userMessage(e), Toast.LENGTH_LONG).show()
            }
        }
    }
}
