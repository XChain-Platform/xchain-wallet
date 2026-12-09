// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum AfterglowBalanceState {
    case ready
    case capped
    case empty
    case locked
    case unreachable
    case hidden
}

struct AfterglowTone {
    static let accent = Color(red: 0.55, green: 0.36, blue: 0.96)
    static let mint = Color(red: 0.19, green: 0.82, blue: 0.35)
    static let coral = Color(red: 1, green: 0.41, blue: 0.38)
    static let amber = Color(red: 0.91, green: 0.63, blue: 0)

    let glow: Color
    let fill: Color

    init(_ hex: String) {
        let raw = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard raw.count == 6, let value = UInt64(raw, radix: 16) else {
            glow = Self.accent
            fill = Color(red: 0.25, green: 0.22, blue: 0.48)
            return
        }

        let red = CGFloat((value >> 16) & 0xff) / 255
        let green = CGFloat((value >> 8) & 0xff) / 255
        let blue = CGFloat(value & 0xff) / 255
        var hue: CGFloat = 0
        var saturation: CGFloat = 0
        var brightness: CGFloat = 0
        UIColor(red: red, green: green, blue: blue, alpha: 1).getHue(
            &hue,
            saturation: &saturation,
            brightness: &brightness,
            alpha: nil
        )
        if saturation < 0.08 {
            hue = 0.62
            saturation = 0.16
        }
        glow = Color(uiColor: UIColor(
            hue: hue,
            saturation: max(saturation, 0.4),
            brightness: max(brightness, 0.78),
            alpha: 1
        ))
        fill = Color(uiColor: UIColor(
            hue: hue,
            saturation: max(saturation, 0.28),
            brightness: min(max(brightness, 0.3), 0.68),
            alpha: 1
        ))
    }
}

struct AfterglowScreen<Content: View>: View {
    let tones: [AfterglowTone]
    let intensity: Double
    @ViewBuilder let content: Content

    init(
        tones: [AfterglowTone],
        intensity: Double = 1,
        @ViewBuilder content: () -> Content
    ) {
        self.tones = tones
        self.intensity = intensity
        self.content = content()
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            AfterglowAurora(tones: tones, intensity: intensity)
                .ignoresSafeArea()
                .allowsHitTesting(false)
            content
        }
        .fontDesign(.rounded)
    }
}

struct AfterglowAurora: View {
    let tones: [AfterglowTone]
    let intensity: Double

    private var palette: [AfterglowTone] {
        if tones.isEmpty {
            return [AfterglowTone("#8B5CF6")]
        }
        return Array(tones.prefix(3))
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .top) {
                Color.black
                ForEach(Array(palette.enumerated()), id: \.offset) { index, tone in
                    RadialGradient(
                        colors: [tone.glow.opacity(0.62 * intensity), .clear],
                        center: .center,
                        startRadius: 2,
                        endRadius: 72
                    )
                    .frame(width: 150 - CGFloat(index * 18), height: 118)
                    .offset(
                        x: CGFloat(index - 1) * proxy.size.width * 0.24,
                        y: CGFloat(index % 2) * 16 - 38
                    )
                    .blur(radius: 20)
                }
                LinearGradient(
                    colors: [.clear, .black.opacity(0.34), .black],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: min(proxy.size.height, 180))
            }
        }
    }
}

struct AfterglowBalances: View {
    @ObservedObject var model: RootViewModel
    let mode: WatchUnitsMode
    let state: AfterglowBalanceState

    private var snapshot: Snapshot? { model.snapshot }
    private var rows: [SnapshotRow] {
        state == .empty ? [] : snapshot?.rows ?? []
    }
    private var tones: [AfterglowTone] { rows.map { AfterglowTone($0.tickerColor) } }
    private var hidesAmounts: Bool {
        state == .hidden || state == .locked || snapshot?.hidden == true
    }
    private var intensity: Double {
        switch state {
        case .locked: 0.25
        case .unreachable: 0.45
        default: 1
        }
    }

