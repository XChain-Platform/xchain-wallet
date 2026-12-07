// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

enum Design5Screen {
    @MainActor
    static func content(screen: String, model: RootViewModel) -> AnyView? {
        let snapshot = model.snapshot
        let primary = snapshot?.rows.first
        let ink = Design5Ink(hex: primary?.tickerColor ?? "#F7931A")

        switch screen {
        case "balances-fiat":
            return AnyView(Design5CoinStage(snapshot: snapshot, row: primary, mode: .fiat))
        case "balances-units":
            return AnyView(Design5CoinStage(snapshot: snapshot, row: primary, mode: .units))
        case "balances-capped":
            return AnyView(Design5BalanceList(snapshot: snapshot, mode: .fiat))
        case "balances-empty":
            return AnyView(Design5EmptyState(symbol: "plus", title: "No balances yet", action: "Receive"))
        case "menu":
            return AnyView(Design5Menu(snapshot: snapshot, showsRequest: false))
        case "menu-request":
            return AnyView(Design5Menu(snapshot: snapshot, showsRequest: true))
        case "receive":
            return AnyView(Design5Receive(receive: snapshot?.receive.first, ink: ink))
        case "receive-empty":
            return AnyView(Design5EmptyState(symbol: "iphone", title: "Open the phone once", action: nil))
        case "alerts":
            return AnyView(Design5Alerts(items: snapshot?.inbox ?? []))
        case "alerts-empty":
            return AnyView(Design5EmptyState(symbol: "bell", title: "No alerts", action: nil))
        case "alert-detail":
            return AnyView(Design5AlertDetail(item: snapshot?.inbox.first))
        case "requests":
            return AnyView(Design5Request(request: snapshot?.request, longLook: false))
        case "status":
            return AnyView(Design5Status(snapshot: snapshot, version: model.appVersion))
        case "token-detail":
            return AnyView(Design5TokenCard(row: primary, model: model))
        case "not-set-up":
            return AnyView(Design5Setup())
        case "locked":
            return AnyView(Design5BalanceNotice(
                snapshot: snapshot,
                symbol: "lock.fill",
                title: "Locked on phone",
                color: .orange,
                hiddenAmounts: false
            ))
        case "unreachable":
            return AnyView(Design5BalanceNotice(
                snapshot: snapshot,
                symbol: "iphone.slash",
                title: "Phone not in range",
                color: .orange,
                hiddenAmounts: false
            ))
        case "hidden-amounts":
            return AnyView(Design5BalanceNotice(
                snapshot: snapshot,
                symbol: "eye.slash",
                title: "Amounts hidden",
                color: .gray,
                hiddenAmounts: true
            ))
        case "loading":
            return AnyView(Design5Loading())
        case "request-long-look":
            return AnyView(Design5Request(request: snapshot?.request, longLook: true))
        default:
            return nil
        }
    }
}

struct Design5Canvas: View {
    let content: AnyView

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            content
        }
        .fontDesign(.rounded)
    }
}

struct Design5CoinStage: View {
    let snapshot: Snapshot?
    let row: SnapshotRow?
    let mode: WatchUnitsMode

