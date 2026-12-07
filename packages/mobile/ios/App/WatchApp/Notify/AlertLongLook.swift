// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI

struct AlertLongLookPresentation {
    let title: String
    let body: String
    let kindKey: String?
    let familySymbol: String?
    let relativeTime: (key: String, n: Int)?
}

enum AlertLongLookPresenter {
    static func present(
        item: SnapshotInboxItem?,
        notificationTitle: String,
        notificationBody: String,
        now: Int64
    ) -> AlertLongLookPresentation {
        guard let item else {
            return AlertLongLookPresentation(
                title: notificationTitle,
                body: notificationBody,
                kindKey: nil,
                familySymbol: nil,
                relativeTime: nil
            )
        }
        return AlertLongLookPresentation(
            title: item.title,
            body: item.body,
            kindKey: AlertKindLabel.key(kind: item.kind) ?? "w3.title",
            familySymbol: AlertFamilyIcon.symbol(family: item.family),
            relativeTime: RelativeTimeText.alertKey(at: item.at, now: now)
        )
    }
}

struct AlertLongLook: View {
    let item: SnapshotInboxItem?
    let notificationTitle: String
    let notificationBody: String
    let now: Int64
    let alwaysOn: Bool?

    @Environment(\.isLuminanceReduced) private var luminanceReduced

    init(
        item: SnapshotInboxItem,
        now: Int64 = Int64(Date().timeIntervalSince1970 * 1_000),
        alwaysOn: Bool? = nil
    ) {
        self.item = item
        notificationTitle = item.title
        notificationBody = item.body
        self.now = now
        self.alwaysOn = alwaysOn
    }

    init(
        item: SnapshotInboxItem?,
        notificationTitle: String,
        notificationBody: String,
        now: Int64 = Int64(Date().timeIntervalSince1970 * 1_000),
        alwaysOn: Bool? = nil
    ) {
        self.item = item
        self.notificationTitle = notificationTitle
        self.notificationBody = notificationBody
        self.now = now
        self.alwaysOn = alwaysOn
    }

    var presentation: AlertLongLookPresentation {
        AlertLongLookPresenter.present(
            item: item,
            notificationTitle: notificationTitle,
            notificationBody: notificationBody,
            now: now
        )
    }

    var kindKey: String {
        presentation.kindKey ?? "w3.title"
    }

    var familySymbol: String {
        presentation.familySymbol ?? "bell"
    }

    var relativeTime: (key: String, n: Int) {
        presentation.relativeTime ?? ("w3.timeJustNow", 0)
    }

    var showsDetails: Bool {
        !(alwaysOn ?? luminanceReduced)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if showsDetails {
                if let kindKey = presentation.kindKey,
                   let familySymbol = presentation.familySymbol {
                    Label(LocalizedStringKey(kindKey), systemImage: familySymbol)
                        .font(.caption2.bold())
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(.tint.opacity(0.2), in: Capsule())
                }
                Text(presentation.title).font(.headline)
                if !presentation.body.isEmpty {
                    Text(presentation.body).font(.body)
                }
                if presentation.relativeTime != nil {
                    Text(relativeTimeText).font(.footnote).foregroundStyle(.secondary)
                }
            } else {
                if presentation.kindKey != nil {
                    Text(LocalizedStringKey(kindKey)).font(.headline)
                } else {
                    Text(presentation.title).font(.headline)
                }
            }
        }
    }

    private var relativeTimeText: String {
        let value = relativeTime
        let template = NSLocalizedString(value.key, comment: "")
        return RelativeTimeText.fill(template, n: value.n)
    }
}
