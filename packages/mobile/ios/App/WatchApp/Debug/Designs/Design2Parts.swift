// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

struct Design2Ink {
    let fill: Color
    let deep: Color
    let glow: Color
    let onFill: Color

    init(hex: String, muted: Bool = false) {
        let source = TokenGlyph.rgb(hex: hex) ?? (r: 0.36, g: 0.38, b: 0.42)
        let sourceColor = UIColor(
            red: CGFloat(source.r),
            green: CGFloat(source.g),
            blue: CGFloat(source.b),
            alpha: 1
        )
        var hue: CGFloat = 0
        var saturation: CGFloat = 0
        var brightness: CGFloat = 0
        sourceColor.getHue(&hue, saturation: &saturation, brightness: &brightness, alpha: nil)
        if saturation >= 0.08 {
            saturation = max(saturation, 0.35)
        }
        if muted {
            saturation *= 0.08
            brightness *= 0.62
        }
        brightness = min(max(brightness, 0.45), 0.80)
        let fillUI = UIColor(hue: hue, saturation: saturation, brightness: brightness, alpha: 1)
        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        fillUI.getRed(&red, green: &green, blue: &blue, alpha: nil)
        let luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue
        fill = Color(
            hue: Double(hue),
            saturation: Double(saturation),
            brightness: Double(brightness)
        )
        deep = Color(
            hue: Double(hue),
            saturation: Double(saturation),
            brightness: Double(max(brightness * 0.45, 0.12))
        )
        glow = Color(
            hue: Double(hue),
            saturation: Double(max(saturation, 0.60)),
            brightness: 1
        )
        onFill = luminance > 0.62 ? .black : .white
    }
}

