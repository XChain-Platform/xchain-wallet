// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import CoreGraphics
import Foundation
import ImageIO

struct WatchGalleryDemoToken {
    let name: String
    let tick: String
    let amountText: String
    let fiatValue: Double
    let fiatText: String
    let change24h: Double
    let tickerColor: String
    let share: Double
    let iconHash: String

    var changeText: String {
        String(format: "%+.2f%%", change24h)
    }
}

enum WatchGalleryDemoData {
    static let artworkTick = "AST"
    static let artworkHash = "gallery-artwork-aster-v1"
    static let totalFiatText = "$2,470.95"

    static let tokens = [
        WatchGalleryDemoToken(
            name: "Ember",
            tick: "EMB",
            amountText: "0.01842 EMB",
            fiatValue: 1_248.73,
            fiatText: "$1,248.73",
            change24h: 2.84,
            tickerColor: "#D47A2C",
            share: 1_248.73 / 2_470.95,
            iconHash: "gallery-icon-emb-v1"
        ),
        WatchGalleryDemoToken(
            name: "Aster",
            tick: "AST",
            amountText: "842.16 AST",
            fiatValue: 582.41,
            fiatText: "$582.41",
            change24h: -1.37,
            tickerColor: "#14243A",
            share: 582.41 / 2_470.95,
            iconHash: "gallery-icon-ast-v1"
        ),
        WatchGalleryDemoToken(
            name: "Northstar",
            tick: "NTH",
            amountText: "319.08 NTH",
            fiatValue: 307.19,
            fiatText: "$307.19",
            change24h: 6.12,
            tickerColor: "#3C7A89",
            share: 307.19 / 2_470.95,
            iconHash: "gallery-icon-nth-v1"
        ),
        WatchGalleryDemoToken(
            name: "Juniper",
            tick: "JNR",
            amountText: "1,905.4 JNR",
            fiatValue: 168.52,
            fiatText: "$168.52",
            change24h: -3.05,
            tickerColor: "#2F855A",
            share: 168.52 / 2_470.95,
            iconHash: "gallery-icon-jnr-v1"
        ),
        WatchGalleryDemoToken(
            name: "Quartz",
            tick: "QTZ",
            amountText: "77.90 QTZ",
            fiatValue: 94.08,
            fiatText: "$94.08",
            change24h: 0.48,
            tickerColor: "#9A9FA4",
            share: 94.08 / 2_470.95,
            iconHash: "gallery-icon-qtz-v1"
        ),
        WatchGalleryDemoToken(
            name: "Harbor",
            tick: "HBR",
            amountText: "428.00 HBR",
            fiatValue: 51.36,
            fiatText: "$51.36",
            change24h: -0.72,
            tickerColor: "#F7F4E8",
            share: 51.36 / 2_470.95,
            iconHash: "gallery-icon-hbr-v1"
        ),
        WatchGalleryDemoToken(
            name: "Mica",
            tick: "MCA",
            amountText: "9,412 MCA",
            fiatValue: 18.24,
            fiatText: "$18.24",
            change24h: 11.26,
            tickerColor: "#C04C7A",
            share: 18.24 / 2_470.95,
            iconHash: "gallery-icon-mca-v1"
        ),
        WatchGalleryDemoToken(
            name: "Vela",
            tick: "VEL",
            amountText: "0.63 VEL",
            fiatValue: 0.42,
            fiatText: "$0.42",
            change24h: -8.91,
            tickerColor: "#5B4DB7",
            share: 0.42 / 2_470.95,
            iconHash: "gallery-icon-vel-v1"
        ),
    ]

    static func snapshotRows(chainId: String) -> [SnapshotRow] {
        tokens.map { snapshotRow(token: $0, chainId: chainId, copyNumber: 1) }
    }

    static func cappedSnapshotRows(chainId: String) -> [SnapshotRow] {
        (0..<50).map { index in
            let token = tokens[index % tokens.count]
            return snapshotRow(
                token: token,
                chainId: chainId,
                copyNumber: index / tokens.count + 1
            )
        }
    }

    static let images: [String: Data] = {
        var result: [String: Data] = [:]
        for (index, token) in tokens.enumerated() {
            result[token.iconHash] = icon(
                color: token.tickerColor,
                seed: index
            )
        }
        result[artworkHash] = artwork()
        return result
    }()

    private static func snapshotRow(
        token: WatchGalleryDemoToken,
        chainId: String,
        copyNumber: Int
    ) -> SnapshotRow {
        let suffix = copyNumber == 1 ? "" : " \(copyNumber)"
        let idSuffix = copyNumber == 1 ? "" : "-\(copyNumber)"
        return SnapshotRow(
            id: "\(chainId):\(token.tick)\(idSuffix)",
            chainId: chainId,
            tick: token.tick,
            displayName: "\(token.name)\(suffix)",
            amountText: token.amountText,
            fiatText: token.fiatText,
            changeText: token.changeText,
            up: token.change24h >= 0,
            noPrice: false,
            pendingText: "",
            unavailable: false,
            iconHash: token.iconHash,
            tickerColor: token.tickerColor,
            hasDetail: token.tick == artworkTick && copyNumber == 1
        )
    }

