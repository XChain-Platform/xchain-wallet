// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { COLOR_TOKENS } from './format/colorTokens.js';
import { validateTheme } from './format/validateTheme.js';

export const DEFAULT_COLOR_THEME_ID = 'xchain';

export const STANDARD_THEME_OPTIONS = Object.freeze([
    Object.freeze({ id: 'xchain', name: 'XChain' }),
    Object.freeze({ id: 'midnight', name: 'Midnight' }),
    Object.freeze({ id: 'paper', name: 'Paper' }),
    Object.freeze({ id: 'high-contrast', name: 'High Contrast' }),
]);

const STANDARD_THEME_LOADERS = Object.freeze({
    xchain: () => import('../../../../themes/xchain.json'),
    midnight: () => import('../../../../themes/midnight.json'),
    paper: () => import('../../../../themes/paper.json'),
    'high-contrast': () => import('../../../../themes/high-contrast.json'),
});

export async function loadStandardTheme(id) {
    const load = STANDARD_THEME_LOADERS[id] || STANDARD_THEME_LOADERS[DEFAULT_COLOR_THEME_ID];
    return (await load()).default;
}

export function activeThemeMode(mode) {
    if (mode === 'light' || mode === 'dark') return mode;
    try {
        return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true ? 'dark' : 'light';
    } catch {
        return 'light';
    }
}

export function resetTheme(root = globalThis.document?.documentElement) {
    if (!root?.style) return;
    for (const token of COLOR_TOKENS) root.style.removeProperty(token);
}

export function applyTheme(theme, mode = 'system', root = globalThis.document?.documentElement) {
    const validation = validateTheme(theme);
    if (!validation.ok || !root?.style) return validation;

    const tokens = theme.modes[activeThemeMode(mode)].tokens;
    for (const token of COLOR_TOKENS) root.style.setProperty(token, tokens[token]);
    return validation;
}

export async function themeForSettings(settings) {
    const selectedId = settings?.colorTheme || DEFAULT_COLOR_THEME_ID;
    const imported = Array.isArray(settings?.importedThemes) ? settings.importedThemes : [];
    const importedTheme = imported.find((theme) => theme.id === selectedId);
    if (importedTheme) return importedTheme;
    return loadStandardTheme(selectedId);
}
