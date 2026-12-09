// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { COLOR_TOKENS } from './colorTokens.js';
import { CONTRAST_PAIRS } from './contrastPairs.js';

const NUMBER_SOURCE = '[+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)';
const CHANNEL_SOURCE = `(?:[0-9]+|${NUMBER_SOURCE}%)`;
const ALPHA_SOURCE = `${NUMBER_SOURCE}%?`;
const RGB_SOURCE = `rgba?\\(\\s*(${CHANNEL_SOURCE})\\s*,\\s*(${CHANNEL_SOURCE})\\s*,\\s*(${CHANNEL_SOURCE})(?:\\s*,\\s*(${ALPHA_SOURCE}))?\\s*\\)`;
const HSL_SOURCE = `hsla?\\(\\s*(${NUMBER_SOURCE})\\s*,\\s*(${NUMBER_SOURCE}%)\\s*,\\s*(${NUMBER_SOURCE}%)(?:\\s*,\\s*(${ALPHA_SOURCE}))?\\s*\\)`;

export const COLOR_PATTERN = new RegExp(
    `^(?:#[0-9A-Fa-f]{3}|#[0-9A-Fa-f]{4}|#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{8}|${RGB_SOURCE}|${HSL_SOURCE})$`,
    'i',
);

const RGB_PATTERN = new RegExp(`^${RGB_SOURCE}$`, 'i');
const HSL_PATTERN = new RegExp(`^${HSL_SOURCE}$`, 'i');
const TOKEN_SET = new Set(COLOR_TOKENS);
const MODES = ['light', 'dark'];

function parseComponent(value, maximum, percentageScale = maximum) {
    const percentage = value.endsWith('%');
    const number = Number.parseFloat(value);
    const limit = percentage ? 100 : maximum;
    if (!Number.isFinite(number) || number < 0 || number > limit) return null;
    return percentage ? (number / 100) * percentageScale : number;
}

function hueToRgb(hue, saturation, lightness) {
    const normalizedHue = ((hue % 360) + 360) % 360 / 360;
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const section = normalizedHue * 6;
    const secondary = chroma * (1 - Math.abs((section % 2) - 1));
    const [red, green, blue] = section < 1 ? [chroma, secondary, 0]
        : section < 2 ? [secondary, chroma, 0]
            : section < 3 ? [0, chroma, secondary]
                : section < 4 ? [0, secondary, chroma]
                    : section < 5 ? [secondary, 0, chroma]
                        : [chroma, 0, secondary];
    const offset = lightness - chroma / 2;
    return [(red + offset) * 255, (green + offset) * 255, (blue + offset) * 255];
}

export function parseColor(value) {
    if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) return null;

    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
    if (hex) {
        const expanded = hex[1].length <= 4
            ? [...hex[1]].map((digit) => digit.repeat(2)).join('')
            : hex[1];
        return {
            red: Number.parseInt(expanded.slice(0, 2), 16),
            green: Number.parseInt(expanded.slice(2, 4), 16),
            blue: Number.parseInt(expanded.slice(4, 6), 16),
            alpha: expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1,
        };
    }

    const rgb = RGB_PATTERN.exec(value);
    if (rgb) {
        const channels = rgb.slice(1, 4).map((channel) => parseComponent(channel, 255));
        const alpha = rgb[4] === undefined ? 1 : parseComponent(rgb[4], 1, 1);
        if (channels.includes(null) || alpha === null) return null;
        return { red: channels[0], green: channels[1], blue: channels[2], alpha };
    }

    const hsl = HSL_PATTERN.exec(value);
    if (!hsl) return null;
    const hue = Number.parseFloat(hsl[1]);
    const saturation = parseComponent(hsl[2], 100, 1);
    const lightness = parseComponent(hsl[3], 100, 1);
    const alpha = hsl[4] === undefined ? 1 : parseComponent(hsl[4], 1, 1);
    if (!Number.isFinite(hue) || saturation === null || lightness === null || alpha === null) return null;
    const [red, green, blue] = hueToRgb(hue, saturation, lightness);
    return { red, green, blue, alpha };
}

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkObject(value, path, required, allowed, errors) {
    if (!isObject(value)) {
        errors.push({ path, reason: 'schema: must be an object' });
        return false;
    }
    for (const key of required) {
        if (!Object.hasOwn(value, key)) errors.push({ path: `${path}/${key}`, reason: 'schema: required property is missing' });
    }
    for (const key of Object.keys(value)) {
        if (!allowed.has(key)) errors.push({ path: `${path}/${key}`, reason: 'schema: additional property is not allowed' });
    }
    return true;
}

