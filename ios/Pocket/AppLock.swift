import Foundation
import LocalAuthentication
import React
import UIKit

/// App lock: Flick opens only with the phone's own lock (Face ID, Touch ID, or the passcode). iOS
/// does the checking; Flick only hears "yes" or "no". Same rules and same JS API as Android's
/// AppLock.kt (see there, and src/services/appLock.js).
///
/// The lock screen is a window of its own above everything, also above the app's pop-ups. It goes up
/// when Flick leaves the screen, so neither the app switcher nor the way back shows the chats.
///
/// Everything runs on the main thread, except reading `locked`.
final class AppLock: NSObject {
  static let shared = AppLock()

  enum Answer: String { case ok, cancelled, no_phone_lock }

  private let store = UserDefaults.standard
  private var window: UIWindow?
  private var leftAt: TimeInterval?
  private var authenticating = false
  private var asked = false // the phone's prompt comes up by itself once each time Flick is opened
  private var callOnScreen = false
  private(set) var locked = false
  var onChange: ((Bool) -> Void)?

  var on: Bool { store.bool(forKey: "flick_app_lock_on") }
  var afterMs: Double { store.object(forKey: "flick_app_lock_after_ms") as? Double ?? 60_000 }
  var phoneHasLock: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }

  /// Time since the phone started, also counting sleep: changing the clock doesn't change it.
  private var uptime: TimeInterval { TimeInterval(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000_000 }

  /// Called from AppDelegate, before the app is drawn: Flick always starts locked.
  func start() {
    let center = NotificationCenter.default
    center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in self?.left() }
    center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in self?.cameBack() }
    center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
      guard let self, self.locked, !self.callOnScreen else { return }
      self.show()
      if !self.asked { self.ask() }
    }
    lock()
  }

  func set(on turnOn: Bool, afterMs: Double) {
    store.set(turnOn, forKey: "flick_app_lock_on")
    store.set(max(0, afterMs), forKey: "flick_app_lock_after_ms")
    store.removeObject(forKey: "flick_app_lock_turned_off")
    if !turnOn { unlock() }
  }

  /// App lock turned itself off because the phone has no lock any more? Asked once.
  func takeTurnedOff() -> Bool {
    let turnedOff = store.bool(forKey: "flick_app_lock_turned_off")
    store.removeObject(forKey: "flick_app_lock_turned_off")
    return turnedOff
  }

  /// The call screen opened or closed: a call can be answered without unlocking.
  func setCallOnScreen(_ open: Bool) {
    guard callOnScreen != open else { return }
    callOnScreen = open
    guard locked else { return }
    if open {
      // The call screen is on its way in: give it a moment to be drawn
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { [weak self] in
        if let self, self.callOnScreen { self.hide() }
      }
    } else {
      show()
      ask()
    }
  }

  /// Asks for Face ID, Touch ID or the passcode. `done` is called on the main thread.
  func authenticate(_ title: String, _ done: @escaping (Answer) -> Void) {
    guard phoneHasLock else { return done(.no_phone_lock) }
    guard !authenticating else { return done(.cancelled) }
    authenticating = true
    LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: title) { [weak self] success, _ in
      DispatchQueue.main.async {
        self?.authenticating = false
        done(success ? .ok : self?.phoneHasLock == false ? .no_phone_lock : .cancelled)
      }
    }
  }

  @objc private func ask() {
    asked = true
    authenticate("Unlock Flick") { [weak self] answer in
      switch answer {
      case .ok: self?.unlock()
      case .no_phone_lock: self?.turnOffByItself()
      case .cancelled: break // stays locked, with the button to try again
      }
    }
  }

  private func left() {
    leftAt = uptime
    asked = false
    if on && !callOnScreen { show() }
  }

  private func cameBack() {
    if let leftAt, uptime - leftAt >= afterMs / 1000 { lock() }
    leftAt = nil
    if locked && !callOnScreen { show() } else { hide() }
  }

  private func lock() {
    guard !locked, on else { return }
    guard phoneHasLock else { return turnOffByItself() }
    locked = true
    onChange?(true)
  }

  private func unlock() {
    let was = locked
    locked = false
    hide()
    if was { onChange?(false) }
  }

  private func turnOffByItself() {
    store.set(false, forKey: "flick_app_lock_on")
    store.set(true, forKey: "flick_app_lock_turned_off")
    unlock()
  }

  // MARK: - The lock screen

  private func hide() {
    window?.isHidden = true
    window = nil
  }

  private func show() {
    if window == nil {
      let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
      let cover = scene.map { UIWindow(windowScene: $0) } ?? UIWindow(frame: UIScreen.main.bounds)
      cover.windowLevel = .alert + 1
      cover.rootViewController = UIViewController()
      window = cover
    }
    window?.rootViewController?.view = page()
    window?.isHidden = false
  }

  /// Flick's rose, like the launch screen, and a button to unlock. While Flick is leaving the screen but
  /// not locked, only the rose.
  private func page() -> UIView {
    let rose = UIColor(red: 225 / 255, green: 29 / 255, blue: 72 / 255, alpha: 1)
    let view = UIView(frame: UIScreen.main.bounds)
    view.backgroundColor = rose
    guard locked else { return view }

    func label(_ text: String, _ font: String, _ size: CGFloat, _ style: UIFont.TextStyle) -> UILabel {
      let label = UILabel()
      label.text = text
      label.textColor = .white
      label.textAlignment = .center
      label.numberOfLines = 0
      label.adjustsFontForContentSizeCategory = true
      label.font = UIFontMetrics(forTextStyle: style).scaledFont(for: UIFont(name: font, size: size) ?? .systemFont(ofSize: size))
      return label
    }
    let button = UIButton(type: .system)
    button.setTitle("Unlock", for: .normal)
    button.setTitleColor(rose, for: .normal)
    button.titleLabel?.font = UIFont(name: "Nunito-ExtraBold", size: 16) ?? .boldSystemFont(ofSize: 16)
    button.backgroundColor = .white
    button.layer.cornerRadius = 26
    button.addTarget(self, action: #selector(ask), for: .touchUpInside)

    let hint = label("Use Face ID, Touch ID or your passcode", "Nunito-Regular", 15, .subheadline)
    let stack = UIStackView(arrangedSubviews: [label("Flick is locked", "Nunito-Bold", 22, .title2), hint, button])
    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 8
    stack.setCustomSpacing(32, after: hint)
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
      button.widthAnchor.constraint(equalToConstant: 200),
      button.heightAnchor.constraint(equalToConstant: 52),
    ])
    return view
  }
}

