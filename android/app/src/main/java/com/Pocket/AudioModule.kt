package com.Pocket

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.util.Log
import android.Manifest
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream

class AudioModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var mediaRecorder: MediaRecorder? = null
    private var mediaPlayer: MediaPlayer? = null
    private var currentRecordingFile: File? = null
    private var currentRingtone: Ringtone? = null
    private var outgoingToneGenerator: android.media.ToneGenerator? = null
    private var recordingStartTime: Long = 0
    @Volatile private var playbackSpeed: Float = 1.0f

    // Full-Duplex Live Voice Call Audio Engine
    private var callAudioRecord: AudioRecord? = null
    private var callAudioTrack: AudioTrack? = null
    private var callRecordThread: Thread? = null
    @Volatile private var isCallAudioActive: Boolean = false
    @Volatile private var isCallAudioMuted: Boolean = false

    override fun getName(): String = "AudioModule"

    companion object {
        // Voice notes stop by themselves at 10 minutes, the app's limit (src/screens/chat/useVoiceNotes.js
        // MAX_VOICE_NOTE_SECONDS); the few extra seconds let the app's own stop at 10:00 come first.
        // This one also holds while the screen is off and the app's timer is paused.
        private const val MAX_RECORDING_MS = 10 * 60 * 1000 + 3000
        // Safety net under the server's 10 MB limit (10 minutes at 96 kbps is about 7.2 MB)
        private const val MAX_RECORDING_BYTES = 9L * 1024 * 1024
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    // -------------------------------------------------------------------------
    // 1. VOICE RECORDING (Microphone -> .m4a AAC)
    // -------------------------------------------------------------------------
    @ReactMethod
    fun startRecording(promise: Promise) {
        try {
            stopRecordingInternal()
            stopAudioInternal()

            val fileName = "pocket_voice_${System.currentTimeMillis()}.m4a"
            val outputDir = reactContext.cacheDir
            currentRecordingFile = File(outputDir, fileName)

            val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(reactContext)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            // Kept before it's set up, so a failed start below still releases it (and the microphone)
            mediaRecorder = recorder
            recorder.apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioSamplingRate(44100)
                setAudioEncodingBitRate(96000)
                setOutputFile(currentRecordingFile!!.absolutePath)
                // At the limit the recorder stops and closes the file by itself; stopRecording then
                // returns what was recorded
                setMaxDuration(MAX_RECORDING_MS)
                setMaxFileSize(MAX_RECORDING_BYTES)
                prepare()
                start()
            }

            recordingStartTime = System.currentTimeMillis()
            val result = Arguments.createMap().apply {
                putString("filePath", currentRecordingFile!!.absolutePath)
                putString("uri", "file://${currentRecordingFile!!.absolutePath}")
            }
            promise.resolve(result)
        } catch (e: Exception) {
            stopRecordingInternal()
            currentRecordingFile = null
            promise.reject("RECORD_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopRecording(promise: Promise) {
        try {
            if (mediaRecorder == null || currentRecordingFile == null) {
                promise.reject("NOT_RECORDING", "No active recording session found")
                return
            }

            val elapsedMs = Math.min(System.currentTimeMillis() - recordingStartTime, MAX_RECORDING_MS.toLong())
            val durationSeconds = Math.max(1, (elapsedMs / 1000).toInt())

            try {
                mediaRecorder?.stop()
            } catch (_: Exception) {}
            try {
                mediaRecorder?.release()
            } catch (_: Exception) {}
            mediaRecorder = null

            val file = currentRecordingFile
            if (file != null && file.exists() && file.length() > 0) {
                // Read base64 representation for instant upload / fallback (readBytes reads all of
                // it; a single read() may return only part of the file)
                val bytes = file.readBytes()
                val base64Data = Base64.encodeToString(bytes, Base64.NO_WRAP)

                val result = Arguments.createMap().apply {
                    putString("filePath", file.absolutePath)
                    putString("uri", "file://${file.absolutePath}")
                    putInt("duration", durationSeconds)
                    putString("base64", "data:audio/m4a;base64,$base64Data")
                    putDouble("fileSize", file.length().toDouble())
                }
                promise.resolve(result)
            } else {
                promise.reject("EMPTY_RECORDING", "Recorded audio file was empty or not created")
            }
            currentRecordingFile = null
        } catch (e: OutOfMemoryError) {
            // Too big for this phone's memory: refuse it (the app says it wasn't sent) instead of
            // crashing. Error, not Exception, so the catch below wouldn't see it.
            mediaRecorder = null
            currentRecordingFile?.delete()
            currentRecordingFile = null
            promise.reject("TOO_LARGE", "This voice note is too large to send", e)
        } catch (e: Exception) {
            mediaRecorder = null
            currentRecordingFile = null
            promise.reject("STOP_RECORD_ERROR", e.message, e)
        }
    }

    private fun stopRecordingInternal() {
        try {
            mediaRecorder?.stop()
        } catch (_: Exception) {}
        try {
            mediaRecorder?.release()
        } catch (_: Exception) {}
        mediaRecorder = null
    }

    // -------------------------------------------------------------------------
    // 2. AUDIO PLAYBACK (Local File or Remote URL -> Speaker)
    // -------------------------------------------------------------------------
    @ReactMethod
    fun playAudio(uriOrUrl: String, promise: Promise) {
        try {
            stopAudioInternal()

            var targetSource = uriOrUrl.trim()

            // 1. Check for Base64 Data URI or raw base64 payload
            if (targetSource.startsWith("data:audio") || (targetSource.length > 200 && !targetSource.startsWith("http") && !targetSource.startsWith("file:"))) {
                val cleanBase64 = if (targetSource.contains(",")) {
                    targetSource.substringAfter(",")
                } else {
                    targetSource
                }
                val decodedBytes = Base64.decode(cleanBase64, Base64.DEFAULT)
                val tempAudioFile = File(reactContext.cacheDir, "pocket_voice_play_temp.m4a")
                val fos = FileOutputStream(tempAudioFile)
                fos.write(decodedBytes)
                fos.flush()
                fos.close()
                targetSource = tempAudioFile.absolutePath
            } else if (targetSource.startsWith("/uploads/") || targetSource.startsWith("uploads/")) {
                val cleanUploadPath = if (targetSource.startsWith("/")) targetSource else "/$targetSource"
                targetSource = "https://pocket-backend-production-e8ee10fd.up.railway.app$cleanUploadPath"
            }

            mediaPlayer = MediaPlayer().apply {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .build()
                    )
                }

                if (targetSource.startsWith("http://") || targetSource.startsWith("https://")) {
                    setDataSource(targetSource)
                } else {
                    val cleanPath = targetSource.replace("file://", "")
                    setDataSource(cleanPath)
                }

                setVolume(1.0f, 1.0f)

                setOnPreparedListener { mp ->
                    mp.start()
                    applySpeed(mp)
                    val result = Arguments.createMap().apply {
                        putInt("durationMs", mp.duration)
                        putInt("durationSeconds", Math.max(1, mp.duration / 1000))
                    }
                    promise.resolve(result)
                }

                setOnCompletionListener {
                    val event = Arguments.createMap().apply {
                        putString("status", "completed")
                        putString("uri", uriOrUrl)
                    }
                    sendEvent("onAudioPlaybackComplete", event)
                    stopAudioInternal()
                }

                setOnErrorListener { _, what, extra ->
                    val event = Arguments.createMap().apply {
                        putString("status", "error")
                        putInt("what", what)
                        putInt("extra", extra)
                    }
                    sendEvent("onAudioPlaybackError", event)
                    stopAudioInternal()
                    true
                }

                prepareAsync()
            }
        } catch (e: OutOfMemoryError) {
            // A huge voice note sent as text (older messages): don't crash, just don't play it
            stopAudioInternal()
            promise.reject("PLAY_ERROR", "This voice note is too large to play", e)
        } catch (e: Exception) {
            stopAudioInternal()
            promise.reject("PLAY_ERROR", e.message, e)
        }
    }

    /** How fast voice notes play (1, 1.5 or 2): the one playing now, and the next ones. The voice keeps its pitch. */
    @ReactMethod
    fun setPlaybackSpeed(rate: Double, promise: Promise) {
        playbackSpeed = rate.toFloat().coerceIn(0.5f, 2.0f)
        mediaPlayer?.let { applySpeed(it) }
        promise.resolve(true)
    }

    private fun applySpeed(player: MediaPlayer) {
        try {
            // Only while it plays: setting a speed on a paused player would start it
            if (player.isPlaying && player.playbackParams.speed != playbackSpeed) {
                player.playbackParams = player.playbackParams.setSpeed(playbackSpeed).setPitch(1.0f)
            }
        } catch (e: Exception) {
            Log.w("AudioModule", "This phone can't change the playback speed: ${e.message}")
        }
    }

    @ReactMethod
    fun pauseAudio(promise: Promise) {
        try {
            if (mediaPlayer != null && mediaPlayer!!.isPlaying) {
                mediaPlayer!!.pause()
                promise.resolve(true)
            } else {
                promise.resolve(false)
            }
        } catch (e: Exception) {
            promise.reject("PAUSE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun resumeAudio(promise: Promise) {
        try {
            if (mediaPlayer != null && !mediaPlayer!!.isPlaying) {
                mediaPlayer!!.start()
                promise.resolve(true)
            } else {
                promise.resolve(false)
            }
        } catch (e: Exception) {
            promise.reject("RESUME_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopAudio(promise: Promise) {
        stopAudioInternal()
        promise.resolve(true)
    }

    private fun stopAudioInternal() {
        try {
            mediaPlayer?.stop()
        } catch (_: Exception) {}
        try {
            mediaPlayer?.release()
        } catch (_: Exception) {}
        mediaPlayer = null
    }

    // -------------------------------------------------------------------------
    // 3. PHONE CALL RINGTONES (Incoming / Outgoing Call Handshake)
    // -------------------------------------------------------------------------
    @ReactMethod
    fun playRingtone(isOutgoing: Boolean, promise: Promise) {
        try {
            stopRingtoneInternal()
            if (isOutgoing) {
                // Outgoing call: play subtle supervisory telecom ringback tone ("brrr... brrr..."), NOT incoming ringtone!
                try {
                    outgoingToneGenerator = android.media.ToneGenerator(AudioManager.STREAM_VOICE_CALL, 75)
                    outgoingToneGenerator?.startTone(android.media.ToneGenerator.TONE_SUP_RINGTONE)
                } catch (e: Exception) {
                    try {
                        outgoingToneGenerator = android.media.ToneGenerator(AudioManager.STREAM_MUSIC, 60)
                        outgoingToneGenerator?.startTone(android.media.ToneGenerator.TONE_PROP_BEEP2)
                    } catch (_: Exception) {}
                }
            } else {
                // Incoming call: play device's phone ringtone
                val defaultUri: Uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                currentRingtone = RingtoneManager.getRingtone(reactContext, defaultUri)
                currentRingtone?.play()
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("RINGTONE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopRingtone(promise: Promise) {
        stopRingtoneInternal()
        promise.resolve(true)
    }

    private fun stopRingtoneInternal() {
        try {
            currentRingtone?.stop()
        } catch (_: Exception) {}
        currentRingtone = null

        try {
            outgoingToneGenerator?.stopTone()
            outgoingToneGenerator?.release()
        } catch (_: Exception) {}
        outgoingToneGenerator = null
    }

    // -------------------------------------------------------------------------
    // 4. IN-CALL AUDIO ROUTING (Speakerphone & Mute Controls)
    // -------------------------------------------------------------------------
    private fun applySpeakerRouting(enabled: Boolean) {
        try {
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (enabled) {
                    val speakerDevice = audioManager.availableCommunicationDevices.firstOrNull {
                        it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    }
                    if (speakerDevice != null) {
                        audioManager.setCommunicationDevice(speakerDevice)
                    } else {
                        @Suppress("DEPRECATION")
                        audioManager.isSpeakerphoneOn = true
                    }
                } else {
                    audioManager.clearCommunicationDevice()
                    @Suppress("DEPRECATION")
                    audioManager.isSpeakerphoneOn = false
                }
            } else {
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = enabled
            }
        } catch (_: Exception) {}
    }

    @ReactMethod
    fun setSpeakerphoneOn(enabled: Boolean, promise: Promise) {
        try {
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
            applySpeakerRouting(enabled)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SPEAKER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setMicrophoneMute(muted: Boolean, promise: Promise) {
        try {
            isCallAudioMuted = muted
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            audioManager.isMicrophoneMute = muted
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("MUTE_ERROR", e.message, e)
        }
    }

    // -------------------------------------------------------------------------
    // 5. REAL-TIME FULL-DUPLEX CALL AUDIO ENGINE (16kHz PCM Voice Streaming)
    // -------------------------------------------------------------------------
    @ReactMethod
    fun startCallAudio(promise: Promise) {
        try {
            stopCallAudioInternal()
            stopRingtoneInternal()

            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION

            // Default to speakerphone on call start so users clearly hear voice
            applySpeakerRouting(true)

            // Ensure audible volume for voice communication
            try {
                val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL)
                val curVol = audioManager.getStreamVolume(AudioManager.STREAM_VOICE_CALL)
                if (curVol < (maxVol * 0.75).toInt()) {
                    audioManager.setStreamVolume(AudioManager.STREAM_VOICE_CALL, (maxVol * 0.85).toInt(), 0)
                }
            } catch (_: Exception) {}

            val sampleRate = 16000
            val channelIn = AudioFormat.CHANNEL_IN_MONO
            val channelOut = AudioFormat.CHANNEL_OUT_MONO
            val encoding = AudioFormat.ENCODING_PCM_16BIT

            // 1. Setup AudioTrack for real-time incoming voice playback (16000 bytes ~ 500ms buffer)
            val minTrackBuf = AudioTrack.getMinBufferSize(sampleRate, channelOut, encoding)
            val trackBufSize = Math.max(minTrackBuf, 16000)
            val audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val trackFormat = AudioFormat.Builder()
                .setSampleRate(sampleRate)
                .setChannelMask(channelOut)
                .setEncoding(encoding)
                .build()

            callAudioTrack = AudioTrack(
                audioAttributes,
                trackFormat,
                trackBufSize,
                AudioTrack.MODE_STREAM,
                AudioManager.AUDIO_SESSION_ID_GENERATE
            ).apply {
                play()
            }

            // 2. Setup AudioRecord with fallback from VOICE_COMMUNICATION to MIC
            val minRecBuf = AudioRecord.getMinBufferSize(sampleRate, channelIn, encoding)
            val recBufSize = Math.max(minRecBuf, 6400)

            var record: AudioRecord? = null
            if (ContextCompat.checkSelfPermission(reactContext, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                try {
                    record = AudioRecord(
                        MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                        sampleRate,
                        channelIn,
                        encoding,
                        recBufSize
                    )
                } catch (_: Exception) {}

                if (record == null || record.state != AudioRecord.STATE_INITIALIZED) {
                    try {
                        record?.release()
                    } catch (_: Exception) {}
                    try {
                        record = AudioRecord(
                            MediaRecorder.AudioSource.MIC,
                            sampleRate,
                            channelIn,
                            encoding,
                            recBufSize
                        )
                    } catch (_: Exception) {}
                }

                if (record != null && record.state == AudioRecord.STATE_INITIALIZED) {
                    record.startRecording()
                    callAudioRecord = record
                }
            }

            isCallAudioActive = true
            isCallAudioMuted = false

            // 3. Dedicated background capture thread: reads ~50ms PCM chunks (1600 bytes)
            callRecordThread = Thread {
                val buffer = ByteArray(1600)
                while (isCallAudioActive && !Thread.currentThread().isInterrupted) {
                    try {
                        val activeRecord = callAudioRecord ?: break
                        val read = activeRecord.read(buffer, 0, buffer.size)
                        if (read > 0 && !isCallAudioMuted && isCallAudioActive) {
                            val chunk = if (read == buffer.size) buffer else buffer.copyOf(read)
                            val base64 = Base64.encodeToString(chunk, Base64.NO_WRAP)
                            val params = Arguments.createMap().apply {
                                putString("chunk", base64)
                            }
                            sendEvent("onCallAudioChunk", params)
                        }
                    } catch (_: Exception) {
                        break
                    }
                }
            }.apply {
                priority = Thread.MAX_PRIORITY
                isDaemon = true
                start()
            }

            promise.resolve(true)
        } catch (e: Exception) {
            stopCallAudioInternal()
            promise.reject("CALL_AUDIO_START_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun playCallAudioChunk(base64Chunk: String, promise: Promise) {
        try {
            val track = callAudioTrack
            if (track != null) {
                if (track.playState != AudioTrack.PLAYSTATE_PLAYING) {
                    try { track.play() } catch (_: Exception) {}
                }
                val clean = if (base64Chunk.contains(",")) base64Chunk.substringAfter(",") else base64Chunk
                val pcmBytes = Base64.decode(clean, Base64.NO_WRAP)
                if (pcmBytes != null && pcmBytes.isNotEmpty()) {
                    track.write(pcmBytes, 0, pcmBytes.size)
                }
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CALL_AUDIO_WRITE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopCallAudio(promise: Promise) {
        stopCallAudioInternal()
        promise.resolve(true)
    }

    private fun stopCallAudioInternal() {
        isCallAudioActive = false
        try {
            callRecordThread?.interrupt()
        } catch (_: Exception) {}
        callRecordThread = null

        try {
            callAudioRecord?.stop()
        } catch (_: Exception) {}
        try {
            callAudioRecord?.release()
        } catch (_: Exception) {}
        callAudioRecord = null

        try {
            callAudioTrack?.stop()
        } catch (_: Exception) {}
        try {
            callAudioTrack?.flush()
        } catch (_: Exception) {}
        try {
            callAudioTrack?.release()
        } catch (_: Exception) {}
        callAudioTrack = null

        try {
            val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            }
            @Suppress("DEPRECATION")
            audioManager.isSpeakerphoneOn = false
            audioManager.mode = AudioManager.MODE_NORMAL
        } catch (_: Exception) {}
    }
}
