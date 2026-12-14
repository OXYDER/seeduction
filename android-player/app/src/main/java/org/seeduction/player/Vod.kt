package org.seeduction.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.widget.ImageView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** « Seeduction TV » : le catalogue vidéo (réservé aux donateurs, fondateurs et uploaders). Les modèles ci-dessous reflètent les réponses de /api/vod. */

/** La session du catalogue a expiré ou n'est plus autorisée : l'écran repasse à l'association par code. */
class VodAuthException(message: String) : Exception(message)

/** Voir VodApi.languageCheck : `other` = le même épisode dans la langue d'avant (torrent, fichier), s'il existe. */
class LanguageWarning(val previous: String, val current: String, val other: Pair<String, Int>?)

/** Voir VodApi.letters. */
class VodLetters(val total: Int, val letters: List<Pair<String, Int>>)

class VodItem(
    val id: String, val title: String, val subtitle: String?, val year: Int?, val kind: String?, val cover: String?,
    val seeders: Int, val health: String?, val quality: String?, val percent: Int?, val playTorrentId: String?, val playFileIndex: Int,
    /** « saga » : une collection de films (id = celui de la collection) ; sinon un film ou une série. */
    val type: String? = null, val genres: List<String> = emptyList(), val synopsis: String? = null, val versions: Int = 0,
    /** « Reprendre la lecture » : image large, repère d'épisode (S1:E3) et minutes restantes. */
    val backdrop: String? = null, val epLabel: String? = null, val remainingMin: Int? = null,
    /** Section XXX. */
    val adult: Boolean = false,
    /** « Et maintenant ? » : ce qui apparente ce titre à celui qu'on vient de regarder (« Même saga que… »). */
    val reason: String? = null,
    /** Déjà vu jusqu'au bout par ce profil : un crochet sur l'affiche. */
    var seen: Boolean = false,
)

/** « Tout voir » d'une rangée : les critères de la liste complète. */
class VodMore(val kind: String?, val genre: String?, val sort: String?, val sagas: Boolean, val studio: String? = null)

/** Une fête en cours (Noël...) : sa clé, son nom et son icône. */
class VodFete(val key: String, val name: String, val icon: String)

/** Un endroit où regarder (chaîne d'origine, plateforme, lien) et un groupe de ces endroits. */
class VodWatchPlace(val name: String, val logo: String?, val url: String?, val hint: String)
class VodWatchGroup(val title: String, val places: List<VodWatchPlace>)
const val WATCH_ORIGIN = "Chaîne ou plateforme d'origine"

/** « Où regarder » sur une seule rangée : un service n'y figure qu'une fois, avec toutes ses façons de regarder (« Location, achat »). */
fun mergeWatch(groups: List<VodWatchGroup>): List<VodWatchPlace> {
    val found = LinkedHashMap<String, Pair<VodWatchPlace, MutableList<String>>>()
    for (g in groups) {
        val way = g.title.substringAfter("Au Canada · ", "")
        for (p in g.places) {
            val ways = found.getOrPut(p.name + "\n" + (p.url ?: "")) { p to mutableListOf<String>() }.second
            val word = way.ifEmpty { p.hint }
            if (word.isNotEmpty() && ways.none { it.equals(word, ignoreCase = true) }) ways.add(word)
        }
    }
    return found.values.map { (p, ways) -> VodWatchPlace(p.name, p.logo, p.url, ways.mapIndexed { i, w -> if (i == 0) w else w.replaceFirstChar { it.lowercase() } }.joinToString(", ")) }
}

class VodRail(val id: String, val title: String, val items: List<VodItem>, val more: VodMore?, val style: String? = null)

class VodHome(val heroes: List<VodItem>, val rails: List<VodRail>, val adultEnabled: Boolean = false)

/** Une vidéo d'un pack (section XXX). */
class VodClip(val torrentId: String, val fileIndex: Int, val name: String, val size: Long, val percent: Int?, val remainingMin: Int? = null)

/** Erreur du site avec son code HTTP et son message en français. */
class ApiError(val code: Int, message: String) : Exception(message)

class LoginResult(val token: String?, val needsProfile: Boolean, val message: String?)

class FamilyProfile(val id: String, val name: String, val hasPin: Boolean, val blocked: Boolean, val kids: Boolean = false, val avatarUrl: String? = null)

class VodGenre(val name: String, val count: Int)

class VodSaga(val id: String, val name: String, val items: List<VodItem>)

class VodVersion(
    val id: String, val label: String, val size: Long, val seeders: Int, val health: String, val fileIndex: Int, val percent: Int?, val subtitles: List<String>,
    val quality: String = "", val fit: String = "good", val language: String? = null, val hdr: Boolean = false, val recommended: Boolean = false,
    val audioLanguages: List<String> = emptyList(), val subtitleNames: List<String> = emptyList(), val tech: String? = null,
    val startSeconds: Int? = null, val fastest: Boolean = false, val remainingMin: Int? = null,
)

/** Une release proposée avant la lecture (même film ou même épisode) : qualité, langue, taille, et si elle est recommandée d'après la vitesse du torrent. */
class VodOption(
    val torrentId: String, val fileIndex: Int, val size: Long, val seeders: Int, val health: String, val quality: String, val language: String?,
    val fit: String, val recommended: Boolean, val percent: Int?, val hdr: Boolean = false,
    val audioLanguages: List<String> = emptyList(), val subtitleNames: List<String> = emptyList(), val tech: String? = null,
    val startSeconds: Int? = null, val fastest: Boolean = false, val remainingMin: Int? = null,
)

class VodEpisode(
    val season: Int?, val episode: Int?, val label: String, val torrentId: String, val fileIndex: Int,
    val size: Long, val seeders: Int, val health: String, val resolution: String?, val language: String?, val percent: Int?,
    val options: List<VodOption> = emptyList(),
    val quality: String = "", val audioLanguages: List<String> = emptyList(), val fit: String? = null, val startSeconds: Int? = null,
    /** Fiche de l'épisode (TMDB, TVmaze ou TheTVDB) : vrai titre, résumé, image d'aperçu, durée en minutes. */
    val name: String? = null, val overview: String? = null, val still: String? = null, val runtime: Int? = null, val remainingMin: Int? = null, val airDate: String? = null,
    val favorite: Boolean = false,
)

class VodPerson(val id: String, val name: String, val photo: String?, val character: String?)

/** Note des membres (moyenne, nombre de notes) et ma note de 1 à 5. */
class VodCommunity(val average: Double?, val count: Int, val mine: Int?)

class VodTitle(
    val id: String, val title: String, val year: Int?, val kind: String, val cover: String?, val backdrop: String?, val synopsis: String?,
    val rating: Double?, val runtime: Int?, val genres: List<String>, val versions: List<VodVersion>, val episodes: List<VodEpisode>,
    val saga: VodSaga?, val similar: List<VodItem>,
    val tagline: String? = null, val trailerKey: String? = null, val countries: List<String> = emptyList(), val languages: List<String> = emptyList(),
    val studios: List<String> = emptyList(), val networks: List<String> = emptyList(), val cast: List<VodPerson> = emptyList(), val directors: List<VodPerson> = emptyList(), val writers: List<VodPerson> = emptyList(),
    val community: VodCommunity = VodCommunity(null, 0, null), val released: String? = null,
    /** « Ma liste » (les favoris du site), section XXX, et les vidéos d'un pack. */
    val inList: Boolean = false, val adult: Boolean = false, val clips: List<VodClip> = emptyList(),
    /** Cote d'âge : « G », « 8+ », « 13+ »… (nul : aucune cote connue). */
    val ageRating: String? = null,
)

/** Un épisode qui manque, avec l'état de la demande déjà faite sur le site (« mine », « others » ou aucune). */
class MissingEpisode(val season: Int, val episode: Int, val requestState: String?, val requestAt: String?)

class NextRef(val season: Int, val episode: Int, val torrentId: String, val fileIndex: Int, val name: String? = null, val still: String? = null)

/** L'épisode suivant d'une série : « next » (le bon), « gap » (il en manque avant le suivant disponible), « missing » (le suivant n'existe pas encore sur le site), « end ». */
class NextResult(val status: String, val show: String, val cover: String?, val curSeason: Int?, val curEpisode: Int?, val next: NextRef?, val missing: List<MissingEpisode>)