    private var ink: Design5Ink { Design5Ink(hex: row?.tickerColor ?? "#F7931A") }
    private var amount: String {
        guard snapshot?.hidden != true else { return "••••" }
        guard let row else { return "" }
        return mode == .fiat ? row.fiatText : row.amountText
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                Design5Glow(color: ink.glow, strength: 0.5)
                VStack(spacing: 3) {
                    HStack {
                        Image(systemName: "list.bullet")
                            .font(.system(size: 14, weight: .semibold))
                        Spacer()
                        Text(snapshot?.totals.fiatText ?? "")
                            .font(.system(size: 13, weight: .semibold, design: .rounded))
                            .lineLimit(1)
                    }
                    .foregroundStyle(.white.opacity(0.9))
                    .padding(.horizontal, 7)

                    Spacer(minLength: 0)
                    Design5Coin(
                        row: row,
                        imageData: nil,
                        diameter: proxy.size.width < 190 ? 82 : 98,
                        muted: false
                    )
                    Text(row?.displayName ?? "Wallet")
                        .font(.system(size: 18, weight: .bold, design: .rounded))
                        .lineLimit(1)
                    Text(amount)
                        .font(.system(size: proxy.size.width < 190 ? 22 : 26,
                                      weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .minimumScaleFactor(0.65)
                        .lineLimit(1)
                    Label(row?.changeText ?? "+2.84% today", systemImage: "circle.fill")
                        .font(.system(size: 11, weight: .medium, design: .rounded))
                        .foregroundStyle(ink.glow)
                        .labelStyle(Design5CompactLabelStyle())
                    Spacer(minLength: 1)
                    HStack(alignment: .bottom) {
                        Text("1 of \(max(snapshot?.rows.count ?? 1, 1))")
                            .font(.system(size: 10, weight: .medium, design: .rounded))
                            .foregroundStyle(.white.opacity(0.55))
                        Spacer()
                        Design5Rail(count: snapshot?.rows.count ?? 1, ink: ink.glow)
                    }
                    .padding(.horizontal, 8)
                }
                .padding(.top, 1)
                .padding(.bottom, 3)
            }
        }
    }
}

struct Design5BalanceList: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let hiddenAmounts: Bool

    init(snapshot: Snapshot?, mode: WatchUnitsMode, hiddenAmounts: Bool = false) {
        self.snapshot = snapshot
        self.mode = mode
        self.hiddenAmounts = hiddenAmounts
    }

    static func amountText(for row: SnapshotRow, mode: WatchUnitsMode, hiddenAmounts: Bool) -> String {
        hiddenAmounts ? "••••" : (mode == .fiat ? row.fiatText : row.amountText)
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 5) {
                HStack {
                    Text("All coins")
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                    Spacer()
                    Image(systemName: "gearshape.fill").foregroundStyle(.secondary)
                }
                ForEach(snapshot?.rows ?? [], id: \.id) { row in
                    let ink = Design5Ink(hex: row.tickerColor)
                    HStack(spacing: 8) {
                        Design5Coin(row: row, imageData: nil, diameter: 34, muted: false)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(row.displayName).font(.system(size: 14, weight: .semibold))
                            Text(row.tick).font(.system(size: 10)).foregroundStyle(ink.glow)
                        }
                        Spacer(minLength: 4)
                        Text(Self.amountText(for: row, mode: mode, hiddenAmounts: hiddenAmounts))
                            .font(.system(size: 13, weight: .bold, design: .rounded))
                            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
                    }
                    .padding(.vertical, 2)
                }
                if snapshot?.capped == true {
                    Label("More on phone", systemImage: "iphone")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .padding(.top, 3)
                }
            }
            .padding(.horizontal, 7)
        }
        .scrollIndicators(.hidden)
    }
}

private struct Design5BalanceNotice: View {
    let snapshot: Snapshot?
    let symbol: String
    let title: String
    let color: Color
    let hiddenAmounts: Bool

    var body: some View {
        VStack(spacing: 5) {
            Label(title, systemImage: symbol)
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .foregroundStyle(color)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 7)
                .background(color.opacity(0.16), in: Capsule())
                .padding(.horizontal, 6)
            Design5BalanceList(snapshot: snapshot, mode: .fiat, hiddenAmounts: hiddenAmounts)
        }
    }
}

private struct Design5Menu: View {
    let snapshot: Snapshot?
    let showsRequest: Bool

