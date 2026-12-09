// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation
import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class QRViewTests: XCTestCase {
    func testQRFillsWidthWithTwoModuleQuietZone() throws {
        let availableWidth: CGFloat = 180
        let renderer = ImageRenderer(
            content: QRView(qr: SnapshotQr(size: 2, bits: "8A=="))
                .frame(width: availableWidth, height: availableWidth)
        )
        renderer.scale = 1
        let image = try XCTUnwrap(renderer.cgImage)
        let pixels = try rgbaPixels(in: image)

        XCTAssertEqual(QRView.quietZoneModules, 2)
        XCTAssertEqual(image.width, Int(availableWidth))
        XCTAssertEqual(image.height, Int(availableWidth))
        XCTAssertEqual(
            QRView.codeSide(qrSize: 2, availableWidth: availableWidth),
            60,
            accuracy: .ulpOfOne
        )
        XCTAssertEqual(
            QRView.quietZoneSide(qrSize: 2, availableWidth: availableWidth),
            120,
            accuracy: .ulpOfOne
        )
        XCTAssertEqual(pixels[90][0], [255, 255, 255, 255])
        XCTAssertEqual(pixels[90][59], [255, 255, 255, 255])
        XCTAssertEqual(pixels[90][60], [0, 0, 0, 255])
        XCTAssertEqual(pixels[90][119], [0, 0, 0, 255])
        XCTAssertEqual(pixels[90][120], [255, 255, 255, 255])
        XCTAssertEqual(pixels[90][179], [255, 255, 255, 255])
    }

    func testUnpackedBitsMatchReceiveFixture() throws {
        let directory = try XCTUnwrap(WatchFixtureFiles.directory())
        let data = try WatchFixtureFiles.data("receive-chains", in: directory)
        let receive = try JSONDecoder().decode([SnapshotReceive].self, from: data)

        XCTAssertEqual(receive.count, 3)
        for entry in receive {
            let qr = entry.qr
            let bytes = try XCTUnwrap(Data(base64Encoded: qr.bits))
            let modules = try XCTUnwrap(QRModules.unpack(size: qr.size, bits: qr.bits))

            XCTAssertEqual(modules.count, qr.size * qr.size, entry.chainId)
            for (index, module) in modules.enumerated() {
                let mask = UInt8(1 << (7 - (index & 7)))
                XCTAssertEqual(module, bytes[index >> 3] & mask != 0, "\(entry.chainId) module \(index)")
            }

            _ = QRView(qr: qr)
        }
    }

    private func rgbaPixels(in image: CGImage) throws -> [[[UInt8]]] {
        let bytesPerPixel = 4
        let bytesPerRow = image.width * bytesPerPixel
        var bytes = [UInt8](repeating: 0, count: image.height * bytesPerRow)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue
            | CGBitmapInfo.byteOrder32Big.rawValue
        let drewImage = bytes.withUnsafeMutableBytes { buffer in
            guard let context = CGContext(
                data: buffer.baseAddress,
                width: image.width,
                height: image.height,
                bitsPerComponent: 8,
                bytesPerRow: bytesPerRow,
                space: colorSpace,
                bitmapInfo: bitmapInfo
            ) else {
                return false
            }
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            return true
        }
        XCTAssertTrue(drewImage)

        return (0 ..< image.height).map { row in
            (0 ..< image.width).map { column in
                let offset = row * bytesPerRow + column * bytesPerPixel
                return Array(bytes[offset ..< offset + bytesPerPixel])
            }
        }
    }
}
