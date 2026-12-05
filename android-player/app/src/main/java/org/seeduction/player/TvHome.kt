package org.seeduction.player

import android.annotation.SuppressLint
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import androidx.tvprovider.media.tv.Channel
import androidx.tvprovider.media.tv.ChannelLogoUtils
import androidx.tvprovider.media.tv.PreviewProgram
import androidx.tvprovider.media.tv.TvContractCompat
import androidx.tvprovider.media.tv.WatchNextProgram
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * L'accueil de la télé (Google TV, Android TV) : ce que le membre a commencé va dans « Continuer à regarder », et les nouveautés dans une rangée
 * « Seeduction TV ». La télé décide de ce qu'elle affiche (tous les appareils ne montrent pas ces rangées). Jamais rien de la section XXX.
 */

/** Une carte « Continuer à regarder » : `next` = l'épisode suivant, pas encore commencé. */
data class TvWatch(
    val torrentId: String, val fileIndex: Int, val title: String, val art: String?, val wide: Boolean,
    val next: Boolean, val positionMs: Long, val durationMs: Long, val season: Int?, val episode: Int?,
) {
    val key: String get() = "t:$torrentId:$fileIndex"
}

/** Une carte de la rangée « Seeduction TV » : ouvre la fiche du titre. */
data class TvNew(val titleId: String, val title: String, val art: String?, val series: Boolean, val year: Int?, val description: String) {
    val key: String get() = "v:$titleId"
}

private const val DEFAULT_DURATION_MS = 100 * 60_000L

fun tvWatchEntries(items: List<VodItem>): List<TvWatch> = items.filter { !it.adult && it.playTorrentId != null }.take(10).map { item ->
    val percent = item.percent?.coerceIn(1, 99)
    // Le site donne le pourcentage vu et les minutes restantes : la durée s'en déduit.
    val duration = if (percent != null && item.remainingMin != null) item.remainingMin * 60_000L * 100 / (100 - percent) else DEFAULT_DURATION_MS
    val episode = item.epLabel?.let { Regex("""S(\d+):E(\d+)""").find(it) }
    TvWatch(
        item.playTorrentId!!, item.playFileIndex, item.title, item.backdrop ?: item.cover, wide = item.backdrop != null,
        next = percent == null, positionMs = if (percent == null) 0 else duration * percent / 100, durationMs = duration,
        season = episode?.groupValues?.get(1)?.toIntOrNull(), episode = episode?.groupValues?.get(2)?.toIntOrNull(),
    )
}

fun tvNewEntries(items: List<VodItem>): List<TvNew> = items.filter { !it.adult && it.type != "saga" && it.cover != null }.take(20).map {
    TvNew(it.id, it.title, it.cover, it.kind == "serie", it.year, it.synopsis ?: it.genres.joinToString(" • "))
}

/** Après une lecture : ce qu'on fait de la carte. Moins d'une minute : rien ; presque fini : on la retire ; sinon on garde la position. */
enum class TvAfter { NOTHING, REMOVE, KEEP }

fun tvAfterPlayback(positionMs: Long, durationMs: Long): TvAfter = when {
    durationMs <= 0 || positionMs < 60_000 -> TvAfter.NOTHING
    positionMs >= durationMs * 92 / 100 -> TvAfter.REMOVE
    else -> TvAfter.KEEP
}

/** La ligne des Paramètres : ce que la télé a gardé après l'envoi, et si elle accepte d'afficher la rangée. */
fun tvStatusText(fresh: Int, rowAllowed: Boolean, watch: Int): String {
    if (fresh == 0 && watch == 0) return "La télé n'a rien gardé."
    val row = when {
        fresh == 0 -> "aucune nouveauté"
        rowAllowed -> "$fresh nouveauté(s)"
        else -> "$fresh nouveauté(s) (rangée non autorisée par la télé)"
    }
    return "Reçu par la télé : $row, $watch titre(s) à reprendre."
}

@SuppressLint("RestrictedApi")
object TvHome {
    private const val CHANNEL_KEY = "seeduction"

