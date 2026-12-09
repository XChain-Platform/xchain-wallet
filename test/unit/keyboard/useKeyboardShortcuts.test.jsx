// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import {
    canHandleGlobalShortcut,
    useKeyboardShortcuts,
} from '../../../packages/core/src/shared/keyboard/useKeyboardShortcuts.js';
import { useCommandPalette } from '../../../packages/core/src/shared/commandPalette/useCommandPalette.js';

afterEach(() => cleanup());

function Harness({ enabled = true, handlers, overrides, hasDexSurface }) {
    useKeyboardShortcuts({ enabled, handlers, overrides, hasDexSurface });
    // An input to exercise the editable-focus guard.
    return <input aria-label="field" />;
}

function setup(overrides = {}) {
    const handlers = { navigate: vi.fn(), lock: vi.fn(), openHelp: vi.fn(), ...overrides };
    render(<Harness handlers={handlers} enabled={overrides.enabled ?? true} />);
    return handlers;
}

const press = (init) => fireEvent.keyDown(document.body, init);

describe('useKeyboardShortcuts', () => {
    it('fires modifier combos outside editable fields', () => {
        const h = setup();
        press({ key: 'k', ctrlKey: true });
        expect(h.lock).not.toHaveBeenCalled();
        press({ key: '/', ctrlKey: true });
        expect(h.openHelp).toHaveBeenCalledOnce();
    });

    it('maps mod to Meta on macOS and Control on Windows and Linux', () => {
        const base = { target: document.body, metaKey: false, ctrlKey: false };
        expect(canHandleGlobalShortcut({ ...base, metaKey: true }, document, 'MacIntel')).toBe(true);
        expect(canHandleGlobalShortcut({ ...base, ctrlKey: true }, document, 'MacIntel')).toBe(false);
        expect(canHandleGlobalShortcut({ ...base, ctrlKey: true }, document, 'Win32')).toBe(true);
        expect(canHandleGlobalShortcut({ ...base, metaKey: true }, document, 'Linux x86_64')).toBe(false);
    });

    it('suppresses wallet and palette shortcuts while a modal is open', () => {
        const handlers = { navigate: vi.fn(), lock: vi.fn(), openHelp: vi.fn() };
        let palette;
        function WithModal() {
            palette = useCommandPalette();
            useKeyboardShortcuts({ handlers });
            return <div role="dialog" aria-modal="true">Confirm</div>;
        }
        render(<WithModal />);

        press({ key: 'l', ctrlKey: true });
        press({ key: 'k', ctrlKey: true });
        press({ key: 'g' });
        press({ key: 'h' });

        expect(handlers.lock).not.toHaveBeenCalled();
        expect(handlers.navigate).not.toHaveBeenCalled();
        expect(palette.open).toBe(false);
    });

    it('G then N maps to a new send, and the browser-held combos do nothing', () => {
        const h = setup();
        press({ key: 'g' });
        press({ key: 'n' });
        expect(h.navigate).toHaveBeenCalledWith('send');
        h.navigate.mockClear();
        press({ key: 'n', ctrlKey: true });
        press({ key: 'l', ctrlKey: true });
        press({ key: ',', ctrlKey: true });
        expect(h.navigate).not.toHaveBeenCalled();
        expect(h.lock).not.toHaveBeenCalled();
    });

    it('G then L locks and G then E opens settings', () => {
        const h = setup();
        press({ key: 'g' });
        press({ key: 'l' });
        expect(h.lock).toHaveBeenCalledOnce();
        press({ key: 'g' });
        press({ key: 'e' });
        expect(h.navigate).toHaveBeenLastCalledWith('settings');
    });

    it('a stored combo override still fires for a moved default', () => {
        const h = { navigate: vi.fn(), lock: vi.fn(), openHelp: vi.fn() };
        render(<Harness handlers={h} overrides={{ lock: 'mod+j' }} />);
        press({ key: 'j', ctrlKey: true });
        expect(h.lock).toHaveBeenCalledOnce();
    });

    it('does NOT handle Cmd/Ctrl+K (owned by the command palette)', () => {
        const h = setup();
        press({ key: 'k', metaKey: true });
        expect(h.navigate).not.toHaveBeenCalled();
        expect(h.lock).not.toHaveBeenCalled();
        expect(h.openHelp).not.toHaveBeenCalled();
    });

    it('runs every catalogued g-leader navigation', () => {
        const h = setup();
        for (const [key, view] of [
            ['b', 'home'],
            ['h', 'history'],
            ['s', 'send'],
            ['r', 'receive'],
            ['d', 'markets'],
            ['c', 'contacts'],
        ]) {
            press({ key: 'g' });
            press({ key });
            expect(h.navigate).toHaveBeenLastCalledWith(view);
        }
        expect(h.navigate).toHaveBeenCalledTimes(6);
    });

    it('does not dispatch the DEX shortcut when that surface is unavailable', () => {
        const handlers = { navigate: vi.fn(), lock: vi.fn(), openHelp: vi.fn() };
        render(<Harness handlers={handlers} hasDexSurface={false} />);
        press({ key: 'g' });
        press({ key: 'd' });
        expect(handlers.navigate).not.toHaveBeenCalled();
        press({ key: 'g' });
        press({ key: 'b' });
        expect(handlers.navigate).toHaveBeenCalledWith('home');
    });

    it('does not create unlisted shortcuts from Alt or Shift modifiers', () => {
        const h = setup();
        press({ key: 'g', altKey: true });
        press({ key: 'h', altKey: true });
        press({ key: '?', altKey: true });
        press({ key: 'G', shiftKey: true });
        press({ key: 'H', shiftKey: true });
        expect(h.navigate).not.toHaveBeenCalled();

        press({ key: '?', shiftKey: true });
        expect(h.openHelp).toHaveBeenCalledOnce();
    });

    it('a lone g followed by an unmapped key navigates nowhere', () => {
        const h = setup();
        press({ key: 'g' });
        press({ key: 'z' });
        expect(h.navigate).not.toHaveBeenCalled();
    });

    it('opens help on ? when nothing editable is focused', () => {
        const h = setup();
        press({ key: '?' });
        expect(h.openHelp).toHaveBeenCalledOnce();
    });

    it('suppresses single-key + leader shortcuts while an input is focused', () => {
        const h = setup();
        const input = screen.getByLabelText('field');
        input.focus();
        fireEvent.keyDown(input, { key: '?' });
        fireEvent.keyDown(input, { key: 'g' });
        fireEvent.keyDown(input, { key: 'h' });
        expect(h.openHelp).not.toHaveBeenCalled();
        expect(h.navigate).not.toHaveBeenCalled();
    });

    it('suppresses modifier combos while typing in an input', () => {
        const h = setup();
        const input = screen.getByLabelText('field');
        input.focus();
        fireEvent.keyDown(input, { key: 'l', metaKey: true });
        fireEvent.keyDown(input, { key: ',', ctrlKey: true });
        expect(h.lock).not.toHaveBeenCalled();
        expect(h.navigate).not.toHaveBeenCalled();
    });

    it('honors §34.1 overrides: the rebound key fires, the default goes dead', () => {
        const handlers = { navigate: vi.fn(), lock: vi.fn(), openHelp: vi.fn() };
        function Rebound() {
            useKeyboardShortcuts({ enabled: true, overrides: { lock: 'mod+j' }, handlers });
            return null;
        }
        render(<Rebound />);
        press({ key: 'l', ctrlKey: true });
        expect(handlers.lock).not.toHaveBeenCalled();
        press({ key: 'j', ctrlKey: true });
        expect(handlers.lock).toHaveBeenCalledOnce();
    });

    it('does nothing when disabled', () => {
        const h = setup({ enabled: false });
        press({ key: 'l', ctrlKey: true });
        press({ key: '?' });
        press({ key: 'g' });
        press({ key: 'h' });
        expect(h.lock).not.toHaveBeenCalled();
        expect(h.openHelp).not.toHaveBeenCalled();
        expect(h.navigate).not.toHaveBeenCalled();
    });
});
