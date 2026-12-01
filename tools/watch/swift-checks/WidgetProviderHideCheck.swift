import Foundation

@main
struct WidgetProviderHideCheck {
    static func main() {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        let suite = "WidgetProviderHideCheck.\(UUID().uuidString)"
        guard let defaults = UserDefaults(suiteName: suite) else {
            fail("create user defaults suite")
        }
        defer {
            try? FileManager.default.removeItem(at: directory)
            defaults.removePersistentDomain(forName: suite)
        }

        let summary = WidgetSummaryContent.make(
            showTotal: true,
            session: "unlocked",
            hidden: false,
            totalText: "$1,275.00",
            unreadCount: 2,
            requestWaiting: false,
            balancesAt: 1_700_000_000_000
        )
        do {
            _ = try WidgetSummaryFile(directory: directory).write(summary)
        } catch {
            fail("write summary: \(error)")
        }

        let now = { Date(timeIntervalSince1970: 1_700_000_000) }
        var reloads = 0
        let prefs = WatchPrefs(defaults: defaults) { reloads += 1 }
        let provider = WidgetProvider(directory: directory, now: now, defaults: defaults)

        let visible = provider.timeline().entries
        require(visible.first?.headline == .total("$1,275.00"), "Hide amounts off total")

        prefs.hideAmounts = true
        require(reloads == 1, "Hide amounts on reloads once")
        let hidden = provider.timeline().entries
        require(hidden.first?.headline == .alerts(2), "Hide amounts on alerts headline")
        require(hidden.first?.badge == .unread(2), "Hide amounts on unread badge")
        require(hidden.count == visible.count, "Hide amounts keeps entry count")
        require(hidden.first?.age == visible.first?.age, "Hide amounts keeps first age")

        prefs.hideAmounts = true
        require(reloads == 1, "unchanged Hide amounts does not reload")

        prefs.hideAmounts = false
        require(reloads == 2, "Hide amounts off reloads once more")
        require(
            provider.timeline().entries.first?.headline == .total("$1,275.00"),
            "Hide amounts off restores total"
        )

        let nilDefaults = WidgetProvider(directory: directory, now: now, defaults: nil)
        require(
            nilDefaults.timeline().entries.first?.headline == .total("$1,275.00"),
            "nil defaults shows total"
        )

        print("ok: watch Hide amounts drops the complication total")
    }

    private static func require(_ condition: @autoclosure () -> Bool, _ name: String) {
        if !condition() {
            fail(name)
        }
    }

    private static func fail(_ name: String) -> Never {
        FileHandle.standardError.write(Data("FAILED: \(name)\n".utf8))
        exit(1)
    }
}
