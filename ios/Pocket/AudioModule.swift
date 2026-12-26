import AVFoundation
import AudioToolbox
import Foundation
import React
import UIKit

/// Voice messages, playback, call tones and call audio routing on iOS. Same JS API as the
/// Android AudioModule.kt (see src/services/audioService.js).
///
/// iOS apps can't play the phone's own ringtone, so the call tones are generated here: a
/// "ring-ring" ringback while calling out, and a ring plus vibration for incoming calls (the
/// ring follows the silent switch, like a real phone; the vibration doesn't).
@objc(AudioModule)
class AudioModule: RCTEventEmitter, AVAudioPlayerDelegate {
  private var recorder: AVAudioRecorder?
  private var recordingURL: URL?

  private var filePlayer: AVAudioPlayer?
  private var streamPlayer: AVPlayer?
  private var streamStatus: NSKeyValueObservation?
  private var streamObservers: [NSObjectProtocol] = []
  private var playbackSpeed: Float = 1.0

  private var tonePlayer: AVAudioPlayer?
  private var vibrateTimer: Timer?
  private var hasListeners = false

  // AVFoundation objects and the timer are all used from the main queue
  override var methodQueue: DispatchQueue { DispatchQueue.main }
  override static func requiresMainQueueSetup() -> Bool { false }
  override func supportedEvents() -> [String]! { ["onAudioPlaybackComplete", "onAudioPlaybackError"] }
  override func startObserving() { hasListeners = true }
  override func stopObserving() { hasListeners = false }

  private func emit(_ name: String, _ body: [String: Any]) {
    if hasListeners { sendEvent(withName: name, body: body) }
  }

  private var session: AVAudioSession { AVAudioSession.sharedInstance() }

  // MARK: - 1. Voice messages (microphone -> .m4a AAC)

  @objc(startRecording:rejecter:)
  func startRecording(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    stopPlayback()
    recorder?.stop()
    recorder = nil
    requestMicrophone { [weak self] granted in
      guard let self else { return }
      guard granted else {
        reject("RECORD_PERMISSION", "Microphone access is off. Turn it on in Settings to record voice messages.", nil)
        return
      }
      do {
        try self.session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try self.session.setActive(true)
        let url = FileManager.default.temporaryDirectory
          .appendingPathComponent("pocket_voice_\(Int(Date().timeIntervalSince1970 * 1000)).m4a")
        let settings: [String: Any] = [
          AVFormatIDKey: kAudioFormatMPEG4AAC,
          AVSampleRateKey: 44100,
          AVNumberOfChannelsKey: 1,
          AVEncoderBitRateKey: 96000,
          AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
        ]
        let rec = try AVAudioRecorder(url: url, settings: settings)
        guard rec.record() else {
          reject("RECORD_ERROR", "Couldn't start recording", nil)
          return
        }
        self.recorder = rec
        self.recordingURL = url
        resolve(["filePath": url.path, "uri": url.absoluteString])
      } catch {
        reject("RECORD_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(stopRecording:rejecter:)
  func stopRecording(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let rec = recorder, let url = recordingURL else {
      reject("NOT_RECORDING", "No active recording session found", nil)
      return
    }
    let seconds = max(1, Int(rec.currentTime.rounded()))
    rec.stop()
    recorder = nil
    recordingURL = nil
    guard let data = try? Data(contentsOf: url), !data.isEmpty else {
      reject("EMPTY_RECORDING", "Recorded audio file was empty or not created", nil)
      return
    }
    resolve([
      "filePath": url.path,
      "uri": url.absoluteString,
      "duration": seconds,
      "base64": "data:audio/m4a;base64,\(data.base64EncodedString())",
      "fileSize": data.count,
    ])
  }

  private func requestMicrophone(_ done: @escaping (Bool) -> Void) {
    let finish: (Bool) -> Void = { granted in DispatchQueue.main.async { done(granted) } }
    if #available(iOS 17.0, *) {
      AVAudioApplication.requestRecordPermission(completionHandler: finish)
    } else {
      session.requestRecordPermission(finish)
    }
  }

  // MARK: - 2. Playback (local file, uploaded URL, or base64 data)

  @objc(playAudio:resolver:rejecter:)
  func playAudio(_ uriOrUrl: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    stopPlayback()
    var source = uriOrUrl.trimmingCharacters(in: .whitespacesAndNewlines)
    do {
      // Voice messages play through the speaker, also with the silent switch on (like WhatsApp)
      if !inCallAudio() {
        try session.setCategory(.playback, mode: .spokenAudio)
        try session.setActive(true)
      }

      let isData = source.hasPrefix("data:audio")
        || (source.count > 200 && !source.hasPrefix("http") && !source.hasPrefix("file:") && !source.hasPrefix("/"))
      if isData {
        let base64 = source.contains(",") ? String(source[source.index(after: source.firstIndex(of: ",")!)...]) : source
        guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else {
          reject("PLAY_ERROR", "Invalid audio data", nil)
          return
        }
        try playFile(AVAudioPlayer(data: data), resolve)
        return
      }
      if source.hasPrefix("/uploads/") || source.hasPrefix("uploads/") {
        // Same fallback host as the Android module for bare upload paths
        source = "https://flick-backend-production-5d72f9a1.up.railway.app" + (source.hasPrefix("/") ? source : "/" + source)
      }
      if source.hasPrefix("http://") || source.hasPrefix("https://") {
        guard let url = URL(string: source) else {
          reject("PLAY_ERROR", "Invalid audio URL", nil)
          return
        }
        playStream(url, resolve, reject)
        return
      }
      let path = source.hasPrefix("file://") ? (URL(string: source)?.path ?? source) : source
      try playFile(AVAudioPlayer(contentsOf: URL(fileURLWithPath: path)), resolve)
    } catch {
      stopPlayback()
      reject("PLAY_ERROR", error.localizedDescription, error)
    }
  }

  private func playFile(_ player: AVAudioPlayer, _ resolve: RCTPromiseResolveBlock) throws {
    player.delegate = self
    player.volume = 1.0
    player.enableRate = true
    player.rate = playbackSpeed
    guard player.play() else { throw NSError(domain: "AudioModule", code: 1, userInfo: [NSLocalizedDescriptionKey: "Couldn't play audio"]) }
    filePlayer = player
    resolve(durationInfo(player.duration))
  }

  private func playStream(_ url: URL, _ resolve: @escaping RCTPromiseResolveBlock, _ reject: @escaping RCTPromiseRejectBlock) {
    let item = AVPlayerItem(url: url)
    let player = AVPlayer(playerItem: item)
    streamPlayer = player
    var settled = false
    streamStatus = item.observe(\.status, options: [.new]) { [weak self] item, _ in
      DispatchQueue.main.async {
        guard let self, !settled, self.streamPlayer === player else { return }
        if item.status == .readyToPlay {
          settled = true
          player.play()
          player.rate = self.playbackSpeed
          let seconds = item.duration.isNumeric ? item.duration.seconds : 0
          resolve(self.durationInfo(seconds))
        } else if item.status == .failed {
          settled = true
          self.stopPlayback()
          reject("PLAY_ERROR", item.error?.localizedDescription ?? "Couldn't load audio", item.error)
        }
      }
    }
    let center = NotificationCenter.default
    streamObservers = [
      center.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
        self?.emit("onAudioPlaybackComplete", ["status": "completed", "uri": url.absoluteString])
        self?.stopPlayback()
      },
      center.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] _ in
        self?.emit("onAudioPlaybackError", ["status": "error"])
        self?.stopPlayback()
      },
    ]
  }

