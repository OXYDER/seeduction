package org.seeduction.player

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Réglages et constantes du lecteur Seeduction TV pour Android. */
object Config {
    val SITE: String get() = BuildConfig.SITE_BASE_URL.trimEnd('/')
    /** Version de l'application (build.gradle.kts) : affichée à l'écran et comparée à celle publiée par le site pour proposer une mise à jour. */
    val APP_VERSION: String get() = BuildConfig.VERSION_NAME

    // Alignés avec HNR_SEED_HOURS / HNR_RATIO du site (backend/src/common/utils/economy.ts) : une estimation locale pour informer le membre ; l'obligation réelle reste calculée par le tracker.
    const val HNR_SEED_HOURS = 72
    const val HNR_RATIO = 1.0

    /** Combien de mégaoctets on télécharge en avance devant la position de lecture. */
    const val READ_AHEAD_BYTES = 24L * 1024 * 1024
    /** Tampon de départ : début du fichier (pour démarrer) avant de lancer la lecture. */
    const val PREBUFFER_BYTES = 6L * 1024 * 1024
    /** Envoi maximal du torrent qu'on regarde : le partage ne doit pas ralentir le chargement (les autres partages sont en pause pendant la lecture). */
    const val PLAY_UPLOAD_LIMIT = 384 * 1024
    /** Espace qu'on garde libre en plus du fichier à lire (le ménage supprime les plus anciens fichiers au besoin). */
    const val KEEP_FREE_BYTES = 700L * 1024 * 1024
}

/** Portée de coroutines qui survit à l'écran (envoi final de la position au site quand le lecteur se ferme). */
object AppScope { val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.IO) }

/** Journal texte simple (en plus de logcat), pour diagnostiquer après coup ; remis à zéro au-delà de 1 Mo. */
object Journal {
    private var file: File? = null
    fun init(ctx: Context) { file = File(ctx.filesDir, "lecteur.log") }
    fun log(msg: String) {
        Log.i("Seeduction", msg)
        try {
            val f = file ?: return
            if (f.exists() && f.length() > 1_000_000) f.writeText("")
            f.appendText("[" + SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date()) + "] " + msg + "\n")
        } catch (_: Exception) { /* pas grave */ }
    }
}

/** Une lecture / un partage : un torrent du site et le fichier qu'on regarde. Enregistrée pour reprendre le partage après un redémarrage. */
data class SessionInfo(
    val id: String,
    val infoHash: String,
    val name: String,
    val torrentId: String?,
    val fileIndex: Int,
    val coverImage: String?,
    val passkey: String?,
    val addedAt: Long,
    var completedAt: Long = 0,
    var stopped: Boolean = false,
    /** Section XXX : le nom reste caché dans « Mes téléchargements » tant que le NIP n'est pas saisi. */
    val adult: Boolean = false,
    /** Lecture du catalogue vidéo : aucune obligation de partage pour le membre. */
    val vod: Boolean = false,
    /** Dernière lecture : le ménage de l'espace supprime d'abord ce qui n'a pas servi depuis le plus longtemps. */
    var usedAt: Long = 0,
    /** Dernier état connu, pour afficher un partage arrêté sans le recharger. */
    var progress: Float = 0f,
    var size: Long = 0,
    var uploaded: Long = 0,
    var seededSeconds: Long = 0,
    var torrentSize: Long = 0,
    /** Le titre du catalogue (« Série · Saison 1 · Épisode 5 »), pour la liste « Disponible sur cet appareil ». */
    var label: String? = null,
    /** Une piste de la section Musique : « Artiste — Album » (les pistes d'un album se gèrent ensemble). */
    var album: String? = null,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id).put("infoHash", infoHash).put("name", name).put("torrentId", torrentId).put("fileIndex", fileIndex)
        .put("coverImage", coverImage).put("passkey", passkey).put("addedAt", addedAt).put("completedAt", completedAt).put("stopped", stopped).put("adult", adult)
        .put("vod", vod).put("usedAt", usedAt).put("progress", progress.toDouble()).put("size", size).put("uploaded", uploaded).put("seededSeconds", seededSeconds).put("torrentSize", torrentSize).put("label", label).put("album", album)

    companion object {
        fun fromJson(o: JSONObject) = SessionInfo(
            id = o.getString("id"), infoHash = o.getString("infoHash"), name = o.optString("name"), torrentId = o.optString("torrentId").ifEmpty { null },
            fileIndex = o.optInt("fileIndex", 0), coverImage = o.optString("coverImage").ifEmpty { null }, passkey = o.optString("passkey").ifEmpty { null },
            addedAt = o.optLong("addedAt"), completedAt = o.optLong("completedAt"), stopped = o.optBoolean("stopped"), adult = o.optBoolean("adult"),
            vod = o.optBoolean("vod"), usedAt = o.optLong("usedAt"), progress = o.optDouble("progress", 0.0).toFloat(), size = o.optLong("size"),
            uploaded = o.optLong("uploaded"), seededSeconds = o.optLong("seededSeconds"), torrentSize = o.optLong("torrentSize"), label = o.optString("label").ifEmpty { null },
            album = o.optString("album").ifEmpty { null },
        )
    }
}

