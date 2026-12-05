package org.seeduction.player

import android.app.Dialog
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import java.io.File

/** Un chapitre du fichier vidéo : son nom et le moment où il commence. */
class Chapter(val name: String, val startMs: Long)

/** « Chapter 03 », un horodatage ou rien du tout : on écrit « Chapitre 3 ». Un vrai titre est gardé. */
fun chapterTitle(raw: String?, index: Int): String {
    val name = raw?.trim().orEmpty()
    val generic = name.isEmpty() || Regex("^(chapter|chapitre|kapitel|capitulo|capítulo)?\\s*\\d+$", RegexOption.IGNORE_CASE).matches(name) || Regex("^\\d{1,2}:\\d{2}(:\\d{2})?([.,]\\d+)?$").matches(name)
    return if (generic) "Chapitre ${index + 1}" else name
}

/** Le chapitre en cours à cette position (-1 : aucun). `starts` est croissant. */
fun chapterIndexAt(starts: List<Long>, posMs: Long): Int = starts.indexOfLast { it <= posMs }

/** Les traits des chapitres posés sur la barre de lecture (le premier, au tout début, n'est pas marqué). */
class ChapterMarks(private val starts: List<Long>, private val lengthMs: Long, private val padStart: Int, private val padEnd: Int, private val density: Float) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#E6FFFFFF") }

    override fun draw(canvas: Canvas) {
        if (lengthMs <= 0) return
        val width = bounds.width() - padStart - padEnd
        if (width <= 0) return
        val mid = bounds.exactCenterY()
        for (s in starts) {
            if (s <= 0 || s >= lengthMs) continue
            val x = padStart + width * (s.toFloat() / lengthMs)
            canvas.drawRect(x - density, mid - 4 * density, x + density, mid + 4 * density, paint)
        }
    }

    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(colorFilter: ColorFilter?) { paint.colorFilter = colorFilter }
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

/**
 * Les images des chapitres : aucune base publique n'en propose, elles sont donc prises dans la vidéo elle-même, quand la lecture passe dans le chapitre,
 * et gardées sur l'appareil pour les prochaines fois. Jamais pour la section XXX.
 */
object ChapterShots {
    private const val KEEP_TITLES = 30

    fun folder(ctx: Context, torrentId: String, fileIndex: Int): File = File(ctx.cacheDir, "chapitres/" + torrentId.filter { it.isLetterOrDigit() || it == '-' } + "-" + fileIndex)
    fun file(folder: File, index: Int): File = File(folder, "$index.jpg")
    fun load(folder: File, index: Int): Bitmap? = file(folder, index).takeIf { it.isFile }?.let { BitmapFactory.decodeFile(it.path) }

    /** Garde les titres regardés le plus récemment, pour ne pas remplir l'appareil. */
    fun prune(ctx: Context) {
        val all = File(ctx.cacheDir, "chapitres").listFiles()?.sortedByDescending { it.lastModified() } ?: return
        all.drop(KEEP_TITLES).forEach { it.deleteRecursively() }
    }

    /** Copie l'image affichée par le lecteur. Sans effet si Android la refuse (certains décodeurs ne le permettent pas). */
    fun capture(surface: SurfaceView, target: File) {
        if (Build.VERSION.SDK_INT < 24 || surface.width <= 0 || surface.height <= 0 || !surface.holder.surface.isValid) return
        val width = 320
        val bitmap = Bitmap.createBitmap(width, (width * surface.height / surface.width).coerceIn(90, 320), Bitmap.Config.ARGB_8888)
        try {
            PixelCopy.request(surface, bitmap, { result ->
                if (result != PixelCopy.SUCCESS) return@request
                try {
                    target.parentFile?.mkdirs()
                    target.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }
                } catch (e: Exception) { Journal.log("image de chapitre : " + e.message) }
            }, Handler(Looper.getMainLooper()))
        } catch (e: IllegalArgumentException) { Journal.log("image de chapitre : " + e.message) }
    }

    fun surfaceIn(view: View): SurfaceView? {
        if (view is SurfaceView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) surfaceIn(view.getChildAt(i))?.let { return it }
        return null
    }
}

/** La carte d'un chapitre : son image (ou son numéro tant qu'elle n'a pas été vue), son nom et son heure. */
fun Context.chapterCard(folder: File?, chapter: Chapter, index: Int, width: Int): LinearLayout {
    val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    val frame = FrameLayout(this).apply { background = roundRect(Ui.SURFACE2, dpf(6f)); clipToOutline = true }
    val height = width * 9 / 16
    val shot = folder?.let { ChapterShots.load(it, index) }
    if (shot != null) frame.addView(ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP; setImageBitmap(shot) }, FrameLayout.LayoutParams(width, height))
    else frame.addView(label("${index + 1}", 22f, Ui.MUTED, Ui.black).apply { gravity = Gravity.CENTER }, FrameLayout.LayoutParams(width, height))
    box.addView(frame, LinearLayout.LayoutParams(width, height))
    box.addView(label(chapter.name, 12.5f, Ui.TEXT, Ui.bold).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(0, dp(5), 0, 0) }, LinearLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT))
    box.addView(label(formatClock(chapter.startMs / 1000), 11.5f, Ui.MUTED))
    return box
}

/** La bande des chapitres, en bas de l'écran : toucher (ou OK) y saute. */
fun Context.showChapterStrip(folder: File?, chapters: List<Chapter>, current: Int, onPick: (Chapter) -> Unit): Dialog {
    val dialog = Dialog(this, android.R.style.Theme_Translucent_NoTitleBar)
    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(18), dp(8), dp(18), dp(8)); clipChildren = false; clipToPadding = false }
    val width = if (isTv()) dp(190) else dp(160)
    var selected: View? = null
    chapters.forEachIndexed { i, c ->
        val card = chapterCard(folder, c, i, width).apply {
            setPadding(dp(6), dp(6), dp(6), dp(6)); isClickable = true; isFocusable = true
            if (i == current) background = roundRect(Color.parseColor("#33E0B84A"), dpf(8f), Ui.GOLD, dp(1))
            setOnClickListener { dialog.dismiss(); onPick(c) }
        }
        card.tvFocus(8f, 1.04f)
        if (i == current) selected = card
        row.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = dp(6) })
    }
    val scroll = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(row); clipChildren = false }
    val panel = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.parseColor("#F206080F")); setPadding(0, dp(14), 0, dp(14)); isClickable = true
        addView(sectionTitle("Chapitres", 13f).apply {}, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(24) })
        addView(scroll)
    }
    val root = FrameLayout(this).apply {
        setOnClickListener { dialog.dismiss() }
        addView(panel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
    }
    dialog.setContentView(root)
    dialog.window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
    dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    dialog.show()
    selected?.post { selected?.let { scroll.scrollTo((it.left - dp(40)).coerceAtLeast(0), 0); it.requestFocus() } }
    return dialog
}
