// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation
import UserNotifications

final class WatchOpenOnPhoneNotificationRouter: NSObject, UNUserNotificationCenterDelegate {
    private weak var downstream: UNUserNotificationCenterDelegate?
    private let onRoute: (String) -> Void

    init(onRoute: @escaping (String) -> Void) {
        self.onRoute = onRoute
    }

    func install(on center: UNUserNotificationCenter = .current()) {
        guard center.delegate !== self else { return }
        downstream = center.delegate
        center.delegate = self
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        if let downstream {
            downstream.userNotificationCenter?(
                center,
                willPresent: notification,
                withCompletionHandler: completionHandler
            )
        } else {
            completionHandler([])
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if let route = WatchOpenOnPhoneNotice.route(
            fromUserInfo: response.notification.request.content.userInfo
        ) {
            onRoute(route)
            completionHandler()
            return
        }
        if let downstream {
            downstream.userNotificationCenter?(
                center,
                didReceive: response,
                withCompletionHandler: completionHandler
            )
        } else {
            completionHandler()
        }
    }
}
