// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI

protocol WatchMenuControlLabeling {}

extension WatchMenuControlLabeling {
    func controlLabel(_ key: String) -> String {
        AccessibilityLabels.control(key) { NSLocalizedString($0, comment: "") }
    }
}

struct WatchMenuScreen: View, WatchMenuControlLabeling {
    static let aboutKey = "w1.about"

    let mode: WatchUnitsMode
    let isTestNetwork: Bool
    let unreadCount: Int
    let waitingCount: Int
    let walletName: String
    let setMode: (WatchUnitsMode) -> Void
    let open: (WatchScreen) -> Void

    init(
        mode: WatchUnitsMode,
        isTestNetwork: Bool,
        unreadCount: Int,
        waitingCount: Int,
        walletName: String? = nil,
        setMode: @escaping (WatchUnitsMode) -> Void,
        open: @escaping (WatchScreen) -> Void
    ) {
        self.mode = mode
        self.isTestNetwork = isTestNetwork
        self.unreadCount = unreadCount
        self.waitingCount = waitingCount
        self.walletName = walletName ?? WatchSnapshotDetails.current.walletName
        self.setMode = setMode
        self.open = open
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 5) {
                HStack {
                    Text(walletName)
                        .font(.system(size: 17, weight: .bold))
                        .lineLimit(1)
                    Spacer()
                    Text(LocalizedStringKey("w1.menu"))
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }

                if waitingCount > 0 {
                    countButton(
                        "w1.requests",
                        symbol: "exclamationmark.bubble.fill",
                        color: .orange,
                        count: waitingCount,
                        destination: .alertDetail
                    )
                }
                routeButton(
                    "w1.receive",
                    symbol: "qrcode",
                    color: .teal,
                    destination: .receive
                )
                countButton(
                    "w3.title",
                    symbol: "bell.fill",
                    color: .red,
                    count: unreadCount,
                    destination: .alerts
                )
                NavigationLink {
                    AmountsChoiceScreen(
                        mode: mode,
                        isTestNetwork: isTestNetwork,
                        setMode: setMode
                    )
                } label: {
                    menuRow(
                        "w1.amounts",
                        symbol: "eye.fill",
                        color: .purple,
                        detailKey: mode == .units
                            ? AmountsChoiceScreen.unitsKey
                            : AmountsChoiceScreen.fiatKey
                    )
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(verbatim: controlLabel("w1.amounts")))
                routeButton(
                    Self.aboutKey,
                    symbol: "info.circle.fill",
                    color: .green,
                    destination: .status
                )
            }
            .padding(.horizontal, 6)
        }
        .scrollIndicators(.hidden)
    }

    func countLabel(_ key: String, count: Int) -> String {
        AccessibilityLabels.labeled(
            key,
            value: String(count),
            localized: true,
            text: localized
        )
    }

    func routeButton(
        _ key: String,
        symbol: String,
        color: Color,
        destination: WatchScreen
    ) -> some View {
        Button { open(destination) } label: {
            menuRow(key, symbol: symbol, color: color)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: controlLabel(key)))
    }

    func countButton(
        _ key: String,
        symbol: String,
        color: Color,
        count: Int,
        destination: WatchScreen
    ) -> some View {
        Button { open(destination) } label: {
            menuRow(key, symbol: symbol, color: color, count: count)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: countLabel(key, count: count)))
    }

    func menuRow(
        _ key: String,
        symbol: String,
        color: Color,
        count: Int? = nil,
        detailKey: String? = nil
    ) -> some View {
        HStack(spacing: 9) {
            MenuRowIcon(symbol: symbol, color: color)
            Text(LocalizedStringKey(key))
                .font(.system(size: 14, weight: .semibold))
            Spacer()
            if let count {
                Text(verbatim: String(count))
                    .foregroundStyle(.secondary)
            }
            if let detailKey {
                Text(LocalizedStringKey(detailKey))
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.secondary)
            }
            Image(systemName: "chevron.right")
                .font(.system(size: 9, weight: .bold))
                .foregroundStyle(.secondary)
        }
        .padding(.vertical, 4)
        .padding(.horizontal, 7)
        .background(Color.white.opacity(0.055), in: Capsule())
        .contentShape(Capsule())
    }

    private func localized(_ key: String) -> String {
        NSLocalizedString(key, comment: "")
    }
}

struct AmountsChoiceScreen: View, WatchMenuControlLabeling {
    static let fiatKey = "w1.fiat"
    static let noFiatTestNetworksKey = "w1.noFiatTestNetworks"
    static let titleKey = "w1.showAmountsIn"
    static let unitsKey = "w1.units"

    let mode: WatchUnitsMode
    let isTestNetwork: Bool
    let setMode: (WatchUnitsMode) -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 5) {
                Text(LocalizedStringKey(Self.titleKey))
                    .font(.system(size: 17, weight: .bold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                choiceButton(Self.fiatKey, mode: .fiat, color: .purple)
                    .disabled(!canSelect(.fiat))
                if isTestNetwork {
                    Text(LocalizedStringKey(Self.noFiatTestNetworksKey))
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 7)
                        .accessibilityLabel(Text(verbatim: controlLabel("w1.noFiatTestNetworks")))
                }
                choiceButton(Self.unitsKey, mode: .units, color: .purple)
            }
            .padding(.horizontal, 6)
        }
        .scrollIndicators(.hidden)
    }

    func select(_ newMode: WatchUnitsMode) {
        guard newMode != mode else { return }
        guard canSelect(newMode) else { return }
        setMode(newMode)
    }

    func canSelect(_ newMode: WatchUnitsMode) -> Bool {
        newMode != .fiat || !isTestNetwork
    }

    func choiceButton(_ key: String, mode choice: WatchUnitsMode, color: Color) -> some View {
        Button { select(choice) } label: {
            HStack(spacing: 9) {
                MenuRowIcon(
                    symbol: choice == .fiat ? "dollarsign" : "number",
                    color: color
                )
                Text(LocalizedStringKey(key))
                    .font(.system(size: 14, weight: .semibold))
                Spacer()
                if mode == choice {
                    Image(systemName: "checkmark")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(color)
                }
            }
            .padding(.vertical, 4)
            .padding(.horizontal, 7)
            .background(Color.white.opacity(0.055), in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: controlLabel(key)))
        .accessibilityAddTraits(mode == choice ? .isSelected : [])
    }
}

struct MenuRowIcon: View {
    let symbol: String
    let color: Color

    var body: some View {
        Circle()
            .fill(color.opacity(0.22))
            .frame(width: 30, height: 30)
            .overlay {
                Image(systemName: symbol)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(color)
            }
    }
}
