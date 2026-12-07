// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design9: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        AnyView(
            WatchGalleryProductionScreen(screen: screen, model: model)
                .toolbar(.hidden, for: .navigationBar)
        )
    }
}
#endif
