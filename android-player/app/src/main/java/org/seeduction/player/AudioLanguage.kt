package org.seeduction.player

private val QUEBEC = Regex("\\bvfq\\b|qu[ée]bec|qu[ée]b[ée]cois|canad|\\bfr[-_]ca\\b")
private val FRANCE = Regex("\\bvff\\b|truefrench|\\bfr[-_]fr\\b|\\bfrance\\b")
private val INTERNATIONAL = Regex("\\bvfi\\b|international")
private val FRENCH = Regex("fran[cç]ais|french|\\bfr[ae]?\\b|\\bvf2?\\b")
private val ORIGINAL = Regex("english|anglais|\\beng\\b|original|\\bvo\\b")

/** La langue d'une piste audio d'après son nom : « vfq », « vff », « vfi », « fr » (français sans précision), « vo », ou rien. */
fun trackLanguage(name: String?): String? {
    val s = name?.lowercase() ?: return null
    return when {
        QUEBEC.containsMatchIn(s) -> "vfq"
        FRANCE.containsMatchIn(s) -> "vff"
        INTERNATIONAL.containsMatchIn(s) -> "vfi"
        FRENCH.containsMatchIn(s) -> "fr"
        ORIGINAL.containsMatchIn(s) -> "vo"
        else -> null
    }
}

/**
 * La piste à choisir selon la préférence des Paramètres (rang dans `names`), ou null pour laisser celle du fichier.
 * En français : la variante demandée, sinon un français sans précision, sinon un autre français.
 */
fun preferredTrack(names: List<String?>, pref: String): Int? {
    if (pref == "auto") return null
    val found = names.map { trackLanguage(it) }
    val wanted = if (pref == "vo") listOf("vo") else listOf(pref, "fr", "vff", "vfi", "vfq")
    return wanted.firstNotNullOfOrNull { w -> found.indexOf(w).takeIf { it >= 0 } }
}