/** Préférences et mémoire locale : sessions, positions de lecture, réglage « Wi-Fi seulement ». */
class Prefs(ctx: Context) {
    private val p = ctx.getSharedPreferences("seeduction", Context.MODE_PRIVATE)

    /** Lecteur des vidéos du catalogue : intégré à l'application (par défaut) ou une autre application vidéo installée (VLC, MX Player...). */
    var playerMode: String
        get() = p.getString("playerMode", PlayerMode.INTERNAL) ?: PlayerMode.INTERNAL
        set(v) { p.edit().putString("playerMode", v).apply() }

    /** Mode TV : « auto » (détecté), « on » (toujours) ou « off » (jamais) : navigation à la télécommande, grandes affiches, menu en haut. */
    var tvMode: String
        get() = p.getString("tvMode", "auto") ?: "auto"
        set(v) { p.edit().putString("tvMode", v).apply() }

    /** Plusieurs releases du même film ou épisode : demander laquelle lire (qualité recommandée en tête) ou lire directement la recommandée. */
    /** Sur données mobiles : ne plus demander avant de lire. */
    var mobileDataOk: Boolean
        get() = p.getBoolean("mobileDataOk", false)
        set(v) { p.edit().putBoolean("mobileDataOk", v).apply() }
    /** Affiches compactes (par défaut) ou grandes. */
    var bigPosters: Boolean
        get() = p.getBoolean("bigPosters", false)
        set(v) { p.edit().putBoolean("bigPosters", v).apply() }
    var askQuality: Boolean
        get() = p.getBoolean("askQuality", true)
        set(v) { p.edit().putBoolean("askQuality", v).apply() }

    /** Débit de la connexion mesuré par l'appareil (Mbit/s, 0 = jamais mesuré) et le moment de la mesure : sert à recommander la qualité qui démarre vite. */
    var speedMbps: Float
        get() = p.getFloat("speedMbps", 0f)
        set(v) { p.edit().putFloat("speedMbps", v).apply() }
    var speedAt: Long
        get() = p.getLong("speedAt", 0L)
        set(v) { p.edit().putLong("speedAt", v).apply() }

    /** Test de connexion : déjà proposé sur cet appareil ? Par quoi il était relié lors de la dernière mesure, et le temps de réponse mesuré. */
    var networkTested: Boolean
        get() = p.getBoolean("networkTested", false)
        set(v) { p.edit().putBoolean("networkTested", v).apply() }
    var speedLink: String
        get() = p.getString("speedLink", "") ?: ""
        set(v) { p.edit().putString("speedLink", v).apply() }
    var pingMs: Int
        get() = p.getInt("pingMs", 0)
        set(v) { p.edit().putInt("pingMs", v).apply() }

    /** Langue préférée à la lecture : « auto » (la plus rapide), « vff » (Français France), « vfq » (Français Québec), « vfi » (Français International), « vo » (version originale). */
    var audioPref: String
        get() = p.getString("audioPref", "auto") ?: "auto"
        set(v) { p.edit().putString("audioPref", v).apply() }

    /** « Toujours joignable » : l'application écoute les lectures lancées depuis le site même fermée (activé par défaut). */
    var alwaysReachable: Boolean
        get() = p.getBoolean("alwaysReachable", true)
        set(v) { p.edit().putBoolean("alwaysReachable", v).apply() }

