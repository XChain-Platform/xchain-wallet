// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

#if DEBUG
import SwiftUI
import UIKit

struct Design3Root: View {
    let screen: Design3Screen
    let model: RootViewModel

    var snapshot: Snapshot? { model.snapshot }

    @ViewBuilder
    var body: some View {
        Group {
            switch screen {
            case .balancesFiat:
                D3Balances(snapshot: snapshot, mode: .fiat, state: .normal, model: model)
            case .balancesUnits:
                D3Balances(snapshot: snapshot, mode: .units, state: .normal, model: model)
            case .balancesCapped:
                D3Balances(snapshot: snapshot, mode: .fiat, state: .capped, model: model)
            case .balancesEmpty:
                D3Balances(snapshot: snapshot, mode: .fiat, state: .empty, model: model)
            case .menu:
                D3Menu(snapshot: snapshot, includesRequest: false)
            case .menuRequest:
                D3Menu(snapshot: snapshot, includesRequest: true)
            case .receive:
                D3Receive(entry: snapshot?.receive.first)
            case .receiveEmpty:
                D3EmptyState(kicker: "RECEIVE", title: "NO ADDRESS", symbol: "qrcode")
            case .alerts:
                D3Alerts(items: snapshot?.inbox ?? [])
            case .alertsEmpty:
                D3EmptyState(kicker: "ALERTS", title: "NO ALERTS", symbol: "bell")
            case .alertDetail:
                D3AlertDetail(item: snapshot?.inbox.first)
            case .requests:
                D3Request(request: snapshot?.request, longLook: false)
            case .status:
                D3Status(snapshot: snapshot)
            case .tokenDetail:
                D3TokenDetail(row: snapshot?.rows.first, detail: WatchGalleryFixture.detail, model: model)
            case .notSetUp:
                D3EmptyState(kicker: "XCHAIN", title: "OPEN WALLET ON PHONE", symbol: "iphone")
            case .locked:
                D3Balances(snapshot: snapshot, mode: .fiat, state: .locked, model: model)
            case .unreachable:
                D3Balances(snapshot: snapshot, mode: .fiat, state: .unreachable, model: model)
            case .hiddenAmounts:
                D3Balances(snapshot: snapshot, mode: .fiat, state: .hidden, model: model)
            case .loading:
                D3Loading()
            case .requestLongLook:
                D3Request(request: snapshot?.request, longLook: true)
            }
        }
        .background(Color.black)
        .containerBackground(Color.black, for: .navigation)
        .foregroundStyle(.white)
    }
}

enum D3Palette {
    static let up = Color(red: 0, green: 0.90, blue: 0.46)
    static let down = Color(red: 1, green: 0.32, blue: 0.32)
    static let amber = Color(red: 0.91, green: 0.63, blue: 0)
    static let hairline = Color.white.opacity(0.18)

    static func token(_ hex: String) -> Color {
        guard let rgb = TokenGlyph.rgb(hex: hex) else { return .gray }
        let maximum = max(rgb.r, max(rgb.g, rgb.b))
        if maximum == 0 { return Color(white: 0.65) }
        let scale = maximum < 0.48 ? 0.58 / maximum : 1
        return Color(
            red: min(1, rgb.r * scale),
            green: min(1, rgb.g * scale),
            blue: min(1, rgb.b * scale)
        )
    }
}

enum D3BalanceState {
    case normal
    case capped
    case empty
    case locked
    case unreachable
    case hidden
}

struct D3Balances: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let state: D3BalanceState
    let model: RootViewModel

    private var rows: [SnapshotRow] {
        state == .empty ? [] : snapshot?.rows ?? []
    }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                D3BalanceHero(snapshot: snapshot, mode: mode, state: state)
                    .padding(.horizontal, 8)
                    .padding(.bottom, 3)
                Rectangle().fill(D3Palette.hairline).frame(height: 1)
                if rows.isEmpty {
                    D3EmptyBalanceRow()
                } else {
                    ForEach(rows, id: \.id) { row in
                        D3BalanceRow(
                            row: row,
                            mode: mode,
                            hidesAmount: state == .hidden || state == .locked,
                            isLocked: state == .locked,
                            imageData: model.imageData(for: row.iconHash)
                        )
                    }
                }
            }
        }
        .scrollIndicators(.hidden)
    }
}

