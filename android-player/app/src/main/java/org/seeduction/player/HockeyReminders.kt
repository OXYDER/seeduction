package org.seeduction.player

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.cancellation.CancellationException

/**
 * Les rappels de match sur l'appareil. L'heure vient du site (mêmes délais que ses notifications, et la préférence du membre là-bas) ; l'application pose une
 * alarme Android pour chacun, la repose après un redémarrage, et le service « Toujours joignable » vérifie aussi, au cas où Android retarderait l'alarme.
 * Coupés si le membre masque la section Hockey ou les rappels (Paramètres > Hockey).
 */
object HockeyReminders {
    private const val CHANNEL = "hockey"
    private const val ACTION = "org.seeduction.player.HOCKEY_REMINDER"
    private const val REFRESH_MS = 30 * 60_000L

    fun wanted(ctx: Context): Boolean = Prefs(ctx).let { it.vodToken != null && it.hockeyEnabled && it.hockeyShow && it.hockeyReminders }

    /** Ce que le site vient de répondre : on garde le plan et on repose les alarmes. */
    @Synchronized
    fun apply(ctx: Context, data: HockeyData) {
        val prefs = Prefs(ctx)
        prefs.hockeyEnabled = data.enabled
        prefs.hockeyRefreshedAt = System.currentTimeMillis()
        // Les données de la LNH momentanément absentes ne doivent pas effacer les rappels déjà posés.
        if (data.enabled && !data.available && data.upcoming.isEmpty()) return
        val plan = if (data.enabled) reminderPlan(data.upcoming, System.currentTimeMillis(), data.skewMs, prefs.hockeyShown) else emptyList()
        prefs.hockeyPlan = encode(plan)
        schedule(ctx)
    }

    /** Annule les alarmes posées puis repose celles du plan (aucune si les rappels sont coupés). */
    @Synchronized
    fun schedule(ctx: Context) {
        val app = ctx.applicationContext
        val prefs = Prefs(app)
        val alarms = app.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        prefs.hockeyAlarms.mapNotNull { it.toLongOrNull() }.forEach { alarms.cancel(alarmIntent(app, it)) }
        if (!wanted(app)) { prefs.hockeyAlarms = emptySet(); return }
        val now = System.currentTimeMillis()
        val plan = decode(prefs.hockeyPlan).filter { it.startMs > now && it.key !in prefs.hockeyShown }
        plan.forEach {
            val at = maxOf(it.atMs, now + 1000)
            try {
                // à l'heure juste quand Android le permet (sinon il peut retarder l'alarme d'une heure)
                if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(app, it.gameId))
                else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmIntent(app, it.gameId))
            } catch (e: SecurityException) { Journal.log("rappel de match non posé : " + e.message) }
        }
        prefs.hockeyAlarms = plan.map { it.gameId.toString() }.toSet()
    }

    /** Montre les rappels arrivés à échéance, une seule fois chacun. */
    @Synchronized
    fun fireDue(ctx: Context) {
        if (!wanted(ctx)) return
        val prefs = Prefs(ctx)
        val now = System.currentTimeMillis()
        val due = decode(prefs.hockeyPlan).filter { it.atMs <= now + 30_000 && it.startMs > now - 60_000 && it.key !in prefs.hockeyShown }
        if (due.isEmpty()) return
        due.forEach { show(ctx.applicationContext, it) }
        prefs.hockeyShown = (prefs.hockeyShown + due.map { it.key }).toList().takeLast(60).toSet()
        schedule(ctx)
    }

    /** Redemande les matchs au site (un match déplacé, un rappel coupé sur le site). */
    suspend fun refresh(ctx: Context, timeoutMs: Int = 10000) {
        val token = Prefs(ctx).vodToken ?: return
        apply(ctx, HockeyApi.load(token, timeoutMs))
    }

    /** Appelé régulièrement par le service « Toujours joignable ». */
    suspend fun tick(ctx: Context) {
        val prefs = Prefs(ctx)
        if (prefs.vodToken == null || !prefs.hockeyShow || !prefs.hockeyReminders) return
        if (System.currentTimeMillis() - prefs.hockeyRefreshedAt >= REFRESH_MS) {
            prefs.hockeyRefreshedAt = System.currentTimeMillis()
            try { refresh(ctx) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { Journal.log("matchs : " + e.message) }
        }
        fireDue(ctx)
    }

    private fun requestCode(gameId: Long): Int = (gameId % 1_000_000_000L).toInt()

    private fun alarmIntent(ctx: Context, gameId: Long): PendingIntent = PendingIntent.getBroadcast(ctx, requestCode(gameId),
        Intent(ctx, HockeyAlarmReceiver::class.java).setAction(ACTION).setData(android.net.Uri.parse("seeduction-rappel://$gameId")), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private fun show(ctx: Context, r: HockeyReminder) {
        val title = "🏒 " + r.title
        val text = reminderText(r)
        // Les télés n'affichent pas toujours les notifications : un court message à l'écran en plus.
        if (ctx.isTv()) Handler(Looper.getMainLooper()).post { Toast.makeText(ctx, "$title · mise au jeu à ${gameTime(r.startMs)}", Toast.LENGTH_LONG).show() }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Matchs du Canadien", NotificationManager.IMPORTANCE_HIGH).apply { description = "Un rappel avant chaque match." })
        }
        // Un match diffusé ouvre directement la salle d'attente du direct ; sinon la section Hockey.
        val open = if (r.broadcast) Intent(ctx, LiveActivity::class.java).setAction(LiveActivity.ACTION_MATCH).putExtra(LiveActivity.EXTRA_GAME, r.gameId)
            else Intent(ctx, VodHomeActivity::class.java).putExtra(VodHomeActivity.EXTRA_TAB, "hockey")
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pi = PendingIntent.getActivity(ctx, requestCode(r.gameId), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_hockey)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(pi).setAutoCancel(true)
            .setTimeoutAfter((r.startMs - System.currentTimeMillis()).coerceAtLeast(0) + 3 * 3_600_000L)
            .build()
        try { NotificationManagerCompat.from(ctx).notify(requestCode(r.gameId), n) } catch (_: SecurityException) { /* notifications refusées */ }
        Journal.log("rappel de match affiché")
    }

    private fun encode(plan: List<HockeyReminder>): String {
        val a = JSONArray()
        plan.forEach { a.put(JSONObject().put("id", it.gameId).put("at", it.atMs).put("start", it.startMs).put("title", it.title).put("broadcast", it.broadcast)) }
        return a.toString()
    }

    private fun decode(text: String): List<HockeyReminder> = try {
        val a = JSONArray(text)
        (0 until a.length()).map { a.getJSONObject(it).let { o -> HockeyReminder(o.getLong("id"), o.getLong("at"), o.getLong("start"), o.getString("title"), o.optBoolean("broadcast")) } }
    } catch (_: org.json.JSONException) { emptyList() }
}

/** L'alarme d'un match : on vérifie d'abord auprès du site (match déplacé ?), et sans réseau on s'en tient au plan gardé. */
class HockeyAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Journal.init(context)
        val app = context.applicationContext
        val pending = goAsync()
        AppScope.scope.launch {
            try { HockeyReminders.refresh(app, 3500) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { Journal.log("matchs : " + e.message) }
            finally {
                HockeyReminders.fireDue(app)
                pending.finish()
            }
        }
    }
}
