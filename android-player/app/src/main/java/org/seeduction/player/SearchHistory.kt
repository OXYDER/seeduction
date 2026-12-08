package org.seeduction.player

import java.text.Normalizer

/** Minuscules et sans accents : « Éléphant » et « elephant » se retrouvent. */
fun foldSearch(s: String): String = Normalizer.normalize(s.trim().lowercase(), Normalizer.Form.NFD).replace(Regex("[\u0300-\u036f]+"), "")

/** L'historique après une recherche : la plus récente en premier, sans doublon, et sans les débuts de mot qui mènent à elle (« bat » quand on vient de chercher « batman »). */
fun updatedHistory(old: List<String>, query: String, max: Int = 10): List<String> {
    val q = query.trim().replace('\n', ' ')
    if (q.length < 2) return old
    val f = foldSearch(q)
    return (listOf(q) + old.filter { val o = foldSearch(it); o != f && !f.startsWith(o) }).take(max)
}

/** Un choix proposé sous la barre de recherche : une recherche déjà faite (`recent`) ou un titre du catalogue. */
class SearchChoice(val text: String, val recent: Boolean)

/**
 * Les choix selon ce qui est tapé : rien de tapé → les recherches récentes ; sinon d'abord les recherches récentes qui contiennent les lettres tapées (3 au plus),
 * puis les titres trouvés par le site (ceux qui contiennent les lettres tapées, sinon les premiers trouvés). Jamais deux fois le même, jamais ce qui est déjà tapé tel quel.
 */
fun searchChoices(typed: String, history: List<String>, titles: List<String>, max: Int = 7): List<SearchChoice> {
    val f = foldSearch(typed)
    if (f.isEmpty()) return history.take(max).map { SearchChoice(it, true) }
    val out = ArrayList<SearchChoice>()
    fun add(t: String, recent: Boolean) {
        val k = foldSearch(t)
        if (out.size < max && k != f && out.none { foldSearch(it.text) == k }) out.add(SearchChoice(t, recent))
    }
    history.filter { foldSearch(it).contains(f) }.take(3).forEach { add(it, true) }
    titles.filter { foldSearch(it).contains(f) }.ifEmpty { titles.take(5) }.forEach { add(it, false) }
    return out
}
