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
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch
import kotlin.coroutines.cancellation.CancellationException

/** Ce que le site répond à « Seeduction TV est-il ouvert à tous ? ». Les textes viennent de lui : ils suivent l'événement en cours. */
data class OpeningNotice(
    val access: String, val key: String?, val icon: String?, val name: String?, val until: Long?, val untilText: String?,
    val title: String?, val message: String?, val lastTitle: String?, val lastMessage: String?, val nextAt: Long?,
)

enum class OpeningAction { NONE, ANNOUNCE, LAST_CALL }

/** « Dernières heures » : quand il reste moins que ça. */
const val OPENING_LAST_CALL_MS = 3 * 3_600_000L
/** Entre deux regards au site quand rien n'est prévu. */
const val OPENING_EVERY_MS = 4 * 3_600_000L

/** Une seule annonce par ouverture, puis un seul rappel quand elle achève. Rien pour qui a déjà accès en tout temps, ni pour un compte bloqué. */
fun openingAction(n: OpeningNotice, now: Long, announced: String?, lastCalled: String?): OpeningAction {
    if (n.access != "open" || n.key == null || n.title == null) return OpeningAction.NONE
    if (n.until != null && n.until <= now) return OpeningAction.NONE
    if (announced != n.key) return OpeningAction.ANNOUNCE
    val ending = n.until != null && n.until - now <= OPENING_LAST_CALL_MS
    return if (ending && lastCalled != n.key && n.lastTitle != null && n.lastMessage != null) OpeningAction.LAST_CALL else OpeningAction.NONE
}

/** Le prochain moment où regarder : toutes les quelques heures, plus tôt si un freeleech est programmé ou si les dernières heures approchent. */
fun openingNextCheck(n: OpeningNotice?, now: Long): Long {
    var at = now + OPENING_EVERY_MS
    n?.nextAt?.let { if (it > now) at = minOf(at, it + 2 * 60_000L) }
    if (n?.access == "open" && n.until != null) {
        val last = n.until - OPENING_LAST_CALL_MS
        if (last > now) at = minOf(at, last + 60_000L)
    }
    return at
}

/**
 * Seeduction TV ouvert à tous (freeleech du site ou événement spécial) : l'application regarde de temps en temps, même quand l'accès du membre est refermé,
 * et le prévient par une notification qui dit jusqu'à quand. Elle garde pour cela la dernière session obtenue (effacée par « Déconnecter »), et la reprend
 * quand le catalogue se rouvre : le membre n'a rien à retaper. Réglage : Paramètres > Accès libre.
 */
object Opening {
    private const val CHANNEL = "ouverture"
    private const val NOTIF_ID = 44
    private const val ACTION = "org.seeduction.player.OPENING_CHECK"
    private const val MIN_GAP_MS = 10 * 60_000L

    /** Regarde si le catalogue s'est ouvert. Renvoie vrai si la session vient d'être reprise (l'écran de connexion peut laisser la place au catalogue). */
    suspend fun check(ctx: Context, force: Boolean = false, timeoutMs: Int = 10000): Boolean {
        val app = ctx.applicationContext
        val prefs = Prefs(app)
        val token = prefs.openingToken ?: return false
        val now = System.currentTimeMillis()
        // Sans session, on regarde à chaque fois : l'écran de connexion attend la réponse.
        if (!force && prefs.vodToken != null && now - prefs.openingCheckedAt < MIN_GAP_MS) return false
        prefs.openingCheckedAt = now
        // Posé d'avance : si le site ou le réseau ne répond pas, on réessaie dans une heure (remplacé quand la réponse arrive).
        schedule(app, now + 3_600_000L)
        val notice = try {
            VodApi.opening(token, timeoutMs)
        } catch (e: ApiError) {
            // Session expirée (60 jours) ou retirée : il faudra se reconnecter.
            if (e.code == 401) { prefs.forgetOpening(); schedule(app) }
            Journal.log("accès libre : " + e.message)
            return false
        }
        // « Déconnecter » touché pendant la demande : on n'a plus rien à faire.
        if (prefs.openingToken != token) return false
        var restored = false
        if (notice.access == "open" && prefs.vodToken == null) {
            prefs.restoreSession(token)
            restored = true
        }
        if (prefs.openingNotify) {
            when (openingAction(notice, now, prefs.openingAnnounced, prefs.openingLastCalled)) {
                OpeningAction.ANNOUNCE -> if (show(app, notice, last = false)) {
                    prefs.openingAnnounced = notice.key
                    // Découvert dans les dernières heures : pas de second rappel dans la foulée.
                    if (notice.until != null && notice.until - now <= OPENING_LAST_CALL_MS) prefs.openingLastCalled = notice.key
                }
                OpeningAction.LAST_CALL -> if (show(app, notice, last = true)) prefs.openingLastCalled = notice.key
                OpeningAction.NONE -> {}
            }
        }
        schedule(app, openingNextCheck(notice, now))
        return restored
    }

