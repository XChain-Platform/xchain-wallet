// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Watch settings page draws like every other Settings group page (G08):
// labelled list cards whose rows are list items with a leading icon, a title
// and the control or value at the row end; actions are whole tappable rows
// with the chevron (G111), never buttons inside a row, and Remove is not red
// (G101).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';

let hookState;

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => hookState,
}));

const { WatchSection } = await import('../../../packages/core/src/shared/components/settings/WatchSection.jsx');
const { WatchAlertsRows } = await import('../../../packages/core/src/shared/components/settings/WatchAlertsRows.jsx');
const { WatchStatusRows } = await import('../../../packages/core/src/shared/components/settings/WatchStatusRows.jsx');

beforeEach(() => {
    hookState = {
        settings: createDefaultSettings(),
        loading: false,
        error: null,
        update: vi.fn().mockResolvedValue(undefined),
    };
});

afterEach(() => cleanup());

/** Each row of a list card: its title and whether it leads with the Settings row icon. */
function rowsOf(list) {
    return [...list.children].map((item) => ({
        tag: item.tagName,
        title: item.querySelector('[data-settings-row-title], [class*="title"]')?.textContent,
        icon: Boolean(item.querySelector('[data-settings-group-icon] svg')),
    }));
}

function renderPage() {
    const bridge = {
        status: vi.fn(async () => ({ paired: true, installed: true, reachable: false, lastSyncAt: Date.now() - 60_000 })),
        sendSnapshot: vi.fn(async () => true),
        removeWatchData: vi.fn(async () => true),
    };
    render(
        <>
            <WatchSection />
            <WatchAlertsRows runTimes={[Date.UTC(2026, 0, 1)]} />
            <WatchStatusRows bridge={bridge} platform="android" settings={hookState.settings} />
        </>,
    );
    return bridge;
}

describe('Watch settings page layout', () => {
    it('draws three labelled list cards of icon rows, as the other group pages do', async () => {
        const bridge = renderPage();
        await waitFor(() => expect(bridge.status).toHaveBeenCalledOnce());

        const lists = screen.getAllByRole('list').filter((node) => node.tagName === 'UL');
        expect(lists.map((list) => list.getAttribute('aria-label'))).toEqual([
            'On your watch',
            'Background activity',
            'Status',
        ]);
        for (const list of lists) {
            const rows = rowsOf(list);
            expect(rows.length).toBeGreaterThan(0);
            for (const row of rows) {
                expect(row.tag).toBe('LI');
                expect(row.icon, `${row.title} leads with its icon`).toBe(true);
            }
        }
        expect(rowsOf(lists[0]).map((row) => row.title)).toEqual([
            'Show wallet on watch',
            'Tokens on watch',
            'Start in',
            'Show total on watch face and Tile',
        ]);
        expect(rowsOf(lists[1]).map((row) => row.title)).toEqual([
            'Background activity check',
            'Last runs (1)',
        ]);
        expect(rowsOf(lists[2]).map((row) => row.title)).toEqual([
            'Paired',
            'Installed',
            'Reachable',
            'Last sync',
            'Send test alert',
            'Remove watch data',
        ]);
    });

    it('gives every row a bold title with a one-line description under it', async () => {
        const bridge = renderPage();
        await waitFor(() => expect(bridge.status).toHaveBeenCalledOnce());
        const expected = {
            'On your watch': [
                'Send balances and alerts to your watch',
                'Which tokens it lists',
                'What your watch shows first',
                'Your wallet total on the watch face',
            ],
            'Background activity': [
                'Looks for new activity a few times a day',
                'Latest check first',
            ],
            Status: [
                // Reachable is off, so Paired shows the next step instead.
                'Bring your watch near',
                'Whether XChain is on your watch',
                'Whether your watch can be reached now',
                'When it last updated',
                'Check that alerts reach your watch',
                'Clear balances and alerts from your watch',
            ],
        };
        for (const [name, lines] of Object.entries(expected)) {
            const rows = [...screen.getByRole('list', { name }).children];
            expect(rows).toHaveLength(lines.length);
            rows.forEach((row, index) => {
                expect(within(row).getByText(lines[index]).className, `${name} row ${index + 1}`).toMatch(/line|subtitle|description/i);
            });
        }
    });

    it('shows the paired description when there is no next step to take', async () => {
        const bridge = {
            status: vi.fn(async () => ({ paired: true, installed: true, reachable: true })),
            sendSnapshot: vi.fn(async () => true),
            removeWatchData: vi.fn(async () => true),
        };
        render(<WatchStatusRows bridge={bridge} platform="ios" />);
        expect(await screen.findByText('Whether a watch is paired with this phone')).toBeTruthy();
    });

    it('shows each status value at the row end, beside its title', async () => {
        renderPage();
        const status = screen.getByRole('list', { name: 'Status' });
        await waitFor(() => expect(within(status).getAllByText('On')).toHaveLength(2));

        const reachable = [...status.children][2];
        expect(reachable.querySelector('[data-settings-inline="static"]')).not.toBeNull();
        expect(within(reachable).getByText('Off')).toBeTruthy();
    });

    it('keeps the Watch group page off the outer Settings card, as its sibling group pages are', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('packages/core/src/shared/routes/Settings.jsx', 'utf8');
        const flat = src.match(/const FLAT_GROUP_PAGES = new Set\(\[([\s\S]*?)\]\);/)?.[1];
        expect(flat).toMatch(/'g-notifications'/);
        expect(flat).toMatch(/'g-watch'/);
    });

    it('makes each watch action one tappable row with a chevron and no button inside it', async () => {
        renderPage();
        const status = screen.getByRole('list', { name: 'Status' });
        const buttons = within(status).getAllByRole('button');

        expect(buttons.map((button) => button.textContent)).toEqual([
            'Send test alertCheck that alerts reach your watch',
            'Remove watch dataClear balances and alerts from your watch',
        ]);
        for (const button of buttons) {
            expect(button.querySelector('button')).toBeNull();
            expect(button.className).not.toMatch(/danger/i);
            expect(button).not.toBeDisabled();
        }
    });
});