struct D3BalanceHero: View {
    let snapshot: Snapshot?
    let mode: WatchUnitsMode
    let state: D3BalanceState

    private var caption: String {
        switch state {
        case .normal, .empty: snapshot?.walletName.uppercased() ?? "WALLET"
        case .capped: "TOP BALANCES"
        case .locked: "LOCKED ON PHONE"
        case .unreachable: "PHONE NOT IN RANGE"
        case .hidden: "AMOUNTS HIDDEN"
        }
    }

    private var captionColor: Color {
        switch state {
        case .capped, .unreachable: D3Palette.amber
        default: .secondary
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(caption)
                .font(.system(size: 10, weight: .semibold))
                .tracking(1)
                .foregroundStyle(captionColor)
                .lineLimit(1)
            hero
            if let change = snapshot?.totals.changeText, state == .normal {
                D3ChangeText(text: change, up: snapshot?.totals.up)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var hero: some View {
        if state == .locked {
            Label("LOCKED", systemImage: "lock.fill")
                .font(.system(size: 29, weight: .heavy))
                .foregroundStyle(.secondary)
        } else if state == .hidden {
            Text("••••")
                .font(.system(size: 38, weight: .black))
                .foregroundStyle(.secondary)
        } else if state == .empty {
            Text("0")
                .font(.system(size: 44, weight: .black))
                .foregroundStyle(.tertiary)
                .monospacedDigit()
        } else if mode == .fiat {
            D3SplitAmount(text: snapshot?.totals.fiatText ?? "--")
        } else {
            Text(snapshot?.walletName ?? "WALLET")
                .font(.system(size: 25, weight: .heavy))
                .lineLimit(2)
                .minimumScaleFactor(0.65)
        }
    }
}

struct D3SplitAmount: View {
    let text: String

    private var parts: (sign: String, whole: String, fraction: String)? {
        guard let separator = text.lastIndex(where: { $0 == "." || $0 == "," }) else { return nil }
        let after = text.index(after: separator)
        let fraction = String(text[after...])
        guard fraction.count == 2, fraction.allSatisfy(\.isNumber) else { return nil }
        let head = String(text[..<separator])
        let sign = String(head.prefix { !$0.isNumber })
        let whole = String(head.dropFirst(sign.count))
        guard !whole.isEmpty else { return nil }
        return (sign, whole, String(text[separator...]))
    }

    var body: some View {
        if let parts {
            HStack(alignment: .top, spacing: 0) {
                Text(parts.sign)
                    .font(.system(size: 21, weight: .bold))
                    .foregroundStyle(.secondary)
                    .padding(.top, 4)
                Text(parts.whole)
                    .font(.system(size: 44, weight: .black))
                    .fontWidth(.compressed)
                Text(parts.fraction)
                    .font(.system(size: 21, weight: .bold))
                    .foregroundStyle(.secondary)
                    .padding(.top, 4)
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.55)
        } else {
            Text(text)
                .font(.system(size: 38, weight: .black))
                .fontWidth(.compressed)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.5)
        }
    }
}

struct D3BalanceRow: View {
    let row: SnapshotRow
    let mode: WatchUnitsMode
    let hidesAmount: Bool
    let isLocked: Bool
    let imageData: Data?

    private var amount: String {
        if hidesAmount { return "••••" }
        return mode == .fiat ? row.fiatText : row.amountText
    }

    var body: some View {
        HStack(spacing: 6) {
            Rectangle()
                .fill(isLocked ? Color.gray : D3Palette.token(row.tickerColor))
                .frame(width: 5)
            D3TokenIcon(row: row, imageData: imageData, size: 22)
            VStack(alignment: .leading, spacing: 0) {
                Text(row.tick.uppercased())
                    .font(.system(size: 17, weight: .heavy))
                    .fontWidth(.compressed)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(row.displayName)
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 3)
            VStack(alignment: .trailing, spacing: 0) {
                Text(amount)
                    .font(.system(size: 17, weight: .semibold))
                    .fontWidth(.compressed)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.52)
                if let change = row.changeText, !hidesAmount {
                    D3ChangeText(text: change, up: row.up)
                } else if !row.pendingText.isEmpty {
                    Text(row.pendingText.uppercased())
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(D3Palette.amber)
                }
            }
            .padding(.trailing, 7)
        }
        .frame(height: 45)
        .overlay(alignment: .bottom) {
            Rectangle().fill(D3Palette.hairline).frame(height: 1)
        }
    }
}

struct D3ChangeText: View {
    let text: String
    let up: Bool?

