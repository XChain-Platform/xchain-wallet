// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct Design14: WatchDesign {
    func view(screen: String, model: RootViewModel) -> AnyView? {
        if let content = D14Screen.content(screen: screen, model: model) {
            return AnyView(
                D14Canvas(content: content)
                    .toolbar(.hidden, for: .navigationBar)
            )
        }
        return Design5().view(screen: screen, model: model)
    }
}
#endif
