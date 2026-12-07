// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation
import WatchConnectivity

struct DismissRequest {
    private let send: ([String: Any]) -> Void
    private let record: (String) -> Void

    init(
        send: @escaping ([String: Any]) -> Void,
        record: @escaping (String) -> Void
    ) {
        self.send = send
        self.record = record
    }

    @discardableResult
    func callAsFunction(_ request: Request) -> Bool {
        guard !request.id.isEmpty,
              let message = PhoneIntentMessage.message(
                  kind: "markRead",
                  value: MarkReadIntent(id: request.id)
              ) else {
            return false
        }
        record(request.id)
        send(message)
        return true
    }

    static func live(_ request: Request) {
        let dismissed = DismissedRequest()
        DismissRequest(
            send: WCSession.default.send,
            record: dismissed.dismiss
        )(request)
    }
}
