package org.seeduction.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/**
 * « Toujours joignable » : même fermée, l'application reste à l'écoute du site pour qu'une lecture lancée depuis « Jouer dans Seeduction TV » arrive sur cet appareil.
 * Un service permanent (avec sa petite notification, qu'Android impose) garde une demande ouverte : le site y répond à l'instant quand un titre est lancé, sinon au
 * bout de 25 secondes, et on recommence. Il démarre avec l'appareil et après une mise à jour. Réglage : Paramètres > Lecture lancée depuis le site.
 */
object Reachable {
    fun wanted(ctx: Context): Boolean = Prefs(ctx).let { it.alwaysReachable && it.vodToken != null }

    /** Met le service en accord avec le réglage et la connexion au catalogue. Sans effet si Android refuse un démarrage depuis l'arrière-plan. */
    fun sync(ctx: Context) {
        val app = ctx.applicationContext
        val service = Intent(app, ReachableService::class.java)
        try {
            if (!wanted(app)) { if (ReachableService.running) app.stopService(service) }
            else if (!ReachableService.running) ContextCompat.startForegroundService(app, service)
        } catch (e: Exception) {
            Journal.log("toujours joignable : démarrage refusé (" + e.message + ")")
        }
    }
}

class ReachableService : Service() {
    private var job: Job? = null
    private var shown = ""
    private var wake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Journal.init(this)
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL, "Toujours joignable", NotificationManager.IMPORTANCE_LOW)
            channel.description = "Indique que Seeduction TV écoute les lectures lancées depuis le site."
            channel.setShowBadge(false)
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(channel)
        }
        wake = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "seeduction:joignable").apply { setReferenceCounted(false) }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android exige la notification dès le démarrage, même si on s'arrête aussitôt
        val first = notification(shown.ifEmpty { READY })
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIF_ID, first, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(NOTIF_ID, first)
        } catch (e: Exception) {
            Journal.log("toujours joignable : " + e.message)
            stopSelf(); return START_NOT_STICKY
        }
        if (intent?.action == ACTION_OFF) Prefs(this).alwaysReachable = false
        if (!Reachable.wanted(this)) { stopSelf(); return START_NOT_STICKY }
        running = true
        if (job?.isActive != true) job = AppScope.scope.launch { listen() }
        return START_STICKY
    }

    private suspend fun listen() {
        val ctx = applicationContext
        var failures = 0
        while (kotlin.coroutines.coroutineContext.isActive) {
            val token = Prefs(ctx).vodToken
            if (token == null || !Prefs(ctx).alwaysReachable) { stopSelf(); return }
            // Les rappels de match sont aussi vérifiés ici, au cas où Android retarderait l'alarme.
            HockeyReminders.tick(ctx)
            Opening.tick(ctx)
            // Un écran du catalogue ou une lecture se signale déjà : on ne double pas les messages
            if (Presence.visible || DeviceSync.playedRecently()) { delay(3_000); continue }
            // Télé ou appareil branché : l'appareil reste éveillé le temps de l'écoute. Sur batterie, on laisse le téléphone dormir.
            if (isTv() || charging()) wake?.acquire(60_000)
            try {
                val started = SystemClock.elapsedRealtime()
                val reply = VodApi.deviceStandby(token, DeviceSync.body(ctx, null).put("standby", true))
                failures = 0
                show(READY)
                Presence.handle(ctx, reply.commands)
                if (reply.commands.isEmpty()) {
                    if (!reply.waits) delay(20_000) // site pas encore à jour : un message toutes les 20 s
                    else if (SystemClock.elapsedRealtime() - started < 5_000) delay(5_000)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: VodAuthException) {
                show("Ouvre Seeduction TV : " + (e.message ?: "reconnecte le catalogue."))
                // on patiente jusqu'à une nouvelle connexion (ou dix minutes) avant de redemander
                var waited = 0
                while (waited < 600 && Prefs(ctx).vodToken == token && !Presence.visible) { delay(10_000); waited += 10 }
                if (Presence.visible) delay(15_000)
            } catch (e: Exception) {
                failures++
                if (failures == 3) { Journal.log("toujours joignable : " + e.message); show("En attente du réseau ou du site…") }
                delay(minOf(60_000L, 3_000L * failures))
            } finally {
                if (wake?.isHeld == true) wake?.release()
            }
        }
    }

    private fun charging(): Boolean = (getSystemService(Context.BATTERY_SERVICE) as BatteryManager).isCharging

    private fun show(text: String) {
        if (text == shown) return
        shown = text
        try { (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIF_ID, notification(text)) } catch (_: SecurityException) { /* notifications refusées */ }
    }

    private fun notification(text: String): Notification {
        val open = PendingIntent.getActivity(this, 10, Intent(this, VodHomeActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val off = PendingIntent.getService(this, 11, Intent(this, ReachableService::class.java).setAction(ACTION_OFF), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tv)
            .setContentTitle("Seeduction TV")
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, "Désactiver", off)
            .build()
    }

    override fun onDestroy() {
        running = false
        job?.cancel(); job = null
        if (wake?.isHeld == true) wake?.release()
        super.onDestroy()
    }

    companion object {
        @Volatile var running = false
        private const val CHANNEL = "joignable"
        private const val NOTIF_ID = 43
        private const val ACTION_OFF = "org.seeduction.player.REACHABLE_OFF"
        private const val READY = "Prête à recevoir tes lectures lancées depuis le site"
    }
}

/** Au démarrage de l'appareil et après une mise à jour de l'application, elle redevient joignable sans qu'on l'ouvre. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, "android.intent.action.QUICKBOOT_POWERON" -> { Journal.init(context); Reachable.sync(context); HockeyReminders.schedule(context); Opening.schedule(context) }
        }
    }
}
