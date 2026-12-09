import Foundation

struct WatchSnapshotDetails {
    let walletName: String
    let networkName: String

    static var current: WatchSnapshotDetails {
        let fallback = WatchSnapshotDetails(
            walletName: NSLocalizedString("about.wallet", comment: ""),
            networkName: "-"
        )
        guard let root = FileManager.default.urls(
            for: .applicationSupportDirectory,
            in: .userDomainMask
        ).first else { return fallback }
        let directory = root.appendingPathComponent("WatchApp/snapshots", isDirectory: true)
        guard let data = SnapshotFile(directory: directory).load(),
              let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) else {
            return fallback
        }
        return WatchSnapshotDetails(
            walletName: snapshot.walletName,
            networkName: snapshot.network.kind.capitalized
        )
    }
}

enum StatusRows {
    static let titleKey = "w1.about"

    struct Row: Equatable {
        let labelKey: String
        let valueKey: String
    }

    static func rows(
        reachable: Bool,
        connectedKey: String,
        notConnectedKey: String
    ) -> [Row] {
        return [
            Row(
                labelKey: "about.phone",
                valueKey: reachable ? connectedKey : notConnectedKey
            ),
        ]
    }
}
