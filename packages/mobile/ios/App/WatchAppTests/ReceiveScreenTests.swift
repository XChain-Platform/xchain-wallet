// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

final class ReceiveScreenTests: XCTestCase {
    func testNoAddressUsesTheEmptyState() {
        let screen = ReceiveScreen(receive: nil)

        XCTAssertTrue(screen.pages.isEmpty)
        XCTAssertEqual(ReceivePresentation.emptyKey, "w6.empty")
        _ = screen.body
    }

    func testEachChainGetsOnePageInSnapshotOrder() {
        let bitcoin = entry(chainId: "bitcoin-mainnet", address: "bc1prawaddress", bits: "oA==")
        let litecoin = entry(chainId: "litecoin-mainnet", address: "ltc1rawaddress", bits: "UA==")
        let duplicate = entry(chainId: "bitcoin-mainnet", address: "laterduplicate", bits: "AA==")
        let screen = ReceiveScreen(receive: [bitcoin, litecoin, duplicate])

        XCTAssertEqual(screen.pages.map(\.chainId), ["bitcoin-mainnet", "litecoin-mainnet"])
        XCTAssertEqual(screen.pages.map(\.address), ["bc1prawaddress", "ltc1rawaddress"])
        _ = screen.body
    }

    func testGroupsRawAndAlreadyGroupedAddresses() {
        XCTAssertEqual(
            ReceivePresentation.groupedAddress("  bc1qw508d6qejx  "),
            "bc1q w508 d6qe jx"
        )
        XCTAssertEqual(
            ReceivePresentation.groupedAddress("bc1q w508 d6qe jx"),
            "bc1q w508 d6qe jx"
        )
    }

    func testUsesAnIconForEachChainFamilyAndFallback() {
        let chainIds = ["bitcoin-mainnet", "litecoin-testnet", "dogecoin-regtest", "unknown-mainnet"]
        let iconNames = chainIds.map {
            ReceivePage(entry: entry(chainId: $0, address: "rawaddress", bits: "oA==")).iconName
        }

        XCTAssertEqual(iconNames, ["bitcoinsign.circle", "l.circle", "d.circle", "link"])
    }

    func testDecodesTheQrMatrix() {
        let page = ReceivePage(entry: entry(chainId: "bitcoin", address: "bc1praw", bits: "oA=="))

        XCTAssertEqual(page.modules, [true, false, true, false])
        XCTAssertEqual(page.iconName, "bitcoinsign.circle")
        XCTAssertEqual(page.coinName, "Bitcoin")
        XCTAssertEqual(page.addressText, "bc1p raw")
        _ = page.body
    }

    func testCoinNameSitsAboveCode() throws {
        let page = ReceivePage(
            entry: SnapshotReceive(
                chainId: "bitcoin-mainnet",
                label: "Bitcoin",
                address: "bc1prawaddress",
                qr: SnapshotQr(size: 2, bits: "oA==")
            )
        )

        let content = page.content(availableWidth: 176, availableHeight: 215)
        let scrollView = try XCTUnwrap(firstDescendant(in: content) {
            String(reflecting: type(of: $0)).hasPrefix("SwiftUI.ScrollView<")
        })
        let elements = receiveElements(in: scrollView)

        XCTAssertEqual(page.qrSide(availableWidth: 176, availableHeight: 215), 176)
        XCTAssertEqual(elements.count, 3)
        guard case let .heading(strings) = elements[0] else {
            return XCTFail("The first receive element is not the coin heading")
        }
        XCTAssertTrue(strings.contains("Bitcoin"))
        XCTAssertTrue(strings.contains("bitcoinsign.circle"))
        XCTAssertEqual(elements[1], .qr)
        guard case let .address(strings) = elements[2] else {
            return XCTFail("The final receive element is not the address")
        }
        XCTAssertTrue(strings.contains("bc1p rawa ddre ss"))
    }

    func testWholeCodeFitsUnderCoinName() {
        let qrSize = 45
        let screenSizes = [
            CGSize(width: 176, height: 215),
            CGSize(width: 205, height: 251),
        ]

        for screenSize in screenSizes {
            let canvasSide = ReceivePages.qrSide(
                availableWidth: screenSize.width,
                availableHeight: screenSize.height
            )
            let codeSide = QRView.codeSide(qrSize: qrSize, availableWidth: canvasSide)
            let quietZoneSide = QRView.quietZoneSide(
                qrSize: qrSize,
                availableWidth: canvasSide
            )

            XCTAssertLessThanOrEqual(canvasSide, screenSize.width)
            XCTAssertLessThanOrEqual(
                ReceivePages.coinLabelHeight
                    + ReceivePages.contentSpacing
                    + codeSide
                    + quietZoneSide,
                screenSize.height
            )
        }

        XCTAssertEqual(
            ReceivePages.qrSide(availableWidth: 176, availableHeight: 160),
            142
        )
    }

    func testRejectsAnInvalidQrMatrix() {
        let page = ReceivePage(entry: entry(chainId: "bitcoin", address: "bc1praw", bits: ""))

        XCTAssertNil(page.modules)
    }

    func testBuildsTheQrMatrixView() {
        let matrix = ReceiveQRMatrix(size: 2, modules: [true, false, true, false])

        XCTAssertEqual(matrix.size, 2)
        XCTAssertEqual(matrix.modules, [true, false, true, false])
        _ = matrix.body
    }

    private func entry(chainId: String, address: String, bits: String) -> SnapshotReceive {
        SnapshotReceive(
            chainId: chainId,
            label: chainId.capitalized,
            address: address,
            qr: SnapshotQr(size: 2, bits: bits)
        )
    }

    private enum ReceiveElement: Equatable {
        case heading(Set<String>)
        case qr
        case address(Set<String>)
    }

    private func receiveElements(in value: Any) -> [ReceiveElement] {
        let type = String(reflecting: type(of: value))
        if type.hasPrefix("SwiftUI.Label<") {
            return [.heading(strings(in: value))]
        }
        if value is QRView {
            return [.qr]
        }
        if type == "SwiftUI.Text" {
            return [.address(strings(in: value))]
        }
        return Mirror(reflecting: value).children.flatMap { receiveElements(in: $0.value) }
    }

    private func firstDescendant(in value: Any, matching predicate: (Any) -> Bool) -> Any? {
        if predicate(value) {
            return value
        }
        for child in Mirror(reflecting: value).children {
            if let match = firstDescendant(in: child.value, matching: predicate) {
                return match
            }
        }
        return nil
    }

    private func strings(in value: Any) -> Set<String> {
        if let string = value as? String {
            return [string]
        }
        return Set(Mirror(reflecting: value).children.flatMap { strings(in: $0.value) })
    }
}
