// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum D12Mode {
    case list
    case coins
}

struct D12ModeButton: View {
    let mode: D12Mode
    let action: () -> Void

    private var symbol: String {
        mode == .coins ? "list.bullet" : "circle.circle"
    }

    private var title: String {
        mode == .coins ? "List" : "Coins"
    }

    var body: some View {
        Button(action: action) {
            VStack(spacing: 1) {
                Image(systemName: symbol)
                    .font(.system(size: 12, weight: .bold))
                Text(title)
                    .font(.system(size: 8, weight: .semibold, design: .rounded))
            }
            .foregroundStyle(.white)
            .frame(width: 42, height: 42)
            .background(.black.opacity(0.68), in: Circle())
            .overlay {
                Circle().stroke(.white.opacity(0.24), lineWidth: 1)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }
}

struct D12BalanceList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let onModeChange: () -> Void

    init(
        snapshot: Snapshot?,
        mode: WatchUnitsMode,
        onModeChange: @escaping () -> Void = {}
    ) {
        self.snapshot = snapshot
        self.mode = mode
        self.onModeChange = onModeChange
    }

    private var total: String {
        guard snapshot?.hidden != true else { return "••••" }
        guard let snapshot else { return "" }
        return mode == .fiat ? snapshot.totals.fiatText : snapshot.totals.unitsText
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 5) {
                HStack(spacing: 7) {
                    D12ModeButton(mode: .list, action: onModeChange)
                    Text(total)
                        .font(.system(size: 20, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.55)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                }

                ForEach(snapshot?.rows ?? [], id: \.id) { row in
                    D12BalanceRow(
                        row: row,
                        mode: mode,
                        hidden: snapshot?.hidden == true
                    )
                }
            }
            .padding(.horizontal, 7)
            .padding(.bottom, 8)
        }
        .scrollIndicators(.visible)
    }
}

struct D12BalanceRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidden: Bool

    private var amount: String {
        hidden ? "••••" : mode == .fiat ? row.fiatText : row.amountText
    }

    var body: some View {
        let ink = D12Ink(hex: row.tickerColor)
        HStack(spacing: 8) {
            D12Coin(row: row, imageData: nil, diameter: 34, muted: false)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.displayName).font(.system(size: 14, weight: .semibold))
                Text(row.tick).font(.system(size: 10)).foregroundStyle(ink.glow)
            }
            Spacer(minLength: 4)
            Text(amount)
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
        }
        .padding(.vertical, 2)
    }
}

