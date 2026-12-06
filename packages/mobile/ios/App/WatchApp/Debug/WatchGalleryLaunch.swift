// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import Foundation
import SwiftUI
import WatchConnectivity

@MainActor
struct WatchGalleryLaunch: View {
    typealias ContentProvider = @MainActor (
        _ design: Int,
        _ screen: String,
        _ model: RootViewModel
    ) -> WatchDesignContent

    static let argument = "-WatchGalleryScreen"
    static let designArgument = "-WatchGalleryDesign"

    let screen: String
    let designNumber: Int
    private let contentProvider: ContentProvider
    @StateObject private var model: RootViewModel

    init(screen: String) {
        self.init(
            screen: screen,
            arguments: ProcessInfo.processInfo.arguments
        )
    }

    init(
        screen: String,
        arguments: [String],
        contentProvider: @escaping ContentProvider = WatchDesignRegistry.content
    ) {
        self.screen = screen
        self.designNumber = Self.designNumber(arguments: arguments)
        self.contentProvider = contentProvider
        _model = StateObject(wrappedValue: WatchGalleryFixture.model(for: screen))
    }

    static func screenName(arguments: [String]) -> String? {
        guard let index = arguments.firstIndex(of: argument),
              arguments.indices.contains(index + 1) else { return nil }
        let name = arguments[index + 1]
        return WatchGalleryFixture.screenNames.contains(name) ? name : nil
    }

    static func designNumber(arguments: [String]) -> Int {
        guard let index = arguments.firstIndex(of: designArgument),
              arguments.indices.contains(index + 1),
              let number = Int(arguments[index + 1]) else { return 0 }
        return WatchDesignRegistry.design(number: number) == nil ? 0 : number
    }

    var body: some View {
        NavigationStack {
            content.view
        }
        .environment(\.colorScheme, .dark)
    }

    var content: WatchDesignContent {
        contentProvider(designNumber, screen, model)
    }
}

struct WatchGalleryProductionScreen: View {
    let screen: String
    let model: RootViewModel

    @ViewBuilder
    var body: some View {
        switch screen {
        case "balances-fiat":
            balances(mode: .fiat, reachable: true)
        case "balances-units":
            balances(mode: .units, reachable: true)
        case "balances-capped", "balances-empty", "hidden-amounts":
            balances(mode: .fiat, reachable: true)
        case "menu":
            menu(waitingCount: 0)
        case "menu-request":
            menu(waitingCount: 1)
        case "receive":
            ReceiveScreen(receive: model.snapshot?.receive)
        case "receive-empty":
            ReceiveScreen(receive: [])
        case "alerts":
            AlertsScreen(inbox: model.snapshot?.inbox ?? [], now: WatchGalleryFixture.now) { _ in }
        case "alerts-empty":
            AlertsScreen(inbox: [], now: WatchGalleryFixture.now) { _ in }
        case "alert-detail":
            if let item = model.snapshot?.inbox.first {
                AlertDetailScreen(item: item, now: WatchGalleryFixture.now) {}
            }
        case "requests":
            if let request = model.snapshot?.request {
                AlertDetailScreen(request: request, now: WatchGalleryFixture.now,
                                  onDismissRequest: {}, onOpenOnPhone: {})
            }
        case "status":
            StatusScreen(
                reachable: true,
                balancesAt: model.snapshot?.balancesAt,
                session: model.snapshot?.session,
                hideAmounts: false,
                appVersion: "1.0.0",
                walletName: model.snapshot?.walletName,
                networkName: model.snapshot?.network.kind,
                onToggleHideAmounts: { _ in }
            )
        case "token-detail":
            if let row = model.snapshot?.rows.first(where: { $0.hasDetail }) {
                TokenDetailScreen(
                    display: TokenDetailPresenter.present(
                        row: row,
                        detail: WatchGalleryFixture.detail,
                        phoneReachable: true,
                        availableArtworkHashes: [WatchGalleryDemoData.artworkHash]
                    ),
                    imageData: model.imageData(for: WatchGalleryDemoData.artworkHash),
                    onOpenOnPhone: {}
                )
            }
        case "not-set-up":
            NotSetUpScreen(textKey: "state.openWalletOnPhone")
        case "locked":
            balances(mode: .fiat, reachable: true)
        case "unreachable":
            balances(mode: .fiat, reachable: false)
        case "loading":
            BalancesScreen(
                snapshot: nil,
                mode: .fiat,
                phoneReachable: false,
                now: WatchGalleryFixture.now,
                setMode: { _ in },
                open: { _ in }
            )
        case "request-long-look":
            if let request = model.snapshot?.request {
                RequestLongLook(request: request, openOnPhone: {})
            }
        default:
            EmptyView()
        }
    }

