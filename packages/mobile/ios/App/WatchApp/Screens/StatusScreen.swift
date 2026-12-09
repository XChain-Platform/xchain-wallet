// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI

struct StatusScreen: View {
    static let logoName = "XChainLogo"
    static let appNameKey = "about.appName"
    static let connectedKey = "about.connected"
    static let notConnectedKey = "about.notConnected"

    let reachable: Bool
    let hideAmounts: Bool
    let appVersion: String
    let walletName: String
    let networkName: String
    let onToggleHideAmounts: (Bool) -> Void

    init(
        reachable: Bool,
        balancesAt _: Int64?,
        session _: String?,
        hideAmounts: Bool,
        appVersion: String,
        walletName: String? = nil,
        networkName: String? = nil,
        onToggleHideAmounts: @escaping (Bool) -> Void
    ) {
        let details = WatchSnapshotDetails.current
        self.reachable = reachable
        self.hideAmounts = hideAmounts
        self.appVersion = appVersion
        self.walletName = walletName ?? details.walletName
        self.networkName = (networkName ?? details.networkName).capitalized
        self.onToggleHideAmounts = onToggleHideAmounts
    }

    var rows: [StatusRows.Row] {
        StatusRows.rows(
            reachable: reachable,
            connectedKey: Self.connectedKey,
            notConnectedKey: Self.notConnectedKey
        )
    }

    var body: some View {
        ScrollView {
            content
        }
        .scrollIndicators(.hidden)
    }

    var content: some View {
        VStack(spacing: 7) {
            Image(Self.logoName)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: 108)
            Text(LocalizedStringKey(Self.appNameKey))
                .font(.system(size: 17, weight: .bold))
            (Text(LocalizedStringKey("state.version")) + Text(verbatim: " \(appVersion)"))
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            Text(verbatim: walletName)
                .font(.system(size: 13, weight: .bold))
            Text(verbatim: networkName)
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            ForEach(rows, id: \.labelKey) { row in
                StatusDetailRow(labelKey: row.labelKey, valueKey: row.valueKey)
            }
            Toggle(
                LocalizedStringKey("state.hideAmounts"),
                isOn: Binding(
                    get: { hideAmounts },
                    set: onToggleHideAmounts
                )
            )
            .font(.system(size: 12, design: .rounded))
            .padding(.horizontal, 8)
        }
        .padding(.horizontal, 8)
    }
}

struct StatusDetailRow: View {
    let labelKey: String
    let valueKey: String

    var body: some View {
        HStack {
            Text(LocalizedStringKey(labelKey))
                .foregroundStyle(.secondary)
            Spacer()
            Text(LocalizedStringKey(valueKey))
                .fontWeight(.semibold)
        }
        .font(.system(size: 12, design: .rounded))
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(Color.white.opacity(0.055), in: Capsule())
    }
}