struct Design2Balances: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let rows: [SnapshotRow]
    let capped: Bool
    let locked: Bool
    let reachable: Bool
    let hidden: Bool

    var concealsAmounts: Bool { locked || hidden }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: -12) {
                header
                    .padding(.bottom, 16)
                    .zIndex(Double(rows.count + 2))
                if rows.isEmpty {
                    emptyCard
                    receiveCard
                        .padding(.top, 16)
                } else {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                        Design2Pass(
                            row: row,
                            primary: primaryText(row),
                            secondary: secondaryText(row),
                            iconData: nil,
                            muted: locked
                        )
                        .zIndex(Double(index))
                    }
                }
            }
            .padding(.horizontal, 4)
            .padding(.bottom, 10)
        }
        .scrollIndicators(.hidden)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 2) {
            if locked {
                Label("Locked", systemImage: "lock.fill")
                    .font(.system(size: 15, weight: .semibold))
            } else if mode == .fiat {
                Text(concealsAmounts ? "••••" : snapshot?.totals.fiatText ?? "Balances")
                    .font(.system(size: 36, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
            } else {
                Text(snapshot?.walletName ?? "Wallet")
                    .font(.system(size: 20, weight: .bold, design: .rounded))
                    .lineLimit(1)
            }
            if !reachable {
                Label("Phone not in range", systemImage: "iphone.slash")
                    .foregroundStyle(.orange)
                    .font(.caption2)
            } else if capped {
                Label("Showing available balances", systemImage: "rectangle.stack.badge.plus")
                    .foregroundStyle(.orange)
                    .font(.caption2)
            } else if let change = snapshot?.totals.changeText, !concealsAmounts {
                Text(change).font(.caption2).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var emptyCard: some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .stroke(.white.opacity(0.42), style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
            .frame(height: 72)
            .overlay(Text("No balances yet").font(.headline))
    }

    private var receiveCard: some View {
        Label("Receive", systemImage: "qrcode")
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(Color.green.gradient, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .foregroundStyle(.black)
    }

    private func primaryText(_ row: SnapshotRow) -> String {
        if concealsAmounts { return "••••" }
        return mode == .fiat ? row.fiatText : row.amountText
    }

    private func secondaryText(_ row: SnapshotRow) -> String {
        if concealsAmounts { return "••••" }
        if mode == .fiat { return row.amountText }
        return row.changeText ?? row.tick
    }
}

struct Design2Pass: View {
    let row: SnapshotRow
    let primary: String
    let secondary: String
    let iconData: Data?
    var muted = false

    private var ink: Design2Ink { Design2Ink(hex: row.tickerColor, muted: muted) }

    var body: some View {
        HStack(spacing: 8) {
            Design2TokenIcon(row: row, data: iconData, side: 30, ink: ink)
            VStack(alignment: .leading, spacing: 1) {
                Text(row.displayName)
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .lineLimit(1)
                Text(secondary)
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .opacity(0.76)
                    .lineLimit(1)
            }
            Spacer(minLength: 2)
            Text(primary)
                .font(.system(size: 17, weight: .semibold, design: .rounded))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.55)
        }
        .foregroundStyle(ink.onFill)
        .padding(.horizontal, 10)
        .frame(height: 64)
        .background(passBackground)
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .overlay(alignment: .trailing) {
            Design2TokenIcon(row: row, data: iconData, side: 76, ink: ink)
                .opacity(0.14)
                .offset(x: 22)
                .allowsHitTesting(false)
        }
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        .shadow(color: .black.opacity(0.48), radius: 4, y: -2)
    }

    private var passBackground: some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(LinearGradient(
                colors: [ink.fill, ink.deep],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ))
            .overlay {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(AngularGradient(
                        colors: [.pink, .cyan, .yellow, .purple, .pink],
                        center: .center
                    ))
                    .blendMode(.plusLighter)
                    .opacity(0.12)
            }
            .overlay {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .stroke(LinearGradient(
                        colors: [.white.opacity(0.30), .clear],
                        startPoint: .top,
                        endPoint: .bottom
                    ), lineWidth: 1)
            }
    }
}

struct Design2TokenIcon: View {
    let row: SnapshotRow
    let data: Data?
    let side: CGFloat
    let ink: Design2Ink

    private var image: UIImage? { data.flatMap(UIImage.init(data:)) }

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Circle()
                    .fill(ink.glow)
                    .overlay(
                        Text(TokenGlyph.letter(tick: row.tick))
                            .font(.system(size: side * 0.45, weight: .heavy, design: .rounded))
                            .foregroundStyle(ink.onFill)
                    )
            }
        }
        .frame(width: side, height: side)
        .clipShape(Circle())
        .overlay(Circle().stroke(.white.opacity(0.32), lineWidth: 1))
    }
}

struct Design2Menu: View {
    let snapshot: Snapshot?
    let showsRequest: Bool

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                Design2MenuPass(symbol: "qrcode", color: .green, title: "Receive")
                Design2MenuPass(
                    symbol: "bell.fill",
                    color: .orange,
                    title: "Alerts",
                    value: String(snapshot?.inbox.filter { !$0.read }.count ?? 0)
                )
                if showsRequest {
                    Design2MenuPass(symbol: "signature", color: .red, title: "Requests", value: "1")
                }
                Design2MenuPass(symbol: "dollarsign", color: .blue, title: "Amounts", value: "Fiat")
                Design2MenuPass(symbol: "circle.lefthalf.filled", color: .purple, title: "Hide amounts")
                Design2MenuPass(symbol: "iphone", color: .gray, title: "Status")
            }
            .padding(.horizontal, 4)
        }
        .scrollIndicators(.hidden)
    }
}

private struct Design2MenuPass: View {
    let symbol: String
    let color: Color
    let title: String
    var value: String? = nil

    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: symbol)
                .frame(width: 27, height: 27)
                .background(color.gradient, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            Text(title).font(.system(size: 15, weight: .semibold, design: .rounded))
            Spacer()
            if let value { Text(value).font(.caption).foregroundStyle(.secondary) }
        }
        .padding(.horizontal, 9)
        .frame(height: 44)
        .background(
            LinearGradient(colors: [.white.opacity(0.16), .white.opacity(0.08)], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
        )
    }
}

