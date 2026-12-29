// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import ImageIO
import SwiftUI
import UniformTypeIdentifiers
import WidgetKit
import XCTest
@testable import WatchApp

@MainActor
final class WatchScreenGalleryTests: XCTestCase {
    fileprivate struct GalleryItem {
        let number: Int
        let name: String
        let image: CGImage
    }

    private let decoder = JSONDecoder()
    private let now: Int64 = 1_700_000_000_000

    func testGalleryLaunchArguments() {
        XCTAssertEqual(WatchGalleryLaunch.designNumber(arguments: []), 0)
        XCTAssertEqual(WatchGalleryLaunch.designNumber(
            arguments: ["WatchApp", "-WatchGalleryDesign", "9"]
        ), 9)
        XCTAssertEqual(WatchGalleryLaunch.designNumber(
            arguments: ["WatchApp", "-WatchGalleryDesign", "invalid"]
        ), 0)
    }

    func testDesignRegistry() {
        for number in [1, 2, 3, 4, 5, 9] {
            XCTAssertNotNil(WatchDesignRegistry.design(number: number), String(number))
        }
        XCTAssertNil(WatchDesignRegistry.design(number: 0))
        XCTAssertNil(WatchDesignRegistry.design(number: 6))
    }

    func testGalleryFixturesUseDemoPortfolioForEveryScreen() {
        let expectedNames = WatchGalleryDemoData.tokens.map(\.name)

        for screen in WatchGalleryFixture.screenNames {
            let snapshot = WatchGalleryFixture.snapshot(for: screen)
            if screen == "balances-empty" {
                XCTAssertTrue(snapshot.rows.isEmpty, screen)
            } else if screen == "balances-capped" {
                XCTAssertEqual(snapshot.rows.count, 50, screen)
                XCTAssertEqual(Set(snapshot.rows.map(\.id)).count, 50, screen)
                XCTAssertTrue(snapshot.capped, screen)
                XCTAssertEqual(
                    Array(snapshot.rows.prefix(expectedNames.count)).map(\.displayName),
                    expectedNames,
                    screen
                )
                XCTAssertEqual(snapshot.rows[8].displayName, "\(expectedNames[0]) 2", screen)
                XCTAssertEqual(snapshot.rows[49].displayName, "\(expectedNames[1]) 7", screen)
                XCTAssertFalse(snapshot.rows.dropFirst(8).contains {
                    $0.displayName.range(of: #"^Token\s*\d+$"#, options: .regularExpression) != nil
                })
            } else {
                XCTAssertEqual(snapshot.rows.map(\.displayName), expectedNames, screen)
                XCTAssertFalse(snapshot.capped, screen)
            }
        }
    }

    func testGalleryFixtureKeepsHiddenAndArtworkVariants() throws {
        XCTAssertTrue(WatchGalleryFixture.snapshot(for: "hidden-amounts").hidden)

        let model = WatchGalleryFixture.model(for: "token-detail")
        let row = try XCTUnwrap(model.snapshot?.rows.first(where: { $0.hasDetail }))
        XCTAssertEqual(row.tick, WatchGalleryDemoData.artworkTick)
        XCTAssertEqual(WatchGalleryFixture.detail.tokenId, row.id)
        XCTAssertEqual(WatchGalleryFixture.detail.artworkHash, WatchGalleryDemoData.artworkHash)
        XCTAssertNotNil(model.imageData(for: WatchGalleryDemoData.artworkHash))
        for token in WatchGalleryDemoData.tokens {
            XCTAssertNotNil(model.imageData(for: token.iconHash), token.tick)
        }
    }

    func testGalleryFixtureMapsChangeDirectionAndPortfolioShare() {
        let snapshot = WatchGalleryFixture.snapshot(for: "balances-fiat")
        let total = WatchGalleryDemoData.tokens.reduce(0) { $0 + $1.fiatValue }

        for (token, row) in zip(WatchGalleryDemoData.tokens, snapshot.rows) {
            XCTAssertEqual(row.changeText, token.changeText, token.tick)
            XCTAssertEqual(row.up, token.change24h >= 0, token.tick)
            XCTAssertEqual(token.share, token.fiatValue / total, accuracy: 0.000_001, token.tick)
        }
        XCTAssertTrue(snapshot.rows.contains { $0.up == true })
        XCTAssertTrue(snapshot.rows.contains { $0.up == false })
        XCTAssertEqual(
            WatchGalleryDemoData.tokens.reduce(0) { $0 + $1.share },
            1,
            accuracy: 0.001
        )
    }

    func testGalleryStateBalanceScreensHaveDistinctBanners() {
        XCTAssertEqual(
            WatchGalleryFixture.balanceBanners(for: "locked", reachable: true),
            [.locked]
        )
        XCTAssertEqual(
            WatchGalleryFixture.balanceBanners(for: "unreachable", reachable: false),
            [.unreachable]
        )
    }

    func testGalleryMenuAndAboutUseFixtureWallet() throws {
        let model = WatchGalleryFixture.model(for: "balances-capped")
        let snapshot = try XCTUnwrap(model.snapshot)
        let menu = WatchGalleryProductionScreen(screen: "menu", model: model)
        let about = WatchGalleryProductionScreen(screen: "status", model: model)

        XCTAssertTrue(WatchRender.strings(in: menu.body).contains(snapshot.walletName))
        let aboutStrings = WatchRender.strings(in: about.body)
        XCTAssertTrue(aboutStrings.contains(snapshot.walletName))
        XCTAssertTrue(aboutStrings.contains(snapshot.network.kind.capitalized))
    }

    func testWritesGallery() throws {
        let size = WatchRender.screenSize()
        let device = size.width < 190 ? "41mm" : "49mm"
        let output = try galleryDirectory()
        // A requested gallery always runs, so a missing or damaged capture fails instead of skipping.
        let hasCapture = Self.applicationScreens.contains { number, name in
            FileManager.default.fileExists(atPath: screenURL(
                number: number, name: name, device: device, output: output
            ).path)
        }
        try XCTSkipIf(
            configuredGalleryPath() == nil && !hasCapture,
            "No \(device) screen captures in \(output.path). "
                + "Run packages/mobile/scripts/watch-gallery.sh to capture the screens and write the gallery."
        )

        let fixtures = try XCTUnwrap(WatchFixtureFiles.directory())
        let snapshot = try decode(Snapshot.self, named: "snapshot-rows50", in: fixtures)
        let alerts = try decode([SnapshotInboxItem].self, named: "inbox-alerts", in: fixtures)
        let alert = try XCTUnwrap(alerts.first)
        var items: [Int: GalleryItem] = [:]

        func load(_ number: Int, _ name: String) throws {
            let url = screenURL(number: number, name: name, device: device, output: output)
            let image = try readImage(at: url)
            try validate(image, size: size, name: name)
            items[number] = GalleryItem(number: number, name: name, image: image)
        }

        func render<ViewType: View>(_ number: Int, _ name: String, _ view: ViewType) throws {
            let image = try rendered(view, size: size, name: name)
            let item = GalleryItem(number: number, name: name, image: image)
            try write(image, to: screenURL(
                number: number, name: name, device: device, output: output
            ))
            items[number] = item
        }

        for (number, name) in Self.applicationScreens {
            try load(number, name)
        }

        try render(20, "alert-long-look", GalleryState(content: AlertLongLook(
            item: alert, now: now, alwaysOn: false
        )))
        try render(21, "alert-long-look-always-on", GalleryState(content: AlertLongLook(
            item: alert, now: now, alwaysOn: true
        )))

        let complication = ComplicationView(entry: WidgetEntry(
            date: Date(timeIntervalSince1970: Double(now) / 1_000),
            badge: .request,
            headline: .total(snapshot.totals.fiatText),
            age: WidgetFrames.Age(key: "state.ageMinutes", n: 12),
            relevance: nil
        ))
        try render(23, "complication-circular", GalleryComplication(
            content: AnyView(complication.content(for: .accessoryCircular)),
            contentSize: CGSize(width: 80, height: 80)
        ))
        try render(24, "complication-corner", GalleryComplication(
            content: AnyView(complication.content(for: .accessoryCorner)),
            contentSize: CGSize(width: 80, height: 80)
        ))
        try render(25, "complication-inline", GalleryComplication(
            content: AnyView(complication.content(for: .accessoryInline)),
            contentSize: CGSize(width: size.width - 16, height: 30)
        ))
        try render(26, "complication-rectangular", GalleryComplication(
            content: AnyView(complication.content(for: .accessoryRectangular)),
            contentSize: CGSize(width: size.width - 16, height: 80)
        ))

        let ordered = try (1 ... 26).map { try XCTUnwrap(items[$0], "Missing gallery item \($0)") }
        let sheet = try renderedSheet(
            items: ordered,
            screenSize: size,
            title: galleryDesignTitle()
        )
        XCTAssertFalse(WatchRender.isBlank(sheet), "Gallery sheet rendered blank")
        try write(sheet, to: output.appendingPathComponent("gallery-\(device).png"))
    }

    private static let applicationScreens: [(Int, String)] = [
        (1, "balances-fiat"), (2, "balances-units"), (3, "balances-capped"),
        (4, "balances-empty"), (5, "menu"), (6, "menu-request"), (7, "receive"),
        (8, "receive-empty"), (9, "alerts"), (10, "alerts-empty"),
        (11, "alert-detail"), (12, "requests"), (13, "status"), (14, "token-detail"),
        (15, "not-set-up"), (16, "locked"), (17, "unreachable"),
        (18, "hidden-amounts"), (19, "loading"), (22, "request-long-look"),
    ]

    private func rendered<ViewType: View>(
        _ view: ViewType,
        size: CGSize,
        name: String
    ) throws -> CGImage {
        let image = try XCTUnwrap(
            WatchRender.image(view.environment(\.colorScheme, .dark), size: size),
            "\(name) produced no image"
        )
        try validate(image, size: size, name: name)
        return image
    }

    private func validate(_ image: CGImage, size: CGSize, name: String) throws {
        XCTAssertEqual(image.width, Int(size.width * 2), name)
        XCTAssertEqual(image.height, Int(size.height * 2), name)
        XCTAssertFalse(WatchRender.isBlank(image), "\(name) rendered blank")
    }

    private func screenURL(number: Int, name: String, device: String, output: URL) -> URL {
        output.appendingPathComponent(String(format: "%02d-%@-%@.png", number, name, device))
    }

    private func readImage(at url: URL) throws -> CGImage {
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(url as CFURL, nil), url.path)
        return try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil), url.path)
    }

    private func renderedSheet(
        items: [GalleryItem],
        screenSize: CGSize,
        title: String?
    ) throws -> CGImage {
        let layout = GallerySheet.Layout(
            screenSize: screenSize,
            itemCount: items.count,
            title: title
        )
        let renderer = ImageRenderer(content: GallerySheet(items: items, layout: layout))
        renderer.scale = 2
        renderer.proposedSize = ProposedViewSize(layout.size)
        let image = try XCTUnwrap(renderer.cgImage, "Gallery sheet produced no image")
        XCTAssertEqual(image.width, Int(layout.size.width * 2))
        XCTAssertEqual(image.height, Int(layout.size.height * 2))
        return image
    }

    private func galleryDesignTitle() -> String? {
        let environment = ProcessInfo.processInfo.environment
        guard let raw = environment["TEST_RUNNER_WATCH_GALLERY_DESIGN"],
              let number = Int(raw), number != 0 else { return nil }
        return "Design \(number)"
    }

    private func configuredGalleryPath() -> String? {
        let environment = ProcessInfo.processInfo.environment
        guard let configured = environment["WATCH_GALLERY_DIR"]
            ?? environment["TEST_RUNNER_WATCH_GALLERY_DIR"], !configured.isEmpty else { return nil }
        return configured
    }

    private func galleryDirectory() throws -> URL {
        if let configured = configuredGalleryPath() {
            let url = URL(fileURLWithPath: configured, isDirectory: true)
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
            return url
        }

        var repository = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while repository.path != repository.deletingLastPathComponent().path {
            if FileManager.default.fileExists(
                atPath: repository.appendingPathComponent("package.json").path
            ) {
                let output = repository.appendingPathComponent("tmp/watch-gallery", isDirectory: true)
                try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
                return output
            }
            repository.deleteLastPathComponent()
        }
        throw CocoaError(.fileNoSuchFile)
    }

    private func decode<Value: Decodable>(
        _ type: Value.Type,
        named name: String,
        in directory: URL
    ) throws -> Value {
        try decoder.decode(type, from: WatchFixtureFiles.data(name, in: directory))
    }

    private func write(_ image: CGImage, to url: URL) throws {
        let destination = try XCTUnwrap(CGImageDestinationCreateWithURL(
            url as CFURL,
            UTType.png.identifier as CFString,
            1,
            nil
        ))
        CGImageDestinationAddImage(destination, image, nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination), url.lastPathComponent)
    }
}

