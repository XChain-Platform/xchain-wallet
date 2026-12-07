// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design11: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        let balances: D11Balances

        switch screen {
        case "balances-fiat":
            balances = D11Balances(
                snapshot: model.snapshot,
                unitsMode: .fiat,
                initialMode: .list,
                startIndex: 0
            )
        case "balances-units":
            balances = D11Balances(
                snapshot: model.snapshot,
                unitsMode: .units,
                initialMode: .coins,
                startIndex: 0
            )
        case "balances-capped":
            balances = D11Balances(
                snapshot: model.snapshot,
                unitsMode: .fiat,
                initialMode: .coins,
                startIndex: 2
            )
        case "hidden-amounts":
            balances = D11Balances(
                snapshot: model.snapshot,
                unitsMode: .fiat,
                initialMode: .list,
                startIndex: 0
            )
        default:
            return Design5().view(screen: screen, model: model)
        }

        return AnyView(
            balances
                .toolbar(.hidden, for: .navigationBar)
        )
    }
}
#endif