/** Une commande envoyée depuis le site (pause, avance, arrêt, lancer un titre). */
class RemoteCommand(val type: String, val value: Int, val torrentId: String?, val fileIndex: Int, val title: String?)
class StandbyReply(val commands: List<RemoteCommand>, val waits: Boolean)

/** Un repère dans le fichier lu : début et fin en millisecondes (fin nulle : jusqu'à la fin du fichier). */
class Seg(val startMs: Long, val endMs: Long?)

/** Intro et générique du fichier lu (les chapitres du fichier d'abord, sinon ceux du site) ; null : rien de sûr. */
class SkipSegments(val intro: Seg?, val credits: Seg?)

class PersonPage(val name: String, val photo: String?, val items: List<VodItem>)

private fun JSONObject.str(k: String): String? = if (isNull(k)) null else optString(k).ifEmpty { null }
private fun JSONObject.intOrNull(k: String): Int? = if (isNull(k) || !has(k)) null else optInt(k)

private fun itemOf(o: JSONObject): VodItem {
    val play = o.optJSONObject("play")
    val gs = o.optJSONArray("genres") ?: JSONArray()
    return VodItem(
        id = o.getString("id"), title = o.optString("title"), subtitle = o.str("subtitle"), year = o.intOrNull("year"), kind = o.str("kind"), cover = o.str("cover"),
        seeders = o.optInt("seeders"), health = o.str("health"), quality = o.str("quality"), percent = o.intOrNull("percent"),
        playTorrentId = play?.optString("torrentId")?.ifEmpty { null }, playFileIndex = play?.optInt("fileIndex", 0) ?: 0,
        type = o.str("type"), genres = (0 until gs.length()).map { gs.getString(it) }, synopsis = o.str("synopsis"), versions = o.optInt("versions"),
        backdrop = o.str("backdrop"), epLabel = o.str("epLabel"), remainingMin = o.intOrNull("remainingMin"), adult = o.optBoolean("adult"), reason = o.str("reason"), seen = o.optBoolean("seen"),
    )
}

private fun itemsOf(arr: JSONArray?): List<VodItem> = if (arr == null) emptyList() else (0 until arr.length()).map { itemOf(arr.getJSONObject(it)) }

private fun strList(a: JSONArray?): List<String> = if (a == null) emptyList() else (0 until a.length()).map { a.getString(it) }

/** `kids` nul : le site ne connaît pas encore la section Enfants. */
data class VodMe(
    val avatarUrl: String?, val status: String?, val detail: String?,
    val family: Boolean = false, val master: Boolean = true, val profileId: String? = null, val profileName: String? = null, val kids: Boolean? = null,
)

object VodApi {
    /** Une lecture (GET) est retentée une fois si le réseau a un raté : une coupure d'une seconde ne doit pas afficher d'erreur. */
    private fun call(path: String, token: String?, method: String = "GET", body: String? = null, timeoutMs: Int = 20000): JSONObject = try {
        once(path, token, method, body, timeoutMs)
    } catch (e: java.io.IOException) {
        if (method != "GET") throw e
        Thread.sleep(900)
        once(path, token, method, body, timeoutMs)
    }

    private fun once(path: String, token: String?, method: String, body: String?, timeoutMs: Int): JSONObject {
        val pass = AdultGate.pass
        val headers = if (token != null && pass != null) mapOf("X-Adult-Pass" to pass) else emptyMap()
        val c: HttpURLConnection = SiteApi.open(Config.SITE + "/api/vod" + path, method, body, timeoutMs, token, headers)
        val text = SiteApi.readAll(c)
        val code = c.responseCode
        if (code !in 200..299) {
            val msg = try { JSONObject(text).optString("message") } catch (_: Exception) { "" }
            if (code == 401) throw VodAuthException(msg.ifEmpty { "Session expirée : reconnecte le catalogue avec un nouveau code." })
            if (code == 403) throw VodAuthException(msg.ifEmpty { "Réservé aux donateurs, aux membres fondateurs et aux uploaders." })
            // 423 : la section XXX attend le NIP (jamais 401 ni 403, la session reste bonne)
            if (code == 423) { AdultGate.lock(); throw AdultLockedException(msg.ifEmpty { "Entre ton NIP pour ouvrir la section XXX." }) }
            throw SiteException(msg.ifEmpty { if (code >= 500) "Le site a un problème pour le moment. Réessaie dans un instant." else "Le site a répondu $code." })
        }
        return if (text.isBlank()) JSONObject() else JSONObject(text)
    }

    /** Échange le code d'association affiché sur le site contre une session de l'application (le mot de passe n'est jamais demandé). Renvoie le pseudo. */
    suspend fun pair(code: String, prefs: Prefs): String = withContext(Dispatchers.IO) {
        val o = call("/exchange", null, "POST", JSONObject().put("code", code).toString())
        prefs.vodToken = o.getString("accessToken")
        prefs.vodUser = o.optString("username").ifEmpty { null }
        prefs.vodUser ?: ""
    }

    // ---- connexion par identifiant (ou courriel) et mot de passe : les mêmes routes que le site

    private fun raw(path: String, method: String, body: String?, token: String?, headers: Map<String, String> = emptyMap()): JSONObject {
        val c = SiteApi.open(Config.SITE + path, method, body, 20000, token, headers)
        val text = SiteApi.readAll(c)
        if (c.responseCode !in 200..299) {
            val msg = try { JSONObject(text).optString("message") } catch (_: Exception) { "" }
            throw ApiError(c.responseCode, msg.ifEmpty { "Le site a répondu " + c.responseCode + "." })
        }
        return if (text.isBlank()) JSONObject() else JSONObject(text)
    }

    /** Identifiant ou courriel + mot de passe (+ code de double authentification si le compte en a une). Un compte famille renvoie `needsProfile` : il reste à choisir le profil. */
    suspend fun login(identifier: String, password: String, totp: String?): LoginResult = withContext(Dispatchers.IO) {
        val b = JSONObject().put("usernameOrEmail", identifier).put("password", password)
        if (!totp.isNullOrBlank()) b.put("totpToken", totp)
        // Le modèle de l'appareil figure dans l'alerte « nouvelle connexion » envoyée au membre.
        val model = "${Build.MANUFACTURER.orEmpty().replaceFirstChar { it.uppercase() }} ${Build.MODEL.orEmpty()}".filter { it.code in 32..126 }.trim().take(40)
        val o = raw("/api/auth/login", "POST", b.toString(), null, mapOf("X-Seeduction-Device" to model))
        when {
            o.optBoolean("needsVerification") -> LoginResult(null, false, "Confirme d'abord ton courriel sur le site : un code t'y a été envoyé.")
            o.optBoolean("needsProfile") -> LoginResult(o.getString("accessToken"), true, null)
            else -> LoginResult(o.getString("accessToken"), false, null)
        }
    }

    suspend fun familyProfiles(accountToken: String): List<FamilyProfile> = withContext(Dispatchers.IO) {
        val arr = raw("/api/family/picker", "GET", null, accountToken).optJSONArray("profiles") ?: JSONArray()
        (0 until arr.length()).map { val p = arr.getJSONObject(it); FamilyProfile(p.getString("id"), p.optString("name"), p.optBoolean("hasPin"), p.optBoolean("blocked"), p.optJSONObject("perms")?.optBoolean("kids") == true, p.str("avatarUrl")) }
    }

    suspend fun familySelect(accountToken: String, profileId: String, pin: String): String = withContext(Dispatchers.IO) {
        raw("/api/family/select", "POST", JSONObject().put("profileId", profileId).put("pin", pin).toString(), accountToken).getString("accessToken")
    }

    /** Échange la session de connexion (7 jours) contre celle de l'application (60 jours) ; refusé sans droit au catalogue. Renvoie le pseudo. */
    suspend fun longSession(token: String, prefs: Prefs): String = withContext(Dispatchers.IO) {
        val o = raw("/api/vod/token", "POST", "{}", token)
        prefs.vodToken = o.getString("accessToken")
        prefs.vodUser = o.optString("username").ifEmpty { null }
        prefs.vodUser ?: ""
    }

