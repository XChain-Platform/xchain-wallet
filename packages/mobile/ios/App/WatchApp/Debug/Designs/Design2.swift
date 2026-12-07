// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design2: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        guard Design2Screen(rawValue: screen) != nil else { return nil }
        return AnyView(
            Design2Root(screen: screen, model: model)
                .toolbar(.hidden, for: .navigationBar)
                .background(Color.black.ignoresSafeArea())
                .fontDesign(.rounded)
        )
    }
}

private enum Design2Screen: String {
    case balancesFiat = "balances-fiat"
    case balancesUnits = "balances-units"
    case balancesCapped = "balances-capped"
    case balancesEmpty = "balances-empty"
    case menu
    case menuRequest = "menu-request"
    case receive
    case receiveEmpty = "receive-empty"
    case alerts
    case alertsEmpty = "alerts-empty"
    case alertDetail = "alert-detail"
    case requests
    case status
    case tokenDetail = "token-detail"
    case notSetUp = "not-set-up"
    case locked
    case unreachable
    case hiddenAmounts = "hidden-amounts"
    case loading
    case requestLongLook = "request-long-look"
}

private struct Design2Root: View {
    let screen: String
    @ObservedObject var model: RootViewModel

    private var snapshot: Snapshot? { model.snapshot }

    @ViewBuilder
    var body: some View {
        switch Design2Screen(rawValue: screen) {
        case .balancesFiat:
            balances(mode: .fiat)
        case .balancesUnits:
            balances(mode: .units)
        case .balancesCapped:
            balances(mode: .fiat, capped: true)
        case .balancesEmpty:
            balances(mode: .fiat, empty: true)
        case .menu:
            Design2Menu(snapshot: snapshot, showsRequest: false)
        case .menuRequest:
            Design2Menu(snapshot: snapshot, showsRequest: true)
        case .receive:
            Design2Receive(entries: snapshot?.receive ?? [])
        case .receiveEmpty:
            Design2Receive(entries: [])
        case .alerts:
            Design2Alerts(items: snapshot?.inbox ?? [])
        case .alertsEmpty:
            Design2Alerts(items: [])
        case .alertDetail:
            if let item = snapshot?.inbox.first {
                Design2AlertDetail(item: item)
            } else {
                Design2EmptyPass(symbol: "bell.slash", title: "No alert selected")
            }
        case .requests:
            if let request = snapshot?.request {
                Design2Request(request: request)
            } else {
                Design2EmptyPass(symbol: "checkmark.seal", title: "No requests")
            }
        case .status:
            Design2Status(snapshot: snapshot, reachable: true, appVersion: model.appVersion)
        case .tokenDetail:
            if let row = snapshot?.rows.first {
                Design2TokenPages(
                    row: row,
                    detail: model.details[row.id],
                    iconData: model.imageData(for: row.iconHash),
                    artworkData: model.imageData(for: model.details[row.id]?.artworkHash)
                )
            } else {
                Design2EmptyPass(symbol: "rectangle.stack.badge.minus", title: "No token")
            }
        case .notSetUp:
            Design2EmptyPass(symbol: "iphone", title: "Open XChain on iPhone", action: "Finish setup")
        case .locked:
            balances(mode: .fiat, locked: true)
        case .unreachable:
            balances(mode: .fiat, reachable: false)
        case .hiddenAmounts:
            balances(mode: .fiat, hidden: true)
        case .loading:
            Design2Loading()
        case .requestLongLook:
            if let request = snapshot?.request {
                Design2Request(request: request, longLook: true)
            } else {
                Design2EmptyPass(symbol: "checkmark.seal", title: "No requests")
            }
        case nil:
            EmptyView()
        }
    }

    private func balances(
        mode: WatchUnitsMode,
        capped: Bool = false,
        empty: Bool = false,
        locked: Bool = false,
        reachable: Bool = true,
        hidden: Bool = false
    ) -> some View {
        Design2Balances(
            snapshot: snapshot,
            mode: mode,
            rows: empty ? [] : snapshot?.rows ?? [],
            capped: capped || snapshot?.capped == true,
            locked: locked || snapshot?.session == "locked",
            reachable: reachable,
            hidden: hidden || snapshot?.hidden == true
        )
    }
}
#endif
