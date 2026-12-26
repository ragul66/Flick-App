package com.Pocket

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Process
import android.util.Log
import androidx.annotation.RequiresApi
import com.oney.WebRTCModule.WebRTCModuleOptions.ScreenAudioBytesProvider
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * The movie's sound while the screen is shared. The call asks for a small piece (10 ms) each time it
 * has one from the microphone, and mixes the two: both then travel as the call's own encrypted sound.
 *
 * Android gives us only the sound of apps that allow it (most video players do; paid streaming apps
 * usually don't), and never the call itself or Flick's own sounds.
 */
@RequiresApi(Build.VERSION_CODES.Q)
class ScreenSound(private val projection: MediaProjection) : ScreenAudioBytesProvider {
    private companion object {
        const val TAG = "ScreenSound"
        // Small stock, so the sound neither stutters nor falls behind the picture
        const val START_PIECES = 3
        const val MAX_PIECES = 12
        // A little under full volume: room for the voice on top without crackling
        const val LEVEL = 0.75f
    }

    private val lock = Any()
    private val pieces = ArrayDeque<ByteArray>()
    private var pieceBytes = 0
    private var filling = true
    private var thread: Thread? = null
    private var out: ByteBuffer? = null

    @Volatile private var stopped = false

    /** Called on the call's microphone thread, every 10 ms: must answer at once. */
    override fun getScreenAudioBytes(bytesRequested: Int): ByteBuffer? {
        synchronized(lock) {
            if (stopped) return null
            if (bytesRequested != pieceBytes) {
                // First piece, or the call's sound changed (e.g. a headset was plugged in)
                pieceBytes = bytesRequested
                pieces.clear()
                filling = true
                thread?.interrupt()
                thread = Thread({ record(bytesRequested) }, TAG).apply { start() }
            }
            if (filling && pieces.size < START_PIECES) return null
            filling = false
            val piece = pieces.removeFirstOrNull()
            if (piece == null) {
                filling = true
                return null
            }
            val buffer = out?.takeIf { it.capacity() == piece.size } ?: ByteBuffer.allocateDirect(piece.size).also { out = it }
            buffer.clear()
            buffer.put(piece)
            buffer.flip()
            return buffer
        }
    }

    fun stop() {
        synchronized(lock) {
            stopped = true
            thread?.interrupt()
            thread = null
            pieces.clear()
        }
    }

    private fun current(bytes: Int) = synchronized(lock) { !stopped && pieceBytes == bytes && thread === Thread.currentThread() }

    @SuppressLint("MissingPermission") // a call has the microphone permission already
    private fun record(bytes: Int) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val rate = bytes / 2 * 100 // 16-bit mono, 10 ms a piece
        var recorder: AudioRecord? = null
        try {
            val heard = AudioPlaybackCaptureConfiguration.Builder(projection)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                .addMatchingUsage(AudioAttributes.USAGE_GAME)
                .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                .build()
            val format = AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(rate)
                .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                .build()
            val smallest = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            recorder = AudioRecord.Builder()
                .setAudioFormat(format)
                .setBufferSizeInBytes(maxOf(smallest, bytes * 4))
                .setAudioPlaybackCaptureConfig(heard)
                .build()
            recorder.startRecording()
            while (current(bytes)) {
                val piece = ByteArray(bytes)
                var filled = 0
                while (filled < bytes) {
                    val n = recorder.read(piece, filled, bytes - filled)
                    if (n <= 0) throw IllegalStateException("read returned $n")
                    filled += n
                }
                soften(piece)
                synchronized(lock) {
                    if (current(bytes)) {
                        pieces.addLast(piece)
                        while (pieces.size > MAX_PIECES) pieces.removeFirst()
                    }
                }
            }
        } catch (e: Exception) {
            // The picture goes on without the sound
            if (!stopped) Log.w(TAG, "No screen sound: ${e.message}")
        } finally {
            try {
                recorder?.stop()
            } catch (_: Exception) {}
            recorder?.release()
        }
    }

    private fun soften(piece: ByteArray) {
        val samples = ByteBuffer.wrap(piece).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
        for (i in 0 until samples.limit()) samples.put(i, (samples.get(i) * LEVEL).toInt().toShort())
    }
}
