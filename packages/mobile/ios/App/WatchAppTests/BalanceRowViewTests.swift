// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class BalanceRowViewTests: XCTestCase {
    func testIconIsTwentyEightPointsAndPipUsesChain() {
        let bitcoin = makeRow(chainId: "bitcoin-mainnet")
        let ethereum = makeRow(chainId: "ethereum-mainnet")

        XCTAssertEqual(bitcoin.body.icon.size, 28)
        XCTAssertEqual(bitcoin.body.icon.chainId, "bitcoin-mainnet")
        XCTAssertEqual(ethereum.body.icon.chainId, "ethereum-mainnet")
        XCTAssertEqual(bitcoin.body.icon.chainPipHueDegrees, 37)
        XCTAssertEqual(ethereum.body.icon.chainPipHueDegrees, 126)
        XCTAssertNotEqual(
            bitcoin.body.icon.chainPipHueDegrees,
            ethereum.body.icon.chainPipHueDegrees
        )
    }

    func testIconCentersLetterAndKeepsChainPip() throws {
        let icon = BalanceRowIcon(
            chainId: "ethereum-mainnet",
            tick: "X",
            tickerColor: "#112244"
        )
        let discOnly = BalanceRowIcon(
            chainId: "ethereum-mainnet",
            tick: "X",
            tickerColor: "#112244",
            rendering: .discOnly
        )
        let rendered = try renderPixels(icon)
        let control = try renderPixels(discOnly)

        XCTAssertTrue(hasNearWhiteCenterPixel(rendered))

        XCTAssertTrue(hasBrightOuterRing(rendered))
        XCTAssertFalse(hasBrightOuterRing(control))

        let expectedPip: RGBA = (48, 242, 68, 255)
        XCTAssertTrue(hasLowerRightPixel(rendered, near: expectedPip, tolerance: 40))
    }

    func testSmallRowStacksNameOverUnpricedAmount() {
        let row = makeRow(
            fiatMode: true,
            noPrice: true,
            screenWidth: BalanceRowRules.stackBelowWidth - 1
        )

        XCTAssertEqual(row.name, "Bitcoin")
        XCTAssertEqual(row.body.layout, .stacked)
        XCTAssertEqual(row.amountCell.primary, "No price yet")
        XCTAssertEqual(row.amountCell.secondary, "0.5 BTC")
    }

    func testLargeRowPlacesNameAndAmountInline() {
        let row = makeRow(screenWidth: BalanceRowRules.stackBelowWidth)

        XCTAssertEqual(row.name, "Bitcoin")
        XCTAssertEqual(row.body.layout, .inline)
        XCTAssertEqual(row.amountCell.primary, "0.5 BTC")
        XCTAssertNil(row.amountCell.secondary)
    }

    private func makeRow(
        chainId: String = "bitcoin-mainnet",
        fiatMode: Bool = false,
        noPrice: Bool = false,
        screenWidth: Double = BalanceRowRules.stackBelowWidth
    ) -> BalanceRowView {
        BalanceRowView(
            name: "Bitcoin",
            chainId: chainId,
            tick: "BTC",
            tickerColor: "#F7931A",
            amountCell: BalancesLayout.amountCell(
                fiatMode: fiatMode,
                amountText: "0.5 BTC",
                fiatText: noPrice ? "No price yet" : "$32,000.00",
                noPrice: noPrice
            ),
            screenWidth: screenWidth
        )
    }

    private func renderPixels(_ icon: BalanceRowIcon) throws -> RenderedPixels {
        let renderer = ImageRenderer(
            content: icon.frame(
                width: BalanceRowRules.iconPoints,
                height: BalanceRowRules.iconPoints
            )
        )
        renderer.scale = 3
        let image = try XCTUnwrap(renderer.cgImage)
        let width = image.width
        let height = image.height
        let bytesPerRow = width * 4
        var pixels = [UInt8](repeating: 0, count: height * bytesPerRow)
        let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue
            | CGBitmapInfo.byteOrder32Big.rawValue
        let drewImage = pixels.withUnsafeMutableBytes { bytes in
            guard let context = CGContext(
                data: bytes.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: bytesPerRow,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: bitmapInfo
            ) else {
                return false
            }
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        XCTAssertTrue(drewImage)
        return RenderedPixels(width: width, height: height, values: pixels)
    }

    private func hasNearWhiteCenterPixel(_ image: RenderedPixels) -> Bool {
        let inset = image.width / 3
        return (inset ..< image.height - inset).contains { y in
            (inset ..< image.width - inset).contains { x in
                let pixel = image.pixel(x: x, y: y)
                return pixel.red > 225 && pixel.green > 225 && pixel.blue > 225
            }
        }
    }

    private func hasBrightOuterRing(_ image: RenderedPixels) -> Bool {
        let centerX = image.width / 2
        let centerY = image.height / 2
        let radius = min(image.width, image.height) / 2
        let bandStart = centerX + Int(Double(radius) * 0.25)
        let bandEnd = centerX + Int(Double(radius) * 0.55)
        let outerStart = centerX + Int(Double(radius) * 0.60)
        let outerEnd = min(centerX + radius - 1, image.width - 1)
        let darkestBand = (bandStart ... bandEnd)
            .map { luminance(image.pixel(x: $0, y: centerY)) }
            .min() ?? 255
        let brightestOuter = (outerStart ... outerEnd)
            .map { luminance(image.pixel(x: $0, y: centerY)) }
            .max() ?? 0
        return brightestOuter >= darkestBand + 30
    }

    private func hasLowerRightPixel(
        _ image: RenderedPixels,
        near expected: RGBA,
        tolerance: Int
    ) -> Bool {
        let xStart = image.width * 2 / 3
        let yStart = image.height * 2 / 3
        return (yStart ..< image.height).contains { y in
            (xStart ..< image.width).contains { x in
                colorDistance(image.pixel(x: x, y: y), expected) < tolerance
            }
        }
    }

    private func luminance(_ pixel: RGBA) -> Int {
        (2_126 * Int(pixel.red)
            + 7_152 * Int(pixel.green)
            + 722 * Int(pixel.blue)) / 10_000
    }

    private func colorDistance(
        _ lhs: RGBA,
        _ rhs: RGBA
    ) -> Int {
        abs(Int(lhs.red) - Int(rhs.red))
            + abs(Int(lhs.green) - Int(rhs.green))
            + abs(Int(lhs.blue) - Int(rhs.blue))
            + abs(Int(lhs.alpha) - Int(rhs.alpha))
    }
}

private typealias RGBA = (red: UInt8, green: UInt8, blue: UInt8, alpha: UInt8)

private struct RenderedPixels {
    let width: Int
    let height: Int
    let values: [UInt8]

    func pixel(x: Int, y: Int) -> RGBA {
        let offset = (y * width + x) * 4
        return (
            values[offset],
            values[offset + 1],
            values[offset + 2],
            values[offset + 3]
        )
    }
}