    private static func icon(color: String, seed: Int) -> Data {
        makePNG(size: 128) { context in
            let side = CGFloat(128)
            let inset = CGFloat(6)
            let disc = CGRect(x: inset, y: inset, width: side - inset * 2, height: side - inset * 2)
            let components = rgb(color)

            context.setFillColor(
                red: components.red,
                green: components.green,
                blue: components.blue,
                alpha: 1
            )
            context.fillEllipse(in: disc)

            context.saveGState()
            context.addEllipse(in: disc.insetBy(dx: 5, dy: 5))
            context.clip()
            let ink: CGFloat = components.red + components.green + components.blue > 2.2 ? 0.12 : 1
            context.setStrokeColor(red: ink, green: ink, blue: ink, alpha: 0.72)
            context.setLineWidth(7)
            context.setLineCap(.round)

            let offset = CGFloat(seed % 4) * 9
            for line in -2...4 {
                let position = CGFloat(line) * 34 + offset
                context.move(to: CGPoint(x: position, y: -8))
                context.addLine(to: CGPoint(x: position + 72, y: side + 8))
            }
            context.strokePath()

            context.setFillColor(red: ink, green: ink, blue: ink, alpha: 0.88)
            let centerSide = CGFloat(28 + (seed % 3) * 7)
            context.fillEllipse(in: CGRect(
                x: (side - centerSide) / 2,
                y: (side - centerSide) / 2,
                width: centerSide,
                height: centerSide
            ))
            context.restoreGState()
        }
    }

    private static func artwork() -> Data {
        makePNG(size: 400) { context in
            let side = CGFloat(400)
            context.setFillColor(red: 0.05, green: 0.08, blue: 0.14, alpha: 1)
            context.fill(CGRect(x: 0, y: 0, width: side, height: side))

            let colors = ["#D47A2C", "#C04C7A", "#3C7A89", "#F7F4E8"]
            for (index, color) in colors.enumerated() {
                let components = rgb(color)
                let diameter = CGFloat(330 - index * 66)
                context.setStrokeColor(
                    red: components.red,
                    green: components.green,
                    blue: components.blue,
                    alpha: 0.9
                )
                context.setLineWidth(CGFloat(18 - index * 2))
                context.strokeEllipse(in: CGRect(
                    x: (side - diameter) / 2,
                    y: (side - diameter) / 2,
                    width: diameter,
                    height: diameter
                ))
            }

            context.setLineCap(.round)
            for spoke in 0..<12 {
                let angle = CGFloat(spoke) * .pi / 6
                let inner = CGFloat(58)
                let outer = CGFloat(166)
                let center = CGPoint(x: side / 2, y: side / 2)
                let start = CGPoint(
                    x: center.x + cos(angle) * inner,
                    y: center.y + sin(angle) * inner
                )
                let end = CGPoint(
                    x: center.x + cos(angle) * outer,
                    y: center.y + sin(angle) * outer
                )
                let components = rgb(colors[spoke % colors.count])
                context.setStrokeColor(
                    red: components.red,
                    green: components.green,
                    blue: components.blue,
                    alpha: 0.8
                )
                context.setLineWidth(9)
                context.move(to: start)
                context.addLine(to: end)
                context.strokePath()
            }

            context.setFillColor(red: 0.97, green: 0.96, blue: 0.91, alpha: 1)
            context.fillEllipse(in: CGRect(x: 158, y: 158, width: 84, height: 84))
            context.setFillColor(red: 0.08, green: 0.14, blue: 0.23, alpha: 1)
            context.fillEllipse(in: CGRect(x: 179, y: 179, width: 42, height: 42))
        }
    }

    private static func makePNG(size: Int, draw: (CGContext) -> Void) -> Data {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let context = CGContext(
            data: nil,
            width: size,
            height: size,
            bitsPerComponent: 8,
            bytesPerRow: size * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        draw(context)

        let output = NSMutableData()
        let destination = CGImageDestinationCreateWithData(
            output,
            "public.png" as CFString,
            1,
            nil
        )!
        CGImageDestinationAddImage(destination, context.makeImage()!, nil)
        precondition(CGImageDestinationFinalize(destination))
        return output as Data
    }

    private static func rgb(_ hex: String) -> (red: CGFloat, green: CGFloat, blue: CGFloat) {
        let value = UInt64(hex.dropFirst(), radix: 16)!
        return (
            CGFloat((value >> 16) & 0xFF) / 255,
            CGFloat((value >> 8) & 0xFF) / 255,
            CGFloat(value & 0xFF) / 255
        )
    }
}
#endif
