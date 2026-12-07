// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import App

final class XChainWatchPluginNoticeTests: XCTestCase {
    func testInactiveOpenOnPhonePostsFallbackTitleAndPublishesIntent() {
        assertIntent(
            kind: "openOnPhone",
            value: ["route": "/request/req-01"],
            storedTitle: nil,
            expectedNotice: WatchOpenOnPhoneNotice.Notice(
                id: "watch-open-on-phone",
                title: "Open on phone",
                route: "/request/req-01"
            )
        )
    }

    func testInactiveOpenOnPhonePostsStoredTitleAndPublishesIntent() {
        assertIntent(
            kind: "openOnPhone",
            value: ["route": "/request/req-01"],
            storedTitle: "  Abrir en el teléfono ",
            expectedNotice: WatchOpenOnPhoneNotice.Notice(
                id: "watch-open-on-phone",
                title: "Abrir en el teléfono",
                route: "/request/req-01"
            )
        )
    }

    func testActiveOpenOnPhoneDoesNotPostAndPublishesIntent() {
        assertIntent(
            kind: "openOnPhone",
            value: ["route": "/request/req-01"],
            appIsActive: true,
            expectedNotice: nil
        )
    }

    func testInactiveMarkReadDoesNotPostAndPublishesIntent() {
        assertIntent(
            kind: "markRead",
            value: ["route": "/request/req-01"],
            expectedNotice: nil
        )
    }

    func testInactiveOpenOnPhoneWithoutRouteDoesNotPostAndPublishesIntent() {
        assertIntent(
            kind: "openOnPhone",
            value: ["route": ""],
            expectedNotice: nil
        )
    }

    private func assertIntent(
        kind: String,
        value: [String: Any],
        appIsActive: Bool = false,
        storedTitle: String? = nil,
        expectedNotice: WatchOpenOnPhoneNotice.Notice?
    ) {
        let plugin = XChainWatchPlugin()
        let posted = expectation(description: "notice posting settles")
        posted.isInverted = expectedNotice == nil
        var notices: [WatchOpenOnPhoneNotice.Notice] = []
        var events: [(kind: String, value: [String: Any])] = []
        plugin.appIsActive = { appIsActive }
        plugin.storedOpenOnPhoneTitle = { storedTitle }
        plugin.postNotice = {
            notices.append($0)
            posted.fulfill()
        }
        plugin.intentPublisher = { events.append((kind: $0, value: $1)) }
        plugin.host = WatchSessionHost(session: nil)
        plugin.load()

        plugin.host.session(.default, didReceiveMessage: ["kind": kind, "value": value])

        wait(for: [posted], timeout: expectedNotice == nil ? 0.1 : 1)
        XCTAssertEqual(notices, expectedNotice.map { [$0] } ?? [])
        XCTAssertEqual(events.count, 1)
        XCTAssertEqual(events.first?.kind, kind)
        XCTAssertEqual(events.first?.value as NSDictionary?, value as NSDictionary)
    }
}
