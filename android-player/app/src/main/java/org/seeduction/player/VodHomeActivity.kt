package org.seeduction.player

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputType
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * Seeduction : l'application de vidéo à la demande. Onglets Accueil, Films, Séries, Recherche, et XXX quand le contenu pour adultes est activé dans le compte
 * (ouvert avec le NIP). Sans session : connexion par identifiant (ou courriel) et mot de passe, ou, sur une télé, par QR code / code affiché à l'écran et saisi sur le site.
 */
class VodHomeActivity : AppCompatActivity() {
    override fun onStart() { super.onStart(); Presence.enter(this) }
    override fun onStop() { super.onStop(); Presence.leave(); TrailerPreview.background() }

    private lateinit var prefs: Prefs
    private lateinit var root: FrameLayout
    private val screens = mutableMapOf<String, VodScreen>()
    private class NavItem(val key: String, val box: View, val tile: View, val icon: ImageView, val text: TextView)
    private var navItems: List<NavItem> = emptyList()
    private var nav: LinearLayout? = null
    /** Au doigt, quand toutes les cases ne tiennent pas : le menu défile. */
    private var navScroll: HorizontalScrollView? = null
    private var current = "home"
    private var holder: FrameLayout? = null
    private var deviceJob: Job? = null
    private var loginButton: View? = null
    private var intro: IntroView? = null

