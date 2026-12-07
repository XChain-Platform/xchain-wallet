// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation
import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class WatchDesignRegistryTests: XCTestCase {
    func testLaunchArgumentsSelectDesign9ForMenu() throws {
        let arguments = [
            "WatchApp",
            "-WatchGalleryScreen", "menu",
            "-WatchGalleryDesign", "9",
        ]

        var recordedDesign: Int?
        var recordedScreen: String?
        var recordedCalls = 0
        let launch = WatchGalleryLaunch(
            screen: try XCTUnwrap(WatchGalleryLaunch.screenName(arguments: arguments)),
            arguments: arguments,
            contentProvider: { design, screen, _ in
                recordedCalls += 1
                recordedDesign = design
                recordedScreen = screen
                return WatchDesignContent(designNumber: design, view: AnyView(EmptyView()))
            }
        )

        XCTAssertEqual(launch.screen, "menu")
        XCTAssertEqual(launch.designNumber, 9)
        XCTAssertEqual(launch.content.designNumber, 9)
        XCTAssertEqual(recordedDesign, 9)
        XCTAssertEqual(recordedScreen, "menu")
        XCTAssertEqual(recordedCalls, 1)
    }

    func testRegistryUsesDesign9ForMenuAndProductionForUnknown() throws {
        let model = WatchGalleryFixture.model(for: "menu")
        let design9Implementation = try XCTUnwrap(WatchDesignRegistry.design(number: 9))

        let design9 = WatchDesignRegistry.content(design: 9, screen: "menu", model: model)
        XCTAssertEqual(design9.designNumber, 9)
        XCTAssertNotNil(design9Implementation.view(screen: "menu", model: model))

        XCTAssertNil(WatchDesignRegistry.design(number: 99))
        let fallback = WatchDesignRegistry.content(design: 99, screen: "menu", model: model)
        XCTAssertEqual(fallback.designNumber, 0)
    }

    func testDesign9ImplementsEveryGalleryScreen() throws {
        let design = try XCTUnwrap(WatchDesignRegistry.design(number: 9))

        for screen in WatchGalleryFixture.screenNames.sorted() {
            let model = WatchGalleryFixture.model(for: screen)
            XCTAssertNotNil(design.view(screen: screen, model: model), screen)
        }
    }

    func testBalanceDesignsImplementEveryGalleryScreen() throws {
        for number in 1 ... 5 {
            let design = try XCTUnwrap(WatchDesignRegistry.design(number: number))
            for screen in WatchGalleryFixture.screenNames.sorted() {
                let model = WatchGalleryFixture.model(for: screen)
                XCTAssertNotNil(
                    design.view(screen: screen, model: model),
                    "Design \(number) did not implement \(screen)"
                )
            }
        }
    }

    func testMissingInvalidAndUnknownDesignNumbersUseProductionDesign() {
        XCTAssertEqual(WatchGalleryLaunch.designNumber(arguments: []), 0)
        XCTAssertEqual(WatchGalleryLaunch.designNumber(arguments: [
            "WatchApp", "-WatchGalleryDesign",
        ]), 0)
        XCTAssertEqual(WatchGalleryLaunch.designNumber(arguments: [
            "WatchApp", "-WatchGalleryDesign", "invalid",
        ]), 0)
        XCTAssertEqual(WatchGalleryLaunch.designNumber(arguments: [
            "WatchApp", "-WatchGalleryDesign", "6",
        ]), 0)
        XCTAssertNil(WatchDesignRegistry.design(number: 0))
    }
}
