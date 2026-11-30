// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import WatchConnectivity
import XCTest
@testable import WatchApp

final class PhoneLinkLaunchContextTests: XCTestCase {
    func testAppliesReceivedApplicationContextAfterActivation() throws {
        let fixtures = try XCTUnwrap(WatchFixtureFiles.directory(from: #filePath))
        let fixture = try WatchFixtureFiles.data("snapshot-empty", in: fixtures)
        let context = try XCTUnwrap(
            JSONSerialization.jsonObject(with: fixture) as? [String: Any]
        )
        let session = LaunchContextSession(receivedApplicationContext: context)
        var savedSnapshot: Data?
        let link = PhoneLink(
            session: session,
            appVersion: "4.2.1",
            saveSnapshot: { savedSnapshot = $0 },
            saveDetail: { _ in },
            saveImage: { _, _ in }
        )

        XCTAssertNil(savedSnapshot)
        withExtendedLifetime(link) {
            session.completeActivation()
        }

        let saved = try XCTUnwrap(savedSnapshot)
        let snapshot = try JSONDecoder().decode(Snapshot.self, from: saved)
        XCTAssertEqual(snapshot.walletName, "Daily wallet")
    }
}

private final class LaunchContextSession: PhoneSession {
    let receivedApplicationContext: [String: Any]
    var isReachable = false
    private weak var delegate: WCSessionDelegate?

    init(receivedApplicationContext: [String: Any]) {
        self.receivedApplicationContext = receivedApplicationContext
    }

    func setDelegate(_ delegate: WCSessionDelegate) {
        self.delegate = delegate
    }

    func activate() {}
    func send(_ message: [String: Any]) {}

    func completeActivation() {
        delegate?.session(
            WCSession.default,
            activationDidCompleteWith: .activated,
            error: nil
        )
    }
}