    private func balances(mode: WatchUnitsMode, reachable: Bool) -> some View {
        BalancesScreen(
            snapshot: model.snapshot,
            mode: mode,
            phoneReachable: reachable,
            now: WatchGalleryFixture.now,
            setMode: { _ in },
            open: { _ in },
            iconData: { [model] hash in model.imageData(for: hash) }
        )
    }

    private func menu(waitingCount: Int) -> some View {
        WatchMenuScreen(
            mode: .fiat,
            isTestNetwork: model.snapshot?.network.isTest ?? false,
            unreadCount: model.snapshot?.inbox.filter { !$0.read }.count ?? 0,
            waitingCount: waitingCount,
            walletName: model.snapshot?.walletName,
            setMode: { _ in },
            open: { _ in }
        )
    }
}

enum WatchGalleryFixture {
    static let now: Int64 = 1_700_000_000_000
    static let screenNames: Set<String> = [
        "balances-fiat", "balances-units", "balances-capped", "balances-empty",
        "menu", "menu-request", "receive", "receive-empty", "alerts", "alerts-empty",
        "alert-detail", "requests", "status", "token-detail", "not-set-up", "locked",
        "unreachable", "hidden-amounts", "loading", "request-long-look",
    ]

    static let detail = Detail(
        v: 1,
        tokenId: "gallery-mainnet:AST",
        artworkHash: WatchGalleryDemoData.artworkHash,
        changeText: "-1.37% over 24 h",
        priceSourceText: "Illustrative market",
        chart: DetailChart(
            points: [0.64, 0.67, 0.66, 0.70, 0.69, 0.73, 0.71, 0.69],
            up: false
        ),
        facts: [
            DetailFact(label: "Type", value: "Utility token"),
            DetailFact(label: "Supply", value: "84,200,000 AST"),
            DetailFact(label: "Divisibility", value: "6 decimals"),
        ],
        description: "A fictional navigation token with generated radial artwork."
    )

    @MainActor
    static func model(for screen: String) -> RootViewModel {
        let snapshot = snapshot(for: screen)
        let memory = FileManager.default.temporaryDirectory.appendingPathComponent(
            "WatchGalleryMemory",
            isDirectory: true
        )
        let store = SnapshotStore(
            directory: memory,
            writer: { _, _ in },
            directoryCreator: { _, _, _ in },
            widgetSummary: WidgetSummary(writer: { _, _ in false }, reload: {}),
            eventLog: { _ in }
        )
        precondition(store.save(try! JSONEncoder().encode(snapshot)))
        let defaults = UserDefaults(suiteName: "WatchGallery")!
        let images = ImageCache(directory: memory.appendingPathComponent("images"))
        for (hash, data) in WatchGalleryDemoData.images {
            try! images.store(data, hash: hash)
        }
        return RootViewModel(
            store: store,
            prefs: WatchPrefs(defaults: defaults, reload: {}),
            images: images,
            session: WatchGalleryPhoneSession(),
            appVersion: "1.0.0"
        )
    }

    static func snapshot(for screen: String) -> Snapshot {
        let rows: [SnapshotRow]
        switch screen {
        case "balances-empty":
            rows = []
        case "balances-capped":
            rows = WatchGalleryDemoData.cappedSnapshotRows(chainId: "gallery-mainnet")
        default:
            rows = WatchGalleryDemoData.snapshotRows(chainId: "gallery-mainnet")
        }
        return snapshot(
            session: screen == "locked" ? "locked" : "unlocked",
            hidden: screen == "hidden-amounts",
            rows: rows,
            capped: screen == "balances-capped"
        )
    }

