// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

@MainActor
final class Design11CoverageTests: XCTestCase {
    func testDesign11ReturnsAViewForEveryGalleryScreen() throws {
        let design = try XCTUnwrap(WatchDesignRegistry.design(number: 11))

        for screen in WatchGalleryFixture.screenNames.sorted() {
            let model = WatchGalleryFixture.model(for: screen)
            XCTAssertNotNil(design.view(screen: screen, model: model), screen)
        }
    }
}
