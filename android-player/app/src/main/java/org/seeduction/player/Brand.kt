package org.seeduction.player

import android.animation.ObjectAnimator
import android.animation.StateListAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.graphics.drawable.Drawable
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.PI
import kotlin.math.sin

/**
 * La signature visuelle de Seeduction TV : la fleur de lys or et émeraude du site, des « graines » de lumière qui montent, des lueurs et des reflets.
 * Tout est dessiné par l'application (aucune bibliothèque) et ne s'anime que lorsque c'est réellement à l'écran.
 */
object Fx {
    val EMERALD = Color.parseColor("#22C55E")
    val EMERALD_DEEP = Color.parseColor("#0E5C33")
    val GOLD_LIGHT = Color.parseColor("#FFF1BF")
    private var logo: Bitmap? = null

    fun logo(c: Context): Bitmap = logo ?: BitmapFactory.decodeResource(c.resources, R.drawable.seed_logo).also { logo = it }

    fun alpha(color: Int, a: Float): Int = Color.argb((a.coerceIn(0f, 1f) * 255).toInt(), Color.red(color), Color.green(color), Color.blue(color))
}

/** Des points de lumière qui montent doucement, comme des graines : fond de l'intro et halo des chargements. */
private class Sparks(private val count: Int) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    private fun noise(i: Int, k: Int): Float {
        val v = sin(i * 12.9898 + k * 78.233) * 43758.5453
        return (v - kotlin.math.floor(v)).toFloat()
    }

    fun draw(canvas: Canvas, w: Float, h: Float, seconds: Float, radius: Float) {
        for (i in 0 until count) {
            val speed = 0.05f + noise(i, 1) * 0.11f
            val p = (noise(i, 2) + seconds * speed) % 1f
            val x = noise(i, 3) * w + sin(seconds * (0.6f + noise(i, 4)) + i) * radius * 4f
            val y = h * (1f - p)
            val fade = sin(p * PI).toFloat()
            val color = if (i % 4 == 0) Fx.EMERALD else Ui.GOLD2
            val r = radius * (0.5f + noise(i, 5))
            paint.color = Fx.alpha(color, fade * 0.18f); canvas.drawCircle(x, y, r * 3f, paint)
            paint.color = Fx.alpha(color, fade * 0.85f); canvas.drawCircle(x, y, r, paint)
        }
    }
}

/**
 * Le logo vivant : il respire, un halo or et émeraude bat derrière lui, un anneau de lumière tourne autour et un reflet le traverse.
 * `ring` : anneau tournant (chargements) ; `sparks` : nombre de graines de lumière autour.
 */
class SeedLogoView(context: Context, attrs: android.util.AttributeSet?) : View(context, attrs) {
    constructor(context: Context, ring: Boolean = true, sparks: Int = 0) : this(context, null as android.util.AttributeSet?) { this.ring = ring; particles = if (sparks > 0) Sparks(sparks) else null }