  private func durationInfo(_ seconds: Double) -> [String: Any] {
    let s = seconds.isFinite ? seconds : 0
    return ["durationMs": Int(s * 1000), "durationSeconds": max(1, Int(s.rounded()))]
  }

  func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    guard player === filePlayer else { return }
    emit(flag ? "onAudioPlaybackComplete" : "onAudioPlaybackError", ["status": flag ? "completed" : "error"])
    stopPlayback()
  }

  func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    guard player === filePlayer else { return }
    emit("onAudioPlaybackError", ["status": "error"])
    stopPlayback()
  }

  /// How fast voice notes play (1, 1.5 or 2): the one playing now, and the next ones. The voice keeps its pitch.
  @objc(setPlaybackSpeed:resolver:rejecter:)
  func setPlaybackSpeed(_ rate: Double, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    playbackSpeed = Float(min(max(rate, 0.5), 2.0))
    if let p = filePlayer { p.rate = playbackSpeed }
    // Only while it plays: a rate above 0 would start a paused player
    if let p = streamPlayer, p.rate > 0 { p.rate = playbackSpeed }
    resolve(true)
  }

  @objc(pauseAudio:rejecter:)
  func pauseAudio(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    if let p = filePlayer, p.isPlaying {
      p.pause()
      resolve(true)
    } else if let p = streamPlayer, p.rate > 0 {
      p.pause()
      resolve(true)
    } else {
      resolve(false)
    }
  }

  @objc(resumeAudio:rejecter:)
  func resumeAudio(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    if let p = filePlayer, !p.isPlaying {
      resolve(p.play())
    } else if let p = streamPlayer, p.rate == 0 {
      p.play()
      resolve(true)
    } else {
      resolve(false)
    }
  }

  @objc(stopAudio:rejecter:)
  func stopAudio(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    stopPlayback()
    resolve(true)
  }

  private func stopPlayback() {
    filePlayer?.stop()
    filePlayer = nil
    streamPlayer?.pause()
    streamPlayer = nil
    streamStatus?.invalidate()
    streamStatus = nil
    streamObservers.forEach { NotificationCenter.default.removeObserver($0) }
    streamObservers = []
  }

  // MARK: - 3. Call tones

  @objc(playRingtone:resolver:rejecter:)
  func playRingtone(_ isOutgoing: Bool, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    stopTones()
    do {
      if isOutgoing {
        // Ringback in the call's audio route (earpiece, or speaker for video calls)
        try ensureCallSession()
        tonePlayer = try AVAudioPlayer(data: Self.ringbackTone)
      } else {
        try session.setCategory(.soloAmbient) // follows the silent switch
        try session.setActive(true)
        tonePlayer = try AVAudioPlayer(data: Self.incomingTone)
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        vibrateTimer = Timer.scheduledTimer(withTimeInterval: 2.5, repeats: true) { _ in
          AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        }
      }
      tonePlayer?.numberOfLoops = -1
      tonePlayer?.volume = isOutgoing ? 0.6 : 1.0
      tonePlayer?.play()
      resolve(true)
    } catch {
      reject("RINGTONE_ERROR", error.localizedDescription, error)
    }
  }

  @objc(stopRingtone:rejecter:)
  func stopRingtone(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    stopTones()
    resolve(true)
  }

  private func stopTones() {
    tonePlayer?.stop()
    tonePlayer = nil
    vibrateTimer?.invalidate()
    vibrateTimer = nil
  }

  // MARK: - 4. In-call routing

  private func inCallAudio() -> Bool {
    session.category == .playAndRecord && session.mode == .voiceChat
  }

  /// WebRTC uses play-and-record / voice chat during calls; match it so routing changes stick.
  private func ensureCallSession() throws {
    if !inCallAudio() {
      try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
    }
    try session.setActive(true)
  }

  @objc(setSpeakerphoneOn:resolver:rejecter:)
  func setSpeakerphoneOn(_ enabled: Bool, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    do {
      try ensureCallSession()
      try session.overrideOutputAudioPort(enabled ? .speaker : .none)
      resolve(true)
    } catch {
      reject("SPEAKER_ERROR", error.localizedDescription, error)
    }
  }

  /// The call's microphone is muted on the WebRTC track itself; nothing to do here.
  @objc(setMicrophoneMute:resolver:rejecter:)
  func setMicrophoneMute(_ muted: Bool, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(true)
  }

  /// The screen stays on during a video call: nobody touches it while they talk or watch.
  @objc(keepAwake:)
  func keepAwake(_ on: Bool) {
    DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on }
  }

  /// Call over: tones off and the phone back to normal audio (other apps' audio may resume).
  @objc(stopCallAudio:rejecter:)
  func stopCallAudio(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    stopTones()
    try? session.overrideOutputAudioPort(.none)
    try? session.setActive(false, options: [.notifyOthersOnDeactivation])
    resolve(true)
  }

  // MARK: - Generated tones (16-bit mono WAV)

  /// "ring-ring": 425 Hz, 0.4 s on, 0.2 s off, 0.4 s on, 2 s off.
  private static let ringbackTone: Data = wav([
    (425, 0.4), (0, 0.2), (425, 0.4), (0, 2.0),
  ])

  /// A soft two-note chime, then a pause.
  private static let incomingTone: Data = wav([
    (880, 0.18), (0, 0.06), (1175, 0.18), (0, 0.06), (880, 0.18), (0, 0.06), (1175, 0.18), (0, 1.4),
  ])

  private static func wav(_ parts: [(Double, Double)], rate: Int = 16000) -> Data {
    var samples: [Int16] = []
    for (freq, seconds) in parts {
      let count = Int(Double(rate) * seconds)
      let fade = min(count / 2, rate / 100) // 10 ms fade in / out: no clicks
      for i in 0..<count {
        guard freq > 0 else {
          samples.append(0)
          continue
        }
        let envelope = Double(min(i, count - 1 - i, fade)) / Double(max(fade, 1))
        let value = sin(2 * Double.pi * freq * Double(i) / Double(rate)) * min(1, envelope) * 0.45
        samples.append(Int16(value * Double(Int16.max)))
      }
    }
    var data = Data()
    let byteCount = samples.count * 2
    func append<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { data.append(contentsOf: $0) } }
    data.append(contentsOf: Array("RIFF".utf8)); append(UInt32(36 + byteCount))
    data.append(contentsOf: Array("WAVE".utf8)); data.append(contentsOf: Array("fmt ".utf8))
    append(UInt32(16)); append(UInt16(1)); append(UInt16(1))
    append(UInt32(rate)); append(UInt32(rate * 2)); append(UInt16(2)); append(UInt16(16))
    data.append(contentsOf: Array("data".utf8)); append(UInt32(byteCount))
    samples.forEach { append($0) }
    return data
  }
}
