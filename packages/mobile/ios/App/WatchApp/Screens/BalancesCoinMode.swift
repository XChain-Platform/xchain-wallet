// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation
import SwiftUI

struct BalancesCoinMode: View {
    static let crownStep = 1
    static let positionKey = "w1.coinPosition"

    let rows: [BalancesScreenRow]
    @Binding var selectedIndex: Int
    @Binding var crownDetent: Int

    var safeIndex: Int {
        BalancesModeRules.step(index: selectedIndex, count: rows.count, delta: 0)
    }

    var selectedRow: BalancesScreenRow? {
        rows.indices.contains(safeIndex) ? rows[safeIndex] : nil
    }

    var crownUpperBound: Int { max(rows.count - 1, 0) }

    var body: some View {
        GeometryReader { proxy in
            let stripFrame = BalancesModeRules.stripFrame(
                screenHeight: Double(proxy.size.height)
            )
            let diameter = CGFloat(BalancesModeRules.coinArtDiameter(
                width: Double(proxy.size.width),
                height: Double(proxy.size.height)
            ))
            VStack(spacing: CGFloat(BalancesModeRules.coinStackSpacing)) {
                Spacer(minLength: 0)
                if let item = selectedRow {
                    NavigationLink(value: item.selection) {
                        VStack(spacing: 2) {
                            CoinArt(
                                tick: item.row.tick,
                                tickerColor: item.row.tickerColor,
                                diameter: diameter,
                                image: item.icon
                            )
                            Text(item.row.displayName)
                                .font(.system(size: 17, weight: .bold, design: .rounded))
                                .lineLimit(1)
                            Text(amount(for: item))
                                .font(.system(
                                    size: proxy.size.width < 190 ? 21 : 24,
                                    weight: .heavy,
                                    design: .rounded
                                ))
                                .monospacedDigit()
                                .minimumScaleFactor(0.65)
                                .lineLimit(1)
                            HStack(spacing: 4) {
                                Text(positionText)
                                if let change = item.row.changeText {
                                    Text("•")
                                    Text(change)
                                }
                            }
                            .font(.system(size: 9, weight: .semibold, design: .rounded))
                            .foregroundStyle(.white.opacity(0.58))
                        }
                        .id(item.id)
                        .transition(.opacity.combined(with: .scale(scale: 0.92)))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: item.row.displayName))
                }
                Spacer(minLength: 0)
                BalancesCoinStrip(
                    rows: rows,
                    selectedIndex: safeIndex,
                    select: select,
                    edgeInset: CGFloat(BalancesModeRules.stripEdgeInset),
                    bandBottomExtension: CGFloat(
                        max(Double(proxy.size.height) - stripFrame.upperBound, 0)
                    )
                )
                    .frame(height: CGFloat(stripFrame.upperBound - stripFrame.lowerBound))
                    .padding(.bottom, CGFloat(
                        max(Double(proxy.size.height) - stripFrame.upperBound, 0)
                    ))
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
            .background {
                // Keep the full-screen glow out of layout so it cannot stretch the stack.
                if let item = selectedRow {
                    CoinGlow(color: CoinArtInk(hex: item.row.tickerColor).glow, strength: 0.5)
                }
            }
        }
        // Measure down to the screen edge (the strip keeps its own corner clearance).
        .ignoresSafeArea(.container, edges: .bottom)
        .animation(.easeInOut(duration: 0.18), value: safeIndex)
        .focusable(true)
        .digitalCrownRotation(
            detent: $crownDetent,
            from: 0,
            through: crownUpperBound,
            by: Self.crownStep,
            sensitivity: .medium,
            isContinuous: false,
            isHapticFeedbackEnabled: true
        ) { _ in
            select(BalancesModeRules.step(
                index: selectedIndex,
                count: rows.count,
                delta: crownDetent - selectedIndex
            ))
        }
        .digitalCrownAccessory(.hidden)
        .scrollIndicators(.hidden)
    }

    var positionText: String {
        String(
            format: NSLocalizedString(Self.positionKey, comment: ""),
            safeIndex + 1,
            max(rows.count, 1)
        )
    }

    func select(_ index: Int) {
        let next = BalancesModeRules.step(
            index: selectedIndex,
            count: rows.count,
            delta: index - selectedIndex
        )
        withAnimation(.easeInOut(duration: 0.18)) {
            selectedIndex = next
            crownDetent = next
        }
    }

    private func amount(for item: BalancesScreenRow) -> String {
        item.line.primary?.text
            ?? item.line.primary?.key.map { NSLocalizedString($0, comment: "") }
            ?? ""
    }
}