struct Design2Receive: View {
    let entries: [SnapshotReceive]

    var body: some View {
        if entries.isEmpty {
            Design2EmptyPass(symbol: "qrcode", title: "No receive addresses", action: "Open iPhone")
        } else {
            TabView {
                ForEach(entries, id: \.chainId) { entry in
                    VStack(spacing: 0) {
                        Label(entry.label, systemImage: ReceivePresentation.chainIconName(for: entry.chainId))
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 22)
                            .foregroundStyle(.black)
                        QRView(qr: entry.qr)
                            .background(.white)
                        Text(addressTail(entry.address))
                            .font(.system(size: 10, design: .monospaced))
                            .lineLimit(1)
                            .foregroundStyle(.black)
                            .frame(maxWidth: .infinity, minHeight: 22)
                    }
                    .padding(6)
                    .background(.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .padding(.horizontal, 4)
                }
            }
            .tabViewStyle(.verticalPage)
        }
    }

    private func addressTail(_ address: String) -> String {
        let compact = address.filter { !$0.isWhitespace }
        guard compact.count > 16 else { return compact }
        return "\(compact.prefix(8))…\(compact.suffix(8))"
    }
}

struct Design2Alerts: View {
    let items: [SnapshotInboxItem]

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                if items.isEmpty {
                    Design2EmptyPass(symbol: "bell.slash", title: "No alerts")
                } else {
                    ForEach(AlertsPresenter.inbox(items), id: \.id) { item in
                        HStack(spacing: 8) {
                            Image(systemName: AlertFamilyIcon.symbol(family: item.family))
                                .frame(width: 28, height: 28)
                                .background(familyColor(item.family), in: Circle())
                            VStack(alignment: .leading, spacing: 1) {
                                Text(item.title).font(.system(size: 15, weight: .semibold)).lineLimit(1)
                                Text(item.body).font(.caption).lineLimit(1).foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 0)
                            if !item.read { Circle().fill(.white).frame(width: 6, height: 6) }
                        }
                        .padding(.horizontal, 9)
                        .frame(height: 50)
                        .background(
                            .white.opacity(item.read ? 0.08 : 0.17),
                            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                        )
                    }
                }
            }
            .padding(.horizontal, 4)
        }
        .scrollIndicators(.hidden)
    }
}

struct Design2AlertDetail: View {
    let item: SnapshotInboxItem

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 9) {
                Image(systemName: AlertFamilyIcon.symbol(family: item.family))
                    .font(.title2)
                    .frame(width: 38, height: 38)
                    .background(familyColor(item.family), in: Circle())
                Text(item.title).font(.system(size: 17, weight: .bold)).fixedSize(horizontal: false, vertical: true)
                Text(item.body).font(.system(size: 14)).fixedSize(horizontal: false, vertical: true)
                Divider().overlay(.white.opacity(0.25))
                Text(Date(timeIntervalSince1970: Double(item.at) / 1_000).formatted(date: .abbreviated, time: .shortened))
                    .font(.caption2).foregroundStyle(.secondary)
                Design2PhoneButton()
            }
            .padding(10)
            .background(.white.opacity(0.11), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .padding(.horizontal, 4)
        }
        .scrollIndicators(.hidden)
    }
}

struct Design2Request: View {
    let request: Request
    var longLook = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 9) {
                Label("Request", systemImage: request.kind == .paydue ? "clock.fill" : "signature")
                    .font(.headline)
                Text(request.amountText)
                    .font(.system(size: longLook ? 32 : 28, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Rectangle()
                    .stroke(style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
                    .frame(height: 1)
                    .opacity(0.5)
                Text(request.sentence).font(.system(size: 15, weight: .medium))
                    .fixedSize(horizontal: false, vertical: true)
                if let expiresAt = request.expiresAt {
                    Text(Date(timeIntervalSince1970: Double(expiresAt) / 1_000).formatted(date: .omitted, time: .shortened))
                        .font(.caption)
                }
                Design2PhoneButton()
            }
            .foregroundStyle(.black)
            .padding(12)
            .background(
                LinearGradient(colors: [.yellow, .orange], startPoint: .topLeading, endPoint: .bottomTrailing),
                in: RoundedRectangle(cornerRadius: 20, style: .continuous)
            )
            .overlay {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .stroke(.white.opacity(0.45), lineWidth: 1)
            }
            .padding(.horizontal, 4)
        }
        .scrollIndicators(.hidden)
    }
}