/// App lock for the JavaScript side (NativeModules.AppLock, src/services/appLock.js).
@objc(AppLock)
class AppLockModule: RCTEventEmitter {
  private var hasListeners = false

  override var methodQueue: DispatchQueue { DispatchQueue.main }
  override static func requiresMainQueueSetup() -> Bool { false }
  override func supportedEvents() -> [String]! { ["appLockChanged"] }

  override func startObserving() {
    hasListeners = true
    AppLock.shared.onChange = { [weak self] locked in
      if let self, self.hasListeners { self.sendEvent(withName: "appLockChanged", body: locked) }
    }
  }

  override func stopObserving() { hasListeners = false }

  @objc(isLocked)
  func isLocked() -> NSNumber { NSNumber(value: AppLock.shared.locked) }

  @objc(getState:rejecter:)
  func getState(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    let lock = AppLock.shared
    resolve(["on": lock.on, "afterMs": lock.afterMs, "phoneHasLock": lock.phoneHasLock])
  }

  @objc(set:afterMs:resolver:rejecter:)
  func set(_ on: Bool, afterMs: Double, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    AppLock.shared.set(on: on, afterMs: afterMs)
    resolve(true)
  }

  @objc(authenticate:resolver:rejecter:)
  func authenticate(_ title: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    AppLock.shared.authenticate(title) { resolve($0.rawValue) }
  }

  @objc(setCallOnScreen:)
  func setCallOnScreen(_ open: Bool) { AppLock.shared.setCallOnScreen(open) }

  @objc(takeTurnedOff:rejecter:)
  func takeTurnedOff(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    resolve(AppLock.shared.takeTurnedOff())
  }

  /// iOS has no address for the passcode page; Flick's own page in Settings is the closest it allows.
  @objc(openPhoneSecurity:rejecter:)
  func openPhoneSecurity(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let url = URL(string: UIApplication.openSettingsURLString) else { return resolve(false) }
    UIApplication.shared.open(url) { resolve($0) }
  }
}
