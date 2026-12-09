// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import App

final class WatchOpenOnPhoneNoticeTests: XCTestCase {
    func testExtractsValidRouteVerbatim() {
        XCTAssertEqual(
            WatchOpenOnPhoneNotice.route(from: ["route": "/request/req-01"]),
            "/request/req-01"
        )
        XCTAssertEqual(
            WatchOpenOnPhoneNotice.route(from: ["route": "/asset/BTC:XCHAIN"]),
            "/asset/BTC:XCHAIN"
        )
    }

    func testRejectsMissingBlankAndNonStringRoutes() {
        XCTAssertNil(WatchOpenOnPhoneNotice.route(from: ["route": ""]))
        XCTAssertNil(WatchOpenOnPhoneNotice.route(from: ["route": "   "]))
        XCTAssertNil(WatchOpenOnPhoneNotice.route(from: ["route": 42]))
        XCTAssertNil(WatchOpenOnPhoneNotice.route(from: [:]))
    }

    func testPostsOnlyInactiveOpenOnPhoneIntent() {
        XCTAssertTrue(
            WatchOpenOnPhoneNotice.shouldPostNotice(kind: "openOnPhone", appIsActive: false)
        )
        XCTAssertFalse(
            WatchOpenOnPhoneNotice.shouldPostNotice(kind: "openOnPhone", appIsActive: true)
        )
        XCTAssertFalse(
            WatchOpenOnPhoneNotice.shouldPostNotice(kind: "markRead", appIsActive: false)
        )
    }

    func testBuildsNoticeWithStoredOrFallbackTitle() {
        let localized = WatchOpenOnPhoneNotice.notice(
            route: "/request/req-01",
            storedTitle: "  Abrir en el teléfono "
        )
        let missing = WatchOpenOnPhoneNotice.notice(route: "/request/req-01", storedTitle: nil)
        let blank = WatchOpenOnPhoneNotice.notice(
            route: "/request/req-01",
            storedTitle: "   "
        )

        XCTAssertEqual(localized.title, "Abrir en el teléfono")
        XCTAssertEqual(localized.id, "watch-open-on-phone")
        XCTAssertEqual(missing.title, "Open on phone")
        XCTAssertEqual(blank.title, "Open on phone")
    }

    func testRoundTripsRouteThroughUserInfo() {
        let route = "/alerts/notification:tx-confirmed:send-01"
        let notice = WatchOpenOnPhoneNotice.notice(route: route, storedTitle: nil)

        XCTAssertEqual(
            WatchOpenOnPhoneNotice.route(
                fromUserInfo: WatchOpenOnPhoneNotice.userInfo(for: notice)
            ),
            route
        )
    }

    func testRejectsInvalidUserInfoRoute() {
        XCTAssertNil(WatchOpenOnPhoneNotice.route(fromUserInfo: [:]))
        XCTAssertNil(WatchOpenOnPhoneNotice.route(fromUserInfo: [
            WatchOpenOnPhoneNotice.routeKey: "",
        ]))
        XCTAssertNil(WatchOpenOnPhoneNotice.route(fromUserInfo: [
            WatchOpenOnPhoneNotice.routeKey: 42,
        ]))
    }
}
