// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design5: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        guard let content = Design5Screen.content(screen: screen, model: model) else { return nil }
        return AnyView(
            Design5Canvas(content: content)
                .toolbar(.hidden, for: .navigationBar)
        )
    }
}
#endif
