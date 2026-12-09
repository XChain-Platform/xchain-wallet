// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import CoreGraphics
import Foundation
import XCTest
@testable import WatchApp

@MainActor
final class Design5CoverageTests: XCTestCase {
    func testDesign5ReturnsAViewForEveryGalleryScreen() throws {
        let design = try XCTUnwrap(WatchDesignRegistry.design(number: 5))

        for screen in WatchGalleryFixture.screenNames.sorted() {
            let model = WatchGalleryFixture.model(for: screen)
            XCTAssertNotNil(design.view(screen: screen, model: model), screen)
        }
    }

    func testDesign5RejectsAnUnknownScreenInsteadOfWrappingAnEmptyView() throws {
        let design = try XCTUnwrap(WatchDesignRegistry.design(number: 5))
        let model = WatchGalleryFixture.model(for: "balances-fiat")

        XCTAssertNil(design.view(screen: "missing-screen", model: model))
    }

    func testDesign5QRUsesTwoModuleQuietZoneAcrossTheFullSquare() throws {
        XCTAssertEqual(Design5QR.quietZoneModules, 2)
        XCTAssertEqual(
            Design5QR.moduleSide(qrSize: 45, canvasSide: 196),
            4,
            accuracy: .ulpOfOne
        )

        let qr = SnapshotQr(size: 1, bits: Data([0x80]).base64EncodedString())
        let image = try XCTUnwrap(
            WatchRender.image(Design5QR(qr: qr), size: CGSize(width: 100, height: 100))
        )
        let colors = try renderedColorCounts(in: image)

        XCTAssertGreaterThan(colors.dark, 100, "QR module did not render")
        XCTAssertGreaterThan(colors.light, 100, "QR quiet zone did not render")
    }

    func testDesign5BalanceListMasksEveryAmount() throws {
        let snapshot = try XCTUnwrap(WatchGalleryFixture.model(for: "hidden-amounts").snapshot)

        for row in snapshot.rows {
            XCTAssertEqual(
                Design5BalanceList.amountText(for: row, mode: .fiat, hiddenAmounts: true),
                "••••"
            )
        }
    }

    func testDesign5SharedPartsAreReusableFromOtherDesigns() throws {
        let snapshot = try XCTUnwrap(WatchGalleryFixture.model(for: "balances-fiat").snapshot)
        let row = try XCTUnwrap(snapshot.rows.first)
        let ink = Design5Ink(hex: row.tickerColor)

        _ = Design5Coin(row: row, imageData: nil, diameter: 40, muted: false)
        _ = Design5Glow(color: ink.glow, strength: 0.5)
        _ = Design5Rail(count: snapshot.rows.count, ink: ink.glow)
        _ = Design5BalanceList(snapshot: snapshot, mode: .fiat)
        _ = Design5PhoneButton()
        _ = Design5StatusRow(label: "Phone", value: "Connected")
        _ = Design5Family.symbol("incomingReceipts")
        _ = Design5CompactLabelStyle()
    }

    private func renderedColorCounts(in image: CGImage) throws -> (dark: Int, light: Int) {
        let bytesPerPixel = 4
        let bytesPerRow = image.width * bytesPerPixel
        var pixels = [UInt8](repeating: 0, count: image.height * bytesPerRow)
        let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue
            | CGBitmapInfo.byteOrder32Big.rawValue
        let drewImage = pixels.withUnsafeMutableBytes { bytes in
            guard let context = CGContext(
                data: bytes.baseAddress,
                width: image.width,
                height: image.height,
                bitsPerComponent: 8,
                bytesPerRow: bytesPerRow,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: bitmapInfo
            ) else {
                return false
            }
            context.draw(
                image,
                in: CGRect(x: 0, y: 0, width: image.width, height: image.height)
            )
            return true
        }
        XCTAssertTrue(drewImage)

        var dark = 0
        var light = 0
        for offset in stride(from: 0, to: pixels.count, by: bytesPerPixel) {
            guard pixels[offset + 3] > 240 else { continue }
            let red = pixels[offset]
            let green = pixels[offset + 1]
            let blue = pixels[offset + 2]
            if red < 16, green < 16, blue < 16 {
                dark += 1
            } else if red > 240, green > 240, blue > 240 {
                light += 1
            }
        }
        return (dark, light)
    }
}
