// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Check the Messaging unread pill: row end in the side menu, icon corner on the
// rail, before the chevron in the wallet menu, hidden at 0, named with the count.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LeftNav } from '../../../packages/core/src/shared/components/LeftNav.jsx';
import { SideMenuContext } from '../../../packages/core/src/shared/hooks/useSideMenu.js';
import navStyles from '../../../packages/core/src/shared/components/LeftNav.module.css';
import { CommandPalette } from '../../../packages/core/src/shared/commandPalette/CommandPalette.jsx';
import paletteStyles from '../../../packages/core/src/shared/commandPalette/CommandPalette.module.css';

afterEach(() => {
    cleanup();
});

const navCss = readFileSync('packages/core/src/shared/components/LeftNav.module.css', 'utf8');
const paletteCss = readFileSync('packages/core/src/shared/commandPalette/CommandPalette.module.css', 'utf8');

// Returns the body of the top-level rule whose selector is exactly `selector`.
function ruleBody(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
    return match ? match[2] : null;
}

function renderNav(messagingUnread, sideMenuState = null) {
    const nav = (
        <LeftNav
            currentView="home"
            onSelect={vi.fn()}
            onOpenSettings={vi.fn()}
            onLock={vi.fn()}
            messagingUnread={messagingUnread}
        />
    );
    return render(sideMenuState
        ? <SideMenuContext.Provider value={{ state: sideMenuState }}>{nav}</SideMenuContext.Provider>
        : nav);
}

function messagingRow(container) {
    const icon = [...container.querySelectorAll('button')].find((button) => button.title === 'Messaging');
    if (!icon) throw new Error('no Messaging row');
    return icon;
}

describe('LeftNav Messaging unread pill', () => {
    it('shows the count in a pill at the end of the Messaging row', () => {
        const { container } = renderNav(3);
        const row = messagingRow(container);
        const pill = row.querySelector('[data-xc-unread-pill]');
        expect(pill).not.toBeNull();
        expect(pill.textContent).toBe('3');
        expect(navStyles.unreadPill).toBeTruthy();
        expect(pill.classList.contains(navStyles.unreadPill)).toBe(true);
        expect(pill.getAttribute('aria-hidden')).toBe('true');
        expect(row.lastElementChild).toBe(pill);
    });

    it('names the row with its unread count', () => {
        renderNav(3);
        expect(screen.getByRole('button', { name: 'Messaging, 3 unread conversations' })).toBeInTheDocument();
    });

    it('uses the singular for one conversation', () => {
        renderNav(1);
        expect(screen.getByRole('button', { name: 'Messaging, 1 unread conversation' })).toBeInTheDocument();
    });

    it('caps the pill text at 99+ while the name keeps the full count', () => {
        const { container } = renderNav(140);
        expect(messagingRow(container).querySelector('[data-xc-unread-pill]').textContent).toBe('99+');
        expect(screen.getByRole('button', { name: 'Messaging, 140 unread conversations' })).toBeInTheDocument();
    });

    it('hides the pill at 0 and keeps the plain row name', () => {
        const { container } = renderNav(0);
        expect(container.querySelector('[data-xc-unread-pill]')).toBeNull();
        expect(screen.getByRole('button', { name: 'Messaging' })).toBeInTheDocument();
    });

    it('puts no pill on any other row', () => {
        const { container } = renderNav(5);
        expect(container.querySelectorAll('[data-xc-unread-pill]')).toHaveLength(1);
    });

    it('moves the pill to the icon corner on the icon rail', () => {
        const { container } = renderNav(4, 'icons');
        const pill = messagingRow(container).querySelector('[data-xc-unread-pill]');
        expect(navStyles.unreadPillRail).toBeTruthy();
        expect(pill.classList.contains(navStyles.unreadPillRail)).toBe(true);
    });

    it('keeps the pill at the row end when the menu shows names', () => {
        const { container } = renderNav(4, 'full');
        const pill = messagingRow(container).querySelector('[data-xc-unread-pill]');
        expect(pill.classList.contains(navStyles.unreadPillRail)).toBe(false);
    });

    it('styles the pill as a filled accent pill and the rail pill on the icon corner', () => {
        const pill = ruleBody(navCss, '.unreadPill');
        expect(pill).toMatch(/background:\s*var\(--xc-accent-primary\)/);
        expect(pill).toMatch(/color:\s*var\(--xc-on-accent\)/);
        expect(pill).toMatch(/border-radius:\s*var\(--xc-radius-pill/);
        const rail = ruleBody(navCss, '.nav .unreadPillRail');
        expect(rail).toMatch(/position:\s*absolute/);
        expect(rail).toMatch(/inset-block-start:/);
        expect(rail).toMatch(/inset-inline-end:/);
    });
});

describe('Wallet menu Messaging unread pill', () => {
    function renderMenu(messagingUnread) {
        return render(
            <CommandPalette
                open
                onClose={vi.fn()}
                commands={[]}
                menu={{
                    gates: { hasDexSurface: true },
                    currentView: 'home',
                    onSelect: vi.fn(),
                    onOpenSettings: vi.fn(),
                    onLock: vi.fn(),
                    messagingUnread,
                }}
            />,
        );
    }

    it('shows the count just before the chevron on the Messaging row', () => {
        const { container } = renderMenu(7);
        const row = container.querySelector('[data-wallet-menu-row="messaging"]');
        const pill = row.querySelector('[data-xc-unread-pill]');
        expect(pill).not.toBeNull();
        expect(pill.textContent).toBe('7');
        expect(paletteStyles.unreadPill).toBeTruthy();
        expect(pill.classList.contains(paletteStyles.unreadPill)).toBe(true);
        expect(pill.getAttribute('aria-hidden')).toBe('true');
        expect(pill.nextElementSibling.classList.contains(paletteStyles.rowChevron)).toBe(true);
    });

    it('names the option with its unread count', () => {
        renderMenu(7);
        expect(screen.getByRole('option', { name: 'Messaging, 7 unread conversations' })).toBeInTheDocument();
    });

    it('hides the pill at 0', () => {
        const { container } = renderMenu(0);
        expect(container.querySelector('[data-xc-unread-pill]')).toBeNull();
        expect(screen.getByRole('option', { name: 'Messaging' })).toBeInTheDocument();
    });

    it('styles the menu pill as a filled accent pill', () => {
        const pill = ruleBody(paletteCss, '.unreadPill');
        expect(pill).toMatch(/background:\s*var\(--xc-accent-primary\)/);
        expect(pill).toMatch(/color:\s*var\(--xc-on-accent\)/);
    });
});