    private val permissions = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) { askingPermissions = false; checkUpdateAtStart(); checkConnection() }
    /** La liste des autorisations est devant : le test de connexion attend son retour. */
    private var askingPermissions = false

    /**
     * Une fois connecté, au premier démarrage : le test de connexion. Ensuite, si l'appareil change de liaison (câble, Wi-Fi), l'ancienne mesure ne vaut
     * plus : elle est refaite en arrière-plan.
     */
    private fun checkConnection() {
        if (prefs.vodToken == null) return
        if (gateShown || intro != null || askingPermissions || isFinishing) return
        // Marqué tout de suite : un second passage ici avant l'ouverture de l'écran ne le lance pas deux fois.
        if (!prefs.networkTested && !arrivedToPlay && !prefs.kids) { prefs.networkTested = true; startActivity(Intent(this, NetworkActivity::class.java)); return }
        val kind = linkInfo(this).kind
        if (kind != LinkKind.NONE && prefs.speedLink != kind.name) { prefs.speedLink = kind.name; prefs.speedMbps = 0f }
        lifecycleScope.launch { ConnectionSpeed.ensure(this@VodHomeActivity, prefs) }
    }
    private var arrivedToPlay = false

    /**
     * À chaque ouverture, tant qu'il manque une autorisation, la liste est proposée (puis la recherche de mise à jour).
     * Pas avec un profil pour enfants (et l'appelant la saute quand on arrive pour lire un titre).
     */
    private fun askPermissionsThenUpdate() {
        if (!prefs.kids && Permissions.missing(this).isNotEmpty()) { askingPermissions = true; permissions.launch(Intent(this, PermissionsActivity::class.java)) }
        else checkUpdateAtStart()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Journal.init(this)
        prefs = Prefs(this)
        askingPermissions = savedInstanceState?.getBoolean("askingPermissions") ?: false
        root = FrameLayout(this).apply { background = AmbientDrawable() }
        val outer = FrameLayout(this).apply { addView(root, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)) }
        setContentView(outer)
        TrailerPreview.bind(this, outer)
        val back = object : OnBackPressedCallback(true) {
            /** Retour : d'abord remonter en haut d'un long défilement, puis revenir à l'Accueil, et à l'Accueil passer en arrière-plan (jamais fermer). */
            override fun handleOnBackPressed() {
                if (catalogShown() && screens[current]?.onBack() == true) return
                when (backStep(scrolledFar(), current == "home" || !catalogShown())) {
                    BackStep.TOP -> goToTop()
                    BackStep.HOME -> select("home")
                    BackStep.BACKGROUND -> moveTaskToBack(true) // jamais de fermeture : l'application passe en arrière-plan et reste joignable
                }
            }
        }
        onBackPressedDispatcher.addCallback(this, back)
        outer.viewTreeObserver.addOnScrollChangedListener { topPill?.update(scrolledFar()) }
        render()
        // Noté avant le traitement du lien, qui retire ses indications une fois lues.
        val opening = savedInstanceState == null
        val toPlay = intent?.action?.startsWith("org.seeduction.player.TV_") == true || intent?.hasExtra(EXTRA_PLAY_TORRENT) == true || intent?.hasExtra(EXTRA_OPEN_TITLE) == true
        arrivedToPlay = toPlay
        handleLink(intent)
        // L'intro joue une fois par lancement ; le catalogue se charge derrière elle.
        // Arrivé depuis une carte de l'accueil de la télé : droit au film, sans l'intro.
        if (intent?.action?.startsWith("org.seeduction.player.TV_") == true) IntroView.shown = true
        if (!IntroView.shown && savedInstanceState == null) {
            IntroView.shown = true
            val view = IntroView(this) { intro = null; if (isTv()) { if (gateShown) gateFirst?.requestFocus() else holder?.requestFocus() }; if (opening && !toPlay) askPermissionsThenUpdate() else checkUpdateAtStart(); checkConnection() }
            intro = view
            outer.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        } else if (opening && !toPlay) askPermissionsThenUpdate() else checkUpdateAtStart()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean("askingPermissions", askingPermissions)
    }

    private var topPill: TopPill? = null

    /** Le catalogue est à l'écran (pas la connexion, ni le choix du profil). */
    private fun catalogShown() = prefs.vodToken != null && !gateShown && holder != null

    private fun scrolledFar() = catalogShown() && farFromTop(screens[current]?.scrollOffset() ?: 0, screenH())

    /** Remonte l'écran en haut et, à la télécommande, remet la sélection sur l'onglet du menu. */
    private fun goToTop() {
        screens[current]?.scrollToTop()
        topPill?.update(false)
        if (isTv()) navItems.firstOrNull { it.key == current }?.box?.requestFocus()
    }

    /** « Quitter Seeduction TV ? » : la sélection est sur « Rester », pour qu'un Retour de trop ne ferme pas l'application. */
    /** La touche Menu : tout en haut, sur le menu. */
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU && intro == null && catalogShown() && event.repeatCount == 0) { goToTop(); return true }
        return super.onKeyDown(keyCode, event)
    }

    /** Pendant l'intro, une touche de la télécommande la passe (sans agir sur l'écran caché derrière). */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val view = intro ?: return super.dispatchKeyEvent(event)
        if (event.keyCode == KeyEvent.KEYCODE_VOLUME_UP || event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || event.keyCode == KeyEvent.KEYCODE_VOLUME_MUTE) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_UP) view.finish()
        return true
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleLink(intent)
    }

    /** Lien seeduction://vod/<code> (bouton du site) : on associe tout de suite. Notification d'une lecture protégée : on la lance (le NIP est demandé). */
    private fun handleLink(i: Intent?) {
        val code = if (i?.action == Intent.ACTION_VIEW) i.data?.lastPathSegment else null
        if (!code.isNullOrBlank()) { i?.data = null; confirmLinkedPairing(code) }
        // « Qui regarde ? » d'abord : le reste du lien est traité une fois le profil choisi.
        if (ProfileGate.pending(prefs)) return
        // Rappel d'un match sans diffusion : on ouvre la section Hockey.
        i?.getStringExtra(EXTRA_TAB)?.let { tab ->
            i.removeExtra(EXTRA_TAB)
            if (tab == "hockey" && prefs.vodToken != null && hockeyVisible()) select(tab)
            // La notification de la radio, d'un balado ou d'un album.
            if ((tab == "radio" || tab == "balados" || tab == "musique") && prefs.vodToken != null && !prefs.kids) select(tab)
            val album = i.getStringExtra(EXTRA_ALBUM)
            i.removeExtra(EXTRA_ALBUM)
            if (tab == "musique" && album != null && prefs.vodToken != null && !prefs.kids) {
                val target = (screen("musique") as AudioScreen).content as MusicScreen
                target.view.post { target.show(album) }
            }
        }
        // Une carte de la rangée « Seeduction TV » de l'accueil de la télé : sa fiche.
        i?.getStringExtra(EXTRA_OPEN_TITLE)?.let { id ->
            i.removeExtra(EXTRA_OPEN_TITLE)
            if (prefs.vodToken != null) startActivity(Intent(this, VodTitleActivity::class.java).putExtra(VodTitleActivity.EXTRA_ID, id))
        }
        val torrentId = i?.getStringExtra(EXTRA_PLAY_TORRENT) ?: return
        i.removeExtra(EXTRA_PLAY_TORRENT)
        RemotePlay.dismiss(this)
        playVod(torrentId, i.getIntExtra(EXTRA_PLAY_FILE, 0), title = i.getStringExtra(EXTRA_PLAY_TITLE) ?: "")
    }

    override fun onDestroy() {
        TrailerPreview.unbind(this)
        // rotation pendant la recherche ou le téléchargement d'une mise à jour : on la reprend sur le nouvel écran
        if (isChangingConfigurations) Updater.checked = false
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        // Les partages enregistrés reprennent dès que l'application est rouverte.
        TorrentService.resumeSharing(this)
        checkOpening()
        // Longue absence : on redemande qui regarde.
        if (ProfileGate.pending(prefs) && !gateShown) { render(); return }
        if (gateShown) return
        if (prefs.vodToken == null && screens.isNotEmpty()) render()
        if (prefs.vodToken != null && screens.isNotEmpty()) {
            // L'application a été quittée : la section XXX s'est refermée.
            if (current == "xxx" && !AdultGate.isOpen) adultLocked() else screens[current]?.onShow()
            if (!AdultGate.isOpen) screens.remove("xxx")
        }
        // Pas tant que la liste des autorisations est devant : le test viendra au retour.
        checkConnection()
        refreshAvatar()
        // La section a pu être masquée ou réaffichée dans les Paramètres.
        if (current == "hockey" && !hockeyVisible()) select("home")
        drawNav()
        refreshHockey()
    }

    private var openingJob: Job? = null

    /** Freeleech ou événement : prévient le membre, et rouvre le catalogue sans rien redemander si son accès s'était refermé. */
    private fun checkOpening() {
        if (openingJob?.isActive == true) return
        openingJob = lifecycleScope.launch {
            try { if (Opening.check(this@VodHomeActivity)) { deviceJob?.cancel(); current = "home"; render() } }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { Journal.log("accès libre : " + e.message) }
        }
    }

    private var hockeyJob: Job? = null
    private var hockeyHot = false

    private fun hockeyVisible() = prefs.hockeyEnabled && prefs.hockeyShow && !prefs.kids

    /** L'onglet « Enfants » : pour tout le monde, sauf un profil pour enfants (tout y est déjà). */
    private fun kidsTabVisible() = prefs.kidsSection && !prefs.kids

    /** Les matchs : la section apparaît si le site les suit, et les rappels sont reposés. */
    private fun refreshHockey() {
        val token = prefs.vodToken ?: return
        if (hockeyJob?.isActive == true) return
        hockeyJob = lifecycleScope.launch {
            try {
                val data = HockeyApi.load(token)
                if (prefs.vodToken != token) return@launch
                HockeyReminders.apply(this@VodHomeActivity, data)
                onHockey(data)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("matchs : " + e.message)
            }
        }
    }

    /** Ce que le site dit des matchs : montre ou retire l'onglet, et l'allume en rouge quand un match approche ou se joue. */
    fun onHockey(data: HockeyData) {
        hockeyHot = hockeyIsHot(data, System.currentTimeMillis())
        val shown = navItems.any { it.key == "hockey" }
        if (shown != hockeyVisible()) {
            if (!hockeyVisible()) { screens.remove("hockey"); if (current == "hockey") select("home") }
            drawNav()
        } else paintNav()
    }

    private var avatarJob: Job? = null

    /** Avatar et statut du compte : redemandés à chaque retour à l'écran (ils ont pu changer sur le site) ; en cas de raté, les derniers connus restent. */
    private fun refreshAvatar() {
        val token = prefs.vodToken ?: return
        if (avatarJob?.isActive == true) return
        avatarJob = lifecycleScope.launch {
            try {
                val me = VodApi.me(token)
                if (prefs.vodToken != token) return@launch
                val reshape = applyMe(me)
                // Un compte famille qu'on découvre, ou un profil changé sur le site (enfant ou non) : l'écran suit.
                if (ProfileGate.pending(prefs) && !gateShown) render()
                else if (reshape && !gateShown) { current = "home"; render() }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("compte : " + e.message)
            }
        }
    }

    /** Ce que le site dit du compte et du profil actif ; vrai quand le menu doit changer. */
    private fun applyMe(me: VodMe): Boolean {
        if (prefs.vodAvatar != me.avatarUrl || prefs.vodStatus != me.status || prefs.vodStatusDetail != me.detail) {
            prefs.vodAvatar = me.avatarUrl; prefs.vodStatus = me.status; prefs.vodStatusDetail = me.detail
            Avatars.refresh()
        }
        return applyProfile(prefs, me)
    }

    private var gateShown = false
    private var gateFirst: View? = null

    /** « Qui regarde ? » : les profils du compte famille ; un profil protégé demande son NIP. */
    private fun renderGate() {
        gateShown = true; gateFirst = null
        AdultGate.lock(); current = "home"
        val (view, row, message) = profileGateView()
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val token = prefs.vodToken ?: return
        message.text = "Chargement des profils…"
        lifecycleScope.launch {
            try {
                val profiles = VodApi.familyProfiles(token).filter { !it.blocked }
                message.text = if (profiles.isEmpty()) "Aucun profil disponible sur ce compte." else "Les profils et leur NIP se règlent sur le site, page Famille."
                profiles.forEach { p ->
                    val card = profileCard(p) { pickAtGate(token, p, message) }
                    row.addView(card)
                    if (gateFirst == null) gateFirst = card
                }
                if (intro == null) gateFirst?.requestFocus()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiError) {
                if (e.code == 401) sessionLost(e)
                // Le compte famille a été désactivé sur le site : plus rien à choisir.
                else if (e.code == 400) { prefs.family = false; prefs.profileId = null; prefs.kids = false; render() }
                else gateFailed(row, message, userMessage(e))
            } catch (e: Exception) {
                gateFailed(row, message, userMessage(e))
            }
        }
    }

    private fun gateFailed(row: LinearLayout, message: TextView, why: String) {
        message.text = why
        row.removeAllViews()
        val retry = pillButton("Réessayer", null, true) { render() }
        row.addView(retry)
        gateFirst = retry
        retry.requestFocus()
    }

    private var picking = false

    private fun pickAtGate(token: String, p: FamilyProfile, message: TextView) {
        if (p.hasPin) {
            pinPad("NIP de " + p.name, "Quatre chiffres, définis sur le site.", onDone = { enterProfile() }) { pin ->
                try { openProfile(token, p, pin); null }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { userMessage(e) }
            }
            return
        }
        if (picking) return
        picking = true
        message.text = "Ouverture du profil de " + p.name + "…"
        lifecycleScope.launch {
            try {
                openProfile(token, p, "")
                enterProfile()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                message.text = userMessage(e)
            } finally { picking = false }
        }
    }

    /** Ouvre la session du profil sur le site et oublie ce qui appartenait au précédent. */
    private suspend fun openProfile(token: String, p: FamilyProfile, pin: String) {
        val session = VodApi.familySelect(token, p.id, pin)
        VodApi.longSession(session, prefs)
        hockeyJob?.cancel(); avatarJob?.cancel()
        RadioService.stop(this)
        AdultGate.lock()
        prefs.adultEnabled = false
        prefs.hockeyEnabled = false; prefs.hockeyPlan = "[]"; HockeyReminders.schedule(this)
        TvHome.clear(this)
        prefs.family = true; prefs.kids = p.kids; prefs.vodAvatar = p.avatarUrl; prefs.profileName = p.name
        applyMe(VodApi.me(prefs.vodToken ?: return))
    }

    private fun enterProfile() {
        ProfileGate.chosen = true
        current = "home"
        render()
        handleLink(intent)
        // Compte famille : le test de connexion vient une fois le profil choisi (sauf si on attend une autorisation).
        checkConnection()
    }

    private fun render() {
        deviceJob?.cancel()
        root.removeAllViews()
        screens.clear()
        holder = null; nav = null; navScroll = null; navItems = emptyList(); topPill = null
        gateShown = false
        if (prefs.vodToken == null) { AdultGate.lock(); ProfileGate.chosen = false; current = "home"; renderLogin(); return }
        if (ProfileGate.pending(prefs)) { renderGate(); return }
        Reachable.sync(this)
        refreshAvatar()
        val tv = isTv()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val content = FrameLayout(this).apply { isFocusable = false; descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS }
        holder = content
        val bar = NavBar(this).apply {
            orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.parseColor("#101828"), Ui.NAV))
            if (tv) { gravity = Gravity.CENTER_VERTICAL; setPadding(dp(32), dp(8), dp(28), dp(7)) } else setPadding(0, dp(8), 0, dp(6))
        }
        nav = bar
        // La barre « à l'écoute » : visible dans toutes les sections tant que quelque chose joue.
        val listening = NowBar(this, { RadioService.station?.let { s -> radios().takeIf { it.loaded }?.isFavorite(s) } }) { RadioService.station?.let { radios().toggleFavorite(it) } }
        val area = FrameLayout(this).apply { addView(content, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)) }
        val listeningParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(if (tv) 44 else 8), dp(if (tv) 8 else 2), dp(if (tv) 44 else 8), dp(6)) }
        val line = View(this).apply { background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Color.TRANSPARENT, Fx.alpha(Color.WHITE, 0.12f), Fx.alpha(Ui.GOLD2, 0.35f), Fx.alpha(Color.WHITE, 0.12f), Color.TRANSPARENT)) }
        if (tv) {
            col.addView(bar); col.addView(line, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)))
            col.addView(listening, listeningParams)
            col.addView(area, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        } else {
            col.addView(area, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
            col.addView(listening, listeningParams)
            col.addView(line, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1))); col.addView(bar)
        }
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // Au doigt : la pastille « Haut » par-dessus l'écran, au-dessus de la barre d'écoute et du menu.
        topPill = if (tv) null else TopPill(this) { goToTop() }.also { it.attachTo(area, 12) }
        drawNav()
        if (current == "xxx" && !AdultGate.isOpen) current = "home"
        select(current)
        refreshHockey() // aussi après un changement de profil, pas seulement au retour à l'écran
        checkOpening() // juste après la connexion : pose l'alarme du prochain regard
    }

    /** Côté d'une case du menu, en dp : plus petite quand l'écran est peu haut (téléphone couché). */
    private fun menuTile() = if (isTv() || screenH() / resources.displayMetrics.density >= 480) 48 else 40

    /** Le menu principal : une case carrée par section, avec son titre dessous ; en haut sur une télé, en bas au doigt. */
    private fun drawNav() {
        val bar = nav ?: return
        val tv = isTv()
        // à la télécommande, la sélection reste sur son onglet quand le menu est redessiné
        val focused = navItems.firstOrNull { it.box.hasFocus() }?.key
        bar.removeAllViews()
        val tabs = listOfNotNull(
            Triple("home", "Accueil", R.drawable.ic_home), Triple("films", "Films", R.drawable.ic_movie), Triple("series", "Séries", R.drawable.ic_tv),
            if (kidsTabVisible()) Triple("kids", "Enfants", R.drawable.ic_kids) else null,
            if (hockeyVisible()) Triple("hockey", "Hockey", R.drawable.ic_hockey) else null,
            if (!prefs.kids) Triple("radio", "Radios", R.drawable.ic_radio) else null,
            if (!prefs.kids) Triple("balados", "Balados", R.drawable.ic_podcast) else null,
            if (!prefs.kids) Triple("musique", "Musique", R.drawable.ic_music) else null,
            if (prefs.adultEnabled && !prefs.kids) Triple("xxx", "XXX", R.drawable.ic_lock) else null,
            Triple("search", "Recherche", R.drawable.ic_search),
        )
        if (tv) {
            bar.addView(ImageView(this).apply { setImageBitmap(Fx.logo(this@VodHomeActivity)) }, LinearLayout.LayoutParams(dp(34), dp(34)).apply { rightMargin = dp(10) })
            // avec beaucoup de cases, le nom laisse sa place
            if (tabs.size <= 6) bar.addView(wordmark(15f), LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(14) })
        }
        val widthDp = (screenW() / resources.displayMetrics.density).toInt()
        val (cell, scrolls) = if (tv) 68 to false else phoneMenuCell(widthDp, tabs.size)
        val side = if (tv) 46 else minOf(menuTile(), cell - 9)
        // Au doigt : les cases sont dans leur propre rangée, qui défile s'il le faut.
        val row: LinearLayout = if (tv) bar else LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_HORIZONTAL; clipChildren = false; clipToPadding = false }
        navScroll = null
        if (!tv) {
            if (scrolls) {
                val scroll = HorizontalScrollView(this).apply {
                    isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false
                    isHorizontalFadingEdgeEnabled = true; setFadingEdgeLength(dp(22))
                    addView(row)
                }
                navScroll = scroll
                bar.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            } else bar.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        navItems = tabs.map { (key, name, ic) ->
            val img = ImageView(this).apply { setImageResource(ic) }
            val tile = FrameLayout(this).apply { addView(img, FrameLayout.LayoutParams(dp(side / 2), dp(side / 2), Gravity.CENTER)) }
            val txt = label(name, if (tv) 11.5f else if (cell < 62) 9.5f else 10.5f, Ui.MUTED, Ui.bold).apply {
                gravity = Gravity.CENTER_HORIZONTAL; maxLines = 1; ellipsize = TextUtils.TruncateAt.END; includeFontPadding = false; setPadding(0, dp(5), 0, 0)
            }
            val item = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; isClickable = true; contentDescription = name; clipChildren = false; clipToPadding = false
                addView(tile, LinearLayout.LayoutParams(dp(side), dp(side)))
                addView(txt, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                setOnClickListener { select(key) }
                // La lueur de la télécommande entoure la case, pas le titre.
                tvFocus(side * 0.28f, 1.08f, ring = tile) { has -> if (key != current) txt.setTextColor(if (has) Ui.TEXT else menuColor(key)) }
            }
            row.addView(item, LinearLayout.LayoutParams(dp(cell), ViewGroup.LayoutParams.WRAP_CONTENT).apply { if (tv) rightMargin = dp(2) })
            NavItem(key, item, tile, img, txt)
        }
        // À la télécommande, on arrive toujours dans le menu par « Accueil ».
        (bar as? NavBar)?.entry = if (tv) navItems.firstOrNull { it.key == "home" }?.box else null
        if (tv) {
            bar.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
            bar.addView(accountBadge(40))
        }
        paintNav()
        if (focused != null) navItems.firstOrNull { it.key == focused }?.box?.requestFocus()
    }

    private fun menuColor(key: String) = if (key == "hockey" && hockeyHot) Color.parseColor("#FF6B7A") else Ui.MUTED

    /** La case de l'onglet visité s'allume en or ; celle du hockey rougit quand un match approche ou se joue. */
    private fun paintNav() {
        for (n in navItems) {
            val on = n.key == current
            val hot = n.key == "hockey" && hockeyHot
            val radius = dpf(if (isTv()) 13f else 14f)
            n.tile.background = when {
                on -> GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Ui.GOLD2, Ui.GOLD)).apply { cornerRadius = radius }
                hot -> roundRect(Fx.alpha(menuColor(n.key), 0.16f), radius, Fx.alpha(menuColor(n.key), 0.6f), dp(1))
                else -> roundRect(Fx.alpha(Color.WHITE, 0.06f), radius, Fx.alpha(Color.WHITE, 0.10f), dp(1))
            }
            n.icon.setColorFilter(if (on) Ui.INK else if (hot) menuColor(n.key) else Ui.TEXT)
            n.text.setTextColor(if (on) Ui.GOLD2 else menuColor(n.key))
        }
        // La case choisie reste à l'écran quand le menu défile.
        val scroll = navScroll ?: return
        val box = navItems.firstOrNull { it.key == current }?.box ?: return
        scroll.post {
            if (box.left < scroll.scrollX || box.right > scroll.scrollX + scroll.width) scroll.smoothScrollTo(box.left - (scroll.width - box.width) / 2, 0)
        }
    }

    /** La section XXX apparaît ou disparaît du menu selon le réglage du compte sur le site. */
    fun setAdultEnabled(enabled: Boolean) {
        if (prefs.adultEnabled == enabled) return
        prefs.adultEnabled = enabled
        if (!enabled) { AdultGate.lock(); screens.remove("xxx"); if (current == "xxx") select("home") }
        drawNav()
    }

    /** Le NIP est de nouveau demandé : la section XXX est vidée et on revient à l'accueil. */
    fun adultLocked() {
        AdultGate.lock()
        screens.remove("xxx")
        if (current == "xxx") select("home")
    }

    private fun screen(key: String): VodScreen = screens.getOrPut(key) {
        when (key) {
            "films" -> BrowseScreen(this, "film", "Films")
            "series" -> BrowseScreen(this, "serie", "Séries")
            "search" -> SearchScreen(this)
            "hockey" -> HockeyScreen(this)
            "radio" -> AudioScreen(this, RadioScreen(this), "Radios")
            "balados" -> AudioScreen(this, PodcastScreen(this), "Balados")
            "musique" -> AudioScreen(this, MusicScreen(this), "Musique")
            "kids" -> CatalogScreen(this, kids = true)
            "xxx" -> CatalogScreen(this, xxx = true)
            else -> CatalogScreen(this)
        }
    }

    private fun radios(): RadioScreen = (screen("radio") as AudioScreen).content as RadioScreen

    /** Une carte des rangées d'écoute de l'accueil : la radio et l'épisode partent tout de suite ; un balado ouvre sa page. */
    fun listen(item: ListenItem) {
        val station = item.station
        val episode = item.episode
        val show = item.show
        when {
            station != null -> RadioService.play(this, station)
            episode != null && episode.video -> startActivity(PodcastVideoActivity.intent(this, episode))
            episode != null -> if (RadioService.episode?.id == episode.id) RadioService.toggle(this) else RadioService.playEpisode(this, episode)
            show != null -> {
                select("balados")
                val target = (screen("balados") as AudioScreen).content as PodcastScreen
                target.view.post { target.openShow(show.id) }
            }
        }
    }

    fun select(key: String) {
        val content = holder ?: return
        if (key == "xxx" && !AdultGate.isOpen) { askAdultPin { select("xxx") }; return }
        // Quitter l'onglet XXX le referme : le NIP sera redemandé à chaque retour.
        if (current == "xxx" && key != "xxx") { AdultGate.lock(); screens.remove("xxx") }
        val changed = key != current
        current = key
        val target = screen(key)
        if (target.view.parent !== content) {
            content.removeAllViews()
            (target.view.parent as? ViewGroup)?.removeView(target.view)
            content.addView(target.view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            if (changed) target.view.riseIn(0, 22)
        }
        paintNav()
        topPill?.update(scrolledFar())
        target.onShow()
    }

    // ================================================================== connexion

    private fun inputField(hint: String, type: Int): EditText = EditText(this).apply {
        this.hint = hint; setHintTextColor(Ui.MUTED); setTextColor(Ui.TEXT); textSize = if (isTv()) 18f else 16f
        inputType = type; setSingleLine(); setPadding(dp(16), dp(15), dp(16), dp(15))
        val normal = roundRect(Ui.SURFACE, dpf(8f), Ui.LINE, dp(1)); val focused = roundRect(Ui.SURFACE, dpf(8f), Ui.GOLD, dp(2))
        background = normal
        setOnFocusChangeListener { _, f -> background = if (f) focused else normal }
    }

    private var loginError: TextView? = null

    private fun showLoginError(msg: String?) { loginError?.text = msg ?: ""; loginError?.visibility = if (msg.isNullOrEmpty()) View.GONE else View.VISIBLE }

    private fun setLoginBusy(busy: Boolean) {
        val b = loginButton as? LinearLayout ?: return
        (b.getChildAt(b.childCount - 1) as? TextView)?.text = if (busy) "Connexion…" else "Se connecter"
        b.isEnabled = !busy; b.alpha = if (busy) 0.6f else 1f
    }

    /** Le formulaire : identifiant ou courriel, mot de passe, bouton. */
    private fun loginForm(): LinearLayout {
        val form = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val id = inputField("Identifiant ou courriel", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS).apply { imeOptions = EditorInfo.IME_ACTION_NEXT }
        val pw = inputField("Mot de passe", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD).apply { imeOptions = EditorInfo.IME_ACTION_DONE }
        val err = label("", 13f, Color.parseColor("#FF8A9B"), Ui.medium).apply { visibility = View.GONE; setPadding(dp(2), dp(10), dp(2), 0) }
        loginError = err
        val go = pillButton("Se connecter", null, true) { doLogin(id.text.toString().trim(), pw.text.toString(), null) }
        loginButton = go
        pw.setOnEditorActionListener { v, _, _ -> (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(v.windowToken, 0); go.performClick(); true }
        val lp = { top: Int -> LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(top) } }
        form.addView(id, lp(0)); form.addView(pw, lp(12)); form.addView(err, lp(0)); form.addView(go, lp(18))
        return form
    }

    private fun doLogin(identifier: String, password: String, totp: String?) {
        if (identifier.isEmpty() || password.isEmpty()) { showLoginError("Saisis ton identifiant (ou courriel) et ton mot de passe."); return }
        showLoginError(null); setLoginBusy(true)
        lifecycleScope.launch {
            try {
                val r = VodApi.login(identifier, password, totp)
                if (r.message != null) { showLoginError(r.message); return@launch }
                val token = r.token ?: return@launch
                if (r.needsProfile) pickProfile(token) { finishLogin(it, chosen = true) } else finishLogin(token)
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiError) {
                val m = e.message ?: ""
                if (e.code == 401 && m.contains("2FA", true) && m.contains("requis", true)) askTotp(identifier, password)
                else showLoginError(if (e.code == 401) "Identifiant ou mot de passe incorrect." else m)
            } catch (e: Exception) { showLoginError(userMessage(e)) }
            finally { setLoginBusy(false) }
        }
    }

    /** Dernière étape : la session longue de l'application (refusée sans droit au catalogue). */
    private fun finishLogin(token: String, chosen: Boolean = false) {
        lifecycleScope.launch {
            try {
                val name = VodApi.longSession(token, prefs)
                connected(name, chosen)
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { showLoginError(userMessage(e)) }
            finally { setLoginBusy(false) }
        }
    }

    /** La session vient de s'ouvrir : le profil est connu avant de dessiner le catalogue. `chosen` : il vient d'être choisi. */
    private suspend fun connected(name: String, chosen: Boolean) {
        ProfileGate.chosen = chosen
        try { prefs.vodToken?.let { applyMe(VodApi.me(it)) } }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { Journal.log("compte : " + e.message) }
        Toast.makeText(this, "Bienvenue" + (if (name.isNotEmpty()) " $name" else ""), Toast.LENGTH_SHORT).show()
        current = "home"; render()
        checkConnection()
    }

    private fun askTotp(identifier: String, password: String) {
        val input = EditText(this).apply { hint = "Code à 6 chiffres"; inputType = InputType.TYPE_CLASS_NUMBER; setPadding(dp(20), dp(16), dp(20), dp(8)) }
        AlertDialog.Builder(this).setTitle("Double authentification").setMessage("Saisis le code de ton application d'authentification.").setView(input)
            .setPositiveButton("Valider") { _, _ -> doLogin(identifier, password, input.text.toString().trim()) }.setNegativeButton("Annuler", null).show()
    }

    /** Compte famille : choix du profil, puis son NIP s'il en a un. */
    private fun pickProfile(accountToken: String, done: (String) -> Unit) {
        lifecycleScope.launch {
            try {
                val ps = VodApi.familyProfiles(accountToken).filter { !it.blocked }
                if (ps.isEmpty()) { showLoginError("Aucun profil disponible sur ce compte."); return@launch }
                AlertDialog.Builder(this@VodHomeActivity).setTitle("Qui regarde ?").setItems(ps.map { it.name }.toTypedArray()) { _, i -> askPin(accountToken, ps[i], done) }
                    .setNegativeButton("Annuler", null).show()
            } catch (e: CancellationException) { throw e } catch (e: Exception) { showLoginError(userMessage(e)) }
        }
    }

    private fun askPin(accountToken: String, p: FamilyProfile, done: (String) -> Unit) {
        if (!p.hasPin) {
            lifecycleScope.launch {
                try { done(VodApi.familySelect(accountToken, p.id, "")) }
                catch (e: CancellationException) { throw e }
                catch (e: Exception) { showLoginError(userMessage(e)); setLoginBusy(false) }
            }
            return
        }
        val input = EditText(this).apply { hint = "NIP"; inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD; setPadding(dp(20), dp(16), dp(20), dp(8)) }
        AlertDialog.Builder(this).setTitle("NIP de " + p.name).setView(input)
            .setPositiveButton("OK") { _, _ ->
                lifecycleScope.launch {
                    try { done(VodApi.familySelect(accountToken, p.id, input.text.toString())) }
                    catch (e: CancellationException) { throw e }
                    catch (e: ApiError) { Toast.makeText(this@VodHomeActivity, userMessage(e), Toast.LENGTH_LONG).show(); askPin(accountToken, p, done) }
                    catch (e: Exception) { showLoginError(userMessage(e)) }
                }
            }.setNegativeButton("Annuler", null).show()
    }

    private fun renderLogin() { if (isTv()) renderTvLogin() else renderPhoneLogin() }

    private fun logoBlock(big: Boolean): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; clipChildren = false
        addView(SeedLogoView(context, ring = false, sparks = 8), LinearLayout.LayoutParams(dp(if (big) 104 else 120), dp(if (big) 104 else 120)))
        addView(wordmark(if (big) 30f else 28f))
        addView(label("Films et séries, quand tu veux.", if (big) 15f else 13.5f, Ui.MUTED, Ui.medium).apply { setPadding(0, dp(4), 0, 0) })
    }

    private fun renderPhoneLogin() {
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(28), dp(56), dp(28), dp(24)) }
        col.addView(logoBlock(false))
        col.addView(label("Connexion", 24f, Ui.TEXT, Ui.black).apply { setPadding(0, dp(40), 0, dp(18)) })
        col.addView(loginForm())
        col.addView(label("Se connecter avec un code", 14f, Ui.GOLD, Ui.bold).apply { setPadding(dp(4), dp(26), dp(4), dp(8)); isClickable = true; tvFocus(6f); setOnClickListener { renderCodeEntry() } })
        col.addView(label("Réservé aux donateurs ❤️, aux membres fondateurs et aux uploaders, et ouvert à tous pendant les freeleechs et certains événements. Mot de passe oublié ? Rendez-vous sur le site.", 12f, Ui.MUTED).apply { setPadding(dp(4), dp(16), dp(4), 0); setLineSpacing(0f, 1.2f) })
        root.addView(ScrollView(this).apply { addView(col); isFillViewport = true })
    }

    /** Télé : le formulaire à gauche, à droite un QR code et un code à saisir sur le site (aucune frappe à la télécommande). */
    private fun renderTvLogin() {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(64), dp(16), dp(64), dp(16)) }
        val left = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        left.addView(logoBlock(true))
        left.addView(label("Connexion", 26f, Ui.TEXT, Ui.black).apply { setPadding(0, dp(14), 0, dp(12)) })
        left.addView(loginForm(), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        left.addView(label("Réservé aux donateurs ❤️, aux membres fondateurs et aux uploaders. Ouvert à tous pendant les freeleechs et certains événements.", 12.5f, Ui.MUTED).apply { setPadding(0, dp(18), 0, 0) })
        val right = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; background = roundRect(Ui.SURFACE, dpf(16f), Ui.LINE, 2); setPadding(dp(30), dp(26), dp(30), dp(26)) }
        right.addView(label("Plus simple : avec ton téléphone", 15f, Ui.TEXT, Ui.black).apply { gravity = Gravity.CENTER })
        val qr = ImageView(this).apply { setBackgroundColor(Color.WHITE); setPadding(dp(8), dp(8), dp(8), dp(8)); scaleType = ImageView.ScaleType.FIT_CENTER; alpha = 0.25f }
        right.addView(qr, LinearLayout.LayoutParams(dp(176), dp(176)).apply { topMargin = dp(14) })
        right.addView(label("Scanne le QR code, ou va sur seeduction.org/tv et saisis :", 12.5f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(0, dp(14), 0, dp(4)) })
        val codeView = label("········", 30f, Ui.GOLD2, Ui.black).apply { typeface = Typeface.MONOSPACE; letterSpacing = 0.1f; gravity = Gravity.CENTER }
        right.addView(codeView)
        val status = label("Connexion au site…", 12.5f, Ui.MUTED).apply { gravity = Gravity.CENTER; setPadding(0, dp(8), 0, dp(8)) }
        right.addView(status)
        right.addView(pillButton("Nouveau code", null, false) { startDeviceFlow(codeView, status, qr) })
        row.addView(left, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(right, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 0.8f).apply { leftMargin = dp(56) })
        root.addView(ScrollView(this).apply { addView(row); isFillViewport = true })
        startDeviceFlow(codeView, status, qr)
    }

    private fun startDeviceFlow(codeView: TextView, status: TextView, qr: ImageView) {
        deviceJob?.cancel()
        codeView.text = "········"; status.text = "Connexion au site…"; qr.alpha = 0.25f
        deviceJob = lifecycleScope.launch {
            try {
                val d = VodApi.deviceStart()
                codeView.text = d.userCode.take(4) + " " + d.userCode.drop(4)
                qr.setImageBitmap(qrBitmap(Config.SITE + "/tv?code=" + d.userCode, 480)); qr.alpha = 1f
                status.text = "En attente de la saisie sur le site…"
                val end = System.currentTimeMillis() + d.expiresInSeconds * 1000L
                while (isActive && System.currentTimeMillis() < end) {
                    delay(d.intervalSeconds * 1000L)
                    val name = try { VodApi.devicePoll(d.deviceCode, prefs) } catch (e: java.io.IOException) { null }
                    if (name != null) { connected(name, chosen = false); return@launch }
                }
                status.text = "Code expiré : choisis « Nouveau code »."; qr.alpha = 0.25f
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { status.text = userMessage(e) }
        }
    }

    /** Saisie du code à 8 caractères affiché sur la page de l'application du site (Connecter l'application). */
    private fun renderCodeEntry() {
        deviceJob?.cancel()
        root.removeAllViews()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(28), dp(56), dp(28), dp(24)) }
        col.addView(logoBlock(false))
        col.addView(label("Connexion par code", 24f, Ui.TEXT, Ui.black).apply { setPadding(0, dp(36), 0, dp(10)) })
        col.addView(label("Sur le site, ouvre la page de l'application et touche « Connecter l'application » : un code s'affiche. Saisis-le ici.", 13.5f, Ui.MUTED).apply { setLineSpacing(0f, 1.25f) })
        val field = inputField("CODE", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS).apply { textSize = 24f; typeface = Typeface.MONOSPACE; letterSpacing = 0.2f; gravity = Gravity.CENTER; imeOptions = EditorInfo.IME_ACTION_DONE }
        col.addView(field, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(20) })
        val go = pillButton("Connecter", null, true) { pairWithCode(field.text.toString()) }
        field.setOnEditorActionListener { _, _, _ -> go.performClick(); true }
        col.addView(go, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(16) })
        col.addView(label("Retour à la connexion", 14f, Ui.GOLD, Ui.bold).apply { setPadding(dp(4), dp(22), dp(4), dp(8)); isClickable = true; tvFocus(6f); setOnClickListener { render() } })
        root.addView(ScrollView(this).apply { addView(col); isFillViewport = true })
    }

    /**
     * Un lien seeduction://vod/<code> peut venir de n'importe quelle page ou application : sans confirmation, un inconnu pourrait connecter cet appareil à SON compte
     * (le membre regarderait alors dans un compte qui n'est pas le sien). On demande donc toujours, et on ignore le lien sur un profil enfant.
     */
    private fun confirmLinkedPairing(code: String) {
        if (prefs.vodToken != null && prefs.kids) return
        val again = prefs.vodToken != null
        AlertDialog.Builder(this).setTitle("Connecter cette application ?")
            .setMessage((if (again) "Cette application est déjà connectée" + (prefs.vodUser?.let { " au compte « $it »" } ?: "") + ". " else "") +
                "Un lien du site demande de la connecter à un compte Seeduction. Accepte seulement si tu viens de toucher « Connecter l'application » sur TON compte.")
            .setPositiveButton("Connecter") { _, _ -> pairWithCode(code) }
            .setNegativeButton("Refuser", null)
            .show()
    }

    private fun pairWithCode(code: String) {
        val clean = code.uppercase().filter { it.isLetterOrDigit() }
        if (clean.length < 6) { Toast.makeText(this, "Saisis le code affiché sur le site.", Toast.LENGTH_SHORT).show(); return }
        lifecycleScope.launch {
            try {
                connected(VodApi.pair(clean, prefs), chosen = false)
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { Toast.makeText(this@VodHomeActivity, userMessage(e), Toast.LENGTH_LONG).show() }
        }
    }

    companion object {
        const val EXTRA_PLAY_TORRENT = "playTorrent"
        const val EXTRA_PLAY_FILE = "playFile"
        const val EXTRA_PLAY_TITLE = "playTitle"
        const val EXTRA_TAB = "tab"
        const val EXTRA_ALBUM = "album"
        const val EXTRA_OPEN_TITLE = "openTitle"
    }
}
