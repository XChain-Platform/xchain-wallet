// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design3: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        guard let screen = Design3Screen(rawValue: screen) else { return nil }
        return AnyView(
            Design3Root(screen: screen, model: model)
                .toolbar(.hidden, for: .navigationBar)
        )
    }
}

enum Design3Screen: String {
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
#endif
