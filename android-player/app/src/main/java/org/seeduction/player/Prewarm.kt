package org.seeduction.player

import android.content.Context
import android.os.Handler
import android.os.Looper

/**
 * Le membre s'arrête sur un titre qu'il a déjà commencé : après un court arrêt, le service prépare la lecture (voir TorrentService.prewarm).
 * Aucune demande au site n'est faite d'ici ; tout reste sur l'appareil.
 */
object Prewarm {
    private const val DWELL_MS = 1200L
    private val handler = Handler(Looper.getMainLooper())
    private var pending: Runnable? = null

    /** `has` : la fiche prend le focus (ou la page s'ouvre) ; sinon l'arrêt est terminé. */
    fun focus(ctx: Context, torrentId: String?, fileIndex: Int, percent: Int?, has: Boolean) {
        pending?.let { handler.removeCallbacks(it) }
        pending = null
        if (!has || torrentId == null) return
        val app = ctx.applicationContext
        val r = Runnable { pending = null; TorrentService.prewarm(app, torrentId, fileIndex, percent) }
        pending = r
        handler.postDelayed(r, DWELL_MS)
    }
}
