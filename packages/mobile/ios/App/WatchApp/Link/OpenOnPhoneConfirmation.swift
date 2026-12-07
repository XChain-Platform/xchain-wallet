// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

struct OpenOnPhoneConfirmation: Equatable {
    static let duration: TimeInterval = 3

    private(set) var shownAt: Date?
    private(set) var generation = 0

    mutating func show(at now: Date) -> Int {
        shownAt = now
        generation += 1
        return generation
    }

    mutating func expire(generation: Int) {
        guard generation == self.generation else { return }
        shownAt = nil
    }

    func isVisible(at now: Date) -> Bool {
        guard let shownAt else { return false }
        return now >= shownAt && now < shownAt.addingTimeInterval(Self.duration)
    }

    func remaining(at now: Date) -> TimeInterval {
        guard let shownAt, isVisible(at: now) else { return 0 }
        return shownAt.addingTimeInterval(Self.duration).timeIntervalSince(now)
    }
}