private struct GalleryState<Content: View>: View {
    let content: Content

    var body: some View {
        ZStack {
            Color.black
            content.padding()
        }
    }
}

private struct GalleryComplication: View {
    let content: AnyView
    let contentSize: CGSize

    var body: some View {
        ZStack {
            Color.black
            content.frame(width: contentSize.width, height: contentSize.height)
        }
    }
}

private struct GallerySheet: View {
    struct Layout {
        let screenSize: CGSize
        let itemCount: Int
        let title: String?
        let columns = 4
        let spacing: CGFloat = 18
        let padding: CGFloat = 24
        let labelHeight: CGFloat = 54
        let titleHeight: CGFloat = 52

        var rows: Int { Int(ceil(Double(itemCount) / Double(columns))) }
        var cellSize: CGSize {
            CGSize(width: screenSize.width + 24, height: screenSize.height + labelHeight)
        }
        var size: CGSize {
            CGSize(
                width: padding * 2 + CGFloat(columns) * cellSize.width
                    + CGFloat(columns - 1) * spacing,
                height: padding * 2 + CGFloat(rows) * cellSize.height
                    + CGFloat(max(rows - 1, 0)) * spacing
                    + (title == nil ? 0 : titleHeight + spacing)
            )
        }
    }

    let items: [WatchScreenGalleryTests.GalleryItem]
    let layout: Layout