    private var items: [(String, String, Color)] {
        var result: [(String, String, Color)] = []
        if showsRequest { result.append(("Requests", "exclamationmark.bubble.fill", .orange)) }
        result += [
            ("Receive", "qrcode", .cyan),
            ("Alerts", "bell.fill", .pink),
            ("Amounts", "eye.fill", .purple),
            ("About", "info.circle.fill", .green),
        ]
        return result
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 5) {
                HStack {
                    Text(snapshot?.walletName ?? "Wallet")
                        .font(.system(size: 17, weight: .bold))
                    Spacer()
                    Text("Menu").font(.system(size: 11)).foregroundStyle(.secondary)
                }
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(spacing: 9) {
                        Circle().fill(item.2.opacity(0.22)).frame(width: 30, height: 30).overlay {
                            Image(systemName: item.1).font(.system(size: 13, weight: .bold))
                                .foregroundStyle(item.2)
                        }
                        Text(item.0).font(.system(size: 14, weight: .semibold))
                        Spacer()
                        if item.0 == "Alerts" {
                            Text("\(snapshot?.inbox.filter { !$0.read }.count ?? 0)")
                                .foregroundStyle(.secondary)
                        }
                        Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold))
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 4).padding(.horizontal, 7)
                    .background(Color.white.opacity(0.055), in: Capsule())
                }
            }
            .padding(.horizontal, 6)
        }
        .scrollIndicators(.hidden)
    }
}

private struct Design5Receive: View {
    let receive: SnapshotReceive?
    let ink: Design5Ink

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                Design5Glow(color: ink.glow, strength: 0.38)
                ScrollView {
                    VStack(spacing: 5) {
                        if let qr = receive?.qr {
                            Design5QR(qr: qr)
                                .frame(width: max(proxy.size.width - 8, 0),
                                       height: max(proxy.size.width - 8, 0))
                        }
                        Text(receive?.address ?? "")
                            .font(.system(size: 9, weight: .medium, design: .monospaced))
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 7)
                    }
                }
                .scrollIndicators(.hidden)
            }
        }
    }
}

struct Design5QR: View {
    static let quietZoneModules = 2

    let qr: SnapshotQr

    static func moduleSide(qrSize: Int, canvasSide: CGFloat) -> CGFloat {
        canvasSide / CGFloat(qrSize + quietZoneModules * 2)
    }

    var body: some View {
        Canvas { context, size in
            let side = min(size.width, size.height)
            let origin = CGPoint(x: (size.width - side) / 2, y: (size.height - side) / 2)
            let square = CGRect(origin: origin, size: CGSize(width: side, height: side))
            context.fill(
                Path(roundedRect: square, cornerRadius: 12),
                with: .color(.white)
            )

            guard let modules = QRModules.unpack(size: qr.size, bits: qr.bits) else { return }
            let moduleSide = Self.moduleSide(qrSize: qr.size, canvasSide: side)
            for (index, filled) in modules.enumerated() where filled {
                let column = index % qr.size + Self.quietZoneModules
                let row = index / qr.size + Self.quietZoneModules
                let rect = CGRect(
                    x: origin.x + CGFloat(column) * moduleSide,
                    y: origin.y + CGFloat(row) * moduleSide,
                    width: moduleSide,
                    height: moduleSide
                )
                context.fill(Path(rect), with: .color(.black))
            }
        }
    }
}

private struct Design5Alerts: View {
    let items: [SnapshotInboxItem]

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                HStack {
                    Text("Alerts").font(.system(size: 17, weight: .bold))
                    Spacer()
                    Text("\(items.filter { !$0.read }.count) new")
                        .font(.system(size: 10, weight: .semibold)).foregroundStyle(.pink)
                }
                ForEach(items, id: \.id) { item in
                    HStack(alignment: .top, spacing: 8) {
                        Circle().fill(Design5Family.color(item.family).opacity(0.22))
                            .frame(width: 34, height: 34).overlay {
                                Image(systemName: Design5Family.symbol(item.family))
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(Design5Family.color(item.family))
                            }
                        VStack(alignment: .leading, spacing: 1) {
                            HStack(spacing: 4) {
                                Text(item.title).font(.system(size: 13, weight: .bold)).lineLimit(1)
                                if !item.read { Circle().fill(.pink).frame(width: 5, height: 5) }
                            }
                            Text(item.body).font(.system(size: 10)).foregroundStyle(.secondary)
                                .lineLimit(2)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(7).background(Color.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 14))
                }
            }
            .padding(.horizontal, 6)
        }
        .scrollIndicators(.hidden)
    }
}

