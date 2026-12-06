package org.seeduction.player

import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import kotlin.coroutines.cancellation.CancellationException

/**
 * Mise à jour de l'application, le plus simplement possible : au démarrage elle demande au site s'il y a plus récent ; si oui, elle télécharge le fichier
 * elle-même, vérifie qu'il est bien celui publié, et ouvre l'installation d'Android. Il ne reste qu'à toucher « Mettre à jour ».
 * Android demande toujours cette confirmation à l'utilisateur, et refuse un fichier qui ne porte pas la signature de l'application installée.
 */
object Updater {
    /** Une seule vérification par lancement. */
    @Volatile var checked = false

    private fun folder(c: Context) = File(c.cacheDir, "maj")
    fun target(c: Context, version: String) = File(folder(c), "Seeduction.TV.$version.apk")

    /** La version publiée si elle est plus récente que celle-ci, sinon null (et le fichier d'une ancienne mise à jour est effacé). */
    suspend fun available(c: Context): AppRelease? {
        val rel = SiteApi.latestAndroid()
        if (rel != null && Regex("^\\d{1,3}(\\.\\d{1,3}){1,3}$").matches(rel.version) && compareVersions(rel.version, Config.APP_VERSION) > 0) return rel
        withContext(Dispatchers.IO) { folder(c).deleteRecursively() }
        return null
    }

    fun unmetered(c: Context): Boolean = (c.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).let { !it.isActiveNetworkMetered }