struct D12CoinWheel: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let onModeChange: () -> Void

    @State private var crownIndex: Int
    @State private var scrollTarget: Int?

    init(
        snapshot: Snapshot?,
        mode: WatchUnitsMode,
        startIndex: Int,
        onModeChange: @escaping () -> Void = {}
    ) {
        self.snapshot = snapshot
        self.mode = mode
        self.onModeChange = onModeChange
        let lastIndex = max((snapshot?.rows.count ?? 0) - 1, 0)
        let initialIndex = min(max(startIndex, 0), lastIndex)
        _crownIndex = State(initialValue: initialIndex)
        _scrollTarget = State(initialValue: initialIndex)
    }

    private var rows: [SnapshotRow] {
        snapshot?.rows ?? []
    }

    private var upperBound: Int {
        max(rows.count - 1, 0)
    }

    private var selectedIndex: Int {
        min(max(crownIndex, 0), upperBound)
    }

    private var selectedInk: D12Ink {
        guard rows.indices.contains(selectedIndex) else { return D12Ink(hex: "#F7931A") }
        return D12Ink(hex: rows[selectedIndex].tickerColor)
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                D12Glow(color: selectedInk.glow, strength: 0.5)
                ScrollView(.vertical) {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                            coin(row, at: index, width: proxy.size.width)
                                .frame(height: proxy.size.height * 0.42)
                                .id(index)
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.vertical, proxy.size.height * 0.29, for: .scrollContent)
                .scrollPosition(id: $scrollTarget, anchor: .center)
                .scrollIndicators(.visible)
                .digitalCrownRotation(
                    detent: $crownIndex,
                    from: 0,
                    through: upperBound,
                    by: 1,
                    sensitivity: .medium,
                    isContinuous: false,
                    isHapticFeedbackEnabled: true
                ) { _ in
                    scrollTarget = crownIndex
                }
                .onChange(of: scrollTarget) { _, target in
                    if let target {
                        crownIndex = min(max(target, 0), upperBound)
                    }
                }

                D12ModeButton(mode: .coins, action: onModeChange)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .padding(.leading, 5)
            }
            .clipped()
        }
    }

    @ViewBuilder
    private func coin(_ row: SnapshotRow, at index: Int, width: CGFloat) -> some View {
        let focused = index == selectedIndex
        let diameter = min(width * (focused ? 0.46 : 0.18), focused ? 94 : 38)
        VStack(spacing: 1) {
            D12Coin(row: row, imageData: nil, diameter: diameter, muted: !focused)
            if focused {
                Text(row.displayName)
                    .font(.system(size: 14, weight: .bold, design: .rounded))
                    .lineLimit(1)
                Text(snapshot?.hidden == true ? "••••" : mode == .fiat ? row.fiatText : row.amountText)
                    .font(.system(size: 13, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
            }
        }
        .opacity(focused ? 1 : 0.42)
        .animation(.easeOut(duration: 0.16), value: selectedIndex)
    }
}

struct D12Coin: View {
    let row: SnapshotRow?
    let imageData: Data?
    let diameter: CGFloat
    let muted: Bool

    private var ink: D12Ink { D12Ink(hex: row?.tickerColor ?? "#F7931A") }
    private var image: UIImage? { imageData.flatMap(UIImage.init(data:)) }

    var body: some View {
        ZStack {
            Circle().fill(
                AngularGradient(colors: [ink.deep, ink.glow, ink.fill, ink.deep, ink.glow], center: .center)
            )
            Circle().fill(Color.black.opacity(0.34)).padding(4)
            Circle().fill(
                RadialGradient(colors: [ink.fill, ink.deep], center: .topLeading, startRadius: 2, endRadius: diameter)
            )
            .padding(7)
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
                    .frame(width: min(48, diameter * 0.58), height: min(48, diameter * 0.58))
                    .clipShape(Circle())
            } else {
                Text(row.map { String($0.tick.prefix(1)) } ?? "X")
                    .font(.system(size: min(38, diameter * 0.38), weight: .black, design: .rounded))
                    .foregroundStyle(ink.onFill)
            }
            Circle().stroke(ink.glow.opacity(0.8), lineWidth: 2)
        }
        .frame(width: diameter, height: diameter)
        .saturation(muted ? 0.05 : 1)
        .shadow(color: ink.glow.opacity(0.55), radius: 13)
    }
}

struct D12Glow: View {
    let color: Color
    let strength: Double

    var body: some View {
        RadialGradient(
            colors: [color.opacity(strength), color.opacity(strength * 0.28), .clear],
            center: UnitPoint(x: 0.5, y: 0.42),
            startRadius: 0,
            endRadius: 145
        )
        .ignoresSafeArea()
    }
}

struct D12Ink {
    let fill: Color
    let deep: Color
    let glow: Color
    let onFill: Color

    init(hex: String) {
        let value = UInt64(hex.dropFirst(), radix: 16) ?? 0xF7931A
        let red = CGFloat((value >> 16) & 0xFF) / 255
        let green = CGFloat((value >> 8) & 0xFF) / 255
        let blue = CGFloat(value & 0xFF) / 255
        var hue: CGFloat = 0
        var saturation: CGFloat = 0
        var brightness: CGFloat = 0
        UIColor(red: red, green: green, blue: blue, alpha: 1)
            .getHue(&hue, saturation: &saturation, brightness: &brightness, alpha: nil)
        let clampedSaturation = saturation < 0.08 ? 0.35 : max(saturation, 0.35)
        let clampedBrightness = min(max(brightness, 0.45), 0.8)
        let fillUi = UIColor(hue: hue, saturation: clampedSaturation,
                             brightness: clampedBrightness, alpha: 1)
        let deepUi = UIColor(hue: hue, saturation: clampedSaturation,
                             brightness: clampedBrightness * 0.45, alpha: 1)
        let glowUi = UIColor(hue: hue, saturation: max(clampedSaturation, 0.6),
                             brightness: 1, alpha: 1)
        fill = Color(fillUi)
        deep = Color(deepUi)
        glow = Color(glowUi)
        onFill = clampedBrightness > 0.62 ? .black : .white
    }
}
#endif