    /** La fenêtre Android des notifications a déjà été montrée (après un refus définitif, on passe par les réglages). */
    var notificationsRequested: Boolean
        get() = p.getBoolean("notificationsRequested", false)
        set(v) { p.edit().putBoolean("notificationsRequested", v).apply() }

    /** Autorisations que le membre a signalées comme absentes des réglages de cet appareil : plus proposées. */
    var skippedNeeds: Set<String>
        get() = p.getStringSet("skippedNeeds", emptySet())?.toSet() ?: emptySet()
        set(v) { p.edit().putStringSet("skippedNeeds", v).apply() }

    /** La ville choisie pour voir les radios les plus proches en premier ; elle n'est envoyée qu'avec la demande de la liste. */
    /** Les réglages de l'égaliseur (voir EqSettings) et l'effet choisi pour le spectre. */
    var equalizer: String?
        get() = p.getString("equalizer", null)
        set(v) { p.edit().putString("equalizer", v).apply() }
    var spectrumEffect: Int
        get() = p.getInt("spectrumEffect", 0)
        set(v) { p.edit().putInt("spectrumEffect", v).apply() }

    var radioCity: String?
        get() = p.getString("radioCity", null)
        set(v) { p.edit().putString("radioCity", v).apply() }

    /** Balados : à la fin d'un épisode, enchaîner le suivant (activé par défaut). */
    var autoNext: Boolean
        get() = p.getBoolean("autoNext", true)
        set(v) { p.edit().putBoolean("autoNext", v).apply() }

    /** Les balados qu'on remonte vers les épisodes plus anciens au lieu d'aller vers les plus récents. */
    var olderShows: Set<String>
        get() = p.getStringSet("olderShows", emptySet())?.toSet() ?: emptySet()
        set(v) { p.edit().putStringSet("olderShows", v).apply() }

    var wifiOnlySeed: Boolean
        get() = p.getBoolean("wifiOnlySeed", true)
        set(v) { p.edit().putBoolean("wifiOnlySeed", v).apply() }

    fun sessions(): MutableList<SessionInfo> {
        val out = mutableListOf<SessionInfo>()
        try {
            val arr = JSONArray(p.getString("sessions", "[]"))
            for (i in 0 until arr.length()) out.add(SessionInfo.fromJson(arr.getJSONObject(i)))
        } catch (_: Exception) { /* liste illisible : on repart de zéro */ }
        return out
    }

    fun saveSessions(list: List<SessionInfo>) {
        val arr = JSONArray()
        list.forEach { arr.put(it.toJson()) }
        p.edit().putString("sessions", arr.toString()).apply()
    }

    /** Session du catalogue « Seeduction TV » (obtenue en saisissant le code d'association affiché sur le site) et son pseudo. */
    var vodToken: String?
        get() = p.getString("vodToken", null)
        set(v) {
            val old = p.getString("vodToken", null)
            p.edit().apply {
                if (v == null) {
                    // Accès refermé : on garde de quoi demander au site s'il s'est rouvert (« Déconnecter » l'oublie, voir forgetOpening).
                    if (old != null) { putString("openingToken", old); putBoolean("openingFamily", p.getBoolean("family", false)) }
                    listOf("vodToken", "vodAvatar", "vodStatus", "vodStatusDetail", "hockeyEnabled", "hockeyPlan", "hockeyRefreshedAt", "family", "profileId", "profileName", "kids", "kidsSection").forEach { remove(it) }
                    p.all.keys.filter { it.startsWith("searchHistory_") }.forEach { remove(it) }
                } else { putString("vodToken", v); putString("openingToken", v) }
            }.apply()
        }

    /** La dernière session obtenue : sert à savoir quand Seeduction TV s'ouvre à tous. */
    val openingToken: String? get() = p.getString("openingToken", null) ?: vodToken

    /** Le catalogue s'est rouvert : on reprend la session gardée. Un compte famille repasse par « Qui regarde ? » et le NIP. */
    fun restoreSession(token: String) {
        val family = p.getBoolean("openingFamily", false)
        vodToken = token
        if (family) this.family = true
    }

