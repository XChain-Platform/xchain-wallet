// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

@main
struct SnapshotStoreDisableCheck {
    static func main() {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        let snapshotDirectory = root.appendingPathComponent("snapshots", isDirectory: true)
        let summaryDirectory = root.appendingPathComponent("summaries", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: root) }

        var reloadCount = 0
        let summary = WidgetSummary(directory: summaryDirectory, reload: {
            reloadCount += 1
        })
        let store = SnapshotStore(
            directory: snapshotDirectory,
            widgetSummary: summary,
            eventLog: { _ in }
        )
        let summaryFile = WidgetSummaryFile(directory: summaryDirectory)
        let emptySummary = WidgetSummaryContent(
            unreadCount: 0,
            requestWaiting: false,
            totalText: nil,
            balancesAt: nil
        )
        let enabled = load("test/fixtures/watch/snapshot-rows50.json")
        let disabled = load("test/fixtures/watch/snapshot-disabled.json")

        require(store.save(enabled), "saving snapshot-rows50")
        require(
            summaryFile.read()?.totalText == "$1,275.00",
            "saving snapshot-rows50 writes its total"
        )

        let reloadsBeforeDisable = reloadCount
        require(store.save(disabled), "saving snapshot-disabled returns true")
        require(store.latest == nil, "saving snapshot-disabled clears latest")
        require(
            !FileManager.default.fileExists(
                atPath: snapshotDirectory.appendingPathComponent("snapshot.json").path
            ),
            "saving snapshot-disabled removes snapshot.json"
        )
        require(
            summaryFile.read() == emptySummary,
            "saving snapshot-disabled clears the widget summary"
        )
        require(
            reloadCount > reloadsBeforeDisable,
            "saving snapshot-disabled reloads complications"
        )

        require(store.save(enabled), "saving snapshot-rows50 after disable")
        require(store.wipe(), "wipe returns true")
        require(store.latest == nil, "wipe clears latest")
        require(summaryFile.read() == emptySummary, "wipe clears the widget summary")

        print("ok: disabled clears the widget summary")
    }

    private static func load(_ path: String) -> Data {
        do {
            return try Data(contentsOf: URL(fileURLWithPath: path))
        } catch {
            fail("reading \(path): \(error)")
        }
    }

    private static func require(_ condition: @autoclosure () -> Bool, _ name: String) {
        guard condition() else { fail(name) }
    }

    private static func fail(_ name: String) -> Never {
        FileHandle.standardError.write(Data("FAIL: \(name)\n".utf8))
        exit(1)
    }
}
