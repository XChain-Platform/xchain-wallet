// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design1: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        switch screen {
        case "balances-fiat":
            erase(AfterglowBalances(model: model, mode: .fiat, state: .ready))
        case "balances-units":
            erase(AfterglowBalances(model: model, mode: .units, state: .ready))
        case "balances-capped":
            erase(AfterglowBalances(model: model, mode: .fiat, state: .capped))
        case "balances-empty":
            erase(AfterglowBalances(model: model, mode: .fiat, state: .empty))
        case "menu":
            erase(AfterglowMenu(model: model, showsRequest: false))
        case "menu-request":
            erase(AfterglowMenu(model: model, showsRequest: true))
        case "receive":
            erase(AfterglowReceive(model: model, isEmpty: false))
        case "receive-empty":
            erase(AfterglowReceive(model: model, isEmpty: true))
        case "alerts":
            erase(AfterglowAlerts(model: model, isEmpty: false))
        case "alerts-empty":
            erase(AfterglowAlerts(model: model, isEmpty: true))
        case "alert-detail":
            erase(AfterglowAlertDetail(item: model.snapshot?.inbox.first))
        case "requests", "request-long-look":
            erase(AfterglowRequest(request: model.snapshot?.request))
        case "status":
            erase(AfterglowStatus(model: model))
        case "token-detail":
            erase(AfterglowTokenCard(model: model, row: model.snapshot?.rows.first))
        case "not-set-up":
            erase(AfterglowMessage(
                symbol: "iphone.and.arrow.forward",
                title: "Open wallet on iPhone",
                detail: "Finish setup on your phone"
            ))
        case "locked":
            erase(AfterglowBalances(model: model, mode: .fiat, state: .locked))
        case "unreachable":
            erase(AfterglowBalances(model: model, mode: .fiat, state: .unreachable))
        case "hidden-amounts":
            erase(AfterglowBalances(model: model, mode: .fiat, state: .hidden))
        case "loading":
            erase(AfterglowLoading())
        default:
            nil
        }
    }

    private func erase<Content: View>(_ content: Content) -> AnyView {
        AnyView(
            content
                .toolbar(.hidden, for: .navigationBar)
                .environment(\.colorScheme, .dark)
        )
    }
}
#endif
