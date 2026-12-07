// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum D11Mode {
    case list
    case coins
}

struct D11Balances: View {
    let snapshot: Snapshot?
    let unitsMode: WatchUnitsMode
    let startIndex: Int

    @State private var mode: D11Mode

    init(
        snapshot: Snapshot?,
        unitsMode: WatchUnitsMode,
        initialMode: D11Mode,
        startIndex: Int
    ) {
        self.snapshot = snapshot
        self.unitsMode = unitsMode
        self.startIndex = startIndex
        _mode = State(initialValue: initialMode)
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            switch mode {
            case .list:
                D11BalanceList(snapshot: snapshot, mode: unitsMode) { mode = $0 }
            case .coins:
                D11CoinPager(
                    snapshot: snapshot,
                    mode: unitsMode,
                    startIndex: startIndex
                ) { mode = $0 }
            }
        }
        .fontDesign(.rounded)
    }
}

struct D11ModeSwitch: View {
    let mode: D11Mode
    let onChange: (D11Mode) -> Void

    var body: some View {
        HStack(spacing: 2) {
            segment(title: "List", symbol: "list.bullet", value: .list)
            segment(title: "Coins", symbol: "circle.circle", value: .coins)
        }
        .padding(2)
        .background(Color.white.opacity(0.1), in: Capsule())
    }

    private func segment(title: String, symbol: String, value: D11Mode) -> some View {
        Button { onChange(value) } label: {
            Label(title, systemImage: symbol)
                .font(.system(size: 11, weight: .semibold, design: .rounded))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 5)
                .background(mode == value ? Color.white.opacity(0.22) : .clear, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

struct D11BalanceList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let onModeChange: (D11Mode) -> Void

    private var total: String {
        guard snapshot?.hidden != true else { return "••••" }
        return mode == .fiat ? snapshot?.totals.fiatText ?? "" : snapshot?.totals.unitsText ?? ""
    }

    var body: some View {
        VStack(spacing: 4) {
            Text(total)
                .font(.system(size: 17, weight: .bold, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
            D11ModeSwitch(mode: .list, onChange: onModeChange)
                .padding(.horizontal, 6)
            ScrollView {
                LazyVStack(spacing: 5) {
                    ForEach(snapshot?.rows ?? [], id: \.id) { row in
                        D11BalanceRow(row: row, mode: mode, hidden: snapshot?.hidden == true)
                    }
                }
                .padding(.horizontal, 7)
            }
            .scrollIndicators(.visible)
        }
    }
}

struct D11BalanceRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidden: Bool

    var body: some View {
        let ink = D11Ink(hex: row.tickerColor)
        HStack(spacing: 8) {
            D11Coin(row: row, imageData: nil, diameter: 34, muted: false)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.displayName).font(.system(size: 14, weight: .semibold))
                Text(row.tick).font(.system(size: 10)).foregroundStyle(ink.glow)
            }
            Spacer(minLength: 4)
            Text(hidden ? "••••" : mode == .fiat ? row.fiatText : row.amountText)
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
        }
        .padding(.vertical, 2)
    }
}

struct D11CoinPager: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let onModeChange: (D11Mode) -> Void
    @State private var selection: Int

    init(
        snapshot: Snapshot?,
        mode: WatchUnitsMode,
        startIndex: Int,
        onModeChange: @escaping (D11Mode) -> Void
    ) {
        self.snapshot = snapshot
        self.mode = mode
        self.onModeChange = onModeChange
        let lastIndex = max((snapshot?.rows.count ?? 1) - 1, 0)
        _selection = State(initialValue: min(max(startIndex, 0), lastIndex))
    }

    var body: some View {
        VStack(spacing: 2) {
            D11ModeSwitch(mode: .coins, onChange: onModeChange)
                .padding(.horizontal, 6)
            if let rows = snapshot?.rows, !rows.isEmpty {
                TabView(selection: $selection) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                        coinPage(rows: rows, index: index, row: row)
                            .tag(index)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
            } else {
                Text("No balances")
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    private func coinPage(rows: [SnapshotRow], index: Int, row: SnapshotRow) -> some View {
        let ink = D11Ink(hex: row.tickerColor)
        let dotCount = min(rows.count, 8)
        let activeDot = rows.count < 2 ? 0 : index * max(dotCount - 1, 0) / (rows.count - 1)
        return ZStack {
            D11Glow(color: ink.glow, strength: 0.42)
            VStack(spacing: 1) {
                HStack(spacing: 14) {
                    sideCoin(rows: rows, index: index - 1)
                    D11Coin(row: row, imageData: nil, diameter: 82, muted: false)
                    sideCoin(rows: rows, index: index + 1)
                }
                .frame(maxWidth: .infinity)
                .padding(.horizontal, -34)
                .clipped()
                Text(row.displayName)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .lineLimit(1)
                Text(snapshot?.hidden == true ? "••••" : mode == .fiat ? row.fiatText : row.amountText)
                    .font(.system(size: 20, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
                HStack(spacing: 4) {
                    ForEach(0..<dotCount, id: \.self) { dot in
                        Circle()
                            .fill(dot == activeDot ? ink.glow : Color.white.opacity(0.25))
                            .frame(width: dot == activeDot ? 5 : 3, height: dot == activeDot ? 5 : 3)
                    }
                    Text("\(index + 1) of \(rows.count)")
                        .font(.system(size: 9, weight: .medium, design: .rounded))
                        .foregroundStyle(.white.opacity(0.6))
                        .padding(.leading, 3)
                }
            }
        }
    }

    @ViewBuilder
    private func sideCoin(rows: [SnapshotRow], index: Int) -> some View {
        if rows.indices.contains(index) {
            D11Coin(row: rows[index], imageData: nil, diameter: 56, muted: true)
                .opacity(0.42)
        } else {
            Color.clear.frame(width: 56, height: 56)
        }
    }
}

struct D11Coin: View {
    let row: SnapshotRow?
    let imageData: Data?
    let diameter: CGFloat
    let muted: Bool

    private var ink: D11Ink { D11Ink(hex: row?.tickerColor ?? "#F7931A") }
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

struct D11Glow: View {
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

struct D11Ink {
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