    fun forgetOpening() { p.edit().apply { listOf("openingToken", "openingFamily", "openingAnnounced", "openingLastCalled", "openingCheckedAt").forEach { remove(it) } }.apply() }

    /** « Me prévenir quand Seeduction TV s'ouvre à tous » (Paramètres > Accès libre). */
    var openingNotify: Boolean
        get() = p.getBoolean("openingNotify", true)
        set(v) { p.edit().putBoolean("openingNotify", v).apply() }
    var openingAnnounced: String?
        get() = p.getString("openingAnnounced", null)
        set(v) { p.edit().putString("openingAnnounced", v).apply() }
    var openingLastCalled: String?
        get() = p.getString("openingLastCalled", null)
        set(v) { p.edit().putString("openingLastCalled", v).apply() }
    var openingCheckedAt: Long
        get() = p.getLong("openingCheckedAt", 0L)
        set(v) { p.edit().putLong("openingCheckedAt", v).apply() }
    var vodUser: String?
        get() = p.getString("vodUser", null)
        set(v) { p.edit().apply { if (v == null) remove("vodUser") else putString("vodUser", v) }.apply() }

    /** Compte famille : « Qui regarde ? » est demandé à l'ouverture. */
    var family: Boolean
        get() = p.getBoolean("family", false)
        set(v) { p.edit().putBoolean("family", v).apply() }
    /** Le profil actif quand ce n'est pas le profil principal (positions de lecture à part). */
    var profileId: String?
        get() = p.getString("profileId", null)
        set(v) { p.edit().apply { if (v == null) remove("profileId") else putString("profileId", v) }.apply() }
    var profileName: String?
        get() = p.getString("profileName", null)
        set(v) { p.edit().apply { if (v == null) remove("profileName") else putString("profileName", v) }.apply() }
    /** Profil « contenu pour enfants seulement » (réglé sur le site). */
    var kids: Boolean
        get() = p.getBoolean("kids", false)
        set(v) { p.edit().putBoolean("kids", v).apply() }
    /** Le site connaît la section Enfants (pour montrer l'onglet). */
    var kidsSection: Boolean
        get() = p.getBoolean("kidsSection", false)
        set(v) { p.edit().putBoolean("kidsSection", v).apply() }

    /** Adresse de l'avatar du membre sur le site (null : aucun, la pastille montre son initiale). */
    var vodAvatar: String?
        get() = p.getString("vodAvatar", null)
        set(v) { p.edit().apply { if (v == null) remove("vodAvatar") else putString("vodAvatar", v) }.apply() }

    /** Statut qui donne accès au catalogue (« VIP Donateur », « Uploader »...) et sa fin, tels que le site les écrit. */
    var vodStatus: String?
        get() = p.getString("vodStatus", null)
        set(v) { p.edit().apply { if (v == null) remove("vodStatus") else putString("vodStatus", v) }.apply() }
    var vodStatusDetail: String?
        get() = p.getString("vodStatusDetail", null)
        set(v) { p.edit().apply { if (v == null) remove("vodStatusDetail") else putString("vodStatusDetail", v) }.apply() }

    /** Dernière réponse du site : la section XXX est-elle activée dans ce compte ? (pour dessiner le menu sans attendre) */
    var adultEnabled: Boolean
        get() = p.getBoolean("adultEnabled", false)
        set(v) { p.edit().putBoolean("adultEnabled", v).apply() }

    /** Dernière réponse du site : suit-il les matchs des Canadiens ? (pour dessiner le menu sans attendre) */
    var hockeyEnabled: Boolean
        get() = p.getBoolean("hockeyEnabled", false)
        set(v) { p.edit().putBoolean("hockeyEnabled", v).apply() }

    /** Proposer ses films sur l'accueil Google TV (Paramètres > Accueil de la télé). */
    var tvHome: Boolean
        get() = p.getBoolean("tvHome", true)
        set(v) { p.edit().putBoolean("tvHome", v).apply() }
    /** Résultat du dernier envoi à l'accueil de la télé (vide : rien encore). */
    var tvStatus: String
        get() = p.getString("tvStatus", "") ?: ""
        set(v) { p.edit().putString("tvStatus", v).apply() }
    /** La rangée « Seeduction TV » créée sur l'accueil de la télé (0 : aucune). */
    var tvChannelId: Long
        get() = p.getLong("tvChannelId", 0)
        set(v) { p.edit().putLong("tvChannelId", v).apply() }
    /** Choix du membre : montrer la section Hockey, et prévenir avant les matchs (Paramètres > Hockey). */
    var hockeyShow: Boolean
        get() = p.getBoolean("hockeyShow", true)
        set(v) { p.edit().putBoolean("hockeyShow", v).apply() }
    var hockeyReminders: Boolean
        get() = p.getBoolean("hockeyReminders", true)
        set(v) { p.edit().putBoolean("hockeyReminders", v).apply() }

