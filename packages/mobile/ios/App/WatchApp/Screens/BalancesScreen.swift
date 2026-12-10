// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import WatchConnectivity
import WatchKit

protocol PhoneRefreshing {
    func refresh()
}

extension PhoneLink: PhoneRefreshing {}

struct BalancesRefreshGate {
    static let minimumInterval: TimeInterval = 30

    private(set) var lastRefreshAt: Date?

    mutating func shouldRefresh(scenePhase: ScenePhase, now: Date) -> Bool {
        guard scenePhase == .active else { return false }
        if let lastRefreshAt,
           now.timeIntervalSince(lastRefreshAt) < Self.minimumInterval {
            return false
        }
        lastRefreshAt = now
        return true
    }
}

struct LivePhoneRefresh: PhoneRefreshing {
    func refresh() {
        guard let message = PhoneIntentMessage.message(
            kind: "refresh",
            value: RefreshIntent()
        ) else {
            return
        }
        WCSession.default.send(message)
    }
}

struct WatchAmountFit: ViewModifier {
    func body(content: Content) -> some View {
        content
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }
}

struct BalanceSelection: Hashable {
    let id: String
}

struct WatchMenuSelection: Hashable {}

struct BalancesScreenRow: Identifiable {
    let selection: BalanceSelection
    let index: Int
    let row: SnapshotRow
    let line: BalanceLine
    var icon: UIImage? = nil

    var id: String { selection.id }
}

struct BalanceListGlow: View {
    let colors: [Color]

    var body: some View {
        LinearGradient(
            colors: colors.isEmpty ? [.orange.opacity(0.2), .clear] : colors,
            startPoint: .top,
            endPoint: .bottom
        )
        .frame(width: BalancesLayout.listGlowWidth)
        .blur(radius: 10)
        .opacity(0.65)
    }
}

struct BalancesScreen: View {
    static let crownStep = 1

    let snapshot: Snapshot?
    let mode: WatchUnitsMode?
    let phoneReachable: Bool
    let now: Int64?
    let setMode: (WatchUnitsMode) -> Void
    let open: (WatchScreen) -> Void
    var onShown: () -> Void = { WatchEventLog.screenShown(.balances) }
    var phoneLink: any PhoneRefreshing = LivePhoneRefresh()

    @Environment(\.scenePhase) private var scenePhase
    @State private var modeModel: BalancesModeModel
    @State private var refreshGate = BalancesRefreshGate()
    let iconData: (String) -> Data?

    init(
        snapshot: Snapshot?,
        mode: WatchUnitsMode?,
        phoneReachable: Bool,
        now: Int64?,
        setMode: @escaping (WatchUnitsMode) -> Void,
        open: @escaping (WatchScreen) -> Void,
        onShown: @escaping () -> Void = { WatchEventLog.screenShown(.balances) },
        phoneLink: any PhoneRefreshing = LivePhoneRefresh(),
        modeModel: BalancesModeModel = BalancesModeModel.launchDefault(),
        iconData: @escaping (String) -> Data? = { _ in nil }
    ) {
        self.iconData = iconData
        self.snapshot = snapshot
        self.mode = mode
        self.phoneReachable = phoneReachable
        self.now = now
        self.setMode = setMode
        self.open = open
        self.onShown = onShown
        self.phoneLink = phoneLink
        _modeModel = State(initialValue: modeModel)
    }

    var display: BalancesDisplay {
        BalancesPresenter.present(
            snapshot: snapshot, mode: mode, phoneReachable: phoneReachable, now: now
        )
    }

    var rows: [BalancesScreenRow] {
        guard let snapshot else { return [] }
        return zip(snapshot.rows, display.lines).enumerated().compactMap { index, pair in
            guard pair.1.name != nil else { return nil }
            return BalancesScreenRow(
                selection: BalanceSelection(id: pair.0.id),
                index: index,
                row: pair.0,
                line: pair.1,
                icon: CoinIconImages.image(hash: pair.0.iconHash, data: iconData)
            )
        }
    }

    var showsListGlow: Bool { !rows.isEmpty }

    var crownUpperBound: Int { max(rows.count - 1, 0) }

    var selectedCoinIndex: Int { modeModel.selectedCoinIndex }

    var listScrollTarget: Int? { modeModel.listScrollTarget }

    var listScrollBinding: Binding<Int?> {
        Binding(
            get: { modeModel.listScrollTarget },
            set: { modeModel.listScrollTarget = $0 }
        )
    }

    func appeared() {
        onShown()
    }

    func refresh() {
        phoneLink.refresh()
    }

    func refreshOnActive(_ phase: ScenePhase, now: Date = Date()) {
        var gate = refreshGate
        guard gate.shouldRefresh(scenePhase: phase, now: now) else { return }
        refreshGate = gate
        refresh()
    }

