// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import CoreGraphics
import Foundation
import ImageIO
import XCTest
@testable import WatchApp

final class WatchGalleryDemoDataTests: XCTestCase {
    func testTokensAreRealisticAndDistinct() {
        let tokens = WatchGalleryDemoData.tokens

        XCTAssertEqual(tokens.count, 8)
        XCTAssertEqual(Set(tokens.map(\.tick)).count, tokens.count)
        XCTAssertEqual(Set(tokens.map(\.iconHash)).count, tokens.count)
        for token in tokens {
            XCTAssertNil(token.name.range(
                of: #"^Token\s*\d+$"#,
                options: [.regularExpression, .caseInsensitive]
            ))
            XCTAssertFalse(token.name.isEmpty)
            XCTAssertFalse(token.amountText.isEmpty)
            XCTAssertFalse(token.fiatText.isEmpty)
            XCTAssertFalse(token.iconHash.isEmpty)
        }
    }

    func testFiatValuesChangesAndSharesCoverTheGalleryRange() throws {
        let tokens = WatchGalleryDemoData.tokens
        let minimum = try XCTUnwrap(tokens.map(\.fiatValue).min())
        let maximum = try XCTUnwrap(tokens.map(\.fiatValue).max())

        XCTAssertLessThan(minimum, 1)
        XCTAssertGreaterThan(maximum, 1_000)
        XCTAssertTrue(tokens.contains { $0.change24h > 0 })
        XCTAssertTrue(tokens.contains { $0.change24h < 0 })
        XCTAssertTrue(tokens.allSatisfy { $0.share > 0 })
        XCTAssertEqual(tokens.reduce(0) { $0 + $1.share }, 1, accuracy: 0.001)
    }

    func testTickerColorsIncludeDarkLightAndGray() throws {
        let colors = try WatchGalleryDemoData.tokens.map { try color($0.tickerColor) }

        XCTAssertTrue(colors.contains { luminance($0) < 0.15 })
        XCTAssertTrue(colors.contains { luminance($0) > 0.85 })
        XCTAssertTrue(colors.contains { components in
            let channels = [components.red, components.green, components.blue]
            return channels.max()! - channels.min()! <= 16
                && (0.25...0.75).contains(luminance(components))
        })
    }

    func testSnapshotRowsMapAllCurrentFields() {
        let chainId = "gallery-mainnet"
        let tokens = WatchGalleryDemoData.tokens
        let rows = WatchGalleryDemoData.snapshotRows(chainId: chainId)

        XCTAssertEqual(rows.count, tokens.count)
        XCTAssertEqual(rows.filter(\.hasDetail).count, 1)
        for (token, row) in zip(tokens, rows) {
            XCTAssertEqual(row.id, "\(chainId):\(token.tick)")
            XCTAssertEqual(row.chainId, chainId)
            XCTAssertEqual(row.tick, token.tick)
            XCTAssertEqual(row.displayName, token.name)
            XCTAssertEqual(row.amountText, token.amountText)
            XCTAssertEqual(row.fiatText, token.fiatText)
            XCTAssertEqual(row.changeText, token.changeText)
            XCTAssertEqual(row.up, token.change24h >= 0)
            XCTAssertFalse(row.noPrice)
            XCTAssertEqual(row.pendingText, "")
            XCTAssertFalse(row.unavailable)
            XCTAssertEqual(row.iconHash, token.iconHash)
            XCTAssertEqual(row.tickerColor, token.tickerColor)
            XCTAssertEqual(row.hasDetail, token.tick == WatchGalleryDemoData.artworkTick)
            XCTAssertEqual(Mirror(reflecting: row).children.count, 14)
        }
    }

    func testArtworkNamesTheOnlyDetailedToken() {
        let detailTokens = WatchGalleryDemoData.tokens.filter {
            $0.tick == WatchGalleryDemoData.artworkTick
        }

        XCTAssertEqual(detailTokens.count, 1)
        XCTAssertFalse(WatchGalleryDemoData.artworkHash.isEmpty)
        XCTAssertNotEqual(detailTokens[0].iconHash, WatchGalleryDemoData.artworkHash)
    }

    func testEveryTokenHasADecodableNonSolidIcon() throws {
        let tokens = WatchGalleryDemoData.tokens
        let images = WatchGalleryDemoData.images
        let expectedKeys = Set(tokens.map(\.iconHash) + [WatchGalleryDemoData.artworkHash])

        XCTAssertEqual(Set(images.keys), expectedKeys)
        for token in tokens {
            let data = try XCTUnwrap(images[token.iconHash])
            let image = try decodedImage(data)
            XCTAssertEqual(image.width, image.height)
            XCTAssertGreaterThanOrEqual(image.width, 96)
            XCTAssertGreaterThan(try pixelColors(in: image).count, 1, token.tick)
        }
    }

    func testArtworkIsExactlyFourHundredPixelsSquare() throws {
        let data = try XCTUnwrap(WatchGalleryDemoData.images[WatchGalleryDemoData.artworkHash])
        let image = try decodedImage(data)

        XCTAssertEqual(image.width, 400)
        XCTAssertEqual(image.height, 400)
    }

    private func color(_ value: String) throws -> (red: Int, green: Int, blue: Int) {
        let expression = try NSRegularExpression(pattern: #"^#[0-9A-Fa-f]{6}$"#)
        let range = NSRange(value.startIndex..<value.endIndex, in: value)
        XCTAssertNotNil(expression.firstMatch(in: value, range: range))
        let number = try XCTUnwrap(UInt64(value.dropFirst(), radix: 16))
        return (
            Int((number >> 16) & 0xFF),
            Int((number >> 8) & 0xFF),
            Int(number & 0xFF)
        )
    }

    private func luminance(_ color: (red: Int, green: Int, blue: Int)) -> Double {
        let red = linear(Double(color.red) / 255)
        let green = linear(Double(color.green) / 255)
        let blue = linear(Double(color.blue) / 255)
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }

    private func linear(_ component: Double) -> Double {
        component <= 0.04045
            ? component / 12.92
            : pow((component + 0.055) / 1.055, 2.4)
    }

    private func decodedImage(_ data: Data) throws -> CGImage {
        let source = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil))
        return try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
    }

    private func pixelColors(in image: CGImage) throws -> Set<UInt32> {
        var pixels = [UInt8](repeating: 0, count: image.width * image.height * 4)
        let context = try pixels.withUnsafeMutableBytes { bytes in
            try XCTUnwrap(CGContext(
                data: bytes.baseAddress,
                width: image.width,
                height: image.height,
                bitsPerComponent: 8,
                bytesPerRow: image.width * 4,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ))
        }
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))

        var colors = Set<UInt32>()
        for index in stride(from: 0, to: pixels.count, by: 4) {
            let color = UInt32(pixels[index]) << 24
                | UInt32(pixels[index + 1]) << 16
                | UInt32(pixels[index + 2]) << 8
                | UInt32(pixels[index + 3])
            colors.insert(color)
            if colors.count > 1 {
                return colors
            }
        }
        return colors
    }
}
#endif