    /** Seulement une télé avec Android 8 ou plus. */
    fun supported(ctx: Context): Boolean = Build.VERSION.SDK_INT >= 26 && ctx.isTv()

    private fun wanted(ctx: Context): Boolean = supported(ctx) && Prefs(ctx).let { it.tvHome && it.vodToken != null }

    /** L'accueil du catalogue vient d'être chargé : les deux rangées le suivent. */
    fun sync(ctx: Context, home: VodHome) {
        val app = ctx.applicationContext
        if (!wanted(app)) return
        val watch = tvWatchEntries(home.rails.firstOrNull { it.id == "continue" }?.items ?: emptyList())
        val fresh = tvNewEntries(home.rails.firstOrNull { it.id == "new" }?.items ?: emptyList())
        run(app) {
            syncWatch(app, watch)
            syncChannel(app, fresh)
            report(app)
        }
    }

    /** Une lecture du catalogue s'arrête : sa carte suit sans redemander tout l'accueil au site. */
    fun playbackStopped(ctx: Context, torrentId: String, fileIndex: Int, title: String, cover: String?, positionMs: Long, durationMs: Long) {
        val app = ctx.applicationContext
        if (!wanted(app)) return
        val after = tvAfterPlayback(positionMs, durationMs)
        if (after == TvAfter.NOTHING) return
        run(app) {
            val key = "t:$torrentId:$fileIndex"
            val old = watchRows(app).firstOrNull { it.internalProviderId == key }
            // Une carte écartée par le membre revient s'il regarde le titre de nouveau.
            val hidden = old != null && !old.isBrowsable
            if (after == TvAfter.REMOVE) { if (old != null) deleteWatch(app, old.id); return@run }
            val entry = TvWatch(torrentId, fileIndex, old?.title ?: title.ifEmpty { "Seeduction TV" }, old?.posterArtUri?.toString() ?: cover,
                wide = old?.posterArtAspectRatio == TvContractCompat.PreviewPrograms.ASPECT_RATIO_16_9, next = false, positionMs = positionMs, durationMs = durationMs,
                season = old?.seasonNumber?.toIntOrNull(), episode = old?.episodeNumber?.toIntOrNull())
            val values = watchProgram(app, entry, System.currentTimeMillis()).toContentValues()
            if (old != null && !hidden) app.contentResolver.update(TvContractCompat.buildWatchNextProgramUri(old.id), values, null, null)
            else {
                if (old != null) deleteWatch(app, old.id)
                app.contentResolver.insert(TvContractCompat.WatchNextPrograms.CONTENT_URI, values)
            }
        }
    }

    /** Déconnexion, ou réglage coupé : tout est retiré de l'accueil de la télé. */
    fun clear(ctx: Context) {
        val app = ctx.applicationContext
        if (!supported(app)) return
        run(app) {
            watchRows(app).forEach { deleteWatch(app, it.id) }
            val id = Prefs(app).tvChannelId
            if (id > 0) app.contentResolver.delete(TvContractCompat.buildChannelUri(id), null, null)
            Prefs(app).tvChannelId = 0
            Prefs(app).tvStatus = ""
        }
    }

    private val lock = Any()

    /** Hors de l'écran, l'un après l'autre ; une télé sans ces rangées ne doit rien casser. */
    private fun run(app: Context, block: () -> Unit) {
        AppScope.scope.launch(Dispatchers.IO) {
            synchronized(lock) {
                try { block() }
                catch (e: Exception) {
                    Prefs(app).tvStatus = "La télé a refusé l'envoi : " + e.message
                    Journal.log("accueil de la télé : " + e.message)
                }
            }
        }
    }