    var body: some View {
        AfterglowScreen(tones: tones, intensity: intensity) {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    header
                    if let status = statusLine {
                        Label(status.text, systemImage: status.symbol)
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(status.color)
                            .lineLimit(1)
                    }
                    if rows.isEmpty {
                        empty
                    } else {
                        LazyVStack(spacing: 0) {
                            ForEach(rows, id: \.id) { row in
                                AfterglowBalanceRow(
                                    row: row,
                                    amount: mode == .units ? row.amountText : row.fiatText,
                                    hidden: hidesAmounts,
                                    imageData: model.imageData(for: row.iconHash)
                                )
                            }
                        }
                    }
                }
                .padding(.horizontal, 7)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.hidden)
        }
    }

    @ViewBuilder
    private var header: some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            if state == .locked {
                Image(systemName: "lock.fill")
                    .font(.system(size: 18, weight: .semibold))
            }
            if mode == .units {
                Text(snapshot?.walletName ?? "Wallet")
                    .font(.system(size: 21, weight: .semibold, design: .rounded))
                    .lineLimit(1)
            } else if hidesAmounts {
                AfterglowDots(size: 7, spacing: 6)
                    .frame(height: 35)
            } else {
                Text(snapshot?.totals.fiatText ?? "")
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            Spacer(minLength: 0)
            Circle()
                .fill(AfterglowTone.accent)
                .frame(width: 7, height: 7)
                .overlay(
                    Image(systemName: "gearshape.fill")
                        .font(.system(size: 8))
                        .foregroundStyle(.white)
                        .offset(x: -7, y: 7)
                )
        }
        .foregroundStyle(.white)
    }

    private var statusLine: (text: String, symbol: String, color: Color)? {
        switch state {
        case .capped:
            ("Showing top balances", "ellipsis.circle", .secondary)
        case .locked:
            ("Locked on phone", "lock.fill", .secondary)
        case .unreachable:
            ("Phone not in range", "iphone.slash", AfterglowTone.amber)
        default:
            nil
        }
    }

    private var empty: some View {
        VStack(spacing: 8) {
            Circle()
                .fill(AfterglowTone.accent.opacity(0.34))
                .frame(width: 68, height: 68)
                .blur(radius: 16)
                .overlay(
                    Image(systemName: "sparkles")
                        .font(.system(size: 25, weight: .light))
                        .foregroundStyle(.white)
                )
            Text("No balances yet")
                .font(.system(size: 17, weight: .semibold))
            Text("Add funds on your phone")
                .font(.system(size: 13))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 16)
    }
}

struct AfterglowBalanceRow: View {
    let row: SnapshotRow
    let amount: String
    let hidden: Bool
    let imageData: Data?

    private var tone: AfterglowTone { AfterglowTone(row.tickerColor) }

    var body: some View {
        HStack(spacing: 8) {
            AfterglowTokenIcon(
                tick: row.tick,
                tone: tone,
                imageData: imageData,
                side: 34
            )
            VStack(alignment: .leading, spacing: 1) {
                Text(row.displayName)
                    .font(.system(size: 15, weight: .semibold))
                    .lineLimit(1)
                if !row.pendingText.isEmpty {
                    Text(row.pendingText)
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(AfterglowTone.amber)
                        .lineLimit(1)
                } else if let change = row.changeText, let up = row.up {
                    Text(change)
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(up ? AfterglowTone.mint : AfterglowTone.coral)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 4)
            if hidden {
                AfterglowDots(size: 3.5, spacing: 3)
            } else {
                Text(amount)
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
            }
        }
        .padding(.vertical, 6)
        .overlay(alignment: .bottom) {
            Rectangle()
                .fill(.white.opacity(0.1))
                .frame(height: 0.5)
                .padding(.leading, 42)
        }
    }
}

struct AfterglowTokenIcon: View {
    let tick: String
    let tone: AfterglowTone
    let imageData: Data?
    let side: CGFloat

