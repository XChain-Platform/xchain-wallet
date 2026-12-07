// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import WatchKit

enum BalanceRowLayout: Equatable {
    case stacked
    case inline
}

struct BalanceRowView: View {
    static let amountMinimumScale: CGFloat = 0.5

    let name: String
    let chainId: String
    let tick: String
    let tickerColor: String
    let amountCell: (primary: String, secondary: String?)
    let screenWidth: Double
    let image: UIImage?

    init(
        name: String,
        chainId: String,
        tick: String,
        tickerColor: String,
        amountCell: (primary: String, secondary: String?),
        screenWidth: Double = Double(WKInterfaceDevice.current().screenBounds.width),
        image: UIImage? = nil
    ) {
        self.image = image
        self.name = name
        self.chainId = chainId
        self.tick = tick
        self.tickerColor = tickerColor
        self.amountCell = amountCell
        self.screenWidth = screenWidth
    }

    var layout: BalanceRowLayout {
        BalanceRowRules.stacksNameOverAmount(screenWidth: screenWidth) ? .stacked : .inline
    }

    var icon: BalanceRowIcon {
        BalanceRowIcon(chainId: chainId, tick: tick, tickerColor: tickerColor, image: image)
    }

    var body: BalanceRowContent {
        BalanceRowContent(name: name, amountCell: amountCell, layout: layout, icon: icon)
    }
}

struct BalanceRowContent: View {
    let name: String
    let amountCell: (primary: String, secondary: String?)
    let layout: BalanceRowLayout
    let icon: BalanceRowIcon

    var body: some View {
        HStack(spacing: 8) {
            icon
            switch layout {
            case .stacked:
                VStack(alignment: .leading, spacing: 2) {
                    nameAndTicker
                    amount.frame(maxWidth: .infinity, alignment: .trailing)
                }
            case .inline:
                nameAndTicker
                Spacer(minLength: 4)
                amount
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var nameAndTicker: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(name)
                .font(.system(size: 14, weight: .semibold))
                .lineLimit(1)
                .truncationMode(.tail)
            Text(icon.tick)
                .font(.system(size: 10))
                .foregroundStyle(icon.tokenColor)
                .lineLimit(1)
                .accessibilityHidden(true)
        }
    }

    private var amount: some View {
        VStack(alignment: .trailing, spacing: 0) {
            Text(amountCell.primary)
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(BalanceRowView.amountMinimumScale)
            if let secondary = amountCell.secondary {
                Text(secondary)
                    .font(.caption2)
                    .lineLimit(1)
                    .minimumScaleFactor(BalanceRowView.amountMinimumScale)
            }
        }
    }
}

enum BalanceRowCoinRendering: Equatable {
    case complete
    case discOnly
}

struct BalanceRowIcon: View {
    let chainId: String
    let tick: String
    let tickerColor: String
    let rendering: BalanceRowCoinRendering
    let image: UIImage?

    init(
        chainId: String,
        tick: String,
        tickerColor: String,
        rendering: BalanceRowCoinRendering = .complete,
        image: UIImage? = nil
    ) {
        self.image = image
        self.chainId = chainId
        self.tick = tick
        self.tickerColor = tickerColor
        self.rendering = rendering
    }

    var size: Double { BalanceRowRules.iconPoints }

    var tokenColor: Color {
        CoinArtInk(hex: tickerColor).glow
    }

    var chainPipHueDegrees: Int {
        chainId.utf8.reduce(0) { ($0 * 31 + Int($1)) % 360 }
    }

    var body: some View {
        ZStack {
            switch rendering {
            case .complete:
                CoinArt(
                    tick: TokenGlyph.letter(tick: tick),
                    tickerColor: tickerColor,
                    diameter: CGFloat(BalanceRowRules.iconPoints),
                    image: image
                )
            case .discOnly:
                ZStack {
                    Circle().fill(rawTokenColor)
                    Text(TokenGlyph.letter(tick: tick))
                        .font(.system(
                            size: BalanceRowRules.iconPoints * 0.38,
                            weight: .black,
                            design: .rounded
                        ))
                        .foregroundStyle(.white)
                }
            }
        }
        .overlay(alignment: .bottomTrailing) {
            Circle()
                .fill(Color(
                    hue: Double(chainPipHueDegrees) / 360,
                    saturation: 0.8,
                    brightness: 0.95
                ))
                .stroke(.black, lineWidth: 1)
                .frame(
                    width: BalanceRowRules.chainPipPoints,
                    height: BalanceRowRules.chainPipPoints
                )
        }
        .frame(width: BalanceRowRules.iconPoints, height: BalanceRowRules.iconPoints)
        .accessibilityHidden(true)
    }

    private var rawTokenColor: Color {
        let rgb = TokenGlyph.rgb(hex: tickerColor)
        return rgb.map { Color(red: $0.r, green: $0.g, blue: $0.b) } ?? .gray
    }
}
