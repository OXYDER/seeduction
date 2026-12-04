package org.seeduction.player

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * « Hockey » : les matchs des Canadiens tels que le site les donne (/api/sports/app). Le site décide de tout : la section existe seulement s'il suit l'équipe,
 * les diffusions viennent de son calendrier et l'heure du rappel de ses réglages. Ici : lecture de la réponse et logique pure (testée par HockeyTest).
 */

data class HockeySide(val abbrev: String, val name: String, val score: Int?, val sog: Int?)

data class HockeyClock(val remaining: String, val running: Boolean, val intermission: Boolean)

data class HockeyGame(
    val id: Long,
    val startMs: Long,
    /** FUT, PRE, LIVE, FINAL ou PPD (reporté). */
    val state: String,
    val kind: String,
    val home: HockeySide,
    val away: HockeySide,
    val venue: String?,
    val tv: List<String>,
    val period: String?,
    val clock: HockeyClock?,
    val outcome: String?,
    val won: Boolean?,
    /** L'équipe suivie joue à domicile. */
    val atHome: Boolean,
    /** Une diffusion du site est prévue pour ce match. */
    val broadcast: Boolean,
    val broadcastStartMs: Long?,
    /** Quand prévenir (heure du site) ; null : pas de rappel. */
    val remindAtMs: Long?,
) {
    val mine: HockeySide get() = if (atHome) home else away
    val other: HockeySide get() = if (atHome) away else home
    val coming: Boolean get() = state == "FUT" || state == "PRE"
}

data class HockeyDirect(val live: Boolean, val title: String, val playbackUrl: String?)

data class HockeyData(
    val enabled: Boolean,
    val team: String = "MTL",
    val teamName: String = "Canadiens de Montréal",
    val available: Boolean = true,
    val featured: HockeyGame? = null,
    val upcoming: List<HockeyGame> = emptyList(),
    val past: List<HockeyGame> = emptyList(),
    val remindersAllowed: Boolean = true,
    val direct: HockeyDirect = HockeyDirect(false, "", null),
    /** Âge du chrono de la LNH au moment où le site a répondu. */
    val clockAgeMs: Long = 0,
    /** Heure du site moins heure de l'appareil : une télé mal réglée ne fausse ni le décompte ni les rappels. */
    val skewMs: Long = 0,
    val receivedAt: Long = 0,
) {
    fun siteNow(deviceNow: Long): Long = deviceNow + skewMs
}

private fun JSONObject.text(key: String): String? = if (isNull(key)) null else optString(key).ifEmpty { null }
private fun JSONObject.number(key: String): Int? = if (isNull(key) || !has(key)) null else optInt(key)
/** « 2026-12-05T00:00:00Z » (avec ou sans millièmes) en millisecondes. java.time n'existe pas avant Android 8. */
fun parseIso(s: String?): Long? {
    val m = Regex("""^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?Z$""").find(s ?: return null) ?: return null
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC"); isLenient = false }
    val base = try { format.parse(m.groupValues[1])?.time } catch (_: java.text.ParseException) { null } ?: return null
    return base + m.groupValues[2].drop(1).padEnd(3, '0').take(3).toLong()
}

private fun sideOf(o: JSONObject?) = HockeySide(o?.text("abbrev") ?: "?", o?.text("name") ?: o?.text("abbrev") ?: "?", o?.number("score"), o?.number("sog"))

private fun gameOf(o: JSONObject): HockeyGame? {
    val start = parseIso(o.text("startUtc")) ?: return null
    val clock = o.optJSONObject("clock")
    val tv = o.optJSONArray("tv") ?: JSONArray()
    return HockeyGame(
        id = o.optLong("id"), startMs = start, state = o.optString("state"), kind = o.optString("kind"),
        home = sideOf(o.optJSONObject("home")), away = sideOf(o.optJSONObject("away")),
        venue = o.text("venue"), tv = (0 until tv.length()).map { tv.optString(it) }.filter { it.isNotEmpty() },
        period = o.text("period"),
        clock = clock?.let { HockeyClock(it.optString("remaining"), it.optBoolean("running"), it.optBoolean("intermission")) },
        outcome = o.text("outcome"), won = if (o.isNull("won")) null else o.optBoolean("won"), atHome = o.optString("side") == "home",
        broadcast = o.optBoolean("broadcast"), broadcastStartMs = parseIso(o.text("broadcastStart")), remindAtMs = parseIso(o.text("remindAt")),
    )
}