    /** Recherches récentes du profil actif (la plus récente en premier). Gardées sur l'appareil, une liste par profil, effacées quand l'accès est refermé. */
    private fun searchKey() = "searchHistory_" + (profileId ?: "main")
    fun searchHistory(): List<String> = (p.getString(searchKey(), null) ?: "").split('\n').filter { it.isNotBlank() }
    fun addSearch(q: String) { p.edit().putString(searchKey(), updatedHistory(searchHistory(), q).joinToString("\n")).apply() }
    fun removeSearch(q: String) { p.edit().putString(searchKey(), searchHistory().filter { it != q }.joinToString("\n")).apply() }
    fun clearSearches() { p.edit().remove(searchKey()).apply() }

    /** Rappels prévus (JSON), ceux déjà montrés et les alarmes posées. */
    var hockeyPlan: String
        get() = p.getString("hockeyPlan", "[]") ?: "[]"
        set(v) { p.edit().putString("hockeyPlan", v).apply() }
    var hockeyShown: Set<String>
        get() = p.getStringSet("hockeyShown", emptySet())?.toSet() ?: emptySet()
        set(v) { p.edit().putStringSet("hockeyShown", v).apply() }
    var hockeyAlarms: Set<String>
        get() = p.getStringSet("hockeyAlarms", emptySet())?.toSet() ?: emptySet()
        set(v) { p.edit().putStringSet("hockeyAlarms", v).apply() }
    var hockeyRefreshedAt: Long
        get() = p.getLong("hockeyRefreshedAt", 0)
        set(v) { p.edit().putLong("hockeyRefreshedAt", v).apply() }

    /** Identifiant tiré au hasard à la première ouverture : il sert au site à reconnaître cet appareil (liste « Mes appareils »). */
    val deviceKey: String
        get() = p.getString("deviceKey", null) ?: java.util.UUID.randomUUID().toString().also { p.edit().putString("deviceKey", it).apply() }

    /** Version qu'on a choisi d'ignorer (« Ignorer cette version » dans la proposition de mise à jour). */
    /** « Passer automatiquement les intros » : quand le repère de l'intro est connu, l'application la saute sans qu'on appuie. */
    /** Aperçu de la bande-annonce quand on s'arrête sur une affiche (télé seulement). */
    var trailerPreview: Boolean
        get() = p.getBoolean("trailerPreview", true)
        set(v) { p.edit().putBoolean("trailerPreview", v).apply() }
    /** Aperçu des bandes-annonces : avec le son (par défaut) ou muet. */
    var trailerSound: Boolean
        get() = p.getBoolean("trailerSound", true)
        set(v) { p.edit().putBoolean("trailerSound", v).apply() }
    var autoSkipIntro: Boolean
        get() = p.getBoolean("autoSkipIntro", false)
        set(v) { p.edit().putBoolean("autoSkipIntro", v).apply() }

    var skippedVersion: String?
        get() = p.getString("skippedVersion", null)
        set(v) { p.edit().putString("skippedVersion", v).apply() }

    /** Dernière vérification réussie des mises à jour (millisecondes) : on ne redemande pas plus d'une fois toutes les 6 heures. */
    var lastUpdateCheck: Long
        get() = p.getLong("lastUpdateCheck", 0)
        set(v) { p.edit().putLong("lastUpdateCheck", v).apply() }

    /** Dernière position de lecture (secondes) d'un fichier, pour reprendre là où on s'est arrêté. */
    fun position(torrentId: String?, fileIndex: Int): Int = if (torrentId == null) 0 else p.getInt(positionKey(profileId, torrentId, fileIndex), 0)
    fun savePosition(torrentId: String?, fileIndex: Int, seconds: Int) { if (torrentId != null) p.edit().putInt(positionKey(profileId, torrentId, fileIndex), seconds).apply() }
}

