package org.seeduction.player

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/**
 * Lecture lancée depuis le site (« Jouer dans Seeduction TV ») alors qu'aucun écran de l'application n'est visible : l'application est ouverte mais en arrière-plan.
 * Android interdit à une application en arrière-plan d'ouvrir un écran toute seule, sauf si l'utilisateur l'y a autorisée (réglage « Afficher par-dessus les
 * autres applications », proposé dans Paramètres > Lecture lancée depuis le site). On essaie donc d'abord d'ouvrir le lecteur directement et, dans tous les cas,
 * on publie une notification prioritaire dont l'intention plein écran ouvre le lecteur (appareil verrouillé ou écran éteint) ou qu'on touche pour regarder.
 * Le lecteur retire la notification dès qu'il s'ouvre.
 */
object RemotePlay {
    private const val CHANNEL = "lecture_site"
    private const val NOTIF_ID = 4401

    /** Le lecteur peut-il s'ouvrir tout seul depuis l'arrière-plan sur cet appareil ? */
    fun canOpenAlone(ctx: Context): Boolean = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(ctx)

    /** Cet appareil propose-t-il le réglage d'autorisation (les télés n'ont souvent pas cet écran) ? */
    fun canAskPermission(ctx: Context): Boolean =
        Build.VERSION.SDK_INT >= 23 && Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:${ctx.packageName}")).resolveActivity(ctx.packageManager) != null

    suspend fun fromBackground(ctx: Context, token: String, cmd: RemoteCommand) {
        val torrentId = cmd.torrentId ?: return
        val play = try {
            VodApi.play(token, torrentId, cmd.fileIndex)
        } catch (e: AdultLockedException) {
            // Titre protégé : l'application s'ouvre et demande le NIP ; la notification ne dit pas le titre.
            val open = Intent(ctx, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(VodHomeActivity.EXTRA_PLAY_TORRENT, torrentId).putExtra(VodHomeActivity.EXTRA_PLAY_FILE, cmd.fileIndex)
            notify(ctx, open, "")
            try { ctx.startActivity(open) } catch (_: Exception) { /* la notification suffit */ }
            return
        }
        val title = cmd.title ?: ""
        val intent = Intent(ctx, PlayerActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(PlayerActivity.EXTRA_TOKEN, play).putExtra(PlayerActivity.EXTRA_SERIES, false)
            .putExtra(PlayerActivity.EXTRA_SCOPE, "").putExtra(PlayerActivity.EXTRA_TITLE, title).putExtra(PlayerActivity.EXTRA_SUB, "").putExtra(PlayerActivity.EXTRA_ASK, false)
            .apply { if (cmd.value > 0) putExtra(PlayerActivity.EXTRA_START, cmd.value) }
        notify(ctx, intent, title)
        // Ouverture directe : sans effet (et sans erreur) quand Android la refuse ; la notification prend alors le relais
        try { ctx.startActivity(intent) } catch (_: Exception) { /* la notification suffit */ }
    }

    /** Le match en direct demandé depuis le site alors que l'application est en arrière-plan : ouverture directe si Android l'autorise, sinon notification. */
    fun liveFromBackground(ctx: Context, intent: Intent) {
        notify(ctx, intent, "Match des Canadiens")
        try { ctx.startActivity(intent) } catch (_: Exception) { /* la notification suffit */ }
    }

    private fun notify(ctx: Context, intent: Intent, title: String) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Lecture lancée depuis le site", NotificationManager.IMPORTANCE_HIGH).apply { description = "Quand tu lances un titre depuis le site alors que l'application est en arrière-plan." })
        }
        val pi = PendingIntent.getActivity(ctx, NOTIF_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("▶ Lecture lancée depuis le site")
            .setContentText(if (title.isNotBlank()) "$title — touche pour regarder" else "Touche pour regarder")
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_CALL)
            .setContentIntent(pi).setFullScreenIntent(pi, true).setAutoCancel(true).setTimeoutAfter(120_000)
            .build()
        try { NotificationManagerCompat.from(ctx).notify(NOTIF_ID, n) } catch (_: SecurityException) { /* notifications refusées */ }
    }

    /** Appelé par le lecteur à son ouverture. */
    fun dismiss(ctx: Context) { try { NotificationManagerCompat.from(ctx).cancel(NOTIF_ID) } catch (_: Exception) { /* rien à retirer */ } }
}
