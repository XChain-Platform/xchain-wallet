// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum D13Mode {
    case list
    case coins
}

struct D13ModeButtons: View {
    let mode: D13Mode
    let row: SnapshotRow?
    let select: (D13Mode) -> Void

    var body: some View {
        HStack(spacing: 12) {
            button(title: "List", symbol: "list.bullet", target: .list)
            button(title: "Coins", symbol: "circle.circle", target: .coins)
        }
    }

    private var ink: D13Ink { D13Ink(hex: row?.tickerColor ?? "#F7931A") }

    private func button(title: String, symbol: String, target: D13Mode) -> some View {
        Button { select(target) } label: {
            Label(title, systemImage: symbol)
                .labelStyle(.iconOnly)
                .font(.system(size: 14, weight: .semibold))
                .frame(width: 32, height: 32)
                .background(mode == target ? ink.glow.opacity(0.3) : Color.white.opacity(0.08), in: Circle())
                .foregroundStyle(mode == target ? ink.glow : Color.white.opacity(0.65))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }
}

struct D13BalanceList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 5) {
                HStack {
                    Text(snapshot?.walletName ?? "Wallet")
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    Text(total)
                        .font(.system(size: 13, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                }
                ForEach(snapshot?.rows ?? [], id: \.id) { row in
                    D13BalanceRow(row: row, mode: mode, hidden: snapshot?.hidden == true)
                }
            }
            .padding(.horizontal, 7)
        }
        .scrollIndicators(.visible)
    }

    private var total: String {
        guard snapshot?.hidden != true else { return "••••" }
        guard let snapshot else { return "" }
        return mode == .fiat ? snapshot.totals.fiatText : snapshot.totals.unitsText
    }
}

struct D13BalanceRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidden: Bool

    var body: some View {
        HStack(spacing: 8) {
            D13Coin(row: row, imageData: nil, diameter: 34, muted: false)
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

    private var ink: D13Ink { D13Ink(hex: row.tickerColor) }
    private var amount: String {
        hidden ? "••••" : (mode == .fiat ? row.fiatText : row.amountText)
    }
}

struct D13CoinPages: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    @State private var selection: Int

    init(snapshot: Snapshot?, mode: WatchUnitsMode, startIndex: Int) {
        self.snapshot = snapshot
        self.mode = mode
        _selection = State(initialValue: startIndex)
    }

    var body: some View {
        TabView(selection: $selection) {
            ForEach(Array((snapshot?.rows ?? []).enumerated()), id: \.element.id) { index, row in
                D13CoinPage(row: row, mode: mode, hidden: snapshot?.hidden == true)
                    .tag(index)
            }
        }
        .tabViewStyle(.verticalPage)
    }
}

struct D13CoinPage: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidden: Bool

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                D13Glow(color: ink.glow, strength: 0.5)
                VStack(spacing: 4) {
                    Spacer(minLength: 0)
                    D13Coin(
                        row: row,
                        imageData: nil,
                        diameter: proxy.size.width < 190 ? 82 : 98,
                        muted: false
                    )
                    Text(row.displayName)
                        .font(.system(size: 18, weight: .bold, design: .rounded))
                        .lineLimit(1)
                    Text(amount)
                        .font(.system(size: proxy.size.width < 190 ? 22 : 26,
                                      weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .minimumScaleFactor(0.65)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 8)
            }
        }
    }

    private var ink: D13Ink { D13Ink(hex: row.tickerColor) }
    private var amount: String {
        hidden ? "••••" : (mode == .fiat ? row.fiatText : row.amountText)
    }
}

struct D13Coin: View {
    let row: SnapshotRow?
    let imageData: Data?
    let diameter: CGFloat
    let muted: Bool

    private var ink: D13Ink { D13Ink(hex: row?.tickerColor ?? "#F7931A") }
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

struct D13Glow: View {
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

struct D13Ink {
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
