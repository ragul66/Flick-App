package com.Pocket

import com.oney.WebRTCModule.EglUtils
import com.oney.WebRTCModule.WebRTCModuleOptions
import com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoDecoderFactory
import com.oney.WebRTCModule.webrtcutils.H264AndSoftwareVideoEncoderFactory
import org.webrtc.VideoCodecInfo
import org.webrtc.VideoDecoder
import org.webrtc.VideoDecoderFactory
import org.webrtc.VideoEncoder
import org.webrtc.VideoEncoderFactory

/**
 * The video formats calls prefer. First H.264, which the phone's video chip makes by itself; then,
 * on phones without that, the lightest one for the processor. The library would put AV1 first, made
 * by the processor: a long call or a shared movie would heat the phone and empty its battery.
 */
object CallVideoFormats {
    private val ORDER = listOf("H264", "VP8", "VP9", "AV1")

    private fun best(formats: Array<VideoCodecInfo>): Array<VideoCodecInfo> =
        formats.sortedBy { f -> ORDER.indexOfFirst { it.equals(f.name, ignoreCase = true) }.let { if (it < 0) ORDER.size else it } }.toTypedArray()

    fun use() {
        WebRTCModuleOptions.getInstance().apply {
            videoEncoderFactory = Encoders()
            videoDecoderFactory = Decoders()
        }
    }

    // Lazy: this is set up when Flick starts, and most starts have no call
    private class Encoders : VideoEncoderFactory {
        private val library by lazy { H264AndSoftwareVideoEncoderFactory(EglUtils.getRootEglBaseContext()) }
        override fun createEncoder(info: VideoCodecInfo): VideoEncoder? = library.createEncoder(info)
        override fun getSupportedCodecs(): Array<VideoCodecInfo> = best(library.supportedCodecs)
    }

    private class Decoders : VideoDecoderFactory {
        private val library by lazy { H264AndSoftwareVideoDecoderFactory(EglUtils.getRootEglBaseContext()) }
        override fun createDecoder(info: VideoCodecInfo): VideoDecoder? = library.createDecoder(info)
        override fun getSupportedCodecs(): Array<VideoCodecInfo> = best(library.supportedCodecs)
    }
}