    /** Télé ou box : demande un code à afficher à l'écran (le membre le saisit sur le site). */
    class DeviceCode(val deviceCode: String, val userCode: String, val expiresInSeconds: Int, val intervalSeconds: Int)

    suspend fun deviceStart(): DeviceCode = withContext(Dispatchers.IO) {
        val o = call("/device/start", null, "POST", "{}")
        DeviceCode(o.getString("deviceCode"), o.getString("userCode"), o.optInt("expiresInSeconds", 600), o.optInt("intervalSeconds", 3).coerceAtLeast(2))
    }

    /** Le code a-t-il été saisi sur le site ? Renvoie le pseudo (et enregistre la session) une fois connecté, sinon null. */
    suspend fun devicePoll(deviceCode: String, prefs: Prefs): String? = withContext(Dispatchers.IO) {
        val o = call("/device/poll", null, "POST", JSONObject().put("deviceCode", deviceCode).toString())
        if (o.optString("status") != "approved") return@withContext null
        prefs.vodToken = o.getString("accessToken")
        prefs.vodUser = o.optString("username").ifEmpty { null }
        prefs.vodUser ?: ""
    }

    /** Seeduction TV est-il ouvert à tous, et à ce compte ? Le site répond même sans droit au catalogue ; une session refusée donne une ApiError 401. */
    suspend fun opening(token: String, timeoutMs: Int = 10000): OpeningNotice = withContext(Dispatchers.IO) {
        val c = SiteApi.open(Config.SITE + "/api/vod/opening", "GET", null, timeoutMs, token)
        val text = SiteApi.readAll(c)
        if (c.responseCode !in 200..299) throw ApiError(c.responseCode, "Le site a répondu " + c.responseCode + ".")
        val o = JSONObject(text)
        OpeningNotice(o.optString("access", "closed"), o.str("key"), o.str("icon"), o.str("name"), parseIso(o.str("until")), o.str("untilText"),
            o.str("title"), o.str("message"), o.str("lastTitle"), o.str("lastMessage"), parseIso(o.str("nextAt")))
    }

    /** L'avatar réglé dans le compte (ou null), et le statut qui donne accès avec sa fin. */
    /** Parmi ces torrents, ceux qui n'existent plus sur le site (retirés ou rejetés). Appel bloquant. */
    fun gone(token: String, ids: List<String>): Set<String> {
        val o = call("/shared/gone", token, "POST", JSONObject().put("ids", org.json.JSONArray(ids)).toString())
        val a = o.optJSONArray("gone") ?: return emptySet()
        return (0 until a.length()).map { a.getString(it) }.filter { it in ids }.toSet()
    }

    suspend fun me(token: String): VodMe = withContext(Dispatchers.IO) {
        val o = call("/me", token)
        val status = o.optJSONObject("status")
        VodMe(o.str("avatarUrl"), status?.optString("title")?.ifEmpty { null }, status?.optString("detail")?.ifEmpty { null },
            family = o.optBoolean("family"), master = o.optBoolean("master", true), profileId = o.str("profileId"), profileName = o.str("profileName"), kids = if (o.has("kids")) o.optBoolean("kids") else null)
    }

    suspend fun home(token: String): VodHome = withContext(Dispatchers.IO) { homeOf(call("/home", token)) }

    /** L'accueil de la section Enfants. */
    suspend fun kidsHome(token: String): VodHome = withContext(Dispatchers.IO) { homeOf(call("/kids/home", token)) }

    /** L'accueil de la section XXX (après le NIP). */
    suspend fun adultHome(token: String): VodHome = withContext(Dispatchers.IO) { homeOf(call("/adult/home", token)) }

    /** La section XXX est-elle activée dans le compte (sur le site) ? */
    suspend fun adultEnabled(token: String): Boolean = withContext(Dispatchers.IO) { call("/adult", token).optBoolean("enabled") }

    /** Le NIP contre un laissez-passer ; le second élément dit si le NIP est encore celui de départ. */
    suspend fun adultUnlock(token: String, pin: String): Pair<String, Boolean> = withContext(Dispatchers.IO) {
        val o = call("/adult/unlock", token, "POST", JSONObject().put("pin", pin).toString())
        Pair(o.getString("pass"), o.optBoolean("defaultPin"))
    }

    suspend fun adultChangePin(token: String, newPin: String, currentPin: String) = withContext(Dispatchers.IO) {
        call("/adult/pin", token, "POST", JSONObject().put("newPin", newPin).put("currentPin", currentPin).toString())
        Unit
    }

    /** Un épisode précis d'une série en favori (« Ma liste » garde la série entière). */
    suspend fun setEpisodeFavorite(token: String, torrentId: String, fileIndex: Int, season: Int?, episode: Int?, on: Boolean) {
        withContext(Dispatchers.IO) {
            call("/episode-favorite", token, "POST", JSONObject().put("torrentId", torrentId).put("fileIndex", fileIndex).put("season", season ?: JSONObject.NULL).put("episode", episode ?: JSONObject.NULL).put("on", on).toString())
        }
    }

    /** « Ma liste » : ajoute ou retire un titre (ce sont les favoris du site). */
    suspend fun setList(token: String, torrentId: String, on: Boolean): Boolean = withContext(Dispatchers.IO) {
        call("/mylist", token, "POST", JSONObject().put("torrentId", torrentId).put("on", on).toString()).optBoolean("inList")
    }

    /** « Marquer comme vu » (`seen` faux : efface la progression). `fileIndex` nul quand la carte ne désigne pas un fichier précis. */
    suspend fun markSeen(token: String, torrentId: String, fileIndex: Int?, seen: Boolean = true) {
        withContext(Dispatchers.IO) {
            val body = JSONObject().put("torrentId", torrentId).put("seen", seen)
            if (fileIndex != null) body.put("fileIndex", fileIndex)
            call("/seen", token, "POST", body.toString())
        }
    }

    private fun homeOf(o: JSONObject): VodHome {
        val arr = o.optJSONArray("rails") ?: JSONArray()
        val hs = itemsOf(o.optJSONArray("heroes"))
        return VodHome(
            heroes = if (hs.isNotEmpty()) hs else listOfNotNull(o.optJSONObject("hero")?.let { itemOf(it) }),
            rails = (0 until arr.length()).map { i ->
                val r = arr.getJSONObject(i)
                val m = r.optJSONObject("more")
                VodRail(r.getString("id"), r.optString("title"), itemsOf(r.optJSONArray("items")), m?.let { VodMore(it.str("kind"), it.str("genre"), it.str("sort"), it.optBoolean("sagas")) }, r.str("style"))
            },
            adultEnabled = o.optJSONObject("adult")?.optBoolean("enabled") == true,
        )
    }

    /** Liste paginée (onglets Films / Séries, « Tout voir », genres, A–Z, recherche) : renvoie les titres et s'il y a une page suivante. */
    suspend fun browse(token: String, params: Map<String, String?>, page: Int): Pair<List<VodItem>, Boolean> = withContext(Dispatchers.IO) {
        val qs = params.filterValues { !it.isNullOrEmpty() }.entries.joinToString("&") { it.key + "=" + SiteApi.enc(it.value!!) } + "&page=$page&size=60"
        val o = call("/browse?$qs", token)
        Pair(itemsOf(o.optJSONArray("items")), o.optBoolean("hasMore"))
    }

    // ---- la radio

    private fun radioStationsOf(array: JSONArray?): List<RadioStation> = (0 until (array?.length() ?: 0)).mapNotNull { i ->
        val o = array!!.optJSONObject(i) ?: return@mapNotNull null
        fun text(k: String) = if (o.isNull(k)) null else o.optString(k).ifEmpty { null }
        val url = text("url")?.takeIf { playableStream(it) } ?: return@mapNotNull null
        val genres = o.optJSONArray("genres")
        RadioStation(
            id = text("id") ?: return@mapNotNull null, name = text("name") ?: return@mapNotNull null, url = url, logo = text("logo")?.takeIf { it.startsWith("https://", true) && playableStream(it) },
            countryCode = text("countryCode"), province = text("province"), city = text("city"),
            genres = (0 until (genres?.length() ?: 0)).map { genres!!.optString(it) }, band = text("band") ?: "web",
            frequency = if (o.isNull("frequency")) null else o.optDouble("frequency").takeIf { !it.isNaN() },
        )
    }