    var body: some View {
        Text("\(up == false ? "▼" : "▲") \(text)")
            .font(.system(size: 10, weight: .bold))
            .monospacedDigit()
            .foregroundStyle(up == false ? D3Palette.down : D3Palette.up)
            .lineLimit(1)
    }
}

struct D3TokenIcon: View {
    let row: SnapshotRow
    let imageData: Data?
    let size: CGFloat

    var body: some View {
        if let imageData, let image = UIImage(data: imageData) {
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .frame(width: size, height: size)
                .clipShape(Circle())
        } else {
            Circle()
                .fill(D3Palette.token(row.tickerColor))
                .frame(width: size, height: size)
                .overlay {
                    Text(TokenGlyph.letter(tick: row.tick))
                        .font(.system(size: size * 0.48, weight: .black))
                        .foregroundStyle(.white)
                }
        }
    }
}

struct D3EmptyBalanceRow: View {
    var body: some View {
        HStack(spacing: 8) {
            Rectangle().fill(Color.white.opacity(0.4)).frame(width: 5)
            Image(systemName: "qrcode")
            Text("RECEIVE")
                .font(.system(size: 18, weight: .heavy))
            Spacer()
        }
        .padding(.trailing, 8)
        .frame(height: 48)
    }
}

struct D3Menu: View {
    let snapshot: Snapshot?
    let includesRequest: Bool

    private var unreadCount: Int { snapshot?.inbox.filter { !$0.read }.count ?? 0 }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                D3MenuRow(label: "RECEIVE", value: nil, color: .white)
                D3MenuRow(label: "ALERTS", value: "\(unreadCount)", color: D3Palette.down)
                if includesRequest {
                    D3MenuRow(label: "REQUESTS", value: "1", color: D3Palette.amber)
                }
                D3MenuRow(label: "AMOUNTS", value: "FIAT", color: D3Palette.up)
                D3MenuRow(label: "HIDE AMOUNTS", value: "OFF", color: .purple)
                D3MenuRow(label: "STATUS", value: nil, color: .cyan)
            }
        }
        .scrollIndicators(.hidden)
    }
}

struct D3MenuRow: View {
    let label: String
    let value: String?
    let color: Color

    var body: some View {
        HStack(spacing: 8) {
            Rectangle().fill(color).frame(width: 5)
            Text(label)
                .font(.system(size: 18, weight: .heavy))
                .fontWidth(.compressed)
                .lineLimit(1)
                .minimumScaleFactor(0.65)
            Spacer(minLength: 3)
            if let value {
                Text(value)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(color)
            }
        }
        .padding(.trailing, 8)
        .frame(height: 38)
        .overlay(alignment: .bottom) {
            Rectangle().fill(D3Palette.hairline).frame(height: 1)
        }
    }
}

struct D3Receive: View {
    let entry: SnapshotReceive?