    private var ring = true
    private val bmp = Fx.logo(context)
    private val bits = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val halo = Paint(Paint.ANTI_ALIAS_FLAG)
    private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private val shine = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_ATOP) }
    private var particles: Sparks? = null
    private val dst = RectF()
    private val oval = RectF()
    private val matrixShine = Matrix()
    private val matrixArc = Matrix()
    private var haloShader: Shader? = null
    private var shineShader: Shader? = null
    private var arcShader: Shader? = null
    private val born = SystemClock.uptimeMillis()

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        val s = minOf(w, h).toFloat()
        if (s <= 0f) return
        haloShader = RadialGradient(w / 2f, h / 2f, s * 0.5f,
            intArrayOf(Fx.alpha(Ui.GOLD2, 0.55f), Fx.alpha(Fx.EMERALD, 0.20f), Color.TRANSPARENT), floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP)
        shineShader = LinearGradient(0f, 0f, s * 0.35f, s * 0.12f,
            intArrayOf(Color.TRANSPARENT, Fx.alpha(Color.WHITE, 0.85f), Color.TRANSPARENT), null, Shader.TileMode.CLAMP)
        arcShader = SweepGradient(w / 2f, h / 2f, intArrayOf(Color.TRANSPARENT, Fx.alpha(Fx.EMERALD, 0.7f), Ui.GOLD2, Color.WHITE, Color.TRANSPARENT), floatArrayOf(0f, 0.45f, 0.82f, 0.98f, 1f))
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat(); val h = height.toFloat()
        val s = minOf(w, h)
        if (s <= 0f) return
        val t = (SystemClock.uptimeMillis() - born) / 1000f
        val cx = w / 2f; val cy = h / 2f
        val beat = (sin(t * 2.6f) + 1f) / 2f

        halo.shader = haloShader
        halo.alpha = (150 + 105 * beat).toInt()
        canvas.drawCircle(cx, cy, s * 0.5f, halo)

        particles?.draw(canvas, w, h, t, s * 0.008f)

        if (ring) {
            val r = s * 0.46f
            oval.set(cx - r, cy - r, cx + r, cy + r)
            matrixArc.setRotate((t * 260f) % 360f, cx, cy)
            arcShader?.setLocalMatrix(matrixArc)
            arc.shader = arcShader
            arc.strokeWidth = s * 0.06f; arc.alpha = 60
            canvas.drawOval(oval, arc)
            arc.strokeWidth = s * 0.018f; arc.alpha = 255
            canvas.drawOval(oval, arc)
        }

        val half = s * (if (ring) 0.31f else 0.40f) * (1f + 0.035f * sin(t * 2.6f))
        dst.set(cx - half, cy - half, cx + half, cy + half)
        val layer = canvas.saveLayer(dst, null)
        canvas.drawBitmap(bmp, null, dst, bits)
        // le reflet traverse le logo toutes les 2,2 secondes, sans jamais déborder de sa silhouette
        val sweep = (t % 2.2f) / 2.2f
        if (sweep < 0.55f) {
            matrixShine.setTranslate(dst.left - s * 0.4f + (dst.width() + s * 0.5f) * (sweep / 0.55f), dst.top)
            shineShader?.setLocalMatrix(matrixShine)
            shine.shader = shineShader
            canvas.drawRect(dst, shine)
        }
        canvas.restoreToCount(layer)

        if (isShown) postInvalidateOnAnimation()
    }
}

/** Le chargement de Seeduction : le logo animé, et ce qu'on attend en dessous. Il apparaît après un court instant pour ne pas clignoter. */
fun Context.seedLoader(text: String? = null, sizeDp: Int = 108): View = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(16), dp(16), dp(16), dp(16))
    addView(SeedLogoView(context, ring = true, sparks = 10), LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp)))
    if (text != null) addView(ShimmerText(context).apply { this.text = text; textSize = 12.5f; typeface = Ui.bold; letterSpacing = 0.14f; isAllCaps = true; gravity = Gravity.CENTER; setPadding(0, dp(8), 0, 0) })
    contentDescription = text ?: "Chargement"
    alpha = 0f
    animate().alpha(1f).setStartDelay(90).setDuration(220).start()
}

/** Un texte or qu'un reflet blanc traverse de temps en temps : la marque et les grands titres. */
open class ShimmerText(context: Context) : TextView(context) {
    private val matrixShine = Matrix()
    private var shader: LinearGradient? = null
    private var shaderWidth = 0

    init { setTextColor(Ui.GOLD2) }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (w <= 0) return
        shaderWidth = w
        shader = LinearGradient(0f, 0f, w * 0.45f, 0f, intArrayOf(Ui.GOLD, Ui.GOLD2, Color.WHITE, Ui.GOLD2, Ui.GOLD), floatArrayOf(0f, 0.3f, 0.5f, 0.7f, 1f), Shader.TileMode.CLAMP)
        paint.shader = shader
    }

    override fun onDraw(canvas: Canvas) {
        val cycle = 3600L
        val phase = SystemClock.uptimeMillis() % cycle
        val moving = phase < 1100L
        matrixShine.setTranslate(if (moving) -shaderWidth * 0.45f + shaderWidth * 1.45f * (phase / 1100f) else -shaderWidth * 0.6f, 0f)
        shader?.setLocalMatrix(matrixShine)
        super.onDraw(canvas)
        if (isShown) { if (moving) postInvalidateOnAnimation() else postInvalidateDelayed(cycle - phase) }
    }
}

