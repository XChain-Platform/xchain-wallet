// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

@MainActor
final class Design14CoverageTests: XCTestCase {
    private let design14Screens: Set<String> = [
        "balances-capped",
        "balances-fiat",
        "balances-units",
        "hidden-amounts",
    ]

    func testDesign14ReturnsAViewForEveryGalleryScreen() throws {
        let design = try XCTUnwrap(WatchDesignRegistry.design(number: 14))

        for screen in WatchGalleryFixture.screenNames.sorted() {
            XCTAssertNotNil(
                design.view(screen: screen, model: WatchGalleryFixture.model(for: screen)),
                screen
            )
        }
    }

    func testDesign14ProvidesOnlyItsLayoutFourScreens() {
        let galleryScreens = Set(WatchGalleryFixture.screenNames)
        XCTAssertTrue(design14Screens.isSubset(of: galleryScreens))

        for screen in galleryScreens.sorted() {
            let content = D14Screen.content(
                screen: screen,
                model: WatchGalleryFixture.model(for: screen)
            )

            if design14Screens.contains(screen) {
                XCTAssertNotNil(content, screen)
            } else {
                XCTAssertNil(content, screen)
            }
        }
    }
}
