// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI

struct HaloScreen: View {
    static let supportedScreens: Set<String> = [
        "balances-fiat", "balances-units", "balances-capped", "balances-empty",
        "menu", "menu-request", "receive", "receive-empty", "alerts", "alerts-empty",
        "alert-detail", "requests", "status", "token-detail", "not-set-up", "locked",
        "unreachable", "hidden-amounts", "loading", "request-long-look",
    ]

    let screen: String
    let model: RootViewModel

    var body: some View {
        Group {
            switch screen {
            case "balances-fiat", "balances-capped", "balances-empty", "locked",
                 "unreachable", "hidden-amounts":
                HaloBalances(
                    snapshot: model.snapshot,
                    units: false,
                    empty: screen == "balances-empty",
                    capped: screen == "balances-capped",
                    hidden: screen == "hidden-amounts",
                    state: screen
                )
            case "balances-units":
                HaloBalances(
                    snapshot: model.snapshot,
                    units: true,
                    empty: false,
                    capped: false,
                    hidden: false,
                    state: screen
                )
            case "menu", "menu-request":
                HaloMenu(snapshot: model.snapshot, showsRequest: screen == "menu-request")
            case "receive", "receive-empty":
                HaloReceive(snapshot: model.snapshot, empty: screen == "receive-empty")
            case "alerts", "alerts-empty":
                HaloAlerts(snapshot: model.snapshot, empty: screen == "alerts-empty")
            case "alert-detail":
                HaloAlertDetail(snapshot: model.snapshot)
            case "requests":
                HaloRequest(snapshot: model.snapshot, longLook: false)
            case "status":
                HaloStatus(snapshot: model.snapshot)
            case "token-detail":
                HaloTokenDetail(snapshot: model.snapshot)
            case "not-set-up":
                HaloMessage(
                    symbol: "iphone",
                    title: "Open XChain Wallet",
                    detail: "on your phone",
                    colors: [.gray]
                )
            case "loading":
                HaloLoading()
            case "request-long-look":
                HaloRequest(snapshot: model.snapshot, longLook: true)
            default:
                EmptyView()
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .containerBackground(.black, for: .navigation)
    }
}

private struct HaloFrame<Content: View>: View {
    let colors: [Color]
    var shares: [Double]? = nil
    var dashed = false
    var opacity = 1.0
    let content: Content

    init(
        colors: [Color],
        shares: [Double]? = nil,
        dashed: Bool = false,
        opacity: Double = 1,
        @ViewBuilder content: () -> Content
    ) {
        self.colors = colors
        self.shares = shares
        self.dashed = dashed
        self.opacity = opacity
        self.content = content()
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                Color.black.ignoresSafeArea()
                content
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                    .padding(.horizontal, 11)
                HaloRing(colors: colors, shares: shares, dashed: dashed)
                    .opacity(opacity)
                    .allowsHitTesting(false)
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .ignoresSafeArea(edges: [.horizontal, .bottom])
    }
}

private struct HaloRing: View {
    let colors: [Color]
    let shares: [Double]?
    let dashed: Bool

    private var weights: [Double] {
        guard let shares, shares.count == colors.count, shares.allSatisfy({ $0 >= 0 }) else {
            return Array(repeating: 1 / Double(max(colors.count, 1)), count: colors.count)
        }
        let total = shares.reduce(0, +)
        guard total > 0 else {
            return Array(repeating: 1 / Double(max(colors.count, 1)), count: colors.count)
        }
        return shares.map { $0 / total }
    }

    var body: some View {
        GeometryReader { proxy in
            let count = max(colors.count, 1)
            let gap = dashed ? 0.035 : min(0.012, 0.045 / Double(count))
            let lineWidth: CGFloat = proxy.size.width < 190 ? 5 : 6
            let radius: CGFloat = proxy.size.width < 190 ? 38 : 44
            ZStack {
                ForEach(0..<count, id: \.self) { index in
                    let start = weights.prefix(index).reduce(0, +) + gap / 2
                    let end = weights.prefix(index + 1).reduce(0, +) - gap / 2
                    RoundedRectangle(cornerRadius: radius, style: .continuous)
                        .trim(from: start, to: end)
                        .stroke(
                            colors.isEmpty ? Color.gray : colors[index],
                            style: StrokeStyle(
                                lineWidth: lineWidth,
                                lineCap: .round,
                                dash: dashed ? [5, 5] : []
                            )
                        )
                        .shadow(
                            color: (colors.isEmpty ? Color.gray : colors[index]).opacity(0.35),
                            radius: 6
                        )
                }
            }
            .padding(2.5)
            .rotationEffect(.degrees(-90))
        }
        .ignoresSafeArea()
    }
}

private struct HaloBalances: View {
    let snapshot: Snapshot?
    let units: Bool
    let empty: Bool
    let capped: Bool
    let hidden: Bool
    let state: String

    private var rows: [SnapshotRow] { empty ? [] : snapshot?.rows ?? [] }
    private var colors: [Color] {
        rows.isEmpty ? Array(repeating: .gray.opacity(0.45), count: 12) : HaloColor.rowColors(rows)
    }

    var body: some View {
        HaloFrame(
            colors: colors,
            shares: units || hidden ? nil : HaloColor.rowShares(rows),
            dashed: rows.isEmpty,
            opacity: state == "unreachable" ? 0.4 : 1
        ) {
            if rows.isEmpty {
                HaloEmptyBalances()
            } else {
                ScrollView {
                    VStack(spacing: 7) {
                        Text(header)
                            .font(.system(size: units ? 21 : 34, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.58)
                            .padding(.top, 1)
                        if let caption {
                            Label(caption.text, systemImage: caption.symbol)
                                .font(.system(size: 12, weight: .medium, design: .rounded))
                                .foregroundStyle(caption.color)
                                .lineLimit(1)
                        }
                        ForEach(Array(rows.prefix(8).enumerated()), id: \.element.id) { index, row in
                            HaloBalanceRow(row: row, units: units, hidden: hidden, index: index)
                        }
                        if capped {
                            Label("More on phone", systemImage: "iphone")
                                .font(.system(size: 12, weight: .semibold, design: .rounded))
                                .foregroundStyle(.secondary)
                                .padding(.vertical, 4)
                        }
                    }
                    .padding(.top, 1)
                    .padding(.bottom, 9)
                }
                .scrollIndicators(.hidden)
            }
        }
    }

    private var header: String {
        if hidden { return "••••" }
        return units ? (snapshot?.walletName ?? "Wallet") : (snapshot?.totals.fiatText ?? "Balances")
    }

    private var caption: (text: String, symbol: String, color: Color)? {
        if state == "locked" { return ("Locked on phone", "lock.fill", .secondary) }
        if state == "unreachable" { return ("Phone not in range", "iphone.slash", .secondary) }
        if hidden { return ("Amounts hidden", "eye.slash.fill", .secondary) }
        return nil
    }
}

private struct HaloBalanceRow: View {
    let row: SnapshotRow
    let units: Bool
    let hidden: Bool
    let index: Int

    var body: some View {
        HStack(spacing: 7) {
            HaloTokenGlyph(row: row, size: 30)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.displayName)
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .lineLimit(1)
                if let change = row.changeText {
                    Text(change)
                        .font(.system(size: 12, weight: .medium, design: .rounded))
                        .foregroundStyle(row.up == false ? .red : .green)
                }
            }
            Spacer(minLength: 2)
            VStack(alignment: .trailing, spacing: 0) {
                Text(hidden ? "••••" : (units ? row.amountText : row.fiatText))
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
                if !units && !hidden {
                    Text(row.tick)
                        .font(.system(size: 11, weight: .medium, design: .rounded))
                        .foregroundStyle(.secondary)
                }
            }
        }
        .frame(minHeight: 34)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(index + 1), \(row.displayName)")
    }
}

private struct HaloTokenGlyph: View {
    let row: SnapshotRow
    let size: CGFloat

