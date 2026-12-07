// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI

struct QRView: View {
    static let quietZoneModules = 2

    let qr: SnapshotQr

    static func moduleSide(qrSize: Int, availableWidth: CGFloat) -> CGFloat {
        availableWidth / CGFloat(qrSize + quietZoneModules * 2)
    }

    static func codeSide(qrSize: Int, availableWidth: CGFloat) -> CGFloat {
        moduleSide(qrSize: qrSize, availableWidth: availableWidth) * CGFloat(qrSize)
    }

    static func quietZoneSide(qrSize: Int, availableWidth: CGFloat) -> CGFloat {
        availableWidth - codeSide(qrSize: qrSize, availableWidth: availableWidth)
    }

    var body: some View {
        Canvas { context, size in
            guard let modules = QRModules.unpack(size: qr.size, bits: qr.bits) else {
                return
            }

            let side = min(size.width, size.height)
            let origin = CGPoint(
                x: (size.width - side) / 2,
                y: (size.height - side) / 2
            )
            let square = CGRect(origin: origin, size: CGSize(width: side, height: side))
            context.fill(
                Path(roundedRect: square, cornerRadius: 12),
                with: .color(.white)
            )

            let moduleSide = Self.moduleSide(qrSize: qr.size, availableWidth: side)
            for (index, filled) in modules.enumerated() where filled {
                let column = index % qr.size + Self.quietZoneModules
                let row = index / qr.size + Self.quietZoneModules
                let rect = CGRect(
                    x: origin.x + CGFloat(column) * moduleSide,
                    y: origin.y + CGFloat(row) * moduleSide,
                    width: moduleSide,
                    height: moduleSide
                )
                context.fill(Path(rect), with: .color(.black))
            }
        }
    }
}