    func toggleBalanceMode() {
        switch modeModel.mode {
        case .list:
            let index = BalancesModeRules.coinIndex(
                forListPosition: modeModel.listScrollTarget ?? modeModel.listCrownDetent,
                count: rows.count
            )
            modeModel.selectedCoinIndex = index
            modeModel.coinCrownDetent = index
            modeModel.mode = .coin
        case .coin:
            let target = BalancesModeRules.listPosition(
                forCoin: modeModel.selectedCoinIndex
            )
            modeModel.listScrollTarget = target
            modeModel.listCrownDetent = target
            modeModel.mode = .list
        }
    }

    func selectCoin(at index: Int) {
        let next = BalancesModeRules.step(
            index: modeModel.selectedCoinIndex,
            count: rows.count,
            delta: index - modeModel.selectedCoinIndex
        )
        modeModel.selectedCoinIndex = next
        modeModel.coinCrownDetent = next
    }

    // The header shares the system clock's line instead of using toolbar placements: on watchOS the
    // system bar sits below the clock, keeps only one trailing item and hides the clock beside a wide
    // leading total. The reserve covers a two digit hour clock on the 49 mm Ultra, whose clock is the
    // widest; the old allowance for a status icon went to the larger total and controls.
    static let clockReserveWidth: CGFloat = 62
    // With the 44 point control height this centres the row on the clock.
    static let headerTopInset: CGFloat = 3
    static let clockLineHeight: CGFloat = 20
    // Cases narrower than 45 mm (198 points) cannot fit the total, both controls and the clock on one line.
    static let headerFitsClockLine = WKInterfaceDevice.current().screenBounds.width >= 198
    // Clears the display's rounded top-leading corner at the clock line's height, where the curve
    // is shallower than at the very top.
    static let headerLeadingInset: CGFloat = 8
    // The visible control circles stay small enough to leave the total readable on a 46 mm line;
    // the tap area grows past the circle to the 44 point height guideline.
    static let headerControlDiameter: CGFloat = 30
    static let headerControlGlyphSize: CGFloat = 15
    static let headerControlHitWidth: CGFloat = 32
    static let headerControlHitHeight: CGFloat = 44

    var body: some View {
        VStack(spacing: 0) {
            switch modeModel.mode {
            case .list:
                if rows.isEmpty {
                    listBody
                } else {
                    ScrollViewReader { proxy in
                        listBody
                            .onAppear {
                                guard let target = modeModel.listScrollTarget else { return }
                                DispatchQueue.main.async {
                                    proxy.scrollTo(target, anchor: .center)
                                }
                            }
                            .onChange(of: modeModel.listScrollTarget) { _, target in
                                guard let target else { return }
                                DispatchQueue.main.async {
                                    proxy.scrollTo(target, anchor: .center)
                                }
                            }
                    }
                }
            case .coin:
                VStack(spacing: 0) {
                    modeHeader
                    BalanceHeaderBanners(keys: headerBannerKeys)
                    BalancesCoinMode(
                        rows: rows,
                        selectedIndex: Binding(
                            get: { modeModel.selectedCoinIndex },
                            set: { modeModel.selectedCoinIndex = $0 }
                        ),
                        crownDetent: Binding(
                            get: { modeModel.coinCrownDetent },
                            set: { modeModel.coinCrownDetent = $0 }
                        )
                    )
                }
            }
        }
        .ignoresSafeArea(edges: .top)
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { appeared() }
        .onChange(of: scenePhase, initial: true) { _, phase in
            refreshOnActive(phase)
        }
    }

    var listBody: some View {
        VStack(spacing: 0) {
            modeHeader
            BalanceHeaderBanners(keys: headerBannerKeys)
            balanceList
        }
    }

    var balanceList: some View {
        List {
            ForEach(rows) { row in
                rowLink(row)
                    .frame(height: BalancesLayout.listRowHeight)
                    .id(row.index)
                    .listRowInsets(EdgeInsets(
                        top: 0,
                        leading: 0,
                        bottom: 0,
                        trailing: BalancesLayout.listRowTrailingInset
                    ))
                    .listRowBackground(Color.clear)
            }
        }
        .listStyle(.plain)
        // Keep the minimum at the real row height (a 0 minimum drops the last row from the scroll range).
        .environment(\.defaultMinListRowHeight, BalancesLayout.listRowHeight)
        .background(alignment: .leading) {
            if showsListGlow {
                listGlow
            }
        }
        .digitalCrownRotation(
            detent: Binding(
                get: { modeModel.listCrownDetent },
                set: { modeModel.listCrownDetent = $0 }
            ),
            from: 0,
            through: crownUpperBound,
            by: Self.crownStep,
            sensitivity: .medium,
            isContinuous: false,
            isHapticFeedbackEnabled: true
        ) { _ in
            modeModel.listScrollTarget = modeModel.listCrownDetent
        }
    }

    var listGlow: some View {
        BalanceListGlow(colors: rows.compactMap { item in
            TokenGlyph.rgb(hex: item.row.tickerColor).map { rgb in
                Color(red: rgb.r, green: rgb.g, blue: rgb.b).opacity(0.22)
            }
        })
        .allowsHitTesting(false)
    }