    var body: some View {
        ZStack {
            RadialGradient(
                colors: [tone.glow.opacity(0.65), .clear],
                center: .center,
                startRadius: side * 0.15,
                endRadius: side * 0.9
            )
            .frame(width: side * 2, height: side * 2)
            if let imageData, let image = UIImage(data: imageData) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .clipShape(Circle())
            } else {
                Circle()
                    .fill(tone.fill)
                    .overlay(
                        Text(String(tick.prefix(1)))
                            .font(.system(size: side * 0.42, weight: .bold))
                            .foregroundStyle(.white)
                    )
            }
        }
        .frame(width: side, height: side)
        .overlay(Circle().stroke(tone.glow.opacity(0.9), lineWidth: 1.5))
    }
}

struct AfterglowDots: View {
    let size: CGFloat
    let spacing: CGFloat

    var body: some View {
        HStack(spacing: spacing) {
            ForEach(0 ..< 4, id: \.self) { _ in
                Circle().fill(.white).frame(width: size, height: size)
            }
        }
        .accessibilityLabel("Amount hidden")
    }
}

struct AfterglowMenu: View {
    @ObservedObject var model: RootViewModel
    let showsRequest: Bool

    private var unread: Int { model.snapshot?.inbox.filter { !$0.read }.count ?? 0 }

    var body: some View {
        AfterglowScreen(tones: menuTones) {
            ScrollView {
                VStack(spacing: 1) {
                    if showsRequest {
                        AfterglowMenuRow(
                            symbol: "signature",
                            color: AfterglowTone.amber,
                            label: "Request",
                            value: "1"
                        )
                    }
                    AfterglowMenuRow(
                        symbol: "qrcode",
                        color: AfterglowTone.mint,
                        label: "Receive",
                        value: nil
                    )
                    AfterglowMenuRow(
                        symbol: "bell.fill",
                        color: Color.orange,
                        label: "Alerts",
                        value: unread == 0 ? nil : String(unread)
                    )
                    AfterglowMenuRow(
                        symbol: "dollarsign",
                        color: Color.blue,
                        label: "Amounts",
                        value: model.snapshot?.hidden == true ? "Hidden" : "Fiat"
                    )
                    AfterglowMenuRow(
                        symbol: "wave.3.right.circle.fill",
                        color: Color.gray,
                        label: "Status",
                        value: nil
                    )
                }
                .padding(.horizontal, 7)
            }
            .scrollIndicators(.hidden)
        }
    }

    private var menuTones: [AfterglowTone] {
        (model.snapshot?.rows ?? []).prefix(3).map { AfterglowTone($0.tickerColor) }
    }
}

struct AfterglowMenuRow: View {
    let symbol: String
    let color: Color
    let label: String
    let value: String?

    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .semibold))
                .frame(width: 27, height: 27)
                .foregroundStyle(.white)
                .background(color.opacity(0.38), in: Circle())
                .shadow(color: color.opacity(0.8), radius: 8)
            Text(label)
                .font(.system(size: 16, weight: .semibold))
            Spacer()
            if let value {
                Text(value)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(.secondary)
            }
            Image(systemName: "chevron.right")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(.tertiary)
        }
        .padding(.vertical, 8)
        .overlay(alignment: .bottom) {
            Rectangle().fill(.white.opacity(0.1)).frame(height: 0.5).padding(.leading, 36)
        }
    }
}

struct AfterglowReceive: View {
    @ObservedObject var model: RootViewModel
    let isEmpty: Bool

    private var receive: SnapshotReceive? {
        isEmpty ? nil : model.snapshot?.receive.first
    }

    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#30D158")]) {
            if let receive {
                GeometryReader { proxy in
                    VStack(spacing: 4) {
                        Label(receive.label, systemImage: "link")
                            .font(.system(size: 13, weight: .semibold))
                            .frame(maxWidth: .infinity, alignment: .leading)
                        QRView(qr: receive.qr)
                            .frame(
                                width: min(proxy.size.width - 8, 170),
                                height: min(proxy.size.width - 8, 170)
                            )
                            .background(.white, in: RoundedRectangle(cornerRadius: 14))
                            .shadow(color: AfterglowTone.mint.opacity(0.7), radius: 16)
                        Text(receive.address)
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 7)
                }
            } else {
                AfterglowMessageContent(
                    symbol: "qrcode",
                    title: "Receive unavailable",
                    detail: "Open your wallet on iPhone"
                )
            }
        }
    }
}

