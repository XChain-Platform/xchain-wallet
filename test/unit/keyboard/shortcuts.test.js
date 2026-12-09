// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, it, expect } from 'vitest';
import {
    SHORTCUTS,
    SHORTCUT_GROUPS,
    isEditableTarget,
    parseBinding,
    formatBinding,
    resolveBindings,
    findBindingConflict,
} from '../../../packages/core/src/shared/keyboard/shortcuts.js';

describe('SHORTCUTS table', () => {
    it('has unique ids and every entry belongs to a declared group', () => {
        const ids = new Set();
        for (const s of SHORTCUTS) {
            expect(ids.has(s.id)).toBe(false);
            ids.add(s.id);
            expect(SHORTCUT_GROUPS).toContain(s.group);
            expect(typeof s.label).toBe('string');
            expect(s.label.length).toBeGreaterThan(0);
        }
    });

    it('marks the command-palette entry as display-only (owned by useCommandPalette)', () => {
        const palette = SHORTCUTS.find((s) => s.id === 'command-palette');
        expect(palette.dispatch).toBe(false);
        // Everything else is either globally dispatched or a §34.2 context
        // shortcut (action 'ctx:*', dispatched inside its route component).
        for (const s of SHORTCUTS.filter((x) => x.id !== 'command-palette')) {
            if (s.action.startsWith('ctx:')) expect(s.dispatch).toBe(false);
            else expect(s.dispatch).toBe(true);
        }
    });

    it('omits the DEX shortcut when that surface is unavailable', () => {
        expect(resolveBindings({}).some((shortcut) => shortcut.id === 'go-dex')).toBe(true);
        const hidden = resolveBindings({}, { hasDexSurface: false });
        expect(hidden.some((shortcut) => shortcut.id === 'go-dex')).toBe(false);
        expect(hidden.map((shortcut) => shortcut.id)).toEqual(expect.arrayContaining([
            'go-balances', 'go-history', 'go-send', 'go-receive', 'go-contacts',
        ]));
        expect(findBindingConflict('go-history', 'g d', {}, { hasDexSurface: false })).toBeNull();
    });
});

describe('parseBinding', () => {
    it('classifies combos, singles, and leaders', () => {
        expect(parseBinding('mod+k')).toEqual({ kind: 'combo', key: 'k' });
        expect(parseBinding('mod+,')).toEqual({ kind: 'combo', key: ',' });
        expect(parseBinding('?')).toEqual({ kind: 'single', key: '?' });
        expect(parseBinding('g h')).toEqual({ kind: 'leader', lead: 'g', key: 'h' });
    });
});

describe('formatBinding', () => {
    it('renders platform-appropriate modifier names', () => {
        expect(formatBinding('mod+l', false)).toBe('Ctrl+L');
        expect(formatBinding('mod+l', true)).toBe('Cmd+L');
        expect(formatBinding('mod+,', false)).toBe('Ctrl+,');
        expect(formatBinding('mod+,', true)).toBe('Cmd+,');
    });
    it('renders leaders and singles readably', () => {
        expect(formatBinding('g h')).toBe('G then H');
        expect(formatBinding('?')).toBe('?');
    });
});

describe('isEditableTarget', () => {
    it('is true for form fields, false otherwise', () => {
        const input = document.createElement('input');
        const textarea = document.createElement('textarea');
        const select = document.createElement('select');
        const div = document.createElement('div');
        expect(isEditableTarget(input)).toBe(true);
        expect(isEditableTarget(textarea)).toBe(true);
        expect(isEditableTarget(select)).toBe(true);
        expect(isEditableTarget(div)).toBe(false);
        expect(isEditableTarget(null)).toBe(false);
    });

    it('is true for text-entry inputs and false for inputs that take no typing', () => {
        const ofType = (type) => Object.assign(document.createElement('input'), { type });
        for (const type of ['text', 'search', 'password', 'email', 'number', 'url', 'tel']) {
            expect(isEditableTarget(ofType(type)), type).toBe(true);
        }
        for (const type of ['radio', 'checkbox', 'button', 'submit', 'range', 'color', 'file']) {
            expect(isEditableTarget(ofType(type)), type).toBe(false);
        }
    });
});