    /** Relit ce que la télé a réellement gardé, pour le journal et les Paramètres. */
    private fun report(app: Context) {
        val id = Prefs(app).tvChannelId
        val allowed = id > 0 && app.contentResolver.query(TvContractCompat.buildChannelUri(id), null, null, null, null)
            ?.use { it.moveToFirst() && Channel.fromCursor(it).isBrowsable } == true
        var fresh = 0
        if (id > 0) app.contentResolver.query(TvContractCompat.PreviewPrograms.CONTENT_URI, null, null, null, null)?.use { c ->
            while (c.moveToNext()) if (PreviewProgram.fromCursor(c).channelId == id) fresh++
        }
        val status = tvStatusText(fresh, allowed, watchRows(app).size)
        Prefs(app).tvStatus = status
        Journal.log("accueil de la télé : $status")
    }

    private fun art(url: String?, maxWidth: Int): Uri? = url?.let { Uri.parse(Images.sized(it, maxWidth)) }

    private fun open(app: Context, action: String): Intent = Intent(app, VodHomeActivity::class.java).setAction(action)

    private fun uriOf(i: Intent): Uri = Uri.parse(i.toUri(Intent.URI_INTENT_SCHEME))

    // ------------------------------------------------------------------ « Continuer à regarder »

    /** La télé ne rend à une application que ses propres cartes. */
    @RequiresApi(26)
    private fun watchRowsQuery(app: Context): List<WatchNextProgram> {
        val out = mutableListOf<WatchNextProgram>()
        app.contentResolver.query(TvContractCompat.WatchNextPrograms.CONTENT_URI, null, null, null, null)?.use { c ->
            while (c.moveToNext()) out.add(WatchNextProgram.fromCursor(c))
        }
        return out
    }

    private fun watchRows(app: Context): List<WatchNextProgram> = if (Build.VERSION.SDK_INT >= 26) watchRowsQuery(app) else emptyList()

    private fun deleteWatch(app: Context, id: Long) { app.contentResolver.delete(TvContractCompat.buildWatchNextProgramUri(id), null, null) }