    private fun radioPlacesOf(array: JSONArray?): List<RadioPlace> = (0 until (array?.length() ?: 0)).mapNotNull { i ->
        val o = array!!.optJSONObject(i) ?: return@mapNotNull null
        val code = o.optString("code").ifEmpty { return@mapNotNull null }
        RadioPlace(code, o.optString("name").ifEmpty { code }, o.optInt("count"))
    }

    suspend fun radioHome(token: String): RadioHome = withContext(Dispatchers.IO) {
        val o = call("/radio", token)
        val genres = o.optJSONArray("genres")
        RadioHome(o.optInt("total"), radioPlacesOf(o.optJSONArray("countries")), radioPlacesOf(o.optJSONArray("provinces")),
            (0 until (genres?.length() ?: 0)).map { genres!!.optString(it) }, radioStationsOf(o.optJSONArray("favorites")),
            o.optJSONArray("cities").let { a -> (0 until (a?.length() ?: 0)).map { a!!.optString(it) } })
    }

    private fun countsOf(o: JSONObject?): Map<String, Int> = o?.keys()?.asSequence()?.associateWith { o.optInt(it) } ?: emptyMap()

    suspend fun radioStations(token: String, params: Map<String, String?>, page: Int): RadioList = withContext(Dispatchers.IO) {
        val qs = params.filterValues { !it.isNullOrEmpty() }.entries.joinToString("&") { it.key + "=" + SiteApi.enc(it.value!!) } + "&page=$page"
        val o = call("/radio/stations?$qs", token)
        val facets = o.optJSONObject("facets")?.let { f -> RadioFacets(f.optInt("count"), countsOf(f.optJSONObject("bands")), f.optInt("allBands"), countsOf(f.optJSONObject("genres")), f.optInt("allGenres")) }
        RadioList(radioStationsOf(o.optJSONArray("items")), o.optBoolean("hasMore"), facets)
    }

    suspend fun radioFavorite(token: String, id: String, on: Boolean) {
        withContext(Dispatchers.IO) { call("/radio/favorites/" + SiteApi.enc(id), token, if (on) "PUT" else "DELETE") }
    }

    // ---- l'accueil d'écoute et l'enchaînement

    private fun listenItemOf(o: JSONObject): ListenItem? {
        val reason = textOf(o, "reason")
        return when (o.optString("kind")) {
            "radio" -> radioStationsOf(JSONArray().put(o.optJSONObject("station") ?: return null)).firstOrNull()?.let { ListenItem(station = it, reason = reason) }
            "show" -> o.optJSONObject("show")?.let(::showOf)?.let { ListenItem(show = it, reason = reason) }
            "episode" -> {
                val e = o.optJSONObject("episode") ?: return null
                val show = e.optJSONObject("show") ?: return null
                episodeOf(e, show.optString("id"), show.optString("title"), coverOf(show))?.let { ListenItem(episode = it, reason = reason) }
            }
            else -> null
        }
    }

    suspend fun listening(token: String): Listening = withContext(Dispatchers.IO) {
        val o = call("/listening", token)
        Listening(objectsOf(o.optJSONArray("resume"), ::listenItemOf), objectsOf(o.optJSONArray("forYou"), ::listenItemOf), objectsOf(o.optJSONArray("popular"), ::listenItemOf),
            objectsOf(o.optJSONArray("news"), ::listenItemOf))
    }

    /** Ce qui joue sur la station en ce moment, selon ce que son diffuseur publie. */
    suspend fun radioNow(token: String, id: String): OnAir = withContext(Dispatchers.IO) {
        val o = call("/radio/now/" + SiteApi.enc(id), token, timeoutMs = 12000)
        fun song(j: JSONObject?): Song? {
            val title = j?.optString("title").orEmpty()
            if (j == null || title.isEmpty()) return null
            return Song(title, if (j.isNull("artist")) "" else j.optString("artist"), j.optLong("at", 0L))
        }
        val list = o.optJSONArray("recent")
        OnAir(song(o.optJSONObject("song")), if (o.isNull("show")) null else o.optString("show").ifEmpty { null },
            (0 until (list?.length() ?: 0)).mapNotNull { song(list!!.optJSONObject(it)) })
    }

    suspend fun radioListened(token: String, id: String) {
        withContext(Dispatchers.IO) { call("/radio/listened/" + SiteApi.enc(id), token, "POST") }
    }

    suspend fun podcastNext(token: String, episode: String, older: Boolean): PodcastEpisode? = withContext(Dispatchers.IO) {
        val e = call("/podcasts/episodes/" + SiteApi.enc(episode) + "/next" + if (older) "?older=1" else "", token).optJSONObject("episode") ?: return@withContext null
        val show = e.optJSONObject("show") ?: return@withContext null
        episodeOf(e, show.optString("id"), show.optString("title"), coverOf(show))
    }

    // ---- les balados

    private fun textOf(o: JSONObject, k: String): String? = if (o.isNull(k)) null else o.optString(k).ifEmpty { null }
    /** Les pochettes viennent des éditeurs : en https et vers une adresse publique seulement. */
    private fun coverOf(o: JSONObject, k: String = "image"): String? = textOf(o, k)?.takeIf { it.startsWith("https://", true) && playableStream(it) }
    private fun stringsOf(a: JSONArray?): List<String> = (0 until (a?.length() ?: 0)).map { a!!.optString(it) }
    private fun <T> objectsOf(a: JSONArray?, make: (JSONObject) -> T?): List<T> = (0 until (a?.length() ?: 0)).mapNotNull { i -> a!!.optJSONObject(i)?.let(make) }

    private fun showOf(o: JSONObject): PodcastShow? {
        return PodcastShow(
            id = textOf(o, "id") ?: return null, title = textOf(o, "title") ?: return null, author = textOf(o, "author"), image = coverOf(o),
            categories = stringsOf(o.optJSONArray("categories")), video = o.optBoolean("video"), episodeCount = o.optInt("episodeCount"), lastEpisodeAt = textOf(o, "lastEpisodeAt"),
        )
    }

    private fun episodeOf(o: JSONObject, showId: String, showTitle: String, showImage: String?): PodcastEpisode? {
        val url = textOf(o, "url")?.takeIf { playableStream(it) } ?: return null
        return PodcastEpisode(
            id = textOf(o, "id") ?: return null, showId = showId, showTitle = showTitle, image = coverOf(o) ?: showImage, title = textOf(o, "title") ?: return null,
            description = textOf(o, "description"), url = url, video = o.optBoolean("video"), duration = if (o.isNull("duration")) null else o.optInt("duration").takeIf { it > 0 },
            date = textOf(o, "publishedAt") ?: "", position = o.optInt("position"), done = o.optBoolean("done"),
        )
    }

    suspend fun podcastHome(token: String): PodcastHome = withContext(Dispatchers.IO) {
        val o = call("/podcasts", token)
        val charts = o.optJSONObject("charts")
        PodcastHome(o.optInt("total"), o.optInt("quebec"), stringsOf(o.optJSONArray("favorites")), stringsOf(o.optJSONArray("categories")), o.optBoolean("search"),
            objectsOf(charts?.optJSONArray("countries")) { c -> textOf(c, "code")?.let { ChartChoice(it, c.optString("name")) } },
            objectsOf(charts?.optJSONArray("genres")) { g -> ChartChoice(g.optInt("id").toString(), g.optString("name")) },
            stringsOf(o.optJSONArray("favoriteEpisodes")), if (o.has("resume")) o.optInt("resume") else null)
    }

    private fun albumOf(o: JSONObject) = MusicAlbum(
        o.getString("id"), o.optString("title"), o.str("artist"), o.intOrNull("year"), o.str("cover"),
        o.optInt("tracks"), o.optString("format"), o.optLong("size"), o.optInt("seeders"), o.optString("category"),
    )

