// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

@MainActor
protocol WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView?
}

struct WatchDesignContent {
    let designNumber: Int
    let view: AnyView
}

@MainActor
enum WatchDesignRegistry {
    static func design(number: Int) -> (any WatchDesign)? {
        switch number {
        case 1: Design1()
        case 2: Design2()
        case 3: Design3()
        case 4: Design4()
        case 5: Design5()
        case 9: Design9()
        case 11: Design11()
        case 12: Design12()
        case 13: Design13()
        case 14: Design14()
        case 15: Design15()
        default: nil
        }
    }

    static func content(
        design number: Int,
        screen: String,
        model: RootViewModel
    ) -> WatchDesignContent {
        if let view = view(number: number, screen: screen, model: model) {
            return WatchDesignContent(designNumber: number, view: view)
        }
        return WatchDesignContent(
            designNumber: 0,
            view: AnyView(WatchGalleryProductionScreen(screen: screen, model: model))
        )
    }

    private static func view(number: Int, screen: String, model: RootViewModel) -> AnyView? {
        design(number: number)?.view(screen: screen, model: model)
    }
}
#endif