struct Design2Status: View {
    let snapshot: Snapshot?
    let reachable: Bool
    let appVersion: String

    var body: some View {
        VStack(spacing: 0) {
            row("Phone", reachable ? "In range" : "Away", color: reachable ? .green : .gray)
            Divider().overlay(.white.opacity(0.18))
            row("Last sync", syncText, color: .blue)
            Divider().overlay(.white.opacity(0.18))
            row("Session", snapshot?.session.capitalized ?? "Unknown", color: snapshot?.session == "locked" ? .orange : .green)
            Spacer(minLength: 4)
            Text("XChain \(appVersion)").font(.caption2).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 8)
    }

    private var syncText: String {
        guard let at = snapshot?.balancesAt else { return "Never" }
        return Date(timeIntervalSince1970: Double(at) / 1_000).formatted(date: .numeric, time: .shortened)
    }

    private func row(_ label: String, _ value: String, color: Color) -> some View {
        HStack {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(label).font(.subheadline.weight(.semibold))
            Spacer()
            Text(value).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(height: 48)
    }
}

struct Design2TokenPages: View {
    let row: SnapshotRow
    let detail: Detail?
    let iconData: Data?
    let artworkData: Data?

    var body: some View {
        TabView {
            Design2TokenCard(row: row, iconData: iconData, artworkData: artworkData)
            Design2PriceCard(row: row, detail: detail)
            Design2AboutCard(row: row, detail: detail)
        }
        .tabViewStyle(.verticalPage)
    }
}

private struct Design2TokenCard: View {
    let row: SnapshotRow
    let iconData: Data?
    let artworkData: Data?

    private var ink: Design2Ink { Design2Ink(hex: row.tickerColor) }
    private var artwork: UIImage? { artworkData.flatMap(UIImage.init(data:)) }

    var body: some View {
        VStack(spacing: 7) {
            if let artwork {
                Image(uiImage: artwork)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 112, height: 112)
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 18).stroke(.white.opacity(0.28), lineWidth: 2))
            } else {
                ZStack {
                    Circle().fill(ink.deep.opacity(0.55)).frame(width: 96, height: 96)
                    Design2TokenIcon(row: row, data: iconData, side: 48, ink: ink)
                }
            }
            Text(row.displayName).font(.system(size: 16, weight: .semibold)).lineLimit(1)
            Text(row.amountText)
                .font(.system(size: 30, weight: .bold, design: .rounded))
                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.55)
            Text(row.fiatText).font(.system(size: 14, weight: .medium))
            if !row.pendingText.isEmpty { Text(row.pendingText).font(.caption2) }
        }
        .foregroundStyle(ink.onFill)
        .padding(8)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(
            LinearGradient(colors: [ink.fill, ink.deep], startPoint: .topLeading, endPoint: .bottomTrailing)
        )
        .overlay {
            AngularGradient(colors: [.pink, .cyan, .yellow, .purple, .pink], center: .center)
                .blendMode(.plusLighter).opacity(0.10)
        }
    }
}