    suspend fun music(token: String, params: Map<String, String?>, page: Int): MusicList = withContext(Dispatchers.IO) {
        val qs = params.filterValues { !it.isNullOrEmpty() }.entries.joinToString("&") { it.key + "=" + SiteApi.enc(it.value!!) } + "&page=$page"
        val o = call("/music?$qs", token)
        val facets = o.optJSONObject("facets")?.let { f ->
            MusicFacets(f.optInt("count"), objectsOf(f.optJSONArray("categories")) { MusicCategory(it.getString("id"), it.optString("name"), it.optInt("count")) },
                f.optInt("allCategories"), countsOf(f.optJSONObject("genres")), f.optInt("allGenres"))
        }
        MusicList(objectsOf(o.optJSONArray("items"), ::albumOf), o.optBoolean("hasMore"), facets)
    }

    suspend fun musicAlbum(token: String, id: String): MusicAlbumPage = withContext(Dispatchers.IO) {
        val o = call("/music/" + SiteApi.enc(id), token)
        MusicAlbumPage(albumOf(o), objectsOf(o.optJSONArray("list")) {
            MusicTrack(it.optInt("index"), it.optString("title"), it.str("artist"), it.intOrNull("number"), it.intOrNull("disc"), it.optLong("size"), it.optString("format"))
        })
    }

    suspend fun podcasts(token: String, params: Map<String, String?>, page: Int): PodcastList = withContext(Dispatchers.IO) {
        val qs = params.filterValues { !it.isNullOrEmpty() }.entries.joinToString("&") { it.key + "=" + SiteApi.enc(it.value!!) } + "&page=$page"
        val o = call("/podcasts/list?$qs", token)
        val facets = o.optJSONObject("facets")?.let { f -> PodcastFacets(f.optInt("count"), countsOf(f.optJSONObject("categories")), f.optInt("allCategories"), f.optInt("audio"), f.optInt("video")) }
        PodcastList(objectsOf(o.optJSONArray("items"), ::showOf), o.optBoolean("hasMore"), facets)
    }

    suspend fun podcastsInProgress(token: String): List<PodcastEpisode> = episodesAt("/podcasts/progress", token)

    suspend fun podcastFavoriteEpisodes(token: String): List<PodcastEpisode> = episodesAt("/podcasts/episode-favorites", token)

    suspend fun podcastEpisodeFavorite(token: String, id: String, on: Boolean) {
        withContext(Dispatchers.IO) { call("/podcasts/episodes/" + SiteApi.enc(id) + "/favorite", token, if (on) "PUT" else "DELETE") }
    }

    private suspend fun episodesAt(path: String, token: String): List<PodcastEpisode> = withContext(Dispatchers.IO) {
        objectsOf(call(path, token).optJSONArray("items")) { e ->
            val show = e.optJSONObject("show") ?: return@objectsOf null
            episodeOf(e, show.optString("id"), show.optString("title"), coverOf(show))
        }
    }

    suspend fun podcastFind(token: String, q: String): List<PodcastFound> = withContext(Dispatchers.IO) {
        objectsOf(call("/podcasts/find?q=" + SiteApi.enc(q), token, timeoutMs = 40000).optJSONArray("items")) { o ->
            PodcastFound(o.optInt("piId"), textOf(o, "title") ?: return@objectsOf null, textOf(o, "author"), coverOf(o), o.optInt("episodeCount"))
        }
    }

    suspend fun podcastOpen(token: String, piId: Int): String = withContext(Dispatchers.IO) {
        call("/podcasts/open", token, "POST", JSONObject().put("piId", piId).toString()).getString("id")
    }

    suspend fun podcastShow(token: String, id: String, page: Int): PodcastPage = withContext(Dispatchers.IO) {
        // La première lecture d'un balado peut prendre un moment : le site va chercher ses épisodes.
        val o = call("/podcasts/show/" + SiteApi.enc(id) + "?page=$page", token, timeoutMs = 45000)
        val s = o.getJSONObject("show")
        val show = showOf(s) ?: throw SiteException("Balado illisible.")
        PodcastPage(show, textOf(s, "description"), o.optBoolean("favorite"), objectsOf(o.optJSONArray("episodes")) { episodeOf(it, show.id, show.title, show.image) }, o.optBoolean("hasMore"))
    }

    suspend fun podcastFavorite(token: String, id: String, on: Boolean) {
        withContext(Dispatchers.IO) { call("/podcasts/favorites/" + SiteApi.enc(id), token, if (on) "PUT" else "DELETE") }
    }

    suspend fun podcastProgress(token: String, episode: String, position: Int, duration: Int, done: Boolean) {
        withContext(Dispatchers.IO) { call("/podcasts/episodes/" + SiteApi.enc(episode) + "/progress", token, "PUT", JSONObject().put("position", position).put("duration", duration).put("done", done).toString()) }
    }

    /** Liste triée par nom : le nombre de titres et la première position de chaque lettre. */
    suspend fun letters(token: String, params: Map<String, String?>): VodLetters = withContext(Dispatchers.IO) {
        val qs = params.filterValues { !it.isNullOrEmpty() }.entries.joinToString("&") { it.key + "=" + SiteApi.enc(it.value!!) }
        val o = call("/letters?$qs", token)
        val arr = o.optJSONArray("letters") ?: JSONArray()
        VodLetters(o.optInt("total"), (0 until arr.length()).map { arr.getJSONObject(it) }.map { it.optString("letter") to it.optInt("start") })
    }

    /** Les fêtes en cours qui ont des titres dans cette liste ; rien hors des fêtes. */
    suspend fun fetes(token: String, kind: String): List<VodFete> = withContext(Dispatchers.IO) {
        val arr = call("/fetes?kind=" + SiteApi.enc(kind), token).optJSONArray("fetes") ?: JSONArray()
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { VodFete(it.optString("key"), it.optString("name"), it.optString("icon")) }
    }

    suspend fun genres(token: String, kind: String?, quebec: Boolean = false): List<VodGenre> = withContext(Dispatchers.IO) {
        val qs = listOfNotNull(kind?.let { "kind=" + SiteApi.enc(it) }, if (quebec) "quebec=1" else null).joinToString("&")
        val arr = call("/genres" + (if (qs.isEmpty()) "" else "?$qs"), token).optJSONArray("genres") ?: JSONArray()
        (0 until arr.length()).map { VodGenre(arr.getJSONObject(it).optString("name"), arr.getJSONObject(it).optInt("n")) }
    }

    /** Les studios de la section XXX (après le NIP), avec leur nombre de titres. */
    suspend fun studios(token: String): List<VodGenre> = withContext(Dispatchers.IO) {
        val arr = call("/studios", token).optJSONArray("studios") ?: JSONArray()
        (0 until arr.length()).map { VodGenre(arr.getJSONObject(it).optString("name"), arr.getJSONObject(it).optInt("n")) }
    }

    suspend fun sagas(token: String): List<VodItem> = withContext(Dispatchers.IO) { itemsOf(call("/sagas", token).optJSONArray("items")) }

    suspend fun saga(token: String, id: String): VodSaga = withContext(Dispatchers.IO) {
        val o = call("/saga/" + SiteApi.enc(id), token)
        VodSaga(o.optString("id"), o.optString("name"), itemsOf(o.optJSONArray("items")))
    }