private fun gamesOf(a: JSONArray?): List<HockeyGame> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { gameOf(a.getJSONObject(it)) }

fun parseHockey(o: JSONObject, deviceNow: Long): HockeyData {
    if (!o.optBoolean("enabled")) return HockeyData(false, receivedAt = deviceNow)
    val team = o.optJSONObject("team")
    val direct = o.optJSONObject("direct")
    val server = parseIso(o.text("serverNow"))
    val clockAt = parseIso(o.text("clockAt"))
    return HockeyData(
        enabled = true,
        team = team?.text("abbrev") ?: "MTL",
        teamName = team?.text("name") ?: "Canadiens de Montréal",
        available = o.optBoolean("available", true),
        featured = o.optJSONObject("featured")?.let { gameOf(it) },
        upcoming = gamesOf(o.optJSONArray("upcoming")),
        past = gamesOf(o.optJSONArray("past")),
        remindersAllowed = o.optBoolean("remindersAllowed", true),
        direct = HockeyDirect(
            live = direct?.optBoolean("live") == true,
            title = direct?.text("title") ?: "Direct",
            playbackUrl = direct?.text("playbackUrl")?.takeIf { it.startsWith("http://", true) || it.startsWith("https://", true) },
        ),
        clockAgeMs = if (server != null && clockAt != null) (server - clockAt).coerceAtLeast(0) else 0,
        skewMs = if (server != null) server - deviceNow else 0,
        receivedAt = deviceNow,
    )
}

object HockeyApi {
    /** Les matchs vus par ce membre. Un site pas encore à jour (adresse inconnue) : la section n'existe simplement pas. */
    suspend fun load(token: String, timeoutMs: Int = 10000): HockeyData = withContext(Dispatchers.IO) {
        val c = SiteApi.open(Config.SITE + "/api/sports/app", timeoutMs = timeoutMs, token = token)
        val code = c.responseCode
        val text = SiteApi.readAll(c)
        if (code == 404) return@withContext HockeyData(false, receivedAt = System.currentTimeMillis())
        if (code !in 200..299) throw SiteException(if (code >= 500) "Le site a un problème pour le moment. Réessaie dans un instant." else "Le site a répondu $code.")
        parseHockey(JSONObject(text), System.currentTimeMillis())
    }

    fun logo(abbrev: String): String = Config.SITE + "/api/sports/logo-png/" + abbrev.filter { it.isLetter() }.take(3).uppercase(Locale.ROOT)
}

// ====================================================================== logique pure

/** « dans 2 j 4 h », « dans 3 h 12 min », puis les minutes et les secondes dans la dernière heure. */
fun countdownText(ms: Long): String {
    if (ms <= 0) return "Mise au jeu"
    val s = ms / 1000
    val days = s / 86400
    val hours = s % 86400 / 3600
    val minutes = s % 3600 / 60
    return when {
        days > 0 -> "dans $days j $hours h"
        hours > 0 -> "dans $hours h " + String.format(Locale.ROOT, "%02d", minutes) + " min"
        else -> "dans " + String.format(Locale.ROOT, "%02d:%02d", minutes, s % 60)
    }
}

private fun format(pattern: String, ms: Long, zone: TimeZone): String = SimpleDateFormat(pattern, Locale.CANADA_FRENCH).apply { timeZone = zone }.format(Date(ms))

fun gameDay(ms: Long, zone: TimeZone = TimeZone.getDefault()): String = format("EEE d MMM", ms, zone)
fun gameTime(ms: Long, zone: TimeZone = TimeZone.getDefault()): String = format("H 'h' mm", ms, zone)

