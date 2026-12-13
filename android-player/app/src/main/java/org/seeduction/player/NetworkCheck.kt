package org.seeduction.player

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.cancellation.CancellationException

/*
 * Ce que l'application sait de la connexion de l'appareil : par quoi il est relié (câble, Wi-Fi), le temps de réponse de Seeduction, et les qualités
 * qui en découlent.
 *
 * Les mesures passent par le service public de test de vitesse de Cloudflare, jamais par Seeduction : aucune charge pour le serveur du site.
 * Rien d'identifiant n'y est envoyé (ni compte, ni jeton, ni nom de l'application). Elles sont courtes et plafonnées en durée comme en volume.
 */

enum class LinkKind { ETHERNET, WIFI, MOBILE, OTHER, NONE }

/**
 * `portMbps` : vitesse négociée avec le routeur (port réseau ou Wi-Fi), quand l'appareil la communique. `bandGhz` et `bars` (0 à 4) : Wi-Fi seulement.
 */
class LinkInfo(val kind: LinkKind, val vpn: Boolean = false, val portMbps: Int? = null, val bandGhz: String? = null, val bars: Int? = null)

fun linkInfo(ctx: Context): LinkInfo = try {
    val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val active = cm.activeNetwork
    val caps = active?.let { cm.getNetworkCapabilities(it) }
    if (caps == null) LinkInfo(LinkKind.NONE) else {
        val vpn = caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        // Derrière un VPN, le lien réel est celui d'un autre réseau de l'appareil.
        @Suppress("DEPRECATION")
        val all = if (vpn) listOf(caps) + cm.allNetworks.mapNotNull { cm.getNetworkCapabilities(it) } else listOf(caps)
        fun has(transport: Int) = all.any { it.hasTransport(transport) }
        when {
            has(NetworkCapabilities.TRANSPORT_ETHERNET) -> LinkInfo(LinkKind.ETHERNET, vpn, portMbps = ethernetSpeed(cm.getLinkProperties(active)?.interfaceName))
            has(NetworkCapabilities.TRANSPORT_WIFI) -> wifiInfo(ctx, vpn)
            has(NetworkCapabilities.TRANSPORT_CELLULAR) -> LinkInfo(LinkKind.MOBILE, vpn)
            else -> LinkInfo(LinkKind.OTHER, vpn)
        }
    }
} catch (e: Exception) {
    Journal.log("réseau : " + e.message)
    LinkInfo(LinkKind.OTHER)
}

/** Beaucoup d'appareils interdisent cette lecture : on ne l'affiche que quand elle répond. */
private fun ethernetSpeed(iface: String?): Int? = try {
    listOfNotNull(iface?.takeIf { it.startsWith("eth") }, "eth0").firstNotNullOfOrNull { name -> File("/sys/class/net/$name/speed").readText().trim().toIntOrNull()?.takeIf { it > 0 } }
} catch (_: Exception) { null }

@Suppress("DEPRECATION")
private fun wifiInfo(ctx: Context, vpn: Boolean): LinkInfo {
    val info = try { (ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).connectionInfo } catch (_: Exception) { null }
        ?: return LinkInfo(LinkKind.WIFI, vpn)
    val speed = info.linkSpeed.takeIf { it > 0 }
    val band = info.frequency.let { if (it >= 5925) "6" else if (it >= 4900) "5" else if (it >= 2400) "2,4" else null }
    val bars = info.rssi.takeIf { it in -120..-1 }?.let { WifiManager.calculateSignalLevel(it, 5) }
    return LinkInfo(LinkKind.WIFI, vpn, speed, band, bars)
}

/** « Câble réseau (Ethernet) · port à 100 Mbit/s », « Wi-Fi 5 GHz · signal excellent · lien à 433 Mbit/s ». */
fun linkText(link: LinkInfo): String {
    val main = when (link.kind) {
        LinkKind.ETHERNET -> listOfNotNull("Câble réseau (Ethernet)", link.portMbps?.let { "port à " + speedLabel(it) })
        LinkKind.WIFI -> listOfNotNull("Wi-Fi" + (link.bandGhz?.let { " $it GHz" } ?: ""), link.bars?.let { "signal " + signalWord(it) }, link.portMbps?.let { "lien à " + speedLabel(it) })
        LinkKind.MOBILE -> listOf("Données mobiles")
        LinkKind.OTHER -> listOf("Connexion réseau")
        LinkKind.NONE -> listOf("Aucune connexion")
    }
    return (main + listOfNotNull(if (link.vpn) "VPN actif" else null)).joinToString(" · ")
}