    /** « Où regarder » : la chaîne d'origine, le site officiel et les offres au Canada, en groupes prêts à afficher (vide : rien de connu). */
    suspend fun watch(token: String, id: String): List<VodWatchGroup> = withContext(Dispatchers.IO) {
        val w = call("/title/" + SiteApi.enc(id) + "/watch", token).optJSONObject("watch") ?: return@withContext emptyList<VodWatchGroup>()
        // Seulement des adresses du web : rien d'autre ne doit pouvoir être ouvert.
        fun link(o: JSONObject?): String? = o?.str("url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
        fun objects(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).map { a.getJSONObject(it) }
        val groups = mutableListOf<VodWatchGroup>()
        objects(w.optJSONArray("origin")).map { VodWatchPlace(it.optString("name"), it.str("logo"), link(it), "Chaîne d'origine") }
            .let { if (it.isNotEmpty()) groups.add(VodWatchGroup(WATCH_ORIGIN, it)) }
        for (offer in objects(w.optJSONArray("offers"))) {
            val places = objects(offer.optJSONArray("providers")).map {
                val hint = when (it.optString("link")) { "direct" -> "Page du titre"; "search" -> "Recherche du titre"; "home" -> "Accueil du service"; else -> "Toutes les offres" }
                VodWatchPlace(it.optString("name"), it.str("logo"), link(it), hint)
            }
            val label = when (offer.optString("kind")) { "flatrate" -> "Abonnement"; "free" -> "Gratuit"; "ads" -> "Gratuit avec publicité"; "rent" -> "Location"; else -> "Achat" }
            if (places.isNotEmpty()) groups.add(VodWatchGroup("Au Canada · $label", places))
        }
        val more = mutableListOf<VodWatchPlace>()
        w.optJSONObject("official")?.let { o -> link(o)?.let { more.add(VodWatchPlace("Site officiel", null, it, o.optString("host"))) } }
        w.str("allUrl")?.takeIf { it.startsWith("https://") }?.let { more.add(VodWatchPlace("Toutes les offres", null, it, "Liens directs (JustWatch)")) }
        if (more.isNotEmpty()) groups.add(VodWatchGroup("Liens", more))
        groups
    }

    suspend fun title(token: String, id: String, mbps: Float = 0f, lang: String? = null): VodTitle = withContext(Dispatchers.IO) {
        val q = listOfNotNull(if (mbps > 0f) "mbps=" + String.format(java.util.Locale.US, "%.1f", mbps) else null, lang?.takeIf { it != "auto" }?.let { "lang=$it" }).joinToString("&")
        val o = call("/title/" + SiteApi.enc(id) + (if (q.isNotEmpty()) "?$q" else ""), token)
        val vs = o.optJSONArray("versions") ?: JSONArray()
        val es = o.optJSONArray("episodes") ?: JSONArray()
        val gs = o.optJSONArray("genres") ?: JSONArray()
        val sg = o.optJSONObject("saga")
        VodTitle(
            id = o.getString("id"), title = o.optString("title"), year = o.intOrNull("year"), kind = o.optString("kind", "film"), cover = o.str("cover"), backdrop = o.str("backdrop"),
            synopsis = o.str("synopsis"), rating = if (o.isNull("rating")) null else o.optDouble("rating"), runtime = o.intOrNull("runtime"),
            genres = (0 until gs.length()).map { gs.getString(it) },
            versions = (0 until vs.length()).map {
                val v = vs.getJSONObject(it)
                val subs = v.optJSONArray("subtitles") ?: JSONArray()
                VodVersion(v.getString("id"), v.optString("label"), v.optLong("size"), v.optInt("seeders"), v.optString("health"), v.optInt("fileIndex"), v.intOrNull("percent"), (0 until subs.length()).map { s -> subs.getString(s) },
                    quality = v.optString("quality"), fit = v.optString("fit", "good"), language = v.str("language"), hdr = v.optBoolean("hdr"), recommended = v.optBoolean("recommended"),
                    audioLanguages = strList(v.optJSONArray("audioLanguages")), subtitleNames = strList(v.optJSONArray("subtitleNames")), tech = v.str("tech"), startSeconds = v.intOrNull("startSeconds"), fastest = v.optBoolean("fastest"), remainingMin = v.intOrNull("remainingMin"))
            },
            episodes = (0 until es.length()).map {
                val e = es.getJSONObject(it)
                VodEpisode(e.intOrNull("season"), e.intOrNull("episode"), e.optString("label"), e.getString("torrentId"), e.optInt("fileIndex"), e.optLong("size"), e.optInt("seeders"), e.optString("health"), e.str("resolution"), e.str("language"), e.intOrNull("percent"),
                    options = optionsOf(e.optJSONArray("options")),
                    quality = e.optString("quality"), audioLanguages = strList(e.optJSONArray("audioLanguages")), fit = e.str("fit"), startSeconds = e.intOrNull("startSeconds"),
                    name = e.str("name"), overview = e.str("overview"), still = e.str("still"), runtime = e.intOrNull("runtime"), remainingMin = e.intOrNull("remainingMin"), airDate = e.str("airDate"), favorite = e.optBoolean("favorite"))
            },
            saga = sg?.let { VodSaga(it.optString("id"), it.optString("name"), itemsOf(it.optJSONArray("items"))) },
            similar = itemsOf(o.optJSONArray("similar")),
            tagline = o.str("tagline"), trailerKey = o.optJSONObject("trailer")?.str("key"),
            countries = strList(o.optJSONArray("countries")), languages = strList(o.optJSONArray("languages")), studios = strList(o.optJSONArray("studios")), networks = strList(o.optJSONArray("networks")),
            cast = people(o.optJSONArray("cast")), directors = people(o.optJSONArray("directors")), writers = people(o.optJSONArray("writers")),
            community = communityOf(o.optJSONObject("community")), released = o.str("released"),
            inList = o.optBoolean("inList"), adult = o.optBoolean("adult"), ageRating = o.str("ageRating"),
            clips = (o.optJSONArray("clips") ?: JSONArray()).let { cl ->
                (0 until cl.length()).map { val x = cl.getJSONObject(it); VodClip(x.getString("torrentId"), x.optInt("fileIndex"), x.optString("name"), x.optLong("size"), x.intOrNull("percent"), x.intOrNull("remainingMin")) }
            },
        )
    }

    private fun people(arr: JSONArray?): List<VodPerson> = if (arr == null) emptyList() else (0 until arr.length()).map {
        val o = arr.getJSONObject(it); VodPerson(o.optString("id"), o.optString("name"), o.str("photo"), o.str("character"))
    }

    /** L'épisode qui suit celui-ci (sans en sauter un), ou ce qui manque. */
    /** Repères « Passer l'intro » et « Passer le générique » connus du site pour ce fichier (TheIntroDB, déjà enregistrés sur le serveur). */
    suspend fun segments(token: String, torrentId: String, fileIndex: Int, durationMs: Long): SkipSegments = withContext(Dispatchers.IO) {
        val o = call("/segments/" + SiteApi.enc(torrentId) + "?fileIndex=$fileIndex&durationMs=$durationMs", token)
        fun seg(k: String): Seg? { val s = o.optJSONObject(k) ?: return null; return Seg(s.optLong("startMs"), if (s.isNull("endMs")) null else s.optLong("endMs")) }
        SkipSegments(seg("intro"), seg("credits"))
    }

    /** Au lancement d'un épisode : une autre langue que ceux déjà vus de la série ? `null` : rien à signaler. */
    suspend fun languageCheck(token: String, torrentId: String, fileIndex: Int, lang: String): LanguageWarning? = withContext(Dispatchers.IO) {
        val w = call("/language-check?torrentId=" + SiteApi.enc(torrentId) + "&fileIndex=$fileIndex&lang=" + SiteApi.enc(lang), token, timeoutMs = 4000).optJSONObject("warning") ?: return@withContext null
        val o = w.optJSONObject("other")
        LanguageWarning(w.optString("previous"), w.optString("current"), o?.let { it.getString("torrentId") to it.optInt("fileIndex") })
    }

    suspend fun next(token: String, torrentId: String, fileIndex: Int, lang: String = "auto"): NextResult = withContext(Dispatchers.IO) {
        val o = call("/next?torrentId=" + SiteApi.enc(torrentId) + "&fileIndex=$fileIndex&lang=" + SiteApi.enc(lang), token)
        val n = o.optJSONObject("next")
        val cur = o.optJSONObject("current")
        val ms = o.optJSONArray("missing") ?: JSONArray()
        NextResult(
            o.optString("status", "end"), o.optString("show"), o.str("cover"), cur?.intOrNull("season"), cur?.intOrNull("episode"),
            n?.let { NextRef(it.optInt("season"), it.optInt("episode"), it.getString("torrentId"), it.optInt("fileIndex"), it.str("name"), it.str("still")) },
            (0 until ms.length()).map { val m = ms.getJSONObject(it); val r = m.optJSONObject("request"); MissingEpisode(m.optInt("season"), m.optInt("episode"), r?.str("state"), r?.str("at")) },
        )
    }

    /** Demande, sur le site, d'un épisode manquant : renvoie « created », « already-mine » ou « already-others ». */
    suspend fun requestEpisode(token: String, torrentId: String, season: Int, episode: Int): String = withContext(Dispatchers.IO) {
        call("/request-episode", token, "POST", JSONObject().put("torrentId", torrentId).put("season", season).put("episode", episode).toString()).optString("status")
    }

    /** Ma note (1 à 5, 0 la retire) ; renvoie la note des membres mise à jour. */
    suspend fun rate(token: String, torrentId: String, score: Int): VodCommunity = withContext(Dispatchers.IO) {
        communityOf(call("/rate", token, "POST", JSONObject().put("torrentId", torrentId).put("score", score).toString()))
    }

    /** Clé YouTube de la bande-annonce d'un titre (aperçu au survol), ou null s'il n'y en a pas. */
    suspend fun trailerKey(token: String, id: String): String? = withContext(Dispatchers.IO) {
        call("/trailer/" + SiteApi.enc(id), token, timeoutMs = 12000).str("key")?.takeIf { Regex("^[\\w-]{6,20}$").matches(it) }
    }

    /** Ce qu'il reste à demander à la fin : mon pouce pour ce fichier (« up » / « down » / rien) et ma note en étoiles du titre. */
    class Feeling(val episode: String?, val mine: Int?)

    suspend fun feeling(token: String, torrentId: String, fileIndex: Int): Feeling = withContext(Dispatchers.IO) {
        val o = call("/feeling?torrentId=" + SiteApi.enc(torrentId) + "&fileIndex=" + fileIndex, token, timeoutMs = 12000)
        Feeling(o.str("episode"), o.intOrNull("mine"))
    }

    /** « As-tu aimé cet épisode ? » : true (pouce haut), false (pouce bas) ou null (retirer). */
    suspend fun episodeVote(token: String, torrentId: String, fileIndex: Int, like: Boolean?) = withContext(Dispatchers.IO) {
        val body = JSONObject().put("torrentId", torrentId).put("fileIndex", fileIndex)
        if (like != null) body.put("like", like)
        call("/episode-vote", token, "POST", body.toString(), 12000)
        Unit
    }

    fun communityOf(o: JSONObject?): VodCommunity = VodCommunity(if (o == null || o.isNull("average")) null else o.optDouble("average"), o?.optInt("count") ?: 0, o?.intOrNull("mine"))

    /** Une personne de la distribution : sa photo et ses films et séries disponibles. */
    suspend fun person(token: String, id: String): PersonPage = withContext(Dispatchers.IO) {
        val o = call("/person/" + SiteApi.enc(id), token)
        PersonPage(o.optString("name"), o.str("photo"), itemsOf(o.optJSONArray("items")))
    }

    /** Signale l'appareil (et ce qui joue) et reçoit les commandes envoyées depuis le site. */
    suspend fun devicePing(token: String, body: JSONObject): List<RemoteCommand> = withContext(Dispatchers.IO) {
        commandsOf(call("/devices/ping", token, "POST", body.toString()))
    }

    /** Les appareils du compte (« self » : celui-ci) : pour transférer un visionnement de l'un à l'autre. */
    class OtherDevice(val id: String, val name: String, val room: String?, val kind: String, val online: Boolean, val self: Boolean) {
        val label get() = if (room.isNullOrBlank()) name else "$name · $room"
    }

    suspend fun devices(token: String, deviceKey: String): List<OtherDevice> = withContext(Dispatchers.IO) {
        val arr = call("/devices?deviceKey=" + SiteApi.enc(deviceKey), token, timeoutMs = 12000).optJSONArray("items") ?: JSONArray()
        (0 until arr.length()).map { val d = arr.getJSONObject(it); OtherDevice(d.getString("id"), d.optString("name"), d.str("room"), d.optString("kind"), d.optBoolean("online"), d.optBoolean("self")) }
    }

    /** Envoie à un autre appareil « lance ce titre » (et reprends à tel endroit) : la même commande que le site. */
    suspend fun transfer(token: String, deviceId: String, torrentId: String, fileIndex: Int, title: String, positionSeconds: Int) = withContext(Dispatchers.IO) {
        val body = JSONObject().put("type", "start").put("torrentId", torrentId).put("fileIndex", fileIndex).put("title", title).put("value", positionSeconds)
        call("/devices/" + SiteApi.enc(deviceId) + "/command", token, "POST", body.toString(), 12000)
        Unit
    }

    /** Envoie à un autre appareil « ouvre le match en direct » : la même commande que le bouton du site. */
    suspend fun transferLive(token: String, deviceId: String) = withContext(Dispatchers.IO) {
        call("/devices/" + SiteApi.enc(deviceId) + "/command", token, "POST", JSONObject().put("type", "live").toString(), 12000)
        Unit
    }

    /** Veille : le site garde la demande ouverte jusqu'à une commande (25 s au plus). `waits` est faux si le site ne sait pas encore le faire. */
    suspend fun deviceStandby(token: String, body: JSONObject): StandbyReply = withContext(Dispatchers.IO) {
        val o = call("/devices/ping", token, "POST", body.toString(), 40000)
        StandbyReply(commandsOf(o), o.optBoolean("standby"))
    }

    private fun commandsOf(o: JSONObject): List<RemoteCommand> {
        val arr = o.optJSONArray("commands") ?: JSONArray()
        return (0 until arr.length()).map { val c = arr.getJSONObject(it); RemoteCommand(c.optString("type"), c.optInt("value"), c.str("torrentId"), c.optInt("fileIndex"), c.str("title")) }
    }

    /** Jeton de lecture (à ouvrir comme seeduction://stream/<jeton>) : le .torrent remis porte le marqueur du catalogue, le téléchargement n'est pas compté pour le spectateur. */
    /** Demandé seulement quand une lecture bloque : l'état de cette version et les autres à proposer. */
    suspend fun alternatives(token: String, torrentId: String, fileIndex: Int): Alternatives = withContext(Dispatchers.IO) {
        val o = call("/alternatives?torrentId=" + SiteApi.enc(torrentId) + "&fileIndex=" + fileIndex, token, timeoutMs = 12000)
        fun alternative(key: String) = o.optJSONObject(key)?.let { Alternative(it.getString("torrentId"), it.optInt("fileIndex"), it.optLong("size"), it.optInt("seeders"), it.optString("quality"), it.str("language")) }
        Alternatives(o.optBoolean("removed"), o.optInt("seeders", -1), o.optDouble("bitrateMbps", 0.0).toFloat(), alternative("best"), alternative("lighter"))
    }

    /** Une vidéo ne démarre pas à cause du partage : le site avertit l'uploader et demande un reseed. « sent », « already » (fait aujourd'hui) ou « no ». */
    suspend fun stalled(token: String, torrentId: String): String = withContext(Dispatchers.IO) {
        call("/stalled", token, "POST", JSONObject().put("torrentId", torrentId).toString()).optString("state", "no")
    }

    /** Fin d'un film : quelques titres proches de celui qu'on vient de regarder, avec leur raison. Liste vide quand rien ne ressemble vraiment. */
    suspend fun after(token: String, torrentId: String): List<VodItem> = withContext(Dispatchers.IO) {
        itemsOf(call("/after?torrentId=" + SiteApi.enc(torrentId), token, timeoutMs = 6000).optJSONArray("items"))
    }

    suspend fun play(token: String, torrentId: String, fileIndex: Int): String = withContext(Dispatchers.IO) {
        call("/play", token, "POST", JSONObject().put("torrentId", torrentId).put("fileIndex", fileIndex).toString()).getString("token")
    }
}

/** Texte lisible du nombre de seeders : c'est la seule mesure de disponibilité du catalogue. */
private fun optionsOf(a: JSONArray?): List<VodOption> = (0 until (a?.length() ?: 0)).map {
    val o = a!!.getJSONObject(it)
    VodOption(o.getString("torrentId"), o.optInt("fileIndex"), o.optLong("size"), o.optInt("seeders"), o.optString("health"), o.optString("quality"), o.str("language"),
        o.optString("fit", "good"), o.optBoolean("recommended"), o.intOrNull("percent"),
        audioLanguages = strList(o.optJSONArray("audioLanguages")), subtitleNames = strList(o.optJSONArray("subtitleNames")), tech = o.str("tech"),
        startSeconds = o.intOrNull("startSeconds"), fastest = o.optBoolean("fastest"), remainingMin = o.intOrNull("remainingMin"))
}

/** « démarre en ~8 s » : le délai estimé avant que la lecture commence. */
fun startText(seconds: Int?): String? = seconds?.let { if (it < 60) "démarre en ~$it s" else "démarre en ~" + ((it + 30) / 60) + " min" }

/** Les langues d'une release en toutes lettres : « Français (France) · Anglais ». */
fun languagesText(names: List<String>, fallback: String?): String = if (names.isNotEmpty()) names.joinToString(" · ") else (fallback ?: "Langue non précisée")

/** Ta connexion en mots : « 85 Mbit/s ». */
fun speedText(mbps: Float): String = "" + Math.round(mbps) + " Mbit/s"

/** Ce que permettent le torrent et ta connexion pour cette release (le serveur estime : taille, partageurs, débit mesuré). */
fun fitText(fit: String?, seeders: Int): String = when (fit) {
    "great" -> "⚡ Très fluide · $seeders seeders"
    "good" -> "● Fluide · $seeders seeders"
    "weak" -> "● Peut saccader ou attendre · $seeders seeder" + (if (seeders > 1) "s" else "")
    else -> "Personne ne partage"
}

fun fitColor(fit: String?): Int = when (fit) {
    "great" -> Color.parseColor("#34D399")
    "good" -> Color.parseColor("#E0B84A")
    else -> Color.parseColor("#FB923C")
}

fun healthText(health: String?, seeders: Int): String = when (health) {
    "instant" -> "⚡ Démarrage rapide · $seeders seeders"
    "ok" -> "● Démarrage correct · $seeders seeders"
    "slow" -> "● Démarrage lent · $seeders seeder"
    else -> "$seeders seeders"
}

fun healthColor(health: String?): Int = when (health) {
    "instant" -> Color.parseColor("#34D399")
    "ok" -> Color.parseColor("#E0B84A")
    else -> Color.parseColor("#FB923C")
}

/** La connexion de l'appareil : son débit sert au site à recommander la qualité qui démarre vite (mesuré hors de Seeduction, voir NetworkCheck). */
object ConnectionSpeed {
    private const val FRESH_MS = 3 * 3_600_000L
    @Volatile private var running = false

