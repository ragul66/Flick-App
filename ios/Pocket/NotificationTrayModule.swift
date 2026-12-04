import Foundation
import React
import UIKit
import UserNotifications

/// Removes chat notifications from Notification Center (JS: src/services/notificationTray.js).
///
/// The server gives every push of a chat the same key ("chat_<id>"): as the thread-id (they
/// stack by chat), as apns-collapse-id (a new one replaces the last) and as "thread" in the data.
/// When the chat is read (here or on Flick Web), its notifications are removed by that key.
@objc(NotificationTray)
class NotificationTrayModule: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(clearChats:resolver:rejecter:)
  func clearChats(
    _ tags: [String], resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let wanted = Set(tags)
    let center = UNUserNotificationCenter.current()
    center.getDeliveredNotifications { delivered in
      let ids = delivered.filter { note in
        let content = note.request.content
        let thread = content.userInfo["thread"] as? String
        return wanted.contains(content.threadIdentifier) || (thread != nil && wanted.contains(thread!))
          || wanted.contains(note.request.identifier)
      }.map { $0.request.identifier }
      if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
      let remaining = delivered.count - ids.count
      DispatchQueue.main.async {
        if remaining == 0 { UIApplication.shared.applicationIconBadgeNumber = 0 }
        resolve(ids.count)
      }
    }
  }

  @objc(clearAll:rejecter:)
  func clearAll(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    DispatchQueue.main.async {
      UIApplication.shared.applicationIconBadgeNumber = 0
      resolve(true)
    }
  }
}