struct AfterglowAlerts: View {
    @ObservedObject var model: RootViewModel
    let isEmpty: Bool

    private var items: [SnapshotInboxItem] {
        isEmpty ? [] : model.snapshot?.inbox ?? []
    }

    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#FF9F0A")]) {
            if items.isEmpty {
                AfterglowMessageContent(
                    symbol: "bell.slash",
                    title: "No alerts",
                    detail: "You’re all caught up"
                )
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(items, id: \.id) { item in
                            AfterglowAlertRow(item: item)
                        }
                    }
                    .padding(.horizontal, 7)
                }
                .scrollIndicators(.hidden)
            }
        }
    }
}

struct AfterglowAlertRow: View {
    let item: SnapshotInboxItem

    private var color: Color {
        item.family == "txConfirmations" ? AfterglowTone.mint : Color.orange
    }

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: item.family == "txConfirmations" ? "checkmark" : "arrow.down")
                .font(.system(size: 12, weight: .bold))
                .frame(width: 27, height: 27)
                .background(color.opacity(0.28), in: Circle())
                .foregroundStyle(color)
                .shadow(color: item.read ? .clear : color.opacity(0.8), radius: 7)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(item.title)
                        .font(.system(size: 14, weight: item.read ? .medium : .bold))
                        .lineLimit(1)
                    if !item.read {
                        Circle().fill(AfterglowTone.accent).frame(width: 5, height: 5)
                    }
                }
                Text(item.body)
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Text(AfterglowRelativeTime.text(for: item.at))
                    .font(.system(size: 10))
                    .foregroundStyle(.tertiary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 7)
        .overlay(alignment: .bottom) {
            Rectangle().fill(.white.opacity(0.1)).frame(height: 0.5).padding(.leading, 35)
        }
    }
}

enum AfterglowRelativeTime {
    static func text(for timestamp: Int64) -> String {
        let minutes = max(1, (WatchGalleryFixture.now - timestamp) / 60_000)
        if minutes < 60 { return "\(minutes)m ago" }
        return "\(minutes / 60)h ago"
    }
}

struct AfterglowAlertDetail: View {
    let item: SnapshotInboxItem?

    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#FF9F0A")]) {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    Image(systemName: item?.family == "txConfirmations" ? "checkmark" : "bell.fill")
                        .font(.system(size: 17, weight: .bold))
                        .foregroundStyle(.orange)
                        .frame(width: 34, height: 34)
                        .background(.orange.opacity(0.22), in: Circle())
                        .shadow(color: .orange.opacity(0.85), radius: 10)
                    Text(item?.title ?? "Alert")
                        .font(.system(size: 17, weight: .bold))
                    Text(item?.body ?? "Open your wallet on iPhone for details.")
                        .font(.system(size: 14))
                    if let at = item?.at {
                        Text(AfterglowRelativeTime.text(for: at))
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    }
                    AfterglowOpenButton()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.hidden)
        }
    }
}

struct AfterglowRequest: View {
    let request: Request?

    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#8B5CF6")]) {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    Image(systemName: "signature")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(AfterglowTone.accent)
                    if let amount = request?.amountText, !amount.isEmpty {
                        Text(amount)
                            .font(.system(size: 28, weight: .bold, design: .rounded))
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                    }
                    Text(request?.sentence ?? "Review this request on your phone.")
                        .font(.system(size: 15))
                    Text("Review on iPhone")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                    AfterglowOpenButton()
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.bottom, 8)
            }
            .scrollIndicators(.hidden)
        }
    }
}

struct AfterglowOpenButton: View {
    var body: some View {
        Button("Open on phone") {}
            .font(.system(size: 13, weight: .semibold))
            .buttonStyle(.borderedProminent)
            .tint(AfterglowTone.accent)
            .frame(maxWidth: .infinity)
    }
}

