// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum D14Screen {
    @MainActor
    static func content(screen: String, model: RootViewModel) -> AnyView? {
        let snapshot = model.snapshot

        switch screen {
        case "balances-fiat":
            return AnyView(D14Balances(
                snapshot: snapshot,
                mode: .fiat,
                hidesAmounts: false,
                initialLayout: .list,
                initialSelectedIndex: 0
            ))
        case "balances-units":
            return AnyView(D14Balances(
                snapshot: snapshot,
                mode: .units,
                hidesAmounts: false,
                initialLayout: .coins,
                initialSelectedIndex: 0
            ))
        case "balances-capped":
            return AnyView(D14Balances(
                snapshot: snapshot,
                mode: .fiat,
                hidesAmounts: false,
                initialLayout: .coins,
                initialSelectedIndex: 2
            ))
        case "hidden-amounts":
            return AnyView(D14Balances(
                snapshot: snapshot,
                mode: .fiat,
                hidesAmounts: true,
                initialLayout: .list,
                initialSelectedIndex: 0
            ))
        default:
            return nil
        }
    }
}

struct D14Canvas: View {
    let content: AnyView

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            content
        }
        .fontDesign(.rounded)
    }
}

private enum D14Layout {
    case list
    case coins
}

private struct D14Balances: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let hidesAmounts: Bool
    @State private var layout: D14Layout
    @State private var selectedIndex: Int

    init(
        snapshot: Snapshot?,
        mode: WatchUnitsMode,
        hidesAmounts: Bool,
        initialLayout: D14Layout,
        initialSelectedIndex: Int
    ) {
        self.snapshot = snapshot
        self.mode = mode
        self.hidesAmounts = hidesAmounts
        _layout = State(initialValue: initialLayout)
        _selectedIndex = State(initialValue: initialSelectedIndex)
    }

    var body: some View {
        switch layout {
        case .list:
            D14BalanceList(
                snapshot: snapshot,
                mode: mode,
                hidesAmounts: hidesAmounts,
                onSwitch: { layout = .coins }
            )
        case .coins:
            D14CoinStage(
                snapshot: snapshot,
                mode: mode,
                hidesAmounts: hidesAmounts,
                selectedIndex: $selectedIndex,
                onSwitch: { layout = .list }
            )
        }
    }
}

private struct D14BalanceList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let hidesAmounts: Bool
    let onSwitch: () -> Void

    private var total: String {
        if hidesAmounts { return "••••" }
        guard let snapshot else { return "" }
        return mode == .fiat ? snapshot.totals.fiatText : snapshot.totals.unitsText
    }

    var body: some View {
        VStack(spacing: 2) {
            D14ModeHeader(
                total: total,
                switchTitle: "Coins",
                action: onSwitch
            )
            ScrollView {
                LazyVStack(spacing: 5) {
                    ForEach(snapshot?.rows ?? [], id: \.id) { row in
                        D14BalanceRow(row: row, mode: mode, hidesAmount: hidesAmounts)
                    }
                    if snapshot?.capped == true {
                        Label("More on phone", systemImage: "iphone")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.secondary)
                            .padding(.vertical, 4)
                    }
                }
                .padding(.leading, 7)
                .padding(.trailing, 3)
                .padding(.bottom, 12)
            }
            .scrollIndicators(.visible)
        }
    }
}

private struct D14BalanceRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidesAmount: Bool

    private var ink: D14Ink { D14Ink(hex: row.tickerColor) }
    private var amount: String {
        if hidesAmount { return "••••" }
        return mode == .fiat ? row.fiatText : row.amountText
    }

    var body: some View {
        HStack(spacing: 8) {
            D14Coin(row: row, imageData: nil, diameter: 34, muted: false)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.displayName)
                    .font(.system(size: 14, weight: .semibold))
                    .lineLimit(1)
                Text(row.tick)
                    .font(.system(size: 10))
                    .foregroundStyle(ink.glow)
            }
            Spacer(minLength: 4)
            Text(amount)
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.65)
        }
        .padding(.vertical, 2)
    }
}

