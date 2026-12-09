// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI

struct WatchGalleryRoot: ViewModifier {
#if DEBUG
    private let screen = WatchGalleryLaunch.screenName(
        arguments: ProcessInfo.processInfo.arguments
    )

    @ViewBuilder
    func body(content: Content) -> some View {
        if let screen {
            WatchGalleryLaunch(screen: screen)
        } else {
            content
        }
    }
#else
    func body(content: Content) -> some View {
        content
    }
#endif
}