    var body: some View {
        GeometryReader { proxy in
            if let entry, let modules = ReceivePresentation.modules(for: entry) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(entry.label.uppercased())
                            .font(.system(size: 11, weight: .heavy))
                            .tracking(1)
                        ReceiveQRMatrix(size: entry.qr.size, modules: modules)
                            .frame(width: proxy.size.width - 8, height: proxy.size.width - 8)
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                        Text(D3Address.short(entry.address))
                            .font(.system(size: 10, weight: .medium, design: .monospaced))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                    }
                    .padding(.horizontal, 4)
                }
                .scrollIndicators(.hidden)
            } else {
                D3EmptyState(kicker: "RECEIVE", title: "NO ADDRESS", symbol: "qrcode")
            }
        }
    }
}

enum D3Address {
    static func short(_ address: String) -> String {
        let compact = address.filter { !$0.isWhitespace }
        guard compact.count > 22 else { return compact }
        return "\(compact.prefix(11))…\(compact.suffix(11))"
    }
}

struct D3Alerts: View {
    let items: [SnapshotInboxItem]

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(items, id: \.id) { item in
                    HStack(spacing: 7) {
                        Rectangle()
                            .fill(D3Family.color(item.family).opacity(item.read ? 0.3 : 1))
                            .frame(width: 5)
                        VStack(alignment: .leading, spacing: 1) {
                            HStack(alignment: .firstTextBaseline) {
                                Text(item.title)
                                    .font(.system(size: 15, weight: .bold))
                                    .lineLimit(1)
                                Spacer(minLength: 2)
                                Text(D3Time.relative(item.at))
                                    .font(.system(size: 9, weight: .bold, design: .monospaced))
                                    .foregroundStyle(.secondary)
                            }
                            Text(item.body)
                                .font(.system(size: 12, weight: .regular))
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                        }
                        .padding(.trailing, 7)
                    }
                    .frame(minHeight: 54)
                    .overlay(alignment: .bottom) {
                        Rectangle().fill(D3Palette.hairline).frame(height: 1)
                    }
                }
            }
        }
        .scrollIndicators(.hidden)
    }
}

enum D3Family {
    static func color(_ family: String) -> Color {
        family == "txConfirmations" ? D3Palette.up : Color.cyan
    }
}

enum D3Time {
    static func relative(_ timestamp: Int64) -> String {
        let seconds = max(0, (WatchGalleryFixture.now - timestamp) / 1_000)
        if seconds < 60 { return "\(seconds)S" }
        if seconds < 3_600 { return "\(seconds / 60)M" }
        if seconds < 86_400 { return "\(seconds / 3_600)H" }
        return "\(seconds / 86_400)D"
    }
}

struct D3AlertDetail: View {
    let item: SnapshotInboxItem?

    var body: some View {
        ScrollView {
            if let item {
                VStack(alignment: .leading, spacing: 7) {
                    Text(item.family.uppercased())
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .tracking(1)
                        .foregroundStyle(D3Family.color(item.family))
                    Text(item.title)
                        .font(.system(size: 21, weight: .heavy))
                        .fixedSize(horizontal: false, vertical: true)
                    Rectangle().fill(D3Palette.hairline).frame(height: 1)
                    Text(item.body)
                        .font(.system(size: 14, weight: .medium))
                    Text(D3Time.relative(item.at))
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundStyle(.secondary)
                    D3PhoneButton()
                }
                .padding(.horizontal, 8)
            } else {
                D3EmptyState(kicker: "ALERT", title: "NOT AVAILABLE", symbol: "bell")
            }
        }
        .scrollIndicators(.hidden)
    }
}

struct D3Request: View {
    let request: Request?
    let longLook: Bool

    var body: some View {
        ScrollView {
            if let request {
                VStack(alignment: .leading, spacing: longLook ? 9 : 6) {
                    Rectangle().fill(D3Palette.amber).frame(height: 6)
                    Text("REQUEST")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .tracking(1)
                        .foregroundStyle(D3Palette.amber)
                    Text(request.amountText)
                        .font(.system(size: longLook ? 38 : 34, weight: .black))
                        .fontWidth(.compressed)
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.55)
                    Text(request.sentence)
                        .font(.system(size: 14, weight: .medium))
                        .fixedSize(horizontal: false, vertical: true)
                    Text(request.expiresAt == nil ? "OPEN REQUEST" : "EXPIRES SOON")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundStyle(D3Palette.amber)
                    D3PhoneButton()
                }
                .padding(.horizontal, 8)
            } else {
                D3EmptyState(kicker: "REQUESTS", title: "NO REQUESTS", symbol: "checkmark")
            }
        }
        .scrollIndicators(.hidden)
    }
}

