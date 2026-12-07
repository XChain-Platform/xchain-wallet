// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum D15Mode {
    case list
    case coins
}

struct D15ModeButton: View {
    let mode: D15Mode
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: mode == .coins ? "list.bullet" : "circle.circle")
                .font(.system(size: 15, weight: .bold))
                .frame(width: 38, height: 38)
                .background(Color.white.opacity(0.16), in: Circle())
                .overlay(Circle().stroke(Color.white.opacity(0.24), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(mode == .coins ? "Show balance list" : "Show coins")
    }
}

struct D15BalanceList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 5) {
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(snapshot?.walletName ?? "Wallet")
                            .font(.system(size: 16, weight: .bold, design: .rounded))
                        Text("Total")
                            .font(.system(size: 10, weight: .medium, design: .rounded))
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 4)
                    Text(total)
                        .font(.system(size: 15, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                }
                .padding(.horizontal, 7)
                .padding(.bottom, 2)

                ForEach(snapshot?.rows ?? [], id: \.id) { row in
                    D15BalanceRow(row: row, mode: mode, hidden: snapshot?.hidden == true)
                }
            }
            .padding(.horizontal, 7)
            .padding(.bottom, 28)
        }
        .scrollIndicators(.visible)
    }

    private var total: String {
        guard snapshot?.hidden != true else { return "••••" }
        guard let snapshot else { return "" }
        return mode == .fiat ? snapshot.totals.fiatText : snapshot.totals.unitsText
    }
}

struct D15BalanceRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidden: Bool

    var body: some View {
        let ink = D15Ink(hex: row.tickerColor)
        HStack(spacing: 8) {
            D15Coin(row: row, imageData: nil, diameter: 34, muted: false)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.displayName).font(.system(size: 14, weight: .semibold))
                Text(row.tick).font(.system(size: 10)).foregroundStyle(ink.glow)
            }
            Spacer(minLength: 4)
            Text(hidden ? "••••" : (mode == .fiat ? row.fiatText : row.amountText))
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
        }
        .padding(.vertical, 2)
    }
}

struct D15FocusList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let startIndex: Int

    @State private var centeredID: String?

    init(snapshot: Snapshot?, mode: WatchUnitsMode, startIndex: Int) {
        self.snapshot = snapshot
        self.mode = mode
        self.startIndex = startIndex
        let rows = snapshot?.rows ?? []
        let index = min(max(startIndex, 0), max(rows.count - 1, 0))
        _centeredID = State(initialValue: rows.isEmpty ? nil : rows[index].id)
    }

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                LazyVStack(spacing: 6) {
                    ForEach(snapshot?.rows ?? [], id: \.id) { row in
                        let focused = centeredID == row.id
                        D15FocusRow(
                            row: row,
                            mode: mode,
                            hidden: snapshot?.hidden == true,
                            focused: focused
                        )
                        .frame(height: focused ? min(proxy.size.height * 0.68, 132) : 34)
                        .id(row.id)
                        .scrollTransition(.interactive, axis: .vertical) { content, phase in
                            content
                                .scaleEffect(CGFloat(1 - min(abs(phase.value), 1) * 0.16))
                                .opacity(1 - min(abs(phase.value), 1) * 0.3)
                        }
                    }
                }
                .scrollTargetLayout()
            }
            .contentMargins(
                .vertical,
                max((proxy.size.height - min(proxy.size.height * 0.68, 132)) / 2, 8),
                for: .scrollContent
            )
            .scrollIndicators(.visible)
            .scrollPosition(id: $centeredID, anchor: .center)
        }
    }
}

struct D15FocusRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidden: Bool
    let focused: Bool

    var body: some View {
        Group {
            if focused {
                VStack(spacing: 1) {
                    D15Coin(row: row, imageData: nil, diameter: 72, muted: false)
                    Text(row.displayName)
                        .font(.system(size: 14, weight: .bold, design: .rounded))
                        .lineLimit(1)
                    Text(amount)
                        .font(.system(size: 19, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                    if let change = row.changeText {
                        Label(change, systemImage: row.up == false ? "arrow.down" : "arrow.up")
                            .font(.system(size: 10, weight: .semibold, design: .rounded))
                            .foregroundStyle(row.up == false ? Color.red : Color.green)
                    }
                }
            } else {
                HStack(spacing: 7) {
                    D15Coin(row: row, imageData: nil, diameter: 27, muted: false)
                    Text(row.displayName)
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .lineLimit(1)
                    Spacer(minLength: 3)
                    Text(amount)
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                }
                .padding(.horizontal, 8)
            }
        }
    }

    private var amount: String {
        hidden ? "••••" : (mode == .fiat ? row.fiatText : row.amountText)
    }
}

struct D15Coin: View {
    let row: SnapshotRow?
    let imageData: Data?
    let diameter: CGFloat
    let muted: Bool

    private var ink: D15Ink { D15Ink(hex: row?.tickerColor ?? "#F7931A") }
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

struct D15Glow: View {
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

struct D15Ink {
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