    static func balanceBanners(for screen: String, reachable: Bool) -> [WatchBanner] {
        let snapshot = snapshot(for: screen)
        return StateBannerRules.banners(
            hasSnapshot: true,
            session: snapshot.session,
            reachable: reachable,
            balancesAt: snapshot.balancesAt,
            now: now
        )
    }

    private static func snapshot(
        session: String,
        hidden: Bool,
        rows: [SnapshotRow],
        capped: Bool
    ) -> Snapshot {
        Snapshot(
            v: 1,
            builtAt: now,
            balancesAt: now,
            pricesAt: now,
            session: session,
            network: SnapshotNetwork(kind: "mainnet", isTest: false),
            fiatCode: "USD",
            hidden: hidden,
            unitDefault: "fiat",
            walletName: "Daily wallet",
            totals: SnapshotTotals(
                fiatText: WatchGalleryDemoData.totalFiatText,
                unitsText: "Balances"
            ),
            rows: rows,
            capped: capped,
            receive: receive,
            inbox: inbox,
            request: request,
            settings: SnapshotSettings(showTotal: true, enabled: true)
        )
    }

    private static let receive = [SnapshotReceive(
        chainId: "bitcoin-mainnet",
        label: "Bitcoin",
        address: "bc1p 0xlx vlhe mja6 c4dq v22u apct qupf hlxm 9h8z 3k2e 72q4 k9hc z7vq h2y7 hd",
        qr: SnapshotQr(
            size: 45,
            bits: "/hgUTkv8EjINhJBuvoMSdLt1g/esNdutWfzrrsFflHwhB/qqqqqv4BsvG5kAvjUvwXPnJPMWmGdIl1hPOr0TrDA3O9eiGvImAE5JriuONgvypre4UJg6v7VdzqjpYyRSTg7qsM7h+PrpGcyjkuizzfX6b/gg+XRhJEWMTmrJKlXrzx+TH5kdX9/fxy/AzJnWugFj91hKCj0rn9m97u8v9pxUvFiPU0sGF0qit6PTlTmMFTpsQ3rBwiGVptH2MCHC7yKPGXjy3I3Rftmowfsk+IBFHH+Ef/nFanLqkFEhF1sduoWPoR+F16XS8GXusnNIL80EH9K3es/oZ051OQA="
        )
    )]

    private static let inbox = [
        SnapshotInboxItem(
            id: "notification:tx-confirmed:send-01",
            family: "txConfirmations",
            kind: "tx-confirmed",
            title: "Send confirmed",
            body: "Your send is confirmed and now appears in wallet activity.",
            at: 1_699_999_970_000,
            read: false
        ),
        SnapshotInboxItem(
            id: "notification:incoming-receipt:receipt-02",
            family: "incomingReceipts",
            kind: "incoming-receipt",
            title: "Payment received",
            body: "A payment arrived and is ready to view on your phone.",
            at: 1_699_999_700_000,
            read: true
        ),
        SnapshotInboxItem(
            id: "notification:coinpay-required:invoice-03",
            family: "incomingReceipts",
            kind: "coinpay-required",
            title: "Payment alert needs review on your phone",
            body: "Open the wallet on your phone to review the payment safely.",
            at: 1_699_992_800_000,
            read: false
        ),
    ]

    private static let request = Request(
        id: "1023456789abcdef0123456789abcdef",
        kind: .request,
        iconHash: "",
        sentence: "Confirm this Send request on your phone.",
        amountText: "0.025 BTC",
        expiresAt: nil
    )
}

private final class WatchGalleryPhoneSession: NSObject, PhoneSession {
    var isReachable: Bool { true }
    func setDelegate(_ delegate: WCSessionDelegate) {}
    func activate() {}
    func send(_ message: [String: Any]) {}
}
#endif