struct D3PhoneButton: View {
    var body: some View {
        Text("OPEN ON PHONE")
            .font(.system(size: 12, weight: .heavy))
            .foregroundStyle(.black)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 7)
            .background(.white, in: RoundedRectangle(cornerRadius: 6))
    }
}

struct D3Status: View {
    let snapshot: Snapshot?

    var body: some View {
        VStack(spacing: 0) {
            D3StatusRow(label: "PHONE", value: "YES", color: D3Palette.up)
            D3StatusRow(label: "LAST SYNC", value: "NOW", color: .white)
            D3StatusRow(
                label: "SESSION",
                value: snapshot?.session.uppercased() ?? "NO",
                color: snapshot?.session == "unlocked" ? D3Palette.up : D3Palette.amber
            )
            D3StatusRow(label: "VERSION", value: "1.0.0", color: .secondary)
        }
    }
}

struct D3StatusRow: View {
    let label: String
    let value: String
    let color: Color

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .font(.system(size: 10, weight: .bold, design: .monospaced))
                .tracking(0.8)
                .foregroundStyle(.secondary)
            Spacer()
            Text(value)
                .font(.system(size: 15, weight: .bold))
                .foregroundStyle(color)
                .lineLimit(1)
        }
        .padding(.horizontal, 8)
        .frame(height: 42)
        .overlay(alignment: .bottom) {
            Rectangle().fill(D3Palette.hairline).frame(height: 1)
        }
    }
}

struct D3TokenDetail: View {
    let row: SnapshotRow?
    let detail: Detail
    let model: RootViewModel

    var body: some View {
        if let row {
            TabView {
                D3TokenCard(row: row, detail: detail, model: model)
                D3TokenPrice(row: row, detail: detail)
                D3TokenAbout(row: row, detail: detail)
            }
            .tabViewStyle(.verticalPage)
        } else {
            D3EmptyState(kicker: "TOKEN", title: "NOT AVAILABLE", symbol: "circle")
        }
    }
}

struct D3TokenCard: View {
    let row: SnapshotRow
    let detail: Detail
    let model: RootViewModel

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    D3TokenIcon(row: row, imageData: model.imageData(for: row.iconHash), size: 28)
                    Spacer()
                }
                Text(row.tick.uppercased())
                    .font(.system(size: 48, weight: .black))
                    .fontWidth(.compressed)
                    .foregroundStyle(D3Palette.token(row.tickerColor))
                    .lineLimit(1)
                    .minimumScaleFactor(0.55)
                Text(row.displayName)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                Text(row.amountText)
                    .font(.system(size: 34, weight: .heavy))
                    .fontWidth(.compressed)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.48)
                Text(row.fiatText)
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(.secondary)
                if !row.pendingText.isEmpty {
                    Text(row.pendingText.uppercased())
                        .font(.system(size: 10, weight: .bold))
                        .foregroundStyle(D3Palette.amber)
                }
                if let artworkHash = detail.artworkHash,
                   let data = model.imageData(for: artworkHash),
                   let image = UIImage(data: data) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 84, height: 84)
                        .clipped()
                        .frame(maxWidth: .infinity, alignment: .trailing)
                }
            }
            .padding(.horizontal, 8)
        }
        .scrollIndicators(.hidden)
    }
}

struct D3TokenPrice: View {
    let row: SnapshotRow
    let detail: Detail