function opaqueOver(color, underlay) {
    return [color.red, color.green, color.blue].map((channel, index) => (
        channel * color.alpha + underlay[index] * (1 - color.alpha)
    ));
}

function luminance(channels) {
    return channels
        .map((channel) => channel / 255)
        .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
        .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
}

function contrastRatio(foreground, background) {
    return Math.min(...[[0, 0, 0], [255, 255, 255]].map((underlay) => {
        const opaqueBackground = opaqueOver(background, underlay);
        const opaqueForeground = opaqueOver(foreground, opaqueBackground);
        const values = [luminance(opaqueForeground), luminance(opaqueBackground)];
        return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
    }));
}

function validateTokens(tokens, mode, errors) {
    const path = `/modes/${mode}/tokens`;
    if (!isObject(tokens)) {
        errors.push({ path, reason: 'schema: must be an object' });
        return null;
    }

    for (const token of COLOR_TOKENS) {
        if (!Object.hasOwn(tokens, token)) {
            errors.push({ path: `${path}/${token}`, reason: `missing required token ${token}` });
        }
    }

    const parsed = {};
    for (const [token, value] of Object.entries(tokens)) {
        const valuePath = `${path}/${token}`;
        if (!TOKEN_SET.has(token)) {
            errors.push({ path: valuePath, reason: `unknown token ${token}` });
            continue;
        }
        if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) {
            errors.push({ path: valuePath, reason: 'schema: value must be a supported color literal' });
            continue;
        }
        const color = parseColor(value);
        if (!color) {
            errors.push({ path: valuePath, reason: `invalid color value or component range: ${value}` });
            continue;
        }
        parsed[token] = color;
    }
    return parsed;
}

export function validateTheme(json) {
    let theme = json;
    if (typeof json === 'string') {
        try {
            theme = JSON.parse(json);
        } catch (error) {
            return { ok: false, errors: [{ path: '/', reason: `invalid JSON: ${error.message}` }] };
        }
    }

    const errors = [];
    const topKeys = new Set(['id', 'name', 'version', 'author', 'license', 'modes']);
    if (!checkObject(theme, '', [...topKeys], topKeys, errors)) return { ok: false, errors };

    for (const field of ['id', 'name', 'version', 'author', 'license']) {
        if (Object.hasOwn(theme, field) && (typeof theme[field] !== 'string' || theme[field].length === 0)) {
            errors.push({ path: `/${field}`, reason: 'schema: must be a non-empty string' });
        }
    }

    const modeKeys = new Set(MODES);
    if (!checkObject(theme.modes, '/modes', MODES, modeKeys, errors)) return { ok: false, errors };

    for (const mode of MODES) {
        if (!Object.hasOwn(theme.modes, mode)) continue;
        const modePath = `/modes/${mode}`;
        const modeKeysAllowed = new Set(['tokens']);
        if (!checkObject(theme.modes[mode], modePath, ['tokens'], modeKeysAllowed, errors)) continue;
        if (!Object.hasOwn(theme.modes[mode], 'tokens')) continue;
        const parsed = validateTokens(theme.modes[mode].tokens, mode, errors);
        if (!parsed) continue;
        for (const { foreground, background } of CONTRAST_PAIRS) {
            if (!parsed[foreground] || !parsed[background]) continue;
            const ratio = contrastRatio(parsed[foreground], parsed[background]);
            if (ratio < 4.5) {
                errors.push({
                    path: modePath,
                    reason: `contrast for ${foreground} on ${background} is ${ratio.toFixed(2)}:1, below WCAG AA 4.5:1`,
                });
            }
        }
    }

    return { ok: errors.length === 0, errors };
}