    var body: some View {
        VStack(spacing: layout.spacing) {
            if let title = layout.title {
                Text(verbatim: title)
                    .font(.system(size: 32, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: layout.titleHeight)
            }
            ForEach(0 ..< layout.rows, id: \.self) { row in
                HStack(alignment: .top, spacing: layout.spacing) {
                    ForEach(0 ..< layout.columns, id: \.self) { column in
                        let index = row * layout.columns + column
                        if index < items.count {
                            cell(items[index])
                        } else {
                            Color.clear.frame(
                                width: layout.cellSize.width,
                                height: layout.cellSize.height
                            )
                        }
                    }
                }
            }
        }
        .padding(layout.padding)
        .frame(width: layout.size.width, height: layout.size.height, alignment: .topLeading)
        .background(Color(red: 0.035, green: 0.04, blue: 0.055))
        .environment(\.colorScheme, .dark)
    }

    private func cell(_ item: WatchScreenGalleryTests.GalleryItem) -> some View {
        VStack(spacing: 6) {
            Image(decorative: item.image, scale: 2, orientation: .up)
                .frame(width: layout.screenSize.width, height: layout.screenSize.height)
            Text(String(format: "%02d  %@", item.number, item.name))
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
                .frame(width: layout.cellSize.width, height: layout.labelHeight)
        }
        .frame(width: layout.cellSize.width, height: layout.cellSize.height, alignment: .top)
    }
}