private struct D14CoinStage: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let hidesAmounts: Bool
    @Binding var selectedIndex: Int
    let onSwitch: () -> Void

    private var rows: [SnapshotRow] { snapshot?.rows ?? [] }
    private var safeIndex: Int { min(selectedIndex, max(rows.count - 1, 0)) }
    private var row: SnapshotRow? { rows.indices.contains(safeIndex) ? rows[safeIndex] : nil }
    private var ink: D14Ink { D14Ink(hex: row?.tickerColor ?? "#F7931A") }
    private var amount: String {
        if hidesAmounts { return "••••" }
        guard let row else { return "" }
        return mode == .fiat ? row.fiatText : row.amountText
    }
    private var total: String {
        if hidesAmounts { return "••••" }
        guard let snapshot else { return "" }
        return mode == .fiat ? snapshot.totals.fiatText : snapshot.totals.unitsText
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                D14Glow(color: ink.glow, strength: 0.5)
                VStack(spacing: 2) {
                    D14ModeHeader(total: total, switchTitle: "List", action: onSwitch)
                    Spacer(minLength: 0)
                    D14Coin(
                        row: row,
                        imageData: nil,
                        diameter: proxy.size.width < 190 ? 76 : 88,
                        muted: false
                    )
                    Text(row?.displayName ?? "Wallet")
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                        .lineLimit(1)
                    Text(amount)
                        .font(.system(size: proxy.size.width < 190 ? 21 : 24,
                                      weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .minimumScaleFactor(0.65)
                        .lineLimit(1)
                    HStack(spacing: 4) {
                        Text("\(safeIndex + 1) of \(max(rows.count, 1))")
                        if let change = row?.changeText {
                            Text("•")
                            Text(change)
                        }
                    }
                    .font(.system(size: 9, weight: .semibold, design: .rounded))
                    .foregroundStyle(.white.opacity(0.58))
                    Spacer(minLength: 0)
                    D14CoinStrip(rows: rows, selectedIndex: $selectedIndex)
                        .frame(height: 34)
                }
            }
        }
    }
}

private struct D14ModeHeader: View {
    let total: String
    let switchTitle: String
    let action: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            VStack(alignment: .leading, spacing: -1) {
                Text("Wallet total")
                    .font(.system(size: 9, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.55))
                Text(total)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            Spacer(minLength: 2)
            Button(action: action) {
                HStack(spacing: 3) {
                    Image(systemName: switchTitle == "List" ? "list.bullet" : "circle.grid.2x2.fill")
                    Text(switchTitle)
                }
                .font(.system(size: 10, weight: .bold, design: .rounded))
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(Color.white.opacity(0.13), in: Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Show \(switchTitle.lowercased())")
        }
        .padding(.horizontal, 7)
    }
}

private struct D14CoinStrip: View {
    let rows: [SnapshotRow]
    @Binding var selectedIndex: Int

    private let offsets = Array(-3...3)

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: 10) {
                    ForEach(offsets, id: \.self) { offset in
                        if let index = rowIndex(at: offset) {
                            let row = rows[index]
                            let selected = offset == 0
                            Button {
                                withAnimation(.easeInOut(duration: 0.18)) {
                                    selectedIndex = index
                                }
                            } label: {
                                D14Coin(row: row, imageData: nil,
                                        diameter: selected ? 28 : 22, muted: false)
                                    .overlay {
                                        if selected {
                                            Circle()
                                                .stroke(.white, lineWidth: 2)
                                                .padding(-3)
                                        }
                                    }
                                    .frame(width: 32, height: 32)
                            }
                            .buttonStyle(.plain)
                            .id(offset)
                            .accessibilityLabel(row.displayName)
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }
                }
                .padding(.horizontal, 2)
            }
            .scrollIndicators(.hidden)
            .onAppear {
                proxy.scrollTo(0, anchor: .center)
            }
        }
    }

    private func rowIndex(at offset: Int) -> Int? {
        guard !rows.isEmpty else { return nil }
        return (selectedIndex + offset % rows.count + rows.count) % rows.count
    }
}

private struct D14Coin: View {
    let row: SnapshotRow?
    let imageData: Data?
    let diameter: CGFloat
    let muted: Bool

    private var ink: D14Ink { D14Ink(hex: row?.tickerColor ?? "#F7931A") }
    private var image: UIImage? { imageData.flatMap(UIImage.init(data:)) }

    var body: some View {
        ZStack {
            Circle().fill(
                AngularGradient(colors: [ink.deep, ink.glow, ink.fill, ink.deep, ink.glow], center: .center)
            )
            Circle().fill(Color.black.opacity(0.34)).padding(4)
            Circle().fill(
                RadialGradient(colors: [ink.fill, ink.deep], center: .topLeading,
                               startRadius: 2, endRadius: diameter)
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

private struct D14Glow: View {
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

private struct D14Ink {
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
