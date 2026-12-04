package com.Pocket

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.core.content.IntentCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream

/**
 * Pictures shared to Flick from other apps (the Android share sheet: Gallery, a browser, a sticker
 * app…), so they can be added as stickers or sent to a chat (JS: src/services/shareIntent.js).
 *
 * The manifest lists Flick for ACTION_SEND / ACTION_SEND_MULTIPLE of any image type. When JS asks, the
 * shared pictures are copied into the app's cache (the other app's permission to read them ends
 * soon), made sticker-sized and handed over once; the intent is then marked as handled.
 *
 * Safety: only content:// links from other apps are read (never file:// paths, nor Flick's own
 * provider, so another app can't trick Flick into uploading its private files), only real images
 * (decoded, not trusted by name), at most MAX_ITEMS pictures of at most MAX_BYTES each.
 */
class ShareIntentModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "ShareIntent"

    companion object {
        private const val MAX_ITEMS = 10
        private const val MAX_BYTES = 15L * 1024 * 1024
        private const val STICKER_PX = 512
        // Longest side a shared picture is decoded at (very tall or wide pictures, like long
        // screenshots, are shrunk more while loading, so they fit in memory on any phone)
        private const val MAX_DECODE_PX = 4096
        const val HANDLED = "com.Pocket.SHARE_HANDLED"
    }

    @ReactMethod
    fun getSharedImages(promise: Promise) {
        try {
            val activity = reactContext.currentActivity
            val intent = activity?.intent
            val result = Arguments.createArray()
            if (intent == null || !isImageShare(intent)) {
                promise.resolve(result)
                return
            }
            val uris = sharedUris(intent).take(MAX_ITEMS)
            // Handled once: coming back to the app later doesn't offer the same pictures again
            intent.action = HANDLED
            intent.removeExtra(Intent.EXTRA_STREAM)

            val dir = File(reactContext.cacheDir, "shared_stickers").apply { mkdirs() }
            dir.listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 86_400_000L) it.delete() }
            uris.forEachIndexed { i, uri ->
                val item = copyAsSticker(uri, File(dir, "share_${System.currentTimeMillis()}_$i"))
                if (item != null) result.pushMap(item)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("share_failed", e)
        }
    }

    private fun isImageShare(intent: Intent): Boolean {
        val action = intent.action
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return false
        return intent.type?.startsWith("image/") == true
    }

    private fun sharedUris(intent: Intent): List<Uri> {
        val list = if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) ?: arrayListOf()
        } else {
            listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
        }
        val own = reactContext.packageName
        return list.filter { uri ->
            uri.scheme == "content" && uri.authority?.startsWith(own) != true
        }
    }

    /** Copies one shared picture, then shrinks it to a sticker (PNG keeps see-through parts). */
    private fun copyAsSticker(uri: Uri, base: File): com.facebook.react.bridge.WritableMap? {
        val resolver = reactContext.contentResolver
        val mime = (resolver.getType(uri) ?: "").lowercase()
        val raw = File(base.path + ".src")
        try {
            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(raw).use { out ->
                    val buf = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > MAX_BYTES) return null
                        out.write(buf, 0, n)
                    }
                }
            } ?: return null

            // A real image? (its size is read from the file itself)
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(raw.path, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

            val map = Arguments.createMap()
            if (mime == "image/gif" || bounds.outMimeType == "image/gif") {
                // Kept as it is, so it stays animated where it can be (Flick Web)
                val gif = File(base.path + ".gif")
                raw.renameTo(gif)
                map.putString("uri", Uri.fromFile(gif).toString())
                map.putString("type", "image/gif")
            } else {
                var sample = 1
                while (bounds.outWidth / (sample * 2) >= STICKER_PX && bounds.outHeight / (sample * 2) >= STICKER_PX) sample *= 2
                while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_DECODE_PX) sample *= 2
                val decoded = BitmapFactory.decodeFile(raw.path, BitmapFactory.Options().apply { inSampleSize = sample })
                    ?: return null
                val scale = minOf(1f, STICKER_PX.toFloat() / maxOf(decoded.width, decoded.height))
                val bitmap = if (scale < 1f) {
                    Bitmap.createScaledBitmap(decoded, (decoded.width * scale).toInt().coerceAtLeast(1), (decoded.height * scale).toInt().coerceAtLeast(1), true)
                } else decoded
                val png = bitmap.hasAlpha()
                val out = File(base.path + if (png) ".png" else ".jpg")
                FileOutputStream(out).use { bitmap.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, 92, it) }
                if (bitmap !== decoded) bitmap.recycle()
                decoded.recycle()
                map.putString("uri", Uri.fromFile(out).toString())
                map.putString("type", if (png) "image/png" else "image/jpeg")
            }
            return map
        } catch (e: OutOfMemoryError) {
            return null // too big for this phone's memory: skip this picture rather than crash
        } catch (e: Exception) {
            return null
        } finally {
            if (raw.exists()) raw.delete()
        }
    }
}
