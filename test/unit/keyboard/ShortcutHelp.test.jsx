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
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { useState } from 'react';
import { ShortcutHelp } from '../../../packages/core/src/shared/keyboard/ShortcutHelp.jsx';

afterEach(() => cleanup());

describe('ShortcutHelp', () => {
    it('renders nothing when closed', () => {
        const { container } = render(<ShortcutHelp open={false} onClose={() => {}} />);
        expect(container.firstChild).toBeNull();
    });

    it('renders a modal listing the shortcut catalogue by group', () => {
        render(<ShortcutHelp open onClose={() => {}} />);
        // The header is Title Case (G01).
        expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toHaveAttribute('aria-modal', 'true');
        // The rebind note sits in the shared WarningCard, not a loose line.
        expect(screen.getByText(/Rebind wallet shortcuts/).closest('[data-warning-line]')).toBeTruthy();
        // A representative row from each group.
        expect(screen.getByText('Lock wallet')).toBeTruthy();
        expect(screen.getByText('Go to history')).toBeTruthy();
        // Section headings.
        expect(screen.getByText('General')).toBeTruthy();
        expect(screen.getByText('Go to')).toBeTruthy();
    });

    it('does not list the DEX shortcut when that surface is unavailable', () => {
        render(<ShortcutHelp open onClose={() => {}} hasDexSurface={false} />);
        expect(screen.queryByText('Go to DEX')).toBeNull();
        expect(screen.getByText('Go to balances')).toBeTruthy();
    });

    it('closes on Escape and on the close button', () => {
        const onClose = vi.fn();
        render(<ShortcutHelp open onClose={onClose} />);
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onClose).toHaveBeenCalledTimes(2);
    });
});

describe('ShortcutHelp focus handling', () => {
    const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

    it('takes focus when opened and keeps Tab inside', async () => {
        render(<ShortcutHelp open onClose={() => {}} />);
        await flush();
        const close = screen.getByRole('button', { name: 'Close' });
        expect(document.activeElement).toBe(close);
        fireEvent.keyDown(close, { key: 'Tab' });
        expect(document.activeElement).toBe(close);
    });

    it('returns focus to the control that opened it', async () => {
        function Host() {
            const [open, setOpen] = useState(false);
            return (
                <div>
                    <button data-testid="opener" onClick={() => setOpen(true)}>help</button>
                    <ShortcutHelp open={open} onClose={() => setOpen(false)} />
                </div>
            );
        }
        render(<Host />);
        const opener = screen.getByTestId('opener');
        opener.focus();
        fireEvent.click(opener);
        await flush();
        fireEvent.keyDown(window, { key: 'Escape' });
        await flush();
        expect(document.activeElement).toBe(opener);
    });
});