    private var up: Bool { detail.chart?.up ?? !((detail.changeText ?? "").contains("-")) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("24 H")
                .font(.system(size: 10, weight: .bold, design: .monospaced))
                .tracking(1)
            Text(detail.changeText ?? "NO CHANGE DATA")
                .font(.system(size: 43, weight: .black))
                .fontWidth(.compressed)
                .monospacedDigit()
                .lineLimit(2)
                .minimumScaleFactor(0.48)
            if let points = detail.chart?.points, points.count > 1 {
                D3Chart(points: points)
                    .stroke(.white, style: StrokeStyle(lineWidth: 3, lineJoin: .miter))
                    .frame(height: 70)
            }
            HStack {
                Text("7 D")
                Spacer()
                Text(detail.priceSourceText ?? row.displayName)
            }
            .font(.system(size: 10, weight: .bold, design: .monospaced))
        }
        .padding(.horizontal, 8)
        .containerBackground(up ? D3Palette.up : D3Palette.down, for: .tabView)
    }
}

struct D3Chart: Shape {
    let points: [Double]

    func path(in rect: CGRect) -> Path {
        guard let low = points.min(), let high = points.max(), points.count > 1 else { return Path() }
        let range = max(high - low, 0.0001)
        var path = Path()
        for (index, point) in points.enumerated() {
            let x = rect.width * CGFloat(index) / CGFloat(points.count - 1)
            let y = rect.height * (1 - CGFloat((point - low) / range))
            if index == 0 { path.move(to: CGPoint(x: x, y: y)) }
            else { path.addLine(to: CGPoint(x: x, y: y)) }
        }
        return path
    }
}

struct D3TokenAbout: View {
    let row: SnapshotRow
    let detail: Detail

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                D3FactRow(label: "TOKEN", value: row.displayName)
                D3FactRow(label: "TICKER", value: row.tick.uppercased())
                ForEach(Array((detail.facts ?? []).enumerated()), id: \.offset) { _, fact in
                    D3FactRow(label: fact.label.uppercased(), value: fact.value)
                }
                if let description = detail.description {
                    Text(description)
                        .font(.system(size: 13, weight: .regular))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 7)
                }
                D3PhoneButton().padding(.horizontal, 8)
            }
        }
        .scrollIndicators(.hidden)
    }
}

struct D3FactRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .font(.system(size: 9, weight: .bold, design: .monospaced))
                .tracking(0.7)
                .foregroundStyle(.secondary)
            Spacer(minLength: 5)
            Text(value)
                .font(.system(size: 14, weight: .medium))
                .multilineTextAlignment(.trailing)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 7)
        .overlay(alignment: .bottom) {
            Rectangle().fill(D3Palette.hairline).frame(height: 1)
        }
    }
}

struct D3EmptyState: View {
    let kicker: String
    let title: String
    let symbol: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(kicker)
                .font(.system(size: 10, weight: .bold, design: .monospaced))
                .tracking(1)
                .foregroundStyle(.secondary)
            Image(systemName: symbol)
                .font(.system(size: 24, weight: .bold))
            Text(title)
                .font(.system(size: 22, weight: .heavy))
                .fixedSize(horizontal: false, vertical: true)
            Rectangle().fill(D3Palette.hairline).frame(height: 1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.horizontal, 8)
    }
}

struct D3Loading: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("LOADING")
                .font(.system(size: 10, weight: .bold, design: .monospaced))
                .tracking(1)
                .foregroundStyle(.secondary)
            Rectangle().fill(Color.white.opacity(0.14)).frame(width: 145, height: 38)
            ForEach(0..<3, id: \.self) { _ in
                Rectangle().fill(D3Palette.hairline).frame(height: 1)
                HStack {
                    Rectangle().fill(Color.white.opacity(0.12)).frame(width: 70, height: 14)
                    Spacer()
                    Rectangle().fill(Color.white.opacity(0.12)).frame(width: 55, height: 14)
                }
                .frame(height: 32)
            }
        }
        .padding(.horizontal, 8)
        .frame(maxHeight: .infinity, alignment: .top)
    }
}
#endif