private struct Design5AlertDetail: View {
    let item: SnapshotInboxItem?
    private var color: Color { Design5Family.color(item?.family ?? "") }

    var body: some View {
        ScrollView {
            VStack(spacing: 7) {
                Circle().fill(color.opacity(0.2)).frame(width: 66, height: 66).overlay {
                    Image(systemName: Design5Family.symbol(item?.family ?? ""))
                        .font(.system(size: 28, weight: .bold)).foregroundStyle(color)
                }
                Text(item?.title ?? "Alert").font(.system(size: 18, weight: .bold))
                    .multilineTextAlignment(.center)
                Text(item?.body ?? "").font(.system(size: 12)).foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Design5PhoneButton()
            }
            .padding(.horizontal, 8)
        }
        .scrollIndicators(.hidden)
    }
}

private struct Design5Request: View {
    let request: Request?
    let longLook: Bool

    var body: some View {
        ZStack {
            Design5Glow(color: .orange, strength: 0.42)
            VStack(spacing: 7) {
                Image(systemName: longLook ? "iphone.and.arrow.forward" : "exclamationmark.bubble.fill")
                    .font(.system(size: longLook ? 25 : 31, weight: .bold)).foregroundStyle(.orange)
                Text(request?.amountText ?? "")
                    .font(.system(size: 28, weight: .heavy, design: .rounded)).monospacedDigit()
                Text(request?.sentence ?? "Request waiting")
                    .font(.system(size: 12, weight: .semibold)).multilineTextAlignment(.center)
                    .lineLimit(3)
                Design5PhoneButton()
            }
            .padding(.horizontal, 9)
        }
    }
}

private struct Design5Status: View {
    let snapshot: Snapshot?
    let version: String

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 7) {
                    Image("XChainLogo")
                        .resizable()
                        .scaledToFit()
                        .frame(width: proxy.size.width * 0.6)
                    Text("XChain Wallet").font(.system(size: 17, weight: .bold))
                    Text("Version \(version)").font(.system(size: 11)).foregroundStyle(.secondary)
                    Text(snapshot?.walletName ?? "Wallet").font(.system(size: 13, weight: .semibold))
                    Text(snapshot?.network.kind.capitalized ?? "Unknown")
                        .font(.system(size: 11)).foregroundStyle(.secondary)
                    Design5StatusRow(label: "Phone", value: "Connected")
                    Design5StatusRow(label: "Last sync", value: "Just now")
                    Design5StatusRow(label: "Session", value: snapshot?.session.capitalized ?? "Unknown")
                }
                .padding(.horizontal, 8)
            }
            .scrollIndicators(.hidden)
        }
    }
}

private struct Design5TokenCard: View {
    let row: SnapshotRow?
    @ObservedObject var model: RootViewModel
    private var ink: Design5Ink { Design5Ink(hex: row?.tickerColor ?? "#F7931A") }

    var body: some View {
        GeometryReader { proxy in
            ZStack {
                Design5Glow(color: ink.glow, strength: 0.58)
                VStack(spacing: 4) {
                    HStack {
                        Text("CARD").font(.system(size: 10, weight: .bold)).foregroundStyle(ink.glow)
                        Spacer()
                        HStack(spacing: 3) {
                            Circle().fill(ink.glow).frame(width: 4, height: 4)
                            Circle().fill(.white.opacity(0.3)).frame(width: 4, height: 4)
                            Circle().fill(.white.opacity(0.3)).frame(width: 4, height: 4)
                        }
                    }
                    .padding(.horizontal, 8)
                    Spacer(minLength: 0)
                    Design5Coin(
                        row: row,
                        imageData: row.flatMap { model.imageData(for: $0.iconHash) },
                        diameter: proxy.size.width < 190 ? 88 : 104,
                        muted: false
                    )
                    Text(row?.displayName ?? "Token").font(.system(size: 19, weight: .bold))
                    Text(row?.amountText ?? "").font(.system(size: 19, weight: .heavy)).monospacedDigit()
                    Text(row?.fiatText ?? "").font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                }
                .padding(.vertical, 2)
            }
        }
    }
}