    private fun watchProgram(app: Context, e: TvWatch, engagedAt: Long): WatchNextProgram {
        val b = WatchNextProgram.Builder()
        b.setWatchNextType(if (e.next) TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_NEXT else TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
            .setLastEngagementTimeUtcMillis(engagedAt)
            .setType(if (e.season != null) TvContractCompat.PreviewPrograms.TYPE_TV_EPISODE else TvContractCompat.PreviewPrograms.TYPE_MOVIE)
            .setTitle(e.title)
            .setInternalProviderId(e.key)
            .setDurationMillis(e.durationMs.coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
            .setLastPlaybackPositionMillis(e.positionMs.coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
            .setIntentUri(uriOf(open(app, "org.seeduction.player.TV_PLAY")
                .putExtra(VodHomeActivity.EXTRA_PLAY_TORRENT, e.torrentId).putExtra(VodHomeActivity.EXTRA_PLAY_FILE, e.fileIndex).putExtra(VodHomeActivity.EXTRA_PLAY_TITLE, e.title)))
        art(e.art, if (e.wide) 1680 else 840)?.let {
            b.setPosterArtUri(it).setPosterArtAspectRatio(if (e.wide) TvContractCompat.PreviewPrograms.ASPECT_RATIO_16_9 else TvContractCompat.PreviewPrograms.ASPECT_RATIO_2_3)
        }
        if (e.season != null) b.setSeasonNumber(e.season)
        if (e.episode != null) b.setEpisodeNumber(e.episode)
        return b.build()
    }

    private fun syncWatch(app: Context, entries: List<TvWatch>) {
        val rows = watchRows(app).associateBy { it.internalProviderId }
        val keys = entries.map { it.key }.toSet()
        rows.filterKeys { it !in keys }.values.forEach { deleteWatch(app, it.id) }
        val now = System.currentTimeMillis()
        entries.forEachIndexed { index, e ->
            val old = rows[e.key]
            // Une position qui n'a pas bougé garde sa place : sinon nos titres repasseraient devant ceux des autres applications à chaque ouverture.
            val moved = old == null || kotlin.math.abs(old.lastPlaybackPositionMillis - e.positionMs) > e.durationMs / 50
            if (old != null && !moved) return@forEachIndexed
            val values = watchProgram(app, e, if (old == null) now - index * 60_000L else now).toContentValues()
            if (old != null && old.isBrowsable) app.contentResolver.update(TvContractCompat.buildWatchNextProgramUri(old.id), values, null, null)
            else {
                if (old != null) deleteWatch(app, old.id)
                app.contentResolver.insert(TvContractCompat.WatchNextPrograms.CONTENT_URI, values)
            }
        }
    }

    // ------------------------------------------------------------------ la rangée « Seeduction TV »

    private fun channelExists(app: Context, id: Long): Boolean = id > 0 &&
        app.contentResolver.query(TvContractCompat.buildChannelUri(id), null, null, null, null)?.use { it.moveToFirst() } == true

    private fun channelId(app: Context): Long? {
        val prefs = Prefs(app)
        if (channelExists(app, prefs.tvChannelId)) return prefs.tvChannelId
        val channel = Channel.Builder()
            .setType(TvContractCompat.Channels.TYPE_PREVIEW)
            .setDisplayName("Seeduction TV")
            .setInternalProviderId(CHANNEL_KEY)
            .setAppLinkIntentUri(uriOf(open(app, Intent.ACTION_MAIN)))
            .build()
        val uri = app.contentResolver.insert(TvContractCompat.Channels.CONTENT_URI, channel.toContentValues()) ?: return null
        val id = ContentUris.parseId(uri)
        ChannelLogoUtils.storeChannelLogo(app, id, logo(app))
        // La première rangée d'une application est affichée d'office par la télé.
        TvContractCompat.requestChannelBrowsable(app, id)
        prefs.tvChannelId = id
        return id
    }

    private fun logo(app: Context): Bitmap {
        val bmp = Bitmap.createBitmap(160, 160, Bitmap.Config.ARGB_8888)
        val d = ContextCompat.getDrawable(app, R.mipmap.ic_launcher)!!
        d.setBounds(0, 0, 160, 160)
        d.draw(Canvas(bmp))
        return bmp
    }

    private fun syncChannel(app: Context, entries: List<TvNew>) {
        // Une liste vide (site en panne partielle) ne vide pas la rangée.
        if (entries.isEmpty()) return
        val channel = channelId(app) ?: return
        val rows = mutableListOf<PreviewProgram>()
        app.contentResolver.query(TvContractCompat.PreviewPrograms.CONTENT_URI, null, null, null, null)?.use { c ->
            while (c.moveToNext()) rows.add(PreviewProgram.fromCursor(c))
        }
        val mine = rows.filter { it.channelId == channel }.associateBy { it.internalProviderId }
        val keys = entries.map { it.key }.toSet()
        mine.filterKeys { it !in keys }.values.forEach { app.contentResolver.delete(TvContractCompat.buildPreviewProgramUri(it.id), null, null) }
        entries.forEachIndexed { index, e ->
            val old = mine[e.key]
            val weight = entries.size - index
            if (old != null && old.weight == weight && old.title == e.title) return@forEachIndexed
            val b = PreviewProgram.Builder()
            b.setChannelId(channel)
                .setWeight(weight)
                .setType(if (e.series) TvContractCompat.PreviewPrograms.TYPE_TV_SERIES else TvContractCompat.PreviewPrograms.TYPE_MOVIE)
                .setTitle(e.title)
                .setDescription(e.description)
                .setInternalProviderId(e.key)
                .setIntentUri(uriOf(open(app, "org.seeduction.player.TV_TITLE").putExtra(VodHomeActivity.EXTRA_OPEN_TITLE, e.titleId)))
            art(e.art, 840)?.let { b.setPosterArtUri(it).setPosterArtAspectRatio(TvContractCompat.PreviewPrograms.ASPECT_RATIO_2_3) }
            e.year?.let { b.setReleaseDate(it.toString()) }
            val values = b.build().toContentValues()
            if (old != null) app.contentResolver.update(TvContractCompat.buildPreviewProgramUri(old.id), values, null, null)
            else app.contentResolver.insert(TvContractCompat.PreviewPrograms.CONTENT_URI, values)
        }
    }
}
