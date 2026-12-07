// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import WatchConnectivity
import XCTest
@testable import WatchApp

final class SnapshotStoreDisabledTests: XCTestCase {
    private var directory: URL!
    private var fixtures: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        fixtures = try XCTUnwrap(WatchFixtureFiles.directory(from: #filePath))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: directory)
    }

    func testDisabledSnapshotClearsStoredBalancesAndWidgetSummary() throws {
        var summaries: [WidgetSummaryContent] = []
        var reloads = 0
        let summary = WidgetSummary(directory: nil, writer: { content, _ in
            summaries.append(content)
            return true
        }, reload: { reloads += 1 })
        let store = SnapshotStore(directory: directory, widgetSummary: summary)

        XCTAssertTrue(store.save(try fixture("snapshot-stale")))
        XCTAssertEqual(store.latest?.rows.count, 1)
        XCTAssertEqual(summaries.last?.totalText, "$20,000.00")

        XCTAssertTrue(store.save(try fixture("snapshot-disabled")))

        XCTAssertNil(store.latest)
        XCTAssertNil(SnapshotStore(directory: directory).latest)
        XCTAssertEqual(summaries.last, WidgetSummaryContent(
            unreadCount: 0,
            requestWaiting: false,
            totalText: nil,
            balancesAt: nil
        ))
        XCTAssertEqual(reloads, 2)
    }

    func testEnabledEmptySnapshotReplacesStoredBalances() throws {
        var summaries: [WidgetSummaryContent] = []
        let summary = WidgetSummary(directory: nil, writer: { content, _ in
            summaries.append(content)
            return true
        }, reload: {})
        let store = SnapshotStore(directory: directory, widgetSummary: summary)

        XCTAssertTrue(store.save(try fixture("snapshot-stale")))
        XCTAssertTrue(store.save(try fixture("snapshot-empty")))

        XCTAssertEqual(store.latest?.rows.count, 0)
        XCTAssertEqual(SnapshotStore(directory: directory).latest?.rows.count, 0)
        XCTAssertEqual(summaries.last?.totalText, "$0.00")
    }

    @MainActor
    func testDisabledSnapshotClearsTheViewModelsSnapshotAndDetails() async throws {
        let session = DisabledSessionSpy()
        let defaultsName = "SnapshotStoreDisabledTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: defaultsName))
        defer { defaults.removePersistentDomain(forName: defaultsName) }
        let store = SnapshotStore(directory: directory.appendingPathComponent("snapshots"))
        let model = RootViewModel(
            store: store,
            prefs: WatchPrefs(defaults: defaults),
            images: ImageCache(directory: directory.appendingPathComponent("images")),
            session: session,
            appVersion: "4.2.1"
        )

        session.receiveApplicationContext(try object("snapshot-stale"))
        session.receiveMessage(try object("detail-native"))
        await waitForMainQueue()
        XCTAssertEqual(model.snapshot?.rows.count, 1)
        XCTAssertEqual(model.details.count, 1)

        session.receiveApplicationContext(try object("snapshot-disabled"))
        await waitForMainQueue()

        XCTAssertNil(model.snapshot)
        XCTAssertTrue(model.details.isEmpty)
        XCTAssertTrue(model.hasSnapshot)
        XCTAssertFalse(model.enabled)
        XCTAssertNil(store.latest)
    }

    private func fixture(_ name: String) throws -> Data {
        try WatchFixtureFiles.data(name, in: fixtures)
    }

    private func object(_ name: String) throws -> [String: Any] {
        try XCTUnwrap(
            JSONSerialization.jsonObject(with: fixture(name)) as? [String: Any]
        )
    }

    @MainActor
    private func waitForMainQueue() async {
        await withCheckedContinuation { continuation in
            DispatchQueue.main.async { continuation.resume() }
        }
    }
}

private final class DisabledSessionSpy: PhoneSession {
    var isReachable = true
    private weak var delegate: WCSessionDelegate?

    func setDelegate(_ delegate: WCSessionDelegate) { self.delegate = delegate }
    func activate() {}
    func send(_ message: [String: Any]) {}

    func receiveApplicationContext(_ context: [String: Any]) {
        delegate?.session?(WCSession.default, didReceiveApplicationContext: context)
    }

    func receiveMessage(_ message: [String: Any]) {
        delegate?.session?(WCSession.default, didReceiveMessage: message)
    }
}
