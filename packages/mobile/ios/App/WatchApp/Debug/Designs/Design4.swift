// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design4: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        guard HaloScreen.supportedScreens.contains(screen) else { return nil }
        return AnyView(HaloScreen(screen: screen, model: model))
    }
}
#endif
