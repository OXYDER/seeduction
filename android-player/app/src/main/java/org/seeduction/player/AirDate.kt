package org.seeduction.player

private val MONTHS = listOf("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")

/** La date de première diffusion d'un épisode : « 2024-03-01 » -> « 1er mars 2024 » ; null quand elle manque ou n'a pas de sens. */
fun airDateText(iso: String?): String? {
    val (year, month, day) = Regex("""^(\d{4})-(\d{2})-(\d{2})""").find(iso ?: return null)?.destructured ?: return null
    val name = MONTHS.getOrNull(month.toInt() - 1) ?: return null
    val number = day.toInt().takeIf { it in 1..31 } ?: return null
    return (if (number == 1) "1er" else number.toString()) + " " + name + " " + year
}