struct AfterglowStatus: View {
    @ObservedObject var model: RootViewModel

    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#30D158")]) {
            VStack(spacing: 2) {
                AfterglowStatusRow(label: "Phone", value: "Connected", good: true)
                AfterglowStatusRow(label: "Last sync", value: "Just now", good: true)
                AfterglowStatusRow(
                    label: "Session",
                    value: model.snapshot?.session.capitalized ?? "Unknown",
                    good: model.snapshot?.session == "unlocked"
                )
                Spacer(minLength: 2)
                Text("XChain \(model.appVersion)")
                    .font(.system(size: 10))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 8)
        }
    }
}

struct AfterglowStatusRow: View {
    let label: String
    let value: String
    let good: Bool

    var body: some View {
        HStack(spacing: 7) {
            Circle()
                .fill(good ? AfterglowTone.mint : AfterglowTone.amber)
                .frame(width: 6, height: 6)
                .shadow(color: good ? AfterglowTone.mint : AfterglowTone.amber, radius: 5)
            VStack(alignment: .leading, spacing: 1) {
                Text(label).font(.system(size: 11)).foregroundStyle(.secondary)
                Text(value).font(.system(size: 15, weight: .semibold)).lineLimit(1)
            }
            Spacer()
        }
        .padding(.vertical, 7)
        .overlay(alignment: .bottom) {
            Rectangle().fill(.white.opacity(0.1)).frame(height: 0.5).padding(.leading, 13)
        }
    }
}

struct AfterglowTokenCard: View {
    @ObservedObject var model: RootViewModel
    let row: SnapshotRow?

    private var tone: AfterglowTone { AfterglowTone(row?.tickerColor ?? "#8B5CF6") }
    private var artworkData: Data? {
        guard let row, let hash = model.details[row.id]?.artworkHash else { return nil }
        return model.imageData(for: hash)
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let artworkData, let image = UIImage(data: artworkData) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .blur(radius: 28)
                    .overlay(.black.opacity(0.45))
                    .ignoresSafeArea()
            } else {
                LinearGradient(
                    colors: [tone.glow.opacity(0.7), tone.fill.opacity(0.24), .black],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .ignoresSafeArea()
            }
            VStack(spacing: 5) {
                if let artworkData, let image = UIImage(data: artworkData) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 92, height: 92)
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                } else {
                    ZStack {
                        Circle().stroke(tone.glow.opacity(0.25), lineWidth: 2).frame(width: 94, height: 94)
                        Circle().stroke(tone.glow.opacity(0.58), lineWidth: 2).frame(width: 72, height: 72)
                        AfterglowTokenIcon(
                            tick: row?.tick ?? "?",
                            tone: tone,
                            imageData: model.imageData(for: row?.iconHash),
                            side: 48
                        )
                    }
                    .shadow(color: tone.glow.opacity(0.8), radius: 16)
                }
                Text(row?.displayName ?? "Token")
                    .font(.system(size: 14, weight: .medium))
                    .lineLimit(1)
                Text(row?.fiatText ?? "Unavailable")
                    .font(.system(size: 30, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                if let pending = row?.pendingText, !pending.isEmpty {
                    Text(pending)
                        .font(.system(size: 12))
                        .foregroundStyle(AfterglowTone.amber)
                }
            }
            .padding(.horizontal, 8)
        }
        .fontDesign(.rounded)
    }
}

struct AfterglowMessage: View {
    let symbol: String
    let title: String
    let detail: String

    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#8B5CF6")]) {
            AfterglowMessageContent(symbol: symbol, title: title, detail: detail)
        }
    }
}

struct AfterglowMessageContent: View {
    let symbol: String
    let title: String
    let detail: String

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: symbol)
                .font(.system(size: 29, weight: .light))
                .foregroundStyle(.white)
                .shadow(color: AfterglowTone.accent, radius: 12)
            Text(title)
                .font(.system(size: 17, weight: .semibold))
                .multilineTextAlignment(.center)
            Text(detail)
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.horizontal, 12)
    }
}

struct AfterglowLoading: View {
    var body: some View {
        AfterglowScreen(tones: [AfterglowTone("#8B5CF6")]) {
            VStack(spacing: 10) {
                ProgressView().tint(.white)
                Text("Loading wallet")
                    .font(.system(size: 15, weight: .semibold))
                Text("Waiting for iPhone")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}
#endif