    var modeHeader: some View {
        Group {
            if Self.headerFitsClockLine {
                HStack(spacing: 0) {
                    totalBlock
                    Spacer(minLength: 4)
                    headerControls
                    Color.clear.frame(width: Self.clockReserveWidth, height: 1)
                }
            } else {
                // Narrow cases: the total keeps its full width on the left while the controls drop
                // under the clock, so neither is squeezed by the clock.
                HStack(alignment: .top, spacing: 0) {
                    totalBlock
                        .frame(height: Self.headerControlHitHeight)
                    Spacer(minLength: 4)
                    VStack(alignment: .trailing, spacing: 0) {
                        Color.clear.frame(width: 1, height: Self.clockLineHeight)
                        HStack(spacing: 0) { headerControls }
                    }
                }
            }
        }
        .padding(.leading, Self.headerLeadingInset)
        .padding(.trailing, 7)
        .padding(.top, Self.headerTopInset)
    }

    // The total is the header's only text; the "Wallet total" caption is now its spoken label.
    var totalBlock: some View {
        Text(walletTotal)
            .font(.system(
                size: modeModel.mode == .coin
                    ? BalancesLayout.coinHeaderTotalSize
                    : BalancesLayout.headerTotalSize,
                weight: .bold,
                design: .rounded
            ))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(LocalizedStringKey("w1.walletTotal")))
            .accessibilityValue(walletTotalSpoken)
            .layoutPriority(1)
    }

    @ViewBuilder
    var headerControls: some View {
        if modeModel.mode == .list {
            NavigationLink(value: WatchMenuSelection()) {
                headerControlFace(Image(systemName: "gearshape.fill"))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text(LocalizedStringKey("w1.menu")))
        }
        Button(action: toggleBalanceMode) {
            headerControlFace(
                Label(LocalizedStringKey(modeTitleKey), systemImage: modeIconName)
                    .labelStyle(.iconOnly)
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(LocalizedStringKey(modeAccessibilityKey)))
    }

    func headerControlFace(_ glyph: some View) -> some View {
        glyph
            .font(.system(size: Self.headerControlGlyphSize, weight: .bold))
            .frame(width: Self.headerControlDiameter, height: Self.headerControlDiameter)
            .background(Color.white.opacity(0.13), in: Circle())
            .frame(width: Self.headerControlHitWidth, height: Self.headerControlHitHeight)
            .contentShape(Rectangle())
    }

    var modeTitleKey: String {
        modeModel.mode == .list ? "w1.coins" : "w1.list"
    }

    var modeAccessibilityKey: String {
        modeModel.mode == .list ? "w1.showCoins" : "w1.showList"
    }

    var modeIconName: String {
        modeModel.mode == .list ? "circle.grid.2x2.fill" : "list.bullet"
    }

    var headerBannerKeys: [String] {
        var keys = display.banners
        if snapshot?.hidden == true, !keys.contains(Hidden.accessibilityKey) {
            keys.append(Hidden.accessibilityKey)
        }
        return keys
    }

    // Hidden amounts are spoken as "Amount hidden" rather than the mask glyphs.
    var walletTotalSpoken: Text {
        snapshot?.hidden == true
            ? Text(LocalizedStringKey(Hidden.accessibilityKey))
            : Text(verbatim: walletTotal)
    }

    var walletTotal: String {
        guard let snapshot else { return "" }
        if snapshot.hidden {
            return NSLocalizedString(Hidden.textKey, comment: "")
        }
        let resolvedMode = WatchUnitsMode.resolve(
            stored: mode,
            unitDefault: snapshot.unitDefault,
            isTest: snapshot.network.isTest
        )
        return resolvedMode == .fiat ? snapshot.totals.fiatText : snapshot.totals.unitsText
    }

    func headerView(_ header: BalanceText) -> some View {
        Text(header.key.map { LocalizedStringKey($0) } ?? LocalizedStringKey(header.text ?? ""))
            .font(.headline)
            .frame(maxWidth: .infinity)
            .accessibilityLabel(Text(verbatim: headerLabel()))
    }

    func headerLabel() -> String {
        AccessibilityLabels.balanceHeader(display, text: localized)
    }

    func rowLabel(_ index: Int) -> String {
        AccessibilityLabels.balanceLine(display.lines[index], text: localized)
    }

    func rowLink(_ item: BalancesScreenRow) -> some View {
        NavigationLink(value: item.selection) {
            fittedRow(item)
        }
        .accessibilityLabel(Text(verbatim: rowLabel(item.index)))
    }

    func fittedRow(_ item: BalancesScreenRow) -> some View {
        rowView(item).modifier(WatchAmountFit())
    }

    func rowView(_ item: BalancesScreenRow) -> BalanceRowView {
        BalanceRowView(
            name: item.line.name ?? "",
            chainId: item.row.chainId,
            tick: item.row.tick,
            tickerColor: item.row.tickerColor,
            amountCell: (cellText(item.line.primary), item.line.secondary?.text),
            image: item.icon
        )
    }

    private func cellText(_ text: BalanceText?) -> String {
        text?.text ?? text?.key.map { NSLocalizedString($0, comment: "") } ?? ""
    }

    private func localized(_ key: String) -> String {
        NSLocalizedString(key, comment: "")
    }
}