private struct Design5Setup: View {
    var body: some View {
        ZStack {
            Design5Glow(color: .cyan, strength: 0.25)
            VStack(spacing: 8) {
                ZStack {
                    Circle().stroke(Color.cyan.opacity(0.55), lineWidth: 2).frame(width: 76, height: 76)
                    Image(systemName: "iphone.gen3.radiowaves.left.and.right")
                        .font(.system(size: 32, weight: .semibold)).foregroundStyle(.cyan)
                }
                Text("Open XChain Wallet")
                    .font(.system(size: 18, weight: .bold)).multilineTextAlignment(.center)
                Text("on your phone to set up your watch")
                    .font(.system(size: 12)).foregroundStyle(.secondary).multilineTextAlignment(.center)
            }
            .padding(.horizontal, 10)
        }
    }
}

private struct Design5Loading: View {
    var body: some View {
        ZStack {
            Design5Glow(color: .cyan, strength: 0.2)
            VStack(spacing: 10) {
                ZStack {
                    Circle().stroke(style: StrokeStyle(lineWidth: 2, dash: [5, 6]))
                        .foregroundStyle(.cyan.opacity(0.55)).frame(width: 98, height: 98)
                    Circle().trim(from: 0.05, to: 0.3).stroke(.cyan, style: StrokeStyle(lineWidth: 4, lineCap: .round))
                        .frame(width: 98, height: 98).rotationEffect(.degrees(-50))
                    Image(systemName: "iphone").font(.system(size: 27, weight: .semibold))
                }
                Text("Waiting for phone").font(.system(size: 17, weight: .bold))
            }
        }
    }
}

private struct Design5EmptyState: View {
    let symbol: String
    let title: String
    let action: String?

    var body: some View {
        ZStack {
            Design5Glow(color: .cyan, strength: 0.18)
            VStack(spacing: 9) {
                Circle().stroke(style: StrokeStyle(lineWidth: 2, dash: [5, 6]))
                    .foregroundStyle(.cyan.opacity(0.55)).frame(width: 94, height: 94).overlay {
                        Image(systemName: symbol).font(.system(size: 28, weight: .semibold)).foregroundStyle(.cyan)
                    }
                Text(title).font(.system(size: 17, weight: .bold)).multilineTextAlignment(.center)
                if let action {
                    Label(action, systemImage: "arrow.down.circle.fill")
                        .font(.system(size: 12, weight: .bold)).foregroundStyle(.cyan)
                }
            }
            .padding(.horizontal, 8)
        }
    }
}

struct Design5Coin: View {
    let row: SnapshotRow?
    let imageData: Data?
    let diameter: CGFloat
    let muted: Bool

    private var ink: Design5Ink { Design5Ink(hex: row?.tickerColor ?? "#F7931A") }
    private var image: UIImage? { imageData.flatMap(UIImage.init(data:)) }