    /** Mesure discrète si la dernière date de plus de trois heures. Renvoie le débit connu en Mbit/s, 0 si inconnu. */
    suspend fun ensure(ctx: Context, prefs: Prefs): Float {
        if (prefs.speedMbps > 0f && System.currentTimeMillis() - prefs.speedAt < FRESH_MS) return prefs.speedMbps
        if (running) return prefs.speedMbps
        running = true
        try {
            val v = measureSpeed(speedBudget(full = false, mobile = linkInfo(ctx).kind == LinkKind.MOBILE))
            if (v > 0f) {
                // Une mesure courte peut être trop basse (démarrage lent de la connexion) : on garde un peu de la précédente si elle est récente.
                val old = prefs.speedMbps
                prefs.speedMbps = if (old > 0f && System.currentTimeMillis() - prefs.speedAt < 12 * 3_600_000L) v * 0.6f + old * 0.4f else v
                prefs.speedAt = System.currentTimeMillis()
            }
        } finally { running = false }
        return prefs.speedMbps
    }
}

/** Chargement d'affiches : téléchargées en arrière-plan, réduites, gardées en mémoire (pas de bibliothèque d'images : l'APK reste léger). */
object Images {
    private val cache = object : LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 5).toInt().coerceAtLeast(4 * 1024 * 1024)) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    private val pool = Executors.newFixedThreadPool(4)
    private val ui = Handler(Looper.getMainLooper())
    private val placeholder = ColorDrawable(Color.parseColor("#1B2342"))

    private const val MAX_IMAGE_BYTES = 4L * 1024 * 1024

    /** Les images sont aussi gardées sur l'appareil : la mémoire vive n'en retient que quelques écrans, le reste se relit sans redemander au site. */
    @Volatile private var disk: ImageDisk? = null
    fun init(cacheDir: java.io.File) { if (disk == null) disk = ImageDisk(java.io.File(cacheDir, "affiches")) }

    /** Lit au plus `max` octets : une image plus grosse est ignorée (null) au lieu de remplir la mémoire. */
    private fun readCapped(input: java.io.InputStream, max: Long): ByteArray? {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0L
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > max) return null
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    fun absolute(url: String): String = if (url.startsWith("http", true)) url else Config.SITE + (if (url.startsWith("/")) url else "/$url")

    /**
     * Les affiches du site existent aussi en miniatures (160, 240, 320, 420 et 840 px) : on demande la plus petite qui reste parfaitement nette
     * à l'écran (`maxWidth` vaut deux fois la largeur affichée) : plus rapide à charger, moins de mémoire, même netteté.
     */
    fun sized(url: String, maxWidth: Int): String {
        val full = absolute(url)
        if (!full.startsWith(Config.SITE + "/api/covers/") || full.contains('?')) return full
        val shown = maxWidth / 2
        val w = intArrayOf(160, 240, 320, 420, 840).firstOrNull { it >= shown } ?: return full
        return "$full?w=$w"
    }

    /** Une coupure en cours de route (réseau capricieux) mérite un second essai : sinon l'affiche resterait vide. */
    private fun fetch(full: String, maxWidth: Int): Bitmap? {
        for (attempt in 1..2) {
            try { return fetchOnce(full, maxWidth) }
            catch (_: java.io.IOException) { if (attempt == 1) Thread.sleep(300) }
            catch (_: Exception) { return null }
        }
        return null
    }

    /** `maxWidth` : largeur utile en pixels (l'image est réduite à peu près à cette taille pour ménager la mémoire). */
    private fun fetchOnce(full: String, maxWidth: Int): Bitmap? {
        // Adresses sécurisées seulement, image de taille raisonnable, jamais de plantage : sans affiche, la carte reste simplement vide.
        if (!full.startsWith("https://", true)) return null
        disk?.read(full)?.let { stored -> decode(stored, maxWidth)?.let { return it }; disk?.remove(full) }
        val c = URL(full).openConnection() as HttpURLConnection
        c.connectTimeout = 10000; c.readTimeout = 15000
        c.setRequestProperty("User-Agent", "Seeduction-Android/" + Config.APP_VERSION)
        var complete = false
        return try {
            val bytes = if (c.responseCode in 200..299 && c.contentLengthLong <= MAX_IMAGE_BYTES) c.inputStream.use { readCapped(it, MAX_IMAGE_BYTES) } else null
            complete = bytes != null
            bytes?.let { read -> decode(read, maxWidth)?.also { disk?.write(full, read) } }
        } catch (_: OutOfMemoryError) { null } finally { if (!complete) c.disconnect() } // image lue au complet : la connexion sert à la suivante
    }

    private fun decode(bytes: ByteArray, maxWidth: Int): Bitmap? = try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outWidth > 8000 || bounds.outHeight > 8000) null else {
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= maxWidth) sample *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        }
    } catch (_: OutOfMemoryError) { null }

    /** Charge une image en avance (affiches qui défilent) : elle s'affichera sans attente. */
    fun prefetch(url: String?, maxWidth: Int = 400) {
        if (url == null) return
        val full = sized(url, maxWidth)
        if (cache.get(full) != null) return
        pool.execute { fetch(full, maxWidth)?.let { cache.put(full, it) } }
    }

    /** `maxWidth` : largeur utile en pixels (l'image est réduite à peu près à cette taille pour ménager la mémoire). */
    fun load(view: ImageView, url: String?, maxWidth: Int = 400, hold: Drawable? = placeholder) {
        view.tag = url
        view.animate().cancel(); view.alpha = 1f
        view.setImageDrawable(hold)
        if (url == null) return
        val full = sized(url, maxWidth)
        cache.get(full)?.let { view.setImageBitmap(it); return }
        pool.execute {
            // La carte a défilé hors de l'écran et sert à un autre titre : on passe tout de suite à ce qui est visible.
            if (view.tag != url) return@execute
            val bmp = fetch(full, maxWidth)
            if (bmp != null) {
                cache.put(full, bmp)
                ui.post { if (view.tag == url) { view.setImageBitmap(bmp); view.alpha = 0f; view.animate().alpha(1f).setDuration(260).start() } }
            }
        }
    }
}