private struct Design2PriceCard: View {
    let row: SnapshotRow
    let detail: Detail?
    private var ink: Design2Ink { Design2Ink(hex: row.tickerColor) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(row.tick).font(.caption.weight(.heavy)).tracking(1.2)
            Text(detail?.changeText ?? row.changeText ?? "Price unavailable")
                .font(.system(size: 32, weight: .heavy, design: .rounded))
                .minimumScaleFactor(0.55).lineLimit(2)
            Design2Chart(points: detail?.chart?.points ?? [], color: ink.glow)
                .frame(height: 82)
            Text(detail?.priceSourceText ?? "Cached by XChain")
                .font(.caption2).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

private struct Design2Chart: View {
    let points: [Double]
    let color: Color

    var body: some View {
        GeometryReader { proxy in
            if points.count > 1, let low = points.min(), let high = points.max() {
                let span = max(high - low, 0.000_001)
                Path { path in
                    for (index, point) in points.enumerated() {
                        let x = proxy.size.width * CGFloat(index) / CGFloat(points.count - 1)
                        let y = proxy.size.height * (1 - CGFloat((point - low) / span))
                        index == 0 ? path.move(to: CGPoint(x: x, y: y)) : path.addLine(to: CGPoint(x: x, y: y))
                    }
                }
                .stroke(color, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            } else {
                RoundedRectangle(cornerRadius: 10)
                    .stroke(.white.opacity(0.18), style: StrokeStyle(lineWidth: 1, dash: [5, 5]))
                    .overlay(Text("No chart cached").font(.caption2).foregroundStyle(.secondary))
            }
        }
    }
}

private struct Design2AboutCard: View {
    let row: SnapshotRow
    let detail: Detail?
    private var ink: Design2Ink { Design2Ink(hex: row.tickerColor) }

    private var facts: [DetailFact] {
        let cached = detail?.facts ?? []
        if !cached.isEmpty { return cached }
        return [
            DetailFact(label: "Ticker", value: row.tick),
            DetailFact(label: "Network", value: row.chainId),
        ]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 9) {
                Text(row.displayName).font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 28)
                    .background(ink.fill, in: RoundedRectangle(cornerRadius: 8))
                ForEach(Array(facts.enumerated()), id: \.offset) { entry in
                    HStack(alignment: .top) {
                        Text(entry.element.label.uppercased()).font(.system(size: 10, weight: .bold)).foregroundStyle(.secondary)
                        Spacer()
                        Text(entry.element.value).font(.system(size: 13, weight: .semibold)).multilineTextAlignment(.trailing)
                    }
                }
                if let description = detail?.description {
                    Text(description).font(.system(size: 13))
                }
                Design2PhoneButton(color: ink.fill)
            }
            .padding(.horizontal, 8)
        }
        .scrollIndicators(.hidden)
    }
}

struct Design2EmptyPass: View {
    let symbol: String
    let title: String
    var action: String? = nil

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: symbol).font(.system(size: 32, weight: .semibold)).foregroundStyle(.secondary)
            Text(title).font(.headline).multilineTextAlignment(.center)
            if let action { Text(action).font(.caption).foregroundStyle(.green) }
        }
        .padding(14)
        .frame(maxWidth: .infinity)
        .background(.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .padding(.horizontal, 4)
    }
}

struct Design2Loading: View {
    var body: some View {
        VStack(spacing: -12) {
            ForEach(0..<3) { index in
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(.white.opacity(0.06 + Double(index) * 0.03))
                    .overlay {
                        LinearGradient(colors: [.clear, .white.opacity(0.20), .clear], startPoint: .leading, endPoint: .trailing)
                            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    }
                    .frame(height: 64)
            }
        }
        .padding(.horizontal, 4)
        .overlay(Text("Loading wallet…").font(.caption).foregroundStyle(.secondary), alignment: .bottom)
    }
}

private struct Design2PhoneButton: View {
    var color: Color = .black

    var body: some View {
        Label("Open on iPhone", systemImage: "iphone")
            .font(.caption.weight(.semibold))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 34)
            .background(color, in: Capsule())
    }
}

private func familyColor(_ family: String) -> Color {
    switch family {
    case "incomingReceipts", "incomingPending": .green
    case "txConfirmations": .blue
    case "deadlines", "request", "paydue": .orange
    case "priceAlerts", "orderFills": .purple
    default: .gray
    }
}
#endif
