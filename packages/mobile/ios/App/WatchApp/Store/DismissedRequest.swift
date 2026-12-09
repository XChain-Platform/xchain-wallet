// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

final class DismissedRequest {
    static let key = "dismissed_request_id"

    private let defaults: UserDefaults

    init(defaults: UserDefaults? = UserDefaults(suiteName: WatchPrefs.appGroup)) {
        precondition(defaults != nil, "Watch app group is unavailable")
        self.defaults = defaults!
    }

    var dismissedId: String? {
        defaults.string(forKey: Self.key)
    }

    func dismiss(_ id: String) {
        guard !id.isEmpty else { return }
        defaults.set(id, forKey: Self.key)
    }

    static func isWaiting(requestId: String, dismissedId: String?) -> Bool {
        !requestId.isEmpty && requestId != dismissedId
    }

    func isWaiting(requestId: String) -> Bool {
        Self.isWaiting(requestId: requestId, dismissedId: dismissedId)
    }

    func waitingCount(requestId: String) -> Int {
        isWaiting(requestId: requestId) ? 1 : 0
    }
}
