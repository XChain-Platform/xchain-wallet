// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import CoreGraphics
import Foundation
import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class StateBannersTests: XCTestCase {
    func testRendersEveryBanner() {
        for banner in WatchBanner.allCases {
            let key = "state.\(banner.rawValue)"
            XCTAssertEqual(StateBannerRules.textKey(banner), key)
            assertRenders(
                StateBanners(banners: [banner]),
                matching: expectedBanner(key),
                named: banner.rawValue
            )
        }
    }

    func testRendersNamedBannerViews() {
        XCTAssertEqual(Loading.textKey, "state.loading")
        assertRenders(Loading(), matching: expectedText(Loading.textKey), named: "loading")

        XCTAssertEqual(Locked.textKey, "state.locked")
        assertRenders(Locked(), matching: expectedText(Locked.textKey), named: "locked")

        XCTAssertEqual(Unreachable.textKey, "state.unreachable")
        assertRenders(Unreachable(), matching: expectedText(Unreachable.textKey), named: "unreachable")
    }

    func testHeaderBannersUseTheApprovedIcons() {
        XCTAssertEqual(BalanceNotice.iconName(for: Locked.textKey), "lock.fill")
        XCTAssertEqual(BalanceNotice.iconName(for: Unreachable.textKey), "iphone.slash")
        XCTAssertEqual(BalanceNotice.iconName(for: Hidden.accessibilityKey), "eye.slash")
    }

    func testBannerShowsStateOnce() {
        let locked = renderedContent(in: balanceScreen(
            snapshot: snapshot(session: "locked"),
            phoneReachable: true
        ).body).strings
        XCTAssertEqual(locked.filter { $0 == Locked.textKey }.count, 1)

        // Unreachable is the out-of-range banner.
        let unreachable = renderedContent(in: balanceScreen(
            snapshot: snapshot(session: "unlocked"),
            phoneReachable: false
        ).body).strings
        XCTAssertEqual(unreachable.filter { $0 == Unreachable.textKey }.count, 1)
    }

    func testRendersEveryAgeLine() {
        let expectedKeys: [WatchAgeLine: String] = [
            .age: "state.age",
            .ageAmber: "state.ageAmber",
        ]
        let text = "Updated 12 min ago"

        for line in expectedKeys.keys {
            let view = Age(line: line, text: text)
            XCTAssertEqual(StateBannerRules.textKey(view.line), expectedKeys[line], line.rawValue)
            XCTAssertEqual(view.text, text, line.rawValue)
            assertRenders(view, matching: expectedAge(line, text: text), named: line.rawValue)
        }
    }

    func testRendersHiddenAmounts() {
        XCTAssertEqual(Hidden.textKey, "state.hidden")
        XCTAssertEqual(Hidden.accessibilityKey, "state.amountHidden")
        assertRenders(
            Hidden(hidden: true),
            matching: Text(LocalizedStringKey(Hidden.textKey)),
            named: "hidden"
        )
    }

    private func expectedBanner(_ key: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            expectedText(key)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func expectedText(_ key: String) -> some View {
        Text(LocalizedStringKey(key))
            .font(.caption2)
    }

    private func expectedAge(_ line: WatchAgeLine, text: String) -> some View {
        let amber = Color(red: 232.0 / 255.0, green: 161.0 / 255.0, blue: 0)
        return expectedText(text)
            .foregroundStyle(line == .ageAmber ? amber : Color.primary)
    }

    private func assertRenders<Content: View, Expected: View>(
        _ content: Content,
        matching expected: Expected,
        named name: String
    ) {
        guard let image = render(content), let expectedImage = render(expected) else {
            XCTFail("\(name) did not render")
            return
        }

        XCTAssertEqual(image.width, expectedImage.width, name)
        XCTAssertEqual(image.height, expectedImage.height, name)
        XCTAssertEqual(pixelData(image), pixelData(expectedImage), name)
    }

    private func render<Content: View>(_ content: Content) -> CGImage? {
        let renderer = ImageRenderer(content: content)
        renderer.proposedSize = ProposedViewSize(width: 180, height: 80)
        return renderer.cgImage
    }

    private func pixelData(_ image: CGImage) -> Data? {
        image.dataProvider?.data as Data?
    }

    private func balanceScreen(snapshot: Snapshot, phoneReachable: Bool) -> BalancesScreen {
        BalancesScreen(
            snapshot: snapshot,
            mode: .fiat,
            phoneReachable: phoneReachable,
            now: 1_000,
            setMode: { _ in },
            open: { _ in }
        )
    }

    private func snapshot(session: String) -> Snapshot {
        Snapshot(
            v: 1,
            builtAt: 1_000,
            balancesAt: 1_000,
            pricesAt: 1_000,
            session: session,
            network: SnapshotNetwork(kind: "mainnet", isTest: false),
            fiatCode: "USD",
            hidden: false,
            unitDefault: "fiat",
            walletName: "Wallet",
            totals: SnapshotTotals(fiatText: "$8.00", unitsText: "1 coin"),
            rows: [],
            capped: false,
            receive: [],
            inbox: [],
            request: Request(
                id: "q",
                kind: .request,
                iconHash: "",
                sentence: "",
                amountText: "",
                expiresAt: nil
            ),
            settings: SnapshotSettings(showTotal: true, enabled: true)
        )
    }

    private func renderedContent(in value: Any) -> (
        strings: [String],
        typeNames: Set<String>
    ) {
        var strings: [String] = []
        var typeNames = Set<String>()
        var visited = Set<ObjectIdentifier>()

        func visit(_ value: Any, depth: Int) {
            guard depth < 50 else { return }
            typeNames.insert(String(reflecting: type(of: value)))
            if let string = value as? String { strings.append(string) }

            let mirror = Mirror(reflecting: value)
            if mirror.displayStyle == .class {
                let identifier = ObjectIdentifier(value as AnyObject)
                guard visited.insert(identifier).inserted else { return }
            }
            for child in mirror.children { visit(child.value, depth: depth + 1) }
        }

        visit(value, depth: 0)
        return (strings, typeNames)
    }
}