object PlayerMode {
    const val INTERNAL = "internal"
    const val EXTERNAL = "external"
}

/** « Dune.Part.Two.2024.1080p.WEB-DL.mkv » -> « Dune Part Two » ; « Show.S01E02.1080p » -> « Show · S01E02 ». */
fun prettyTitle(raw: String): String {
    val base = raw.replace(Regex("\\.(mkv|mp4|avi|m4v|mov|webm|ts)$", RegexOption.IGNORE_CASE), "")
    val ep = Regex("S(\\d{1,2})E(\\d{1,3})", RegexOption.IGNORE_CASE).find(base)
    val cut = Regex("[. _-](19|20)\\d{2}\\b|[. _-]\\d{3,4}p\\b|[. _-]S\\d{1,2}E\\d{1,3}", RegexOption.IGNORE_CASE).find(base)?.range?.first ?: base.length
    val title = base.substring(0, cut).replace(Regex("[._]+"), " ").trim().ifEmpty { base }
    return if (ep != null) title + " · S" + ep.groupValues[1].padStart(2, '0') + "E" + ep.groupValues[2].padStart(2, '0') else title
}

/** Le téléphone est-il sur une connexion non limitée (Wi-Fi, Ethernet) ? */
fun isUnmetered(ctx: Context): Boolean {
    val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
}

/** Négatif si a < b, 0 si égales, positif si a > b (« 1.2 » égale « 1.2.0 ») : même règle que le site (app-version.ts). */
fun compareVersions(a: String, b: String): Int {
    val pa = a.trim().split('.').map { it.toIntOrNull() ?: 0 }
    val pb = b.trim().split('.').map { it.toIntOrNull() ?: 0 }
    for (i in 0 until maxOf(pa.size, pb.size)) {
        val d = (pa.getOrElse(i) { 0 }) - (pb.getOrElse(i) { 0 })
        if (d != 0) return d
    }
    return 0
}

fun formatSize(bytes: Long): String {
    val units = arrayOf("o", "Ko", "Mo", "Go", "To")
    var v = bytes.toDouble(); var i = 0
    while (v >= 1024 && i < units.size - 1) { v /= 1024; i++ }
    return (if (i == 0) v.toLong().toString() else String.format(Locale.US, "%.1f", v)) + " " + units[i]
}

fun formatSpeed(bytesPerSec: Int) = formatSize(bytesPerSec.toLong()) + "/s"

fun formatClock(totalSeconds: Long): String {
    val s = totalSeconds.coerceAtLeast(0)
    val h = s / 3600; val m = (s % 3600) / 60; val sec = s % 60
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, sec) else String.format(Locale.US, "%d:%02d", m, sec)
}

/** « abcdef… » → passkey du site, lue dans l'adresse d'annonce du .torrent personnalisé (…/<passkey>/announce?stream=1). */
fun extractPasskey(announce: String?): String? {
    if (announce == null) return null
    return Regex("/([^/?]+)/announce(?:\\?|$)", RegexOption.IGNORE_CASE).find(announce)?.groupValues?.get(1)
}

/** « seeduction://live/<jeton> » (lien du bouton « Ouvrir dans le lecteur Seeduction » de la page « Canadiens en direct ») → le jeton, ou null si ce n'est pas un lien de direct. */
fun liveTokenOf(link: String?): String? = Regex("^seeduction://live/([^/?#]+)", RegexOption.IGNORE_CASE).find(link ?: "")?.groupValues?.get(1)

/** Adresse d'annonce (« announce ») lue directement dans le .torrent bencodé, sans dépendre de libtorrent : sert à retrouver la passkey et à ajouter le tracker si le moteur ne l'a pas retenu. */
fun announceOf(torrent: ByteArray): String? {
    val text = String(torrent, Charsets.ISO_8859_1)
    val m = Regex("8:announce([0-9]+):").find(text) ?: return null
    val len = m.groupValues[1].toIntOrNull() ?: return null
    val start = m.range.last + 1
    if (len <= 0 || start + len > text.length) return null
    return String(torrent, start, len, Charsets.UTF_8)
}