    var body: some View {
        ZStack {
            Circle()
                .fill(HaloColor.clamped(row.tickerColor).opacity(0.24))
                .overlay(Circle().stroke(HaloColor.clamped(row.tickerColor), lineWidth: 2))
            Text(TokenGlyph.letter(tick: row.tick))
                .font(.system(size: size * 0.4, weight: .heavy, design: .rounded))
                .foregroundStyle(.white)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

private struct HaloEmptyBalances: View {
    var body: some View {
        VStack(spacing: 7) {
            Image(systemName: "circle.dashed")
                .font(.system(size: 36, weight: .light))
                .foregroundStyle(.secondary)
            Text("No balances yet")
                .font(.system(size: 17, weight: .semibold, design: .rounded))
            Text("Open the phone once")
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct HaloMenu: View {
    let snapshot: Snapshot?
    let showsRequest: Bool

    var body: some View {
        HaloFrame(colors: HaloColor.rowColors(snapshot?.rows ?? []).map { $0.opacity(0.22) }) {
            ScrollView {
                VStack(spacing: 2) {
                    HaloMenuRow(symbol: "qrcode", title: "Receive")
                    HaloMenuRow(
                        symbol: "bell",
                        title: "Alerts",
                        value: String(snapshot?.inbox.filter { !$0.read }.count ?? 0)
                    )
                    if showsRequest {
                        HaloMenuRow(symbol: "doc.text", title: "Requests", value: "1")
                    }
                    HaloMenuRow(symbol: "dollarsign", title: "Amounts", value: "Fiat")
                    HaloMenuRow(symbol: "eye.slash", title: "Hide amounts")
                    HaloMenuRow(symbol: "iphone", title: "Status")
                }
                .padding(.top, 1)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.hidden)
        }
    }
}

private struct HaloMenuRow: View {
    let symbol: String
    let title: String
    var value: String? = nil

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .semibold))
                .frame(width: 26, height: 26)
                .overlay(Circle().stroke(.white.opacity(0.45), lineWidth: 1.5))
            Text(title)
                .font(.system(size: 15, weight: .semibold, design: .rounded))
                .lineLimit(1)
            Spacer(minLength: 2)
            if let value {
                Text(value)
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(minHeight: 34)
    }
}

private struct HaloReceive: View {
    let snapshot: Snapshot?
    let empty: Bool

    var body: some View {
        if !empty, let receive = snapshot?.receive.first {
            HaloFrame(colors: [HaloColor.chain(receive.chainId)]) {
                VStack(spacing: 2) {
                    Text(receive.label)
                        .font(.system(size: 13, weight: .semibold, design: .rounded))
                        .lineLimit(1)
                    QRView(qr: receive.qr)
                        .frame(maxWidth: .infinity)
                        .aspectRatio(1, contentMode: .fit)
                    Text(receive.address)
                        .font(.system(size: 11, weight: .medium, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                        .minimumScaleFactor(0.7)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 1)
                .padding(.bottom, 6)
            }
        } else {
            HaloMessage(
                symbol: "qrcode",
                title: "Open the phone once",
                detail: "Receive addresses appear here",
                colors: [.gray]
            )
        }
    }
}

private struct HaloAlerts: View {
    let snapshot: Snapshot?
    let empty: Bool

    var body: some View {
        HaloFrame(colors: [.blue.opacity(0.3)]) {
            if empty || snapshot?.inbox.isEmpty != false {
                VStack(spacing: 7) {
                    Image(systemName: "bell")
                        .font(.system(size: 40, weight: .light))
                        .foregroundStyle(.tertiary)
                    Text("No alerts")
                        .font(.system(size: 17, weight: .semibold, design: .rounded))
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(snapshot?.inbox ?? [], id: \.id) { item in
                            HaloAlertRow(item: item)
                        }
                    }
                    .padding(.top, 2)
                    .padding(.bottom, 8)
                }
                .scrollIndicators(.hidden)
            }
        }
    }
}

private struct HaloAlertRow: View {
    let item: SnapshotInboxItem

    var body: some View {
        HStack(spacing: 7) {
            Capsule()
                .fill(item.read ? Color.clear : Color.cyan)
                .frame(width: 3, height: 30)
            Image(systemName: AlertFamilyIcon.symbol(family: item.family))
                .font(.system(size: 18, weight: .medium))
                .frame(width: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.title)
                    .font(.system(size: 14, weight: .semibold, design: .rounded))
                    .lineLimit(1)
                Text(item.body)
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            Text(HaloTime.relative(item.at))
                .font(.system(size: 11, weight: .medium, design: .rounded))
                .foregroundStyle(.secondary)
        }
    }
}

private struct HaloAlertDetail: View {
    let snapshot: Snapshot?

    var body: some View {
        let item = snapshot?.inbox.first
        HaloFrame(colors: [.cyan]) {
            ScrollView {
                VStack(alignment: .leading, spacing: 7) {
                    Image(systemName: AlertFamilyIcon.symbol(family: item?.family ?? ""))
                        .font(.system(size: 30, weight: .semibold))
                        .foregroundStyle(.cyan)
                    Text(item?.title ?? "Alert")
                        .font(.system(size: 19, weight: .bold, design: .rounded))
                    Text(item?.body ?? "")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                    Text(HaloTime.relative(item?.at ?? WatchGalleryFixture.now))
                        .font(.system(size: 12, weight: .medium, design: .rounded))
                        .foregroundStyle(.secondary)
                    HaloPhoneButton(filled: false)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 1)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.hidden)
        }
    }
}

private struct HaloRequest: View {
    let snapshot: Snapshot?
    let longLook: Bool

    var body: some View {
        let request = snapshot?.request
        HaloFrame(colors: [.orange], dashed: true) {
            ScrollView {
                VStack(spacing: 8) {
                    if longLook {
                        Label("Request", systemImage: "doc.text.fill")
                            .font(.system(size: 13, weight: .semibold, design: .rounded))
                            .foregroundStyle(.orange)
                    }
                    Text(request?.amountText ?? "Request")
                        .font(.system(size: 31, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(request?.sentence ?? "Open this request on your phone.")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .multilineTextAlignment(.center)
                    if request?.expiresAt != nil {
                        Text("Expires soon")
                            .font(.system(size: 12, weight: .medium, design: .rounded))
                            .foregroundStyle(.orange)
                    }
                    HaloPhoneButton(filled: true)
                }
                .frame(maxWidth: .infinity)
                .padding(.top, longLook ? 2 : 7)
                .padding(.bottom, 9)
            }
            .scrollIndicators(.hidden)
        }
    }
}

private struct HaloStatus: View {
    let snapshot: Snapshot?

    var body: some View {
        HaloFrame(colors: [.green]) {
            VStack(alignment: .leading, spacing: 12) {
                HaloStatusPair(color: .green, label: "Phone", value: "Reachable")
                HaloStatusPair(color: .green, label: "Last sync", value: "Just now")
                HaloStatusPair(
                    color: snapshot?.session == "locked" ? .orange : .green,
                    label: "Session",
                    value: snapshot?.session == "locked" ? "Locked" : "Unlocked"
                )
                HStack {
                    Image(systemName: "iphone")
                    Text("XChain 1.0.0")
                }
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
            .padding(.horizontal, 5)
        }
    }
}

private struct HaloStatusPair: View {
    let color: Color
    let label: String
    let value: String

    var body: some View {
        HStack(spacing: 7) {
            Circle().fill(color).frame(width: 9, height: 9)
            VStack(alignment: .leading, spacing: 0) {
                Text(label)
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
                Text(value)
                    .font(.system(size: 16, weight: .semibold, design: .rounded))
            }
        }
    }
}

private struct HaloTokenDetail: View {
    let snapshot: Snapshot?

    var body: some View {
        let row = snapshot?.rows.first
        HaloFrame(colors: row.map { [HaloColor.clamped($0.tickerColor)] } ?? [.gray]) {
            ScrollView {
                VStack(spacing: 5) {
                    if let row {
                        HaloTokenGlyph(row: row, size: 88)
                        Text(row.displayName)
                            .font(.system(size: 15, weight: .semibold, design: .rounded))
                        Text(row.amountText)
                            .font(.system(size: 29, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.55)
                        Text(row.fiatText)
                            .font(.system(size: 14, weight: .medium, design: .rounded))
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 1)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.hidden)
        }
    }
}

private struct HaloLoading: View {
    var body: some View {
        HaloFrame(colors: [.gray.opacity(0.3), .white, .gray.opacity(0.3), .gray.opacity(0.3)]) {
            VStack(spacing: 8) {
                ProgressView().tint(.white)
                Text("Waiting for phone")
                    .font(.system(size: 16, weight: .semibold, design: .rounded))
                Text("Keep XChain nearby")
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

private struct HaloMessage: View {
    let symbol: String
    let title: String
    let detail: String
    let colors: [Color]

    var body: some View {
        HaloFrame(colors: colors) {
            VStack(spacing: 8) {
                Image(systemName: symbol)
                    .font(.system(size: 34, weight: .medium))
                Text(title)
                    .font(.system(size: 17, weight: .semibold, design: .rounded))
                    .multilineTextAlignment(.center)
                Text(detail)
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

private struct HaloPhoneButton: View {
    let filled: Bool

    var body: some View {
        Label("Open on phone", systemImage: "iphone")
            .font(.system(size: 13, weight: .bold, design: .rounded))
            .foregroundStyle(filled ? .black : .white)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(filled ? Color.white : Color.clear, in: Capsule())
            .overlay(Capsule().stroke(.white, lineWidth: filled ? 0 : 1.5))
    }
}

private enum HaloColor {
    static func rowColors(_ rows: [SnapshotRow]) -> [Color] {
        if rows.isEmpty { return [.gray] }
        let visible = Array(rows.prefix(7)).map { clamped($0.tickerColor) }
        return rows.count > 7 ? visible + [.gray] : visible
    }

    static func clamped(_ hex: String) -> Color {
        guard let value = UInt64(hex.dropFirst(), radix: 16), hex.count == 7 else {
            return Color(hue: 0, saturation: 0, brightness: 0.6)
        }
        let red = Double((value >> 16) & 0xFF) / 255
        let green = Double((value >> 8) & 0xFF) / 255
        let blue = Double(value & 0xFF) / 255
        let maximum = max(red, green, blue)
        let minimum = min(red, green, blue)
        let delta = maximum - minimum
        let hue: Double
        if delta == 0 {
            hue = 0
        } else if maximum == red {
            hue = ((green - blue) / delta).truncatingRemainder(dividingBy: 6) / 6
        } else if maximum == green {
            hue = ((blue - red) / delta + 2) / 6
        } else {
            hue = ((red - green) / delta + 4) / 6
        }
        let normalizedHue = hue < 0 ? hue + 1 : hue
        let saturation = maximum == 0 ? 0 : delta / maximum
        return Color(
            hue: normalizedHue,
            saturation: max(0.35, saturation),
            brightness: max(0.55, maximum)
        )
    }

    static func rowShares(_ rows: [SnapshotRow]) -> [Double]? {
        let values = rows.map { row in
            Double(row.fiatText.filter { $0.isNumber || $0 == "." }) ?? 0
        }
        guard values.reduce(0, +) > 0 else { return nil }
        let visible = Array(values.prefix(7))
        return values.count > 7 ? visible + [values.dropFirst(7).reduce(0, +)] : visible
    }

    static func chain(_ id: String) -> Color {
        let degrees = id.utf8.reduce(0) { ($0 * 31 + Int($1)) % 360 }
        return Color(hue: Double(degrees) / 360, saturation: 0.7, brightness: 0.9)
    }
}

private enum HaloTime {
    static func relative(_ milliseconds: Int64) -> String {
        let seconds = max(0, (WatchGalleryFixture.now - milliseconds) / 1_000)
        if seconds < 60 { return "Now" }
        let minutes = seconds / 60
        if minutes < 60 { return "\(minutes)m" }
        return "\(minutes / 60)h"
    }
}
#endif