    fun canInstall(c: Context): Boolean = Build.VERSION.SDK_INT < 26 || c.packageManager.canRequestPackageInstalls()

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }

    private fun fingerprint(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input -> val buf = ByteArray(1 shl 16); while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) } }
        return hex(md.digest())
    }

    /** Télécharge la mise à jour ; une coupure de réseau en cours de route relance le téléchargement, jusqu'à trois essais. */
    suspend fun download(c: Context, rel: AppRelease, progress: (Int) -> Unit): File {
        var attempt = 1
        while (true) {
            try {
                return downloadOnce(c, rel, progress)
            } catch (e: CancellationException) {
                throw e
            } catch (e: IOException) {
                if (attempt++ >= 3) throw e
                Journal.log("mise à jour, nouvel essai : " + e.message)
                delay(1500)
            }
        }
    }

    /** Télécharge depuis le site (et lui seul), puis vérifie la taille, l'empreinte publiée et que c'est bien notre application. */
    private suspend fun downloadOnce(c: Context, rel: AppRelease, progress: (Int) -> Unit): File = withContext(Dispatchers.IO) {
        if (!rel.url.startsWith("/") || rel.url.startsWith("//")) throw SiteException("Adresse de mise à jour invalide.")
        // Sans empreinte ni taille publiées, le fichier ne peut pas être vérifié : on refuse plutôt que d'installer à l'aveugle.
        if (rel.sha256.isNullOrBlank() || rel.size <= 0) throw SiteException("La mise à jour n'est pas vérifiable pour l'instant. Réessaie plus tard.")
        val out = target(c, rel.version)
        if (out.isFile && rel.sha256 != null && fingerprint(out).equals(rel.sha256, true)) return@withContext out
        folder(c).deleteRecursively(); folder(c).mkdirs()
        val part = File(folder(c), "telechargement.part")
        val md = MessageDigest.getInstance("SHA-256")
        val connection = SiteApi.open(Config.SITE + rel.url, timeoutMs = 60_000)
        try {
            if (connection.responseCode !in 200..299) throw SiteException("Le fichier de mise à jour est indisponible pour l'instant.")
            var total = 0L
            var shown = -1
            connection.inputStream.use { input ->
                part.outputStream().use { output ->
                    val buf = ByteArray(1 shl 16)
                    while (true) {
                        ensureActive()
                        val n = input.read(buf)
                        if (n < 0) break
                        output.write(buf, 0, n); md.update(buf, 0, n); total += n
                        val pct = if (rel.size > 0) (total * 100 / rel.size).toInt().coerceIn(0, 100) else 0
                        if (pct != shown) { shown = pct; progress(pct) }
                    }
                }
            }
            if ((rel.size > 0 && total != rel.size) || (rel.sha256 != null && !hex(md.digest()).equals(rel.sha256, true))) throw SiteException("Le fichier reçu est incomplet ou abîmé. Réessaie.")
        } finally { connection.disconnect() }
        val info = c.packageManager.getPackageArchiveInfo(part.path, 0)
        if (info == null || info.packageName != c.packageName) throw SiteException("Le fichier reçu n'est pas Seeduction TV.")
        if (!part.renameTo(out)) throw SiteException("Impossible d'enregistrer la mise à jour : vérifie l'espace libre.")
        out
    }

    fun install(c: Context, file: File) {
        val uri = FileProvider.getUriForFile(c, c.packageName + ".maj", file)
        c.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

/**
 * L'écran de mise à jour. En Wi-Fi (ou par câble) le téléchargement commence tout seul ; sur données mobiles, on demande d'abord.
 * « Plus tard » ferme l'écran : il reviendra au prochain démarrage.
 */
fun AppCompatActivity.showUpdate(rel: AppRelease) {
    if (isFinishing || isDestroyed) return
    val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
    var job: Job? = null
    var file: File? = null
    var askedPermission = false

    val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(24), dp(28), dp(24)) }
    col.addView(SeedLogoView(this, ring = true, sparks = 12), LinearLayout.LayoutParams(dp(132), dp(132)))
    col.addView(ShimmerText(this).apply { text = "Nouvelle version " + rel.version; textSize = 22f; typeface = Ui.black; gravity = Gravity.CENTER; setPadding(0, dp(10), 0, dp(6)) })
    val status = label("", 14f, Ui.TEXT, Ui.medium).apply { gravity = Gravity.CENTER }
    col.addView(status)
    rel.notes?.takeIf { it.isNotBlank() }?.let { col.addView(label(it, 12.5f, Ui.MUTED).apply { gravity = Gravity.CENTER; maxLines = 5; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, dp(8), 0, 0) }) }
    val bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; progressTintList = android.content.res.ColorStateList.valueOf(Ui.GOLD); visibility = View.INVISIBLE }
    col.addView(bar, LinearLayout.LayoutParams(minOf(dp(360), screenW() - dp(56)), dp(6)).apply { topMargin = dp(18) })

    val main = pillButton("Mettre à jour", null, true) {}
    val mainText = (main as LinearLayout).getChildAt(main.childCount - 1) as TextView
    col.addView(main, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(18) })
    col.addView(label("Plus tard", 14f, Ui.MUTED, Ui.bold).apply { setPadding(dp(18), dp(12), dp(18), dp(8)); isClickable = true; tvFocus(6f); setOnClickListener { dialog.dismiss() } },
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) })

    fun button(text: String?) {
        if (text == null) { main.visibility = View.GONE; return }
        main.visibility = View.VISIBLE; mainText.text = text
        // à la télécommande, le bouton qui apparaît est déjà choisi : un seul appui sur OK suffit
        if (isTv()) main.post { main.requestFocus() }
    }

    fun install() {
        val apk = file ?: return
        if (!Updater.canInstall(this)) {
            // sur télé, Android ouvre la liste de toutes les applications : il faut dire laquelle activer
            status.text = if (isTv()) "Une seule fois : dans la liste qui s'ouvre, active « Seeduction TV », puis reviens avec la touche Retour."
                else "Une seule fois : autorise Seeduction TV à installer ses mises à jour, puis reviens ici."
            button("Autoriser")
            return
        }
        status.text = "Prête. Choisis « Mettre à jour » (ou « Installer ») sur l'écran d'Android."
        button("Installer")
        try { Updater.install(this, apk) } catch (e: Exception) {
            Journal.log("mise à jour : " + e.message)
            status.text = "Cet appareil ne peut pas lancer l'installation. Installe la nouvelle version avec Downloader (code 3052561)."
            button(null)
        }
    }

    fun download() {
        if (job?.isActive == true) return
        button(null); bar.visibility = View.VISIBLE; bar.progress = 0
        status.text = "Téléchargement…"
        job = lifecycleScope.launch {
            try {
                file = Updater.download(this@showUpdate, rel) { pct -> bar.post { bar.progress = pct; status.text = "Téléchargement… $pct %" } }
                bar.progress = 100
                bar.post { install() }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Journal.log("mise à jour : " + e.message)
                bar.visibility = View.INVISIBLE; status.text = userMessage(e); button("Réessayer")
            }
        }
    }

    main.setOnClickListener {
        when {
            file == null -> download()
            !Updater.canInstall(this) -> {
                askedPermission = true
                try { startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))) } catch (e: Exception) {
                    status.text = "Autorise « Sources inconnues » pour Seeduction TV dans les réglages d'Android, puis reviens ici."
                }
            }
            else -> install()
        }
    }

    dialog.setContentView(ScrollView(this).apply { background = AmbientDrawable(); isFillViewport = true; addView(col) })
    dialog.setOnDismissListener { job?.cancel() }
    dialog.show()
    // au retour des réglages d'Android, l'installation s'enchaîne toute seule
    dialog.window?.decorView?.viewTreeObserver?.addOnWindowFocusChangeListener { focused ->
        if (focused && askedPermission && Updater.canInstall(this)) { askedPermission = false; install() }
    }
    if (Updater.unmetered(this)) download()
    else { status.text = "Pas en Wi-Fi : le fichier pèse " + formatSize(rel.size) + "."; button("Télécharger et installer") }
}

/** Au démarrage : discret si tout est à jour ou si le site ne répond pas. */
fun AppCompatActivity.checkUpdateAtStart() {
    if (Updater.checked) return
    Updater.checked = true
    lifecycleScope.launch {
        try {
            Updater.available(this@checkUpdateAtStart)?.let { showUpdate(it) }
        } catch (e: CancellationException) {
            Updater.checked = false
            throw e
        } catch (e: Exception) {
            Journal.log("recherche de mise à jour : " + e.message)
        }
    }
}
