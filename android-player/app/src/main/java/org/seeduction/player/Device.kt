package org.seeduction.player

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.lang.ref.WeakReference
import kotlin.coroutines.cancellation.CancellationException

/**
 * Cet appareil vu depuis le site (« Mes appareils ») : l'application se signale toutes les 12 secondes quand elle est ouverte, toutes les 3 secondes pendant une lecture
 * (avec le titre, la position et l'état), et reçoit en retour les commandes envoyées depuis le site (pause, avance, arrêt, lancer un titre).
 */
object DeviceSync {
    fun kind(ctx: Context): String = when {
        ctx.isTv() -> "tv"
        ctx.resources.configuration.smallestScreenWidthDp >= 600 -> "tablet"
        else -> "phone"
    }

    fun name(ctx: Context): String {
        val model = Build.MODEL?.trim().orEmpty()
        val maker = Build.MANUFACTURER?.trim().orEmpty().replaceFirstChar { it.uppercase() }
        val base = if (model.startsWith(maker, true) || maker.isEmpty()) model else "$maker $model"
        return when (kind(ctx)) { "tv" -> "Télé " + base.ifEmpty { "Android" }; else -> base.ifEmpty { "Appareil Android" } }.take(60)
    }

    /** `playing` : ce qui joue (null au repos). */
    fun body(ctx: Context, playing: JSONObject?): JSONObject {
        val b = JSONObject().put("deviceKey", Prefs(ctx).deviceKey).put("name", name(ctx)).put("kind", kind(ctx)).put("appVersion", Config.APP_VERSION)
        if (playing != null) b.put("playing", playing)
        // Pour que le site prévienne avant de lancer un titre : appli hors écran, et peut-elle alors s'ouvrir toute seule ?
        b.put("background", !ProfileGate.onScreen).put("alone", RemotePlay.canOpenAlone(ctx))
        return b
    }

    suspend fun ping(ctx: Context, token: String, playing: JSONObject?): List<RemoteCommand> {
        if (playing != null) playedAt = SystemClock.elapsedRealtime()
        return VodApi.devicePing(token, body(ctx, playing))
    }

    @Volatile private var playedAt = 0L
    /** Le lecteur s'est signalé il y a un instant (il reçoit lui-même les commandes du site). */
    fun playedRecently(): Boolean = playedAt > 0 && SystemClock.elapsedRealtime() - playedAt < 10_000
}

/**
 * Présence au repos : tant qu'un écran du catalogue est ouvert, l'appareil se signale au site ; une commande « lancer ce titre » ouvre la lecture.
 * Quand l'application passe en arrière-plan ou se ferme, le service « Toujours joignable » prend le relais (voir ReachableService). Ce réglage coupé, l'appareil
 * reste seulement joignable 30 minutes. Dans les deux cas la lecture lancée depuis le site s'ouvre toute seule si Android l'autorise, sinon par une notification.
 */
object Presence {
    private var count = 0
    private var job: Job? = null
    private var top: WeakReference<AppCompatActivity>? = null
    private var grace: Job? = null
    private const val BACKGROUND_MS = 30 * 60_000L

    /** Un écran du catalogue est devant l'utilisateur. */
    val visible: Boolean get() = count > 0

    fun enter(a: AppCompatActivity) {
        count++
        top = WeakReference(a)
        grace?.cancel(); grace = null
        val ctx = a.applicationContext
        Reachable.sync(ctx)
        if (job != null) return
        job = AppScope.scope.launch {
            while (true) {
                if (count > 0) Reachable.sync(ctx) // couvre la connexion au catalogue faite à l'instant
                val token = Prefs(ctx).vodToken
                if (token != null) {
                    try { handle(ctx, DeviceSync.ping(ctx, token, null)) } catch (e: CancellationException) { throw e } catch (_: VodAuthException) { /* session expirée : l'écran d'accueil le dira */ } catch (_: Exception) { /* hors ligne : on réessaie */ }
                }
                delay(12_000)
            }
        }
    }

    fun leave() {
        count = (count - 1).coerceAtLeast(0)
        if (count == 0) { // en arrière-plan
            grace?.cancel()
            if (ReachableService.running) { job?.cancel(); job = null; return } // le service permanent écoute à notre place
            // sinon on reste joignable un moment, puis on se tait
            grace = AppScope.scope.launch { delay(BACKGROUND_MS); if (count == 0) { job?.cancel(); job = null } }
        }
    }

    /** « Ouvrir le match en direct » demandé depuis la page des Canadiens du site (l'appareil choisi dans la liste) : à l'écran tout de suite, sinon par la même voie que « lancer un titre ». */
    private fun openLive(ctx: Context) {
        if (Prefs(ctx).kids) return
        val intent = Intent(ctx, LiveActivity::class.java).setAction(LiveActivity.ACTION_MATCH).putExtra(LiveActivity.EXTRA_GAME, 0L)
        val act = top?.get()
        if (count > 0 && act != null) { act.runOnUiThread { act.startActivity(intent) }; return }
        RemotePlay.liveFromBackground(ctx, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP))
    }

    /** Exécute une commande « lancer ce titre » arrivée du site (écran du catalogue ou service permanent). */
    fun handle(ctx: Context, cmds: List<RemoteCommand>) {
        val live = cmds.lastOrNull { it.type == "live" }
        if (live != null) { openLive(ctx); return }
        val start = cmds.lastOrNull { it.type == "start" && it.torrentId != null } ?: return
        val act = top?.get()
        if (count > 0 && act != null) { act.runOnUiThread { act.playVod(start.torrentId!!, start.fileIndex, title = start.title ?: "", ask = false, startAt = start.value) }; return }
        // Application en arrière-plan : ouverture directe si Android l'autorise, sinon notification
        val token = Prefs(ctx).vodToken ?: return
        AppScope.scope.launch { try { RemotePlay.fromBackground(ctx, token, start) } catch (e: CancellationException) { throw e } catch (_: Exception) { /* hors ligne ou session expirée : rien à faire */ } }
    }
}
