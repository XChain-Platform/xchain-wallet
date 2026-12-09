// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

enum WatchOpenOnPhoneNotice {
    static let fallbackTitle = "Open on phone"
    static let noticeId = "watch-open-on-phone"
    static let routeKey = "watchOpenOnPhoneRoute"

    struct Notice: Equatable {
        let id: String
        let title: String
        let route: String
    }

    static func route(from value: [String: Any]) -> String? {
        guard let route = value["route"] as? String,
              !route.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else {
            return nil
        }
        return route
    }

    static func shouldPostNotice(kind: String, appIsActive: Bool) -> Bool {
        kind == "openOnPhone" && !appIsActive
    }

    static func notice(route: String, storedTitle: String?) -> Notice {
        let storedTitle = storedTitle?.trimmingCharacters(in: .whitespacesAndNewlines)
        let title: String
        if let storedTitle, !storedTitle.isEmpty {
            title = storedTitle
        } else {
            title = fallbackTitle
        }
        return Notice(
            id: noticeId,
            title: title,
            route: route
        )
    }

    static func userInfo(for notice: Notice) -> [String: String] {
        [routeKey: notice.route]
    }

    static func route(fromUserInfo userInfo: [AnyHashable: Any]) -> String? {
        guard let route = userInfo[routeKey] as? String, !route.isEmpty else {
            return nil
        }
        return route
    }
}