fun kindLabel(kind: String): String = when (kind) { "PRESAISON" -> "Pré-saison"; "SERIES" -> "Séries éliminatoires"; else -> "" }

/** « (Pr.) » ou « (TB) » après un score final qui n'est pas réglementaire. */
fun overtimeSuffix(outcome: String?): String = when {
    outcome == null || outcome == "Final" -> ""
    outcome.contains("tirs") -> " (TB)"
    else -> " (Pr.)"
}

/** « Canadiens vs Bruins » à domicile, « Canadiens @ Bruins » à l'étranger. */
fun matchup(g: HockeyGame): String = g.mine.name + (if (g.atHome) " vs " else " @ ") + g.other.name

/** Le chrono à afficher : le temps restant donné par la LNH, moins le temps écoulé depuis tant que le jeu avance. */
fun clockLeft(clock: HockeyClock?, elapsedMs: Long): String {
    if (clock == null) return ""
    val m = Regex("^(\\d+):(\\d{2})$").find(clock.remaining) ?: return clock.remaining
    if (!clock.running || clock.intermission) return clock.remaining
    val left = (m.groupValues[1].toLong() * 60 + m.groupValues[2].toLong() - elapsedMs.coerceAtLeast(0) / 1000).coerceAtLeast(0)
    return String.format(Locale.ROOT, "%02d:%02d", left / 60, left % 60)
}

/** La diffusion en cours sur le site est-elle celle de ce match ? (le relais sert aussi à d'autres émissions) */
fun directIsFor(g: HockeyGame, direct: HockeyDirect, siteNow: Long): Boolean {
    if (!direct.live || !g.broadcast || g.state == "PPD") return false
    val start = g.broadcastStartMs ?: g.startMs
    return siteNow >= start - 15 * 60_000L && siteNow <= g.startMs + 5 * 3_600_000L
}

/** La « salle d'attente » s'ouvre une heure avant la diffusion et reste ouverte pendant le match. */
fun waitingRoomOpen(g: HockeyGame, siteNow: Long): Boolean {
    if (g.state == "FINAL" || g.state == "PPD") return false
    val start = minOf(g.broadcastStartMs ?: g.startMs, g.startMs)
    return siteNow >= start - 60 * 60_000L && siteNow <= g.startMs + 5 * 3_600_000L
}

/** Quelque chose se passe : un match en cours ou qui commence dans l'heure. */
fun hockeyIsHot(data: HockeyData, deviceNow: Long): Boolean {
    val g = data.featured ?: return false
    return g.state == "LIVE" || (g.coming && waitingRoomOpen(g, data.siteNow(deviceNow)))
}

/** Un rappel à poser sur l'appareil. `atMs` et `startMs` sont à l'heure de l'appareil. */
data class HockeyReminder(val gameId: Long, val atMs: Long, val startMs: Long, val title: String, val broadcast: Boolean) {
    /** Un match déplacé redonne droit à un rappel. */
    val key: String get() = "$gameId:$startMs"
}

/**
 * Les rappels à venir d'après le site : ceux dont le match n'a pas commencé et qui n'ont pas déjà été montrés. Un rappel dont l'heure est passée
 * (application ouverte à cinq minutes du match) part tout de suite.
 */
fun reminderPlan(games: List<HockeyGame>, deviceNow: Long, skewMs: Long, shown: Set<String>, limit: Int = 10): List<HockeyReminder> =
    games.filter { it.coming && it.remindAtMs != null }
        .map { HockeyReminder(it.id, maxOf(it.remindAtMs!! - skewMs, deviceNow), it.startMs - skewMs, matchup(it), it.broadcast) }
        .filter { it.startMs > deviceNow && it.key !in shown }
        .sortedBy { it.atMs }
        .take(limit)

/** Le texte du rappel. */
fun reminderText(r: HockeyReminder, zone: TimeZone = TimeZone.getDefault()): String =
    "Mise au jeu à " + gameTime(r.startMs, zone) + if (r.broadcast) " · diffusé en direct : touche pour regarder" else ""
