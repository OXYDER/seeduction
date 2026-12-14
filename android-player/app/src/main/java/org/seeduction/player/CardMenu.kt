package org.seeduction.player

import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** L'écran qui porte une vue (le contexte d'une affiche peut être emballé par un thème). */
fun Context.host(): AppCompatActivity? = generateSequence(this) { (it as? ContextWrapper)?.baseContext }.filterIsInstance<AppCompatActivity>().firstOrNull()

/** Les choix proposés à l'appui long (OK maintenu à la télécommande). */
fun AppCompatActivity.actionMenu(title: String, actions: List<Pair<String, () -> Unit>>) {
    if (actions.isEmpty()) return
    val dialog = AlertDialog.Builder(this).setTitle(title)
        .setItems(actions.map { it.first }.toTypedArray()) { _, i -> actions[i].second() }
        .setNegativeButton("Annuler", null).show()
    dialog.listView?.requestFocus()
}

/** Une demande au site depuis un menu : un mot quand c'est fait, puis `after` pour rafraîchir ce qui est affiché. */
fun AppCompatActivity.siteAction(done: String, after: () -> Unit, call: suspend () -> Unit) {
    lifecycleScope.launch {
        try {
            call()
            Toast.makeText(this@siteAction, done, Toast.LENGTH_SHORT).show()
            after()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Toast.makeText(this@siteAction, userMessage(e), Toast.LENGTH_LONG).show()
        }
    }
}

/** Ce qu'on peut faire d'une affiche. `rail` : la rangée d'où elle vient (« continue », « mylist »...), `after` : rafraîchir ce qui est affiché. */
fun AppCompatActivity.cardMenu(item: VodItem, rail: String?, after: () -> Unit) {
    // Une saga est une collection de films : on ne peut que l'ouvrir.
    if (item.type == "saga") { actionMenu(item.title, listOf("Voir les films de la saga" to { openItem(item) })); return }
    val token = Prefs(this).vodToken ?: return
    val target = item.playTorrentId ?: item.id
    val index = if (item.playTorrentId != null) item.playFileIndex else null
    val resumeRow = rail == "continue"
    val film = item.kind != "serie"
    val actions = mutableListOf<Pair<String, () -> Unit>>()
    fun ask(label: String, done: String, call: suspend () -> Unit) { actions.add(label to { siteAction(done, after, call) }) }

    fun page(play: Boolean) = startActivity(Intent(this, VodTitleActivity::class.java).putExtra(VodTitleActivity.EXTRA_ID, item.id).putExtra(VodTitleActivity.EXTRA_AUTOPLAY, play))
    // Une carte qui sait quoi lire le lance ; sinon la fiche s'ouvre et lance la lecture (pour une série : le bon épisode).
    if (item.playTorrentId != null) actions.add((if (item.percent != null) "Reprendre" else "Lecture") to { openItem(item) })
    else actions.add((if (item.percent != null && item.percent > 0) "Reprendre" else "Lecture") to { page(true) })
    actions.add((if (film) "Voir la fiche et les versions" else "Voir les épisodes") to { page(false) })
    if (!item.adult) actions.add("Bande-annonce" to { showTrailer(item) })
    // Une série entière ne se marque pas d'un coup : depuis « Continuer à regarder » on marque l'épisode, ailleurs on passe par la fiche.
    if (resumeRow || film) {
        if (!resumeRow && item.seen) ask("Marquer comme non vu", "Marqué comme non vu") { VodApi.markSeen(token, target, index, false); item.seen = false }
        else ask(if (resumeRow && !film) "Marquer l'épisode comme vu" else "Marquer comme vu", "Marqué comme vu") { VodApi.markSeen(token, target, index); item.seen = true }
    }
    if (resumeRow && film && item.percent != null) ask("Retirer de « Continuer à regarder »", "Retiré") { VodApi.markSeen(token, target, index, false) }
    if (rail == "keptepisodes") ask("Retirer des épisodes favoris", "Retiré") { VodApi.setEpisodeFavorite(token, target, index ?: 0, null, null, false) }
    if (rail == "mylist") ask("Retirer de ma liste", "Retiré de ta liste") { VodApi.setList(token, item.id, false) }
    else ask("Ajouter à ma liste", "Ajouté à ta liste") { VodApi.setList(token, item.id, true) }
    actionMenu(item.title, actions)
}

private fun AppCompatActivity.showTrailer(item: VodItem) {
    val token = Prefs(this).vodToken ?: return
    lifecycleScope.launch {
        try {
            val key = VodApi.trailerKey(token, item.id)
            if (key == null) Toast.makeText(this@showTrailer, "Pas de bande-annonce pour ce titre", Toast.LENGTH_SHORT).show()
            else startActivity(Intent(this@showTrailer, TrailerActivity::class.java).putExtra(TrailerActivity.EXTRA_KEY, key).putExtra(TrailerActivity.EXTRA_TITLE, item.title))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Toast.makeText(this@showTrailer, userMessage(e), Toast.LENGTH_LONG).show()
        }
    }
}