private fun speedLabel(mbps: Int) = if (mbps >= 1000) (if (mbps % 1000 == 0) "${mbps / 1000}" else String.format(java.util.Locale.CANADA_FRENCH, "%.1f", mbps / 1000.0)) + " Gbit/s" else "$mbps Mbit/s"

fun signalWord(bars: Int): String = when { bars >= 4 -> "excellent"; bars == 3 -> "bon"; bars == 2 -> "moyen"; else -> "faible" }

enum class Verdict { PERFECT, POSSIBLE, NO }

class QualityVerdict(val quality: String, val verdict: Verdict, val note: String)

/** Ce que permet le débit mesuré, qualité par qualité (les fichiers varient : « possible » dépend du film). */
fun qualityVerdicts(mbps: Float): List<QualityVerdict> = listOf(Triple("4K", 50f, 28f), Triple("1080p", 16f, 8f), Triple("720p", 8f, 4f)).map { (name, great, fair) ->
    when {
        mbps >= great -> QualityVerdict(name, Verdict.PERFECT, "Fluide")
        mbps >= fair -> QualityVerdict(name, Verdict.POSSIBLE, "Selon le film")
        else -> QualityVerdict(name, Verdict.NO, "Trop juste")
    }
}

/** Des conseils concrets, seulement quand la mesure montre qu'ils serviraient. */
fun connectionTips(link: LinkInfo, mbps: Float, pingMs: Int?, screen4k: Boolean): List<String> {
    val tips = mutableListOf<String>()
    val slow = mbps > 0f && mbps < 28f
    if (link.kind == LinkKind.WIFI && link.bandGhz == "2,4" && mbps < 50f) tips.add("Ton Wi-Fi est en 2,4 GHz : le réseau 5 GHz de ton routeur, ou un câble, serait bien plus rapide.")
    else if (link.kind == LinkKind.WIFI && (link.bars ?: 4) <= 2 && slow) tips.add("Le signal Wi-Fi est faible ici : rapproche le routeur, ou branche un câble réseau.")
    if (link.kind == LinkKind.ETHERNET && (link.portMbps == 100 || mbps in 80f..97f)) tips.add("Beaucoup de télés ont un port réseau limité à 100 Mbit/s : en Wi-Fi 5 GHz, tu pourrais aller plus vite.")
    if (link.kind == LinkKind.MOBILE) tips.add("En données mobiles, la vidéo consomme ton forfait : préfère le Wi-Fi quand tu peux.")
    if (link.vpn && slow) tips.add("Un VPN est actif : il peut réduire le débit.")
    if (pingMs != null && pingMs > 200) tips.add("Le temps de réponse est long : les démarrages et les sauts dans la vidéo prendront un peu plus de temps.")
    if (!screen4k && mbps >= 28f) tips.add("Ton écran n'est pas 4K : le 1080p te donnera la même image, plus vite et avec moins d'espace.")
    return tips
}

/** La plus belle qualité à viser : ce que le débit permet sans coupure, sans dépasser ce que l'écran affiche. */
fun idealQuality(mbps: Float, screen4k: Boolean): String {
    val v = qualityVerdicts(mbps).associate { it.quality to it.verdict }
    return when {
        screen4k && v["4K"] == Verdict.PERFECT -> "4K"
        v["1080p"] != Verdict.NO -> "1080p"
        v["720p"] != Verdict.NO -> "720p"
        else -> "SD"
    }
}

/**
 * La version à recommander parmi celles proposées (la plus belle d'abord) : celle du serveur, sauf une 4K sur un écran qui ne l'affiche pas ;
 * la plus belle des autres qui se lit sans coupure la remplace alors. -1 : aucune recommandation.
 */
fun recommendedIndex(qualities: List<String>, fits: List<String>, recommended: List<Boolean>, screen4k: Boolean, languages: List<List<String>> = emptyList()): Int {
    val server = recommended.indexOfFirst { it }
    if (server < 0 || screen4k || qualities[server] != "4K") return server
    // la remplaçante doit offrir le même français que la recommandée du serveur (qui suit la langue préférée)
    val french = languages.getOrNull(server).orEmpty().filter { it.startsWith("Français") }
    val other = qualities.indices.firstOrNull { qualities[it] != "4K" && (fits[it] == "great" || fits[it] == "good") && (french.isEmpty() || languages[it].containsAll(french)) }
    return other ?: server
}