/** Le mot « SEEDUCTION », en or avec son reflet. */
fun Context.wordmark(size: Float, spacing: Float = 0.18f): TextView = ShimmerText(this).apply {
    text = "SEEDUCTION"; textSize = size * (if (isTv()) 1.15f else 1f); typeface = Ui.black; letterSpacing = spacing; maxLines = 1; includeFontPadding = false
    setShadowLayer(18f, 0f, 0f, Fx.alpha(Ui.GOLD, 0.6f))
}

/** Fond des écrans : noir profond avec deux lueurs très discrètes, émeraude en haut à gauche et or en haut à droite. */
class AmbientDrawable : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)
    private var left: Shader? = null
    private var right: Shader? = null

    override fun onBoundsChange(bounds: android.graphics.Rect) {
        val w = bounds.width().toFloat()
        if (w <= 0f) return
        left = RadialGradient(0f, 0f, w * 0.75f, Fx.alpha(Fx.EMERALD_DEEP, 0.34f), Color.TRANSPARENT, Shader.TileMode.CLAMP)
        right = RadialGradient(w, bounds.height() * 0.18f, w * 0.6f, Fx.alpha(Ui.GOLD, 0.10f), Color.TRANSPARENT, Shader.TileMode.CLAMP)
    }

    override fun draw(canvas: Canvas) {
        // limité à sa zone : dans un parent qui ne coupe pas ses enfants, drawColor repeindrait aussi ce qui est au-dessus (le titre de l'onglet)
        canvas.save()
        canvas.clipRect(bounds)
        canvas.drawColor(Ui.BG)
        paint.shader = left; canvas.drawRect(bounds, paint)
        paint.shader = right; canvas.drawRect(bounds, paint)
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.OPAQUE
}

/** L'anneau de sélection : filet blanc et or, lueur vers l'intérieur et un reflet qui passe au moment où l'élément est choisi. */
class FocusGlowDrawable(private val radius: Float, private val density: Float) : Drawable() {
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val glow = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val sweep = Paint(Paint.ANTI_ALIAS_FLAG)
    private val box = RectF()
    private val clip = Path()
    private val born = SystemClock.uptimeMillis()
    private val redraw = Runnable { invalidateSelf() }