    var body: some View {
        ZStack {
            Circle().fill(
                AngularGradient(colors: [ink.deep, ink.glow, ink.fill, ink.deep, ink.glow], center: .center)
            )
            Circle().fill(Color.black.opacity(0.34)).padding(4)
            Circle().fill(
                RadialGradient(colors: [ink.fill, ink.deep], center: .topLeading, startRadius: 2, endRadius: diameter)
            )
            .padding(7)
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
                    .frame(width: min(48, diameter * 0.58), height: min(48, diameter * 0.58))
                    .clipShape(Circle())
            } else {
                Text(row.map { String($0.tick.prefix(1)) } ?? "X")
                    .font(.system(size: min(38, diameter * 0.38), weight: .black, design: .rounded))
                    .foregroundStyle(ink.onFill)
            }
            Circle().stroke(ink.glow.opacity(0.8), lineWidth: 2)
        }
        .frame(width: diameter, height: diameter)
        .saturation(muted ? 0.05 : 1)
        .shadow(color: ink.glow.opacity(0.55), radius: 13)
    }
}

struct Design5Glow: View {
    let color: Color
    let strength: Double

    var body: some View {
        RadialGradient(
            colors: [color.opacity(strength), color.opacity(strength * 0.28), .clear],
            center: UnitPoint(x: 0.5, y: 0.42),
            startRadius: 0,
            endRadius: 145
        )
        .ignoresSafeArea()
    }
}

struct Design5Rail: View {
    let count: Int
    let ink: Color

    var body: some View {
        VStack(spacing: 3) {
            ForEach(0..<min(max(count, 1), 8), id: \.self) { index in
                Capsule().fill(index == 0 ? ink : Color.white.opacity(0.25))
                    .frame(width: index == 0 ? 4 : 2, height: index == 0 ? 13 : 4)
            }
        }
    }
}

struct Design5PhoneButton: View {
    var body: some View {
        Label("Open on phone", systemImage: "iphone.and.arrow.forward")
            .font(.system(size: 12, weight: .bold))
            .padding(.horizontal, 12).padding(.vertical, 7)
            .background(Color.white.opacity(0.12), in: Capsule())
    }
}

struct Design5StatusRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack {
            Text(label).foregroundStyle(.secondary)
            Spacer()
            Text(value).fontWeight(.semibold)
        }
        .font(.system(size: 12, design: .rounded))
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(Color.white.opacity(0.055), in: Capsule())
    }
}

struct Design5CompactLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon.font(.system(size: 4))
            configuration.title
        }
    }
}

enum Design5Family {
    static func symbol(_ family: String) -> String {
        if family.contains("tx") { return "checkmark.circle.fill" }
        if family.contains("incoming") { return "arrow.down.circle.fill" }
        return "bell.badge.fill"
    }

    static func color(_ family: String) -> Color {
        if family.contains("tx") { return .green }
        if family.contains("incoming") { return .cyan }
        return .pink
    }
}

struct Design5Ink {
    let fill: Color
    let deep: Color
    let glow: Color
    let onFill: Color

    init(hex: String) {
        let value = UInt64(hex.dropFirst(), radix: 16) ?? 0xF7931A
        let red = CGFloat((value >> 16) & 0xFF) / 255
        let green = CGFloat((value >> 8) & 0xFF) / 255
        let blue = CGFloat(value & 0xFF) / 255
        var hue: CGFloat = 0
        var saturation: CGFloat = 0
        var brightness: CGFloat = 0
        UIColor(red: red, green: green, blue: blue, alpha: 1)
            .getHue(&hue, saturation: &saturation, brightness: &brightness, alpha: nil)
        let clampedSaturation = saturation < 0.08 ? 0.35 : max(saturation, 0.35)
        let clampedBrightness = min(max(brightness, 0.45), 0.8)
        let fillUi = UIColor(hue: hue, saturation: clampedSaturation,
                             brightness: clampedBrightness, alpha: 1)
        let deepUi = UIColor(hue: hue, saturation: clampedSaturation,
                             brightness: clampedBrightness * 0.45, alpha: 1)
        let glowUi = UIColor(hue: hue, saturation: max(clampedSaturation, 0.6),
                             brightness: 1, alpha: 1)
        fill = Color(fillUi)
        deep = Color(deepUi)
        glow = Color(glowUi)
        onFill = clampedBrightness > 0.62 ? .black : .white
    }
}
#endif