/** L'écran (ou la télé branchée) sait-il afficher de la 4K ? */
@Suppress("DEPRECATION")
fun screenIs4k(ctx: Context): Boolean = try {
    val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as android.view.WindowManager
    val display = (if (Build.VERSION.SDK_INT >= 30) try { ctx.display } catch (_: Exception) { null } else null) ?: wm.defaultDisplay
    display.supportedModes.any { maxOf(it.physicalWidth, it.physicalHeight) >= 3800 }
} catch (_: Exception) { false }

private const val SPEED_URL = "https://speed.cloudflare.com/__down?bytes="
private const val SPEED_CHUNK = 10_000_000

private fun speedConnection(bytes: Int): HttpURLConnection = (URL(SPEED_URL + bytes).openConnection() as HttpURLConnection).apply {
    connectTimeout = 4000; readTimeout = 4000
    useCaches = false
    setRequestProperty("User-Agent", "Mozilla/5.0")
    setRequestProperty("Accept-Encoding", "identity")
}

/** Combien de temps et de données une mesure peut prendre. */
class SpeedBudget(val streams: Int, val maxMs: Long, val maxBytes: Long)

/** `full` : le test de connexion affiché à l'écran ; sinon la remise à jour discrète. En données mobiles, le forfait est ménagé. */
fun speedBudget(full: Boolean, mobile: Boolean): SpeedBudget = when {
    full && mobile -> SpeedBudget(2, 4000, 25_000_000)
    full -> SpeedBudget(2, 5000, 100_000_000)
    mobile -> SpeedBudget(1, 2000, 5_000_000)
    else -> SpeedBudget(1, 2500, 15_000_000)
}

/** Débit descendant en Mbit/s (0 : mesure impossible). `onLive` reçoit le débit qui se précise. */
suspend fun measureSpeed(budget: SpeedBudget, onLive: ((Float) -> Unit)? = null): Float = withContext(Dispatchers.IO) {
    val total = AtomicLong()
    val first = AtomicLong() // instant du premier octet reçu : l'ouverture de la connexion ne compte pas
    val shown = AtomicLong()
    fun mbps() = (total.get() * 8 / ((System.nanoTime() - first.get()) / 1e9).coerceAtLeast(0.05) / 1e6).toFloat()
    val deadline = System.nanoTime() + budget.maxMs * 1_000_000
    fun more() = System.nanoTime() < deadline && total.get() < budget.maxBytes
    coroutineScope {
        repeat(budget.streams) {
            launch {
                val buf = ByteArray(64 * 1024)
                try {
                    while (more()) {
                        val c = speedConnection(SPEED_CHUNK)
                        if (c.responseCode !in 200..299) break
                        c.inputStream.use { ins ->
                            while (more()) {
                                ensureActive()
                                val n = ins.read(buf); if (n < 0) break
                                first.compareAndSet(0, System.nanoTime())
                                total.addAndGet(n.toLong())
                                val now = System.nanoTime()
                                if (onLive != null && now - shown.get() > 250_000_000) { shown.set(now); onLive(mbps()) }
                            }
                        }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Journal.log("débit : " + e.message)
                }
            }
        }
    }
    if (first.get() == 0L || total.get() < 300_000) 0f else mbps()
}

/** Temps de réponse (millisecondes) : quelques petits aller-retour sur la même connexion, on garde la valeur du milieu. Null : injoignable. */
suspend fun measurePing(): Int? = withContext(Dispatchers.IO) {
    val times = mutableListOf<Long>()
    for (i in 0 until 5) {
        ensureActive()
        try {
            val c = speedConnection(0)
            val t0 = System.nanoTime()
            val code = c.responseCode
            val ms = (System.nanoTime() - t0) / 1_000_000
            (if (code in 200..299) c.inputStream else c.errorStream)?.use { it.readBytes() } // la connexion reste ouverte pour la suivante
            if (i > 0) times.add(ms) // la première ouvre la connexion : elle compte plus que l'aller-retour
        } catch (_: Exception) { /* essai suivant */ }
    }
    times.sorted().getOrNull(times.size / 2)?.toInt()
}
