package org.seeduction.player

import android.graphics.Color
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout

/*
 * Les rangées d'écoute de l'accueil : « Continuer à écouter », « Pour toi » et « Populaires au Québec », des balados et des radios mêlés.
 * C'est le site qui les compose ; ici, on les montre et on lance l'écoute.
 */

/** Une carte d'une rangée : un épisode à reprendre, un balado ou une station. `reason` : pourquoi il est proposé. */
class ListenItem(val episode: PodcastEpisode? = null, val show: PodcastShow? = null, val station: RadioStation? = null, val reason: String? = null) {
    val key: String get() = episode?.id ?: show?.id ?: station?.id ?: ""
}

/** `news` : les épisodes sortis depuis la mise en favori du balado. */
class Listening(val resume: List<ListenItem>, val forYou: List<ListenItem>, val popular: List<ListenItem>, val news: List<ListenItem> = emptyList()) {
    val signature: String get() = listOf(news, resume, forYou, popular).joinToString("|") { row -> row.joinToString(",") { it.key } }
}

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT

/** La ligne sous le titre d'une carte. */
fun listenLine(item: ListenItem): String {
    val e = item.episode
    if (e != null) {
        if (item.reason != null && e.position == 0) return "${item.reason} · ${e.showTitle}"
        val left = if (e.duration != null && e.duration > e.position) "reste " + durationLabel(e.duration - e.position) else "commencé"
        return "$left · ${e.showTitle}"
    }
    return item.reason ?: item.station?.let { "Radio · " + (it.city ?: it.genres.firstOrNull() ?: "en direct") } ?: item.show?.author ?: "Balado"
}

fun VodHomeActivity.listenRow(title: String, items: List<ListenItem>): View {
    val act = this
    val tv = isTv()
    val side = dp(if (tv) 48 else 16)
    val size = if (tv) 120 else 112
    val row = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL; clipChildren = false; clipToPadding = false; setPadding(side - dp(6), dp(6), side, dp(6)) }
    for (item in items) {
        val art = FrameLayout(act)
        val name = item.episode?.title ?: item.show?.title ?: item.station?.name ?: continue
        artwork(act, art, item.episode?.image ?: item.show?.image ?: item.station?.logo, item.station?.name ?: item.episode?.showTitle ?: name, size, item.station != null)
        val card = LinearLayout(act).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(6), dp(6), dp(6), dp(6))
            isClickable = true; isFocusable = true
            contentDescription = name + ". " + listenLine(item)
            tvFocus(10f)
            setOnClickListener { listen(item) }
        }
        card.addView(art, LinearLayout.LayoutParams(dp(size), dp(size)))
        card.addView(act.label(name, 12f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END; setPadding(0, dp(5), 0, 0) }, LinearLayout.LayoutParams(dp(size), WRAP))
        card.addView(act.label(listenLine(item), 10.5f, Ui.MUTED).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(dp(size), WRAP))
        row.addView(card, LinearLayout.LayoutParams(WRAP, WRAP).apply { rightMargin = dp(4) })
    }
    return LinearLayout(act).apply {
        orientation = LinearLayout.VERTICAL; clipChildren = false; clipToPadding = false
        addView(act.label(title, if (tv) 14f else 16f, Color.WHITE, Ui.bold).apply { gravity = Gravity.START; setPadding(side, dp(14), side, 0) }, LinearLayout.LayoutParams(MATCH, WRAP))
        addView(HorizontalScrollView(act).apply { isHorizontalScrollBarEnabled = false; clipChildren = false; clipToPadding = false; addView(row) }, LinearLayout.LayoutParams(MATCH, WRAP))
    }
}
