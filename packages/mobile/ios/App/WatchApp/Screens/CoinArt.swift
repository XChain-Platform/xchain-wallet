// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import UIKit

struct CoinArt: View {
    let tick: String
    let tickerColor: String
    let diameter: CGFloat
    var muted = false
    // The token's own icon from the phone; the lettered coin is drawn only when there is none.
    var image: UIImage? = nil

    private var ink: CoinArtInk { CoinArtInk(hex: tickerColor) }

    var body: some View {
        Group {
            if let image {
                iconCoin(image)
            } else {
                letterCoin
            }
        }
        .frame(width: diameter, height: diameter)
        .saturation(muted ? 0.05 : 1)
        .shadow(color: ink.glow.opacity(0.55), radius: 13)
    }

    private func iconCoin(_ image: UIImage) -> some View {
        ZStack {
            // A dark disc behind the icon keeps transparent artwork readable on the glow.
            Circle().fill(Color.black.opacity(0.55))
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .clipShape(Circle())
            Circle().stroke(ink.glow.opacity(0.6), lineWidth: 1.5)
        }
    }

    private var letterCoin: some View {
        ZStack {
            Circle().fill(
                AngularGradient(
                    colors: [ink.deep, ink.glow, ink.fill, ink.deep, ink.glow],
                    center: .center
                )
            )
            Circle().fill(Color.black.opacity(0.34)).padding(4)
            Circle().fill(
                RadialGradient(
                    colors: [ink.fill, ink.deep],
                    center: .topLeading,
                    startRadius: 2,
                    endRadius: diameter
                )
            )
            .padding(7)
            Text(String(tick.prefix(1)))
                .font(.system(
                    size: min(38, diameter * 0.38),
                    weight: .black,
                    design: .rounded
                ))
                .foregroundStyle(ink.onFill)
            Circle().stroke(ink.glow.opacity(0.8), lineWidth: 2)
        }
    }
}

/// Decoded token icons keyed by image hash, so list rows do not decode the same PNG on every render.
enum CoinIconImages {
    private static let cache = NSCache<NSString, UIImage>()

    static func image(hash: String, data: (String) -> Data?) -> UIImage? {
        guard !hash.isEmpty else { return nil }
        if let cached = cache.object(forKey: hash as NSString) { return cached }
        guard let bytes = data(hash), let decoded = UIImage(data: bytes) else { return nil }
        cache.setObject(decoded, forKey: hash as NSString)
        return decoded
    }
}

struct CoinGlow: View {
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

struct CoinArtInk {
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
        let fillUi = UIColor(
            hue: hue,
            saturation: clampedSaturation,
            brightness: clampedBrightness,
            alpha: 1
        )
        let deepUi = UIColor(
            hue: hue,
            saturation: clampedSaturation,
            brightness: clampedBrightness * 0.45,
            alpha: 1
        )
        let glowUi = UIColor(
            hue: hue,
            saturation: max(clampedSaturation, 0.6),
            brightness: 1,
            alpha: 1
        )
        fill = Color(fillUi)
        deep = Color(deepUi)
        glow = Color(glowUi)
        onFill = clampedBrightness > 0.62 ? .black : .white
    }
}
