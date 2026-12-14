package org.seeduction.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.widget.Toast
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.io.File
import java.io.IOException
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.concurrent.thread

/** Les épisodes à télécharger (un à la fois) et ceux déjà sur l'appareil. */
object PodcastDownloads {
    private val waiting = LinkedHashMap<String, PodcastEpisode>()
    private var current: String? = null
    private var percent = 0
    private var stop = false
    private val main = Handler(Looper.getMainLooper())
    private val watchers = CopyOnWriteArraySet<() -> Unit>()

    fun watch(w: () -> Unit) { watchers.add(w) }
    fun unwatch(w: () -> Unit) { watchers.remove(w) }
    fun changed() { main.post { watchers.forEach { it() } } }

    @Volatile private var shelf: DownloadShelf? = null
    fun shelf(c: Context): DownloadShelf = shelf ?: synchronized(this) {
        shelf ?: DownloadShelf(File(c.applicationContext.getExternalFilesDir(null) ?: c.applicationContext.filesDir, "balados")).also { shelf = it }
    }

    /** Le fichier sur l'appareil, ou null s'il faut aller chez l'éditeur. */
    fun fileOf(c: Context, id: String): File? = shelf(c).get(id)?.file

    /** null : pas demandé ; -1 : en attente ; 0 à 100 : en cours. */
    @Synchronized fun progressOf(id: String): Int? = if (id == current) percent else if (id in waiting) -1 else null

    fun request(c: Context, e: PodcastEpisode) {
        synchronized(this) {
            if (e.id == current || e.id in waiting) return
            waiting[e.id] = e
        }
        val network = c.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        if (network?.isActiveNetworkMetered == true) Toast.makeText(c, "Téléchargement sur une connexion limitée (données mobiles).", Toast.LENGTH_LONG).show()
        changed()
        ContextCompat.startForegroundService(c, Intent(c, PodcastDownloadService::class.java))
    }

    @Synchronized private fun drop(id: String) {
        waiting.remove(id)
        if (id == current) stop = true
    }

    fun cancel(c: Context, id: String) {
        val running = synchronized(this) { id == current }
        drop(id)
        if (!running) shelf(c).remove(id) // un morceau resté d'un essai précédent
        changed()
    }

    fun delete(c: Context, id: String) {
        drop(id)
        shelf(c).remove(id)
        changed()
    }

    fun cancelAll() {
        synchronized(this) { waiting.clear(); if (current != null) stop = true }
        changed()
    }

    @Synchronized internal fun take(): PodcastEpisode? {
        val next = waiting.values.firstOrNull() ?: return null
        waiting.remove(next.id)
        current = next.id; percent = 0; stop = false
        return next
    }

    @Synchronized internal fun stopped() = stop
    @Synchronized internal fun advance(value: Int): Boolean { val moved = value != percent; percent = value; return moved }
    @Synchronized internal fun release() { current = null }
    @Synchronized internal fun idle() = current == null && waiting.isEmpty()
}

/** Le téléchargement continue quand on quitte l'application : un service au premier plan, avec sa notification (avancement, annuler). */
class PodcastDownloadService : Service() {
    private companion object {
        const val CANCEL = "cancel"
        const val NOTICE = 4200
        const val CHANNEL = "balados-telechargements"
    }

    private val main = Handler(Looper.getMainLooper())
    private var working = false
    private var wake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT >= 26) {
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(
                NotificationChannel(CHANNEL, "Téléchargement des balados", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        }
        wake = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "seeduction:balados").apply { setReferenceCounted(false) }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android exige la notification tout de suite après le démarrage.
        show("Préparation…", -1)
        if (intent?.action == CANCEL) PodcastDownloads.cancelAll()
        if (!working) {
            if (PodcastDownloads.idle()) finish() else work()
        }
        return START_NOT_STICKY
    }

    private fun work() {
        working = true
        wake?.acquire(6 * 3600_000L)
        thread(name = "balados") {
            while (true) {
                val e = PodcastDownloads.take() ?: break
                download(e)
                PodcastDownloads.release()
                PodcastDownloads.changed()
            }
            main.post {
                working = false
                // Un épisode a pu être demandé pendant qu'on terminait.
                if (PodcastDownloads.idle()) finish() else work()
            }
        }
    }

    private fun download(e: PodcastEpisode) {
        val shelf = PodcastDownloads.shelf(this)
        var shown = 0L
        try {
            val target = shelf.target(e)
            main.post { show(e.title, 0) }
            fetchEpisode(e.url, target, cancelled = { PodcastDownloads.stopped() }) { done, total ->
                val value = if (total > 0) (done * 100 / total).toInt().coerceIn(0, 100) else 0
                val now = System.currentTimeMillis()
                if (now - shown >= 700 && PodcastDownloads.advance(value)) {
                    shown = now
                    PodcastDownloads.changed()
                    main.post { show(e.title, value) }
                }
            }
            val heard = PodcastMemory.of(this, e)
            shelf.add(e, target)
            if (heard.position > 0 || heard.done) shelf.remember(e.id, heard.position, heard.done, false)
            say("Téléchargé : " + e.title)
        } catch (_: DownloadCancelled) {
            shelf.remove(e.id)
        } catch (ex: IOException) {
            // Le morceau reçu reste : un nouvel essai reprend là.
            Journal.log("balado (téléchargement) : " + ex.message)
            say("Téléchargement impossible : " + (ex.message ?: "erreur réseau"))
        } catch (ex: Exception) {
            Journal.log("balado (téléchargement) : " + ex.message)
            say("Téléchargement impossible.")
        }
    }

    private fun say(text: String) { main.post { Toast.makeText(applicationContext, text, Toast.LENGTH_LONG).show() } }

    private fun show(title: String, value: Int) {
        val cancel = PendingIntent.getService(this, 4201, Intent(this, PodcastDownloadService::class.java).setAction(CANCEL), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val open = PendingIntent.getActivity(this, 4202, Intent(this, VodHomeActivity::class.java).putExtra(VodHomeActivity.EXTRA_TAB, "balados")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        @Suppress("DEPRECATION")
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
        @Suppress("DEPRECATION")
        val notice = builder.setSmallIcon(R.drawable.ic_download)
            .setContentTitle("Téléchargement d'un balado")
            .setContentText(title)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, value.coerceAtLeast(0), value < 0)
            .addAction(Notification.Action.Builder(R.drawable.ic_close, "Annuler", cancel).build())
            .build()
        try {
            ServiceCompat.startForeground(this, NOTICE, notice, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
        } catch (ex: Exception) {
            Journal.log("balado (notification) : " + ex.message)
        }
    }

    private fun finish() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        try { wake?.release() } catch (_: RuntimeException) {}
        super.onDestroy()
    }
}