    override fun draw(canvas: Canvas) {
        val b = bounds
        if (b.isEmpty) return
        for (i in 4 downTo 1) {
            val inset = density * (2f + i * 1.6f)
            box.set(b.left + inset, b.top + inset, b.right - inset, b.bottom - inset)
            glow.strokeWidth = density * 2.4f
            glow.color = Fx.alpha(Ui.GOLD2, 0.22f / i)
            canvas.drawRoundRect(box, radius, radius, glow)
        }
        val half = density * 1.4f
        box.set(b.left + half, b.top + half, b.right - half, b.bottom - half)
        line.strokeWidth = half * 2
        line.shader = LinearGradient(box.left, box.top, box.right, box.bottom, intArrayOf(Color.WHITE, Ui.GOLD2, Ui.GOLD, Color.WHITE), null, Shader.TileMode.CLAMP)
        canvas.drawRoundRect(box, radius, radius, line)

        val p = (SystemClock.uptimeMillis() - born) / 650f
        if (p < 1f) {
            val band = b.width() * 0.5f
            val x = b.left - band + (b.width() + band) * p
            sweep.shader = LinearGradient(x, b.top.toFloat(), x + band, b.top + band * 0.4f, intArrayOf(Color.TRANSPARENT, Fx.alpha(Color.WHITE, 0.30f), Color.TRANSPARENT), null, Shader.TileMode.CLAMP)
            clip.reset(); clip.addRoundRect(box, radius, radius, Path.Direction.CW)
            canvas.save(); canvas.clipPath(clip); canvas.drawRect(box, sweep); canvas.restore()
            scheduleSelf(redraw, SystemClock.uptimeMillis() + 16)
        }
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/** Le bouton principal : or en relief, avec un reflet qui le traverse régulièrement. */
class GoldShineDrawable(private val radius: Float, private val density: Float) : Drawable() {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rim = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val sweep = Paint(Paint.ANTI_ALIAS_FLAG)
    private val box = RectF()
    private val clip = Path()
    private val redraw = Runnable { invalidateSelf() }

    override fun draw(canvas: Canvas) {
        val b = bounds
        if (b.isEmpty) return
        box.set(b)
        fill.shader = LinearGradient(0f, box.top, 0f, box.bottom, intArrayOf(Fx.GOLD_LIGHT, Ui.GOLD2, Ui.GOLD, Color.parseColor("#B8902F")), floatArrayOf(0f, 0.32f, 0.78f, 1f), Shader.TileMode.CLAMP)
        canvas.drawRoundRect(box, radius, radius, fill)
        rim.strokeWidth = density; rim.color = Fx.alpha(Color.WHITE, 0.55f)
        box.inset(density / 2, density / 2)
        canvas.drawRoundRect(box, radius, radius, rim)

        val cycle = 3200L
        val now = SystemClock.uptimeMillis()
        val phase = now % cycle
        unscheduleSelf(redraw)
        if (phase < 800L) {
            val band = b.height() * 1.6f
            val x = b.left - band + (b.width() + band * 2) * (phase / 800f) - band / 2
            sweep.shader = LinearGradient(x, b.top.toFloat(), x + band, b.top + band * 0.35f, intArrayOf(Color.TRANSPARENT, Fx.alpha(Color.WHITE, 0.75f), Color.TRANSPARENT), null, Shader.TileMode.CLAMP)
            clip.reset(); clip.addRoundRect(box, radius, radius, Path.Direction.CW)
            canvas.save(); canvas.clipPath(clip); canvas.drawRect(box, sweep); canvas.restore()
            scheduleSelf(redraw, now + 16)
        } else scheduleSelf(redraw, now + (cycle - phase))
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(colorFilter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/**
 * Sélection et toucher : à la télécommande l'élément choisi grandit, s'entoure de lumière et passe devant les autres ; au doigt il s'enfonce légèrement.
 * `onFocus` : prévenu quand l'élément est choisi ou quitté (la grande image du haut suit l'affiche choisie).
 * `ring` : la partie qui s'entoure de lumière (pour une carte, l'image seule : le titre dessous ne touche pas l'anneau).
 */
fun View.tvFocus(radiusDp: Float = 4f, scale: Float = 1.06f, ring: View = this, onFocus: ((Boolean) -> Unit)? = null) {
    isFocusable = true
    val density = resources.displayMetrics.density
    fun to(value: Float, ms: Long) = android.animation.AnimatorSet().apply {
        playTogether(ObjectAnimator.ofFloat(this@tvFocus, View.SCALE_X, value), ObjectAnimator.ofFloat(this@tvFocus, View.SCALE_Y, value))
        duration = ms; interpolator = if (value > 1f) OvershootInterpolator(1.6f) else DecelerateInterpolator()
    }
    stateListAnimator = StateListAnimator().apply {
        addState(intArrayOf(android.R.attr.state_pressed), to(0.96f, 90))
        addState(intArrayOf(android.R.attr.state_focused), to(scale, 190))
        addState(intArrayOf(), to(1f, 160))
    }
    setOnFocusChangeListener { v, has ->
        ring.foreground = if (has) FocusGlowDrawable(radiusDp * density, density) else null
        v.translationZ = if (has) 8f * density else 0f
        onFocus?.invoke(has)
    }
}

/** Arrivée en douceur : l'élément monte de quelques points en apparaissant. */
fun View.riseIn(delayMs: Long = 0, distanceDp: Int = 18) {
    alpha = 0f; translationY = distanceDp * resources.displayMetrics.density
    animate().alpha(1f).translationY(0f).setStartDelay(delayMs).setDuration(420).setInterpolator(DecelerateInterpolator(1.8f)).start()
}

/** Lent zoom de cinéma sur les grandes images. S'arrête de lui-même quand l'image quitte l'écran. */
fun ImageView.kenBurns() {
    val anims = listOf(View.SCALE_X, View.SCALE_Y).map {
        ObjectAnimator.ofFloat(this, it, 1.02f, 1.10f).apply { duration = 16_000; repeatCount = ObjectAnimator.INFINITE; repeatMode = ObjectAnimator.REVERSE }
    }
    addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(v: View) { anims.forEach { it.start() } }
        override fun onViewDetachedFromWindow(v: View) { anims.forEach { it.cancel() } }
    })
    if (isAttachedToWindow) anims.forEach { it.start() }
}

/** Les graines de lumière qui montent derrière l'intro. */
private class SparkField(context: Context) : View(context) {
    private val sparks = Sparks(46)
    private val born = SystemClock.uptimeMillis()
    override fun onDraw(canvas: Canvas) {
        sparks.draw(canvas, width.toFloat(), height.toFloat(), (SystemClock.uptimeMillis() - born) / 1000f * 1.8f + 3f, resources.displayMetrics.density * 1.6f)
        if (isShown) postInvalidateOnAnimation()
    }
}

/**
 * L'intro au démarrage (environ 2,6 secondes, le catalogue se charge derrière) : les graines de lumière montent, la fleur de lys éclot,
 * « SEEDUCTION » se resserre, un filet d'or se trace. Un toucher ou une touche de la télécommande la passe.
 */
class IntroView(context: Context, private val onDone: () -> Unit) : FrameLayout(context) {
    private var gone = false

    init {
        background = AmbientDrawable()
        isClickable = true; isFocusable = true; elevation = context.dpf(24f)
        setOnClickListener { finish() }
        addView(SparkField(context).apply { alpha = 0f; animate().alpha(1f).setDuration(600).start() }, LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val col = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; clipChildren = false }
        val size = (minOf(context.screenW(), context.screenH()) * 0.56f).toInt()
        val logo = SeedLogoView(context, ring = false, sparks = 14).apply { alpha = 0f; scaleX = 0.4f; scaleY = 0.4f; rotation = -8f }
        col.addView(logo, LinearLayout.LayoutParams(size, size))
        val word = context.wordmark(34f, 0.55f).apply { alpha = 0f; gravity = Gravity.CENTER }
        col.addView(word, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val line = View(context).apply { background = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Color.TRANSPARENT, Fx.EMERALD, Ui.GOLD2, Fx.EMERALD, Color.TRANSPARENT)); scaleX = 0f }
        col.addView(line, LinearLayout.LayoutParams(context.dp(240), context.dp(2)).apply { topMargin = context.dp(14) })
        val tv = context.label("T V", 15f, Ui.TEXT, Ui.black).apply { letterSpacing = 0.5f; alpha = 0f; gravity = Gravity.CENTER; setPadding(0, context.dp(10), 0, 0) }
        col.addView(tv)
        addView(col, LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))

        logo.animate().alpha(1f).scaleX(1f).scaleY(1f).rotation(0f).setStartDelay(150).setDuration(900).setInterpolator(OvershootInterpolator(1.4f)).start()
        word.translationY = context.dpf(14f)
        word.animate().alpha(1f).translationY(0f).setStartDelay(750).setDuration(600).start()
        android.animation.ValueAnimator.ofFloat(0.55f, 0.2f).apply {
            startDelay = 750; duration = 1100; interpolator = DecelerateInterpolator(2f)
            addUpdateListener { word.letterSpacing = it.animatedValue as Float }
            start()
        }
        line.animate().scaleX(1f).setStartDelay(1150).setDuration(650).setInterpolator(DecelerateInterpolator(2f)).start()
        tv.animate().alpha(1f).setStartDelay(1500).setDuration(450).start()
        postDelayed({ finish() }, 2700)
    }

    /** Fondu vers le catalogue (une seule fois). */
    fun finish() {
        if (gone) return
        gone = true
        animate().alpha(0f).scaleX(1.12f).scaleY(1.12f).setDuration(420).withEndAction {
            (parent as? ViewGroup)?.removeView(this)
            onDone()
        }.start()
    }

    companion object {
        /** Une fois par lancement de l'application (pas à chaque retour sur l'écran d'accueil). */
        @Volatile var shown = false
    }
}