    /** Pose l'alarme du prochain regard (aucune sans session gardée, ou si les avis sont coupés). */
    fun schedule(ctx: Context, at: Long? = null) {
        val app = ctx.applicationContext
        val prefs = Prefs(app)
        val alarms = app.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = PendingIntent.getBroadcast(app, NOTIF_ID, Intent(app, OpeningReceiver::class.java).setAction(ACTION), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        if (prefs.openingToken == null || !prefs.openingNotify) { alarms.cancel(intent); return }
        // Après un redémarrage ou une mise à jour, on regarde sans trop tarder.
        val whenMs = at ?: (System.currentTimeMillis() + 5 * 60_000L)
        try { alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, whenMs, intent) }
        catch (e: SecurityException) { Journal.log("accès libre : alarme non posée, " + e.message) }
    }

    /** Appelé régulièrement par le service « Toujours joignable ». */
    suspend fun tick(ctx: Context) {
        val prefs = Prefs(ctx)
        if (!prefs.openingNotify || System.currentTimeMillis() - prefs.openingCheckedAt < 30 * 60_000L) return
        try { check(ctx) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { Journal.log("accès libre : " + e.message) }
    }

    private fun show(ctx: Context, n: OpeningNotice, last: Boolean): Boolean {
        val title = (if (last) n.lastTitle else n.title) ?: return false
        val text = (if (last) n.lastMessage else n.message) ?: return false
        val tv = ctx.isTv()
        // Les télés n'affichent pas toujours les notifications : un message à l'écran en plus.
        if (tv) Handler(Looper.getMainLooper()).post { Toast.makeText(ctx, if (last) "$title. $text" else "$title" + (n.untilText?.let { "\nJusqu'au $it" } ?: ""), Toast.LENGTH_LONG).show() }
        val allowed = (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(ctx).areNotificationsEnabled()
        // Refusées sur un téléphone : on garde l'annonce pour quand elles seront permises.
        if (!allowed) return tv
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Seeduction TV ouvert à tous", NotificationManager.IMPORTANCE_HIGH).apply { description = "Quand un freeleech ou un événement ouvre Seeduction TV." })
        }
        val open = Intent(ctx, VodHomeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pi = PendingIntent.getActivity(ctx, NOTIF_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val builder = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_tv)
            .setColor(Color.parseColor("#E8B84B"))
            .setContentTitle(title)
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_PROMO)
            .setContentIntent(pi).setAutoCancel(true)
            .addAction(R.drawable.ic_play, "Choisir un film", pi)
        n.until?.let { builder.setTimeoutAfter((it - System.currentTimeMillis()).coerceAtLeast(60_000L)) }
        val banner = if (last) null else try { openingBanner(ctx, n) } catch (e: Exception) { Journal.log("accès libre : bannière, " + e.message); null }
        if (banner != null) {
            builder.setLargeIcon(Fx.logo(ctx))
            builder.setStyle(NotificationCompat.BigPictureStyle().bigPicture(banner).bigLargeIcon(null as Bitmap?).setBigContentTitle(title).setSummaryText(text))
        } else builder.setStyle(NotificationCompat.BigTextStyle().bigText(text))
        return try {
            NotificationManagerCompat.from(ctx).notify(NOTIF_ID, builder.build())
            Journal.log("accès libre annoncé")
            true
        } catch (_: SecurityException) { tv }
    }
}

/** La bannière de la notification : fond de nuit, halo, la graine, l'événement et jusqu'à quand. Dessinée sur place, rien à télécharger. */
fun openingBanner(ctx: Context, n: OpeningNotice): Bitmap {
    val w = 1024
    val h = 512
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    p.shader = LinearGradient(0f, 0f, w.toFloat(), h.toFloat(), intArrayOf(Color.parseColor("#0B1224"), Color.parseColor("#0E2A22"), Color.parseColor("#1B1433")), null, Shader.TileMode.CLAMP)
    c.drawRect(0f, 0f, w.toFloat(), h.toFloat(), p)
    p.shader = RadialGradient(860f, 150f, 360f, Fx.alpha(Color.parseColor("#E8B84B"), 0.45f), Color.TRANSPARENT, Shader.TileMode.CLAMP)
    c.drawRect(0f, 0f, w.toFloat(), h.toFloat(), p)
    p.shader = null
    // des éclats, toujours aux mêmes places
    for (i in 0 until 46) {
        p.color = Fx.alpha(if (i % 3 == 0) Fx.EMERALD else Fx.GOLD_LIGHT, 0.25f + (i % 5) * 0.12f)
        c.drawCircle(((i * 211 + 37) % w).toFloat(), ((i * 137 + 59) % h).toFloat(), 1.5f + (i % 4), p)
    }
    c.drawBitmap(Fx.logo(ctx), null, RectF(56f, 48f, 168f, 160f), Paint(Paint.FILTER_BITMAP_FLAG))
    p.typeface = Typeface.DEFAULT_BOLD
    p.color = Fx.GOLD_LIGHT; p.textSize = 34f; p.letterSpacing = 0.18f
    c.drawText("SEEDUCTION TV", 192f, 118f, p)
    p.letterSpacing = 0f
    // l'icône de l'événement, en grand à droite
    p.textSize = 190f; p.textAlign = Paint.Align.RIGHT; p.color = Color.WHITE
    c.drawText(n.icon ?: "🎬", w - 56f, 235f, p)
    p.textAlign = Paint.Align.LEFT

    fun fitted(text: String, size: Float, max: Float, x: Float, y: Float) {
        p.textSize = size
        val width = p.measureText(text)
        if (width > max) p.textSize = size * max / width
        c.drawText(text, x, y, p)
    }
    p.color = Color.WHITE
    fitted(n.name ?: "Accès libre", 58f, 660f, 56f, 270f)
    p.color = Color.parseColor("#E8B84B")
    fitted("C'est ouvert pour toi !", 82f, w - 112f, 56f, 362f)
    p.color = Fx.alpha(Color.WHITE, 0.92f); p.typeface = Typeface.DEFAULT
    fitted(n.untilText?.let { "Jusqu'au $it" } ?: "Pour un temps limité", 40f, w - 112f, 56f, 440f)
    p.color = Fx.EMERALD
    c.drawRoundRect(RectF(56f, 472f, 296f, 480f), 4f, 4f, p)
    return bmp
}

/** L'alarme du prochain regard. */
class OpeningReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Journal.init(context)
        val app = context.applicationContext
        val pending = goAsync()
        AppScope.scope.launch {
            try { Opening.check(app, force = true, timeoutMs = 6000) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { Journal.log("accès libre : " + e.message) }
            finally { pending.finish() }
        }
    }
}
