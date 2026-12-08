// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { chooseFirstOfferedToken, reachKnownScreen } from '../../e2e/layout/crawl.js';
import { measureButtonSizes } from '../../e2e/layout/button-outlines.js';
import { measureInPage,measureRulings, recordMeasuredScreen } from '../../e2e/layout/sweep.js';

describe('click crawler form and screen helpers', () => {
    it('opens an empty token field and chooses the first offered balance', async () => {
        const tokenClick = vi.fn().mockResolvedValue(undefined);
        const rowClick = vi.fn().mockResolvedValue(undefined);
        const field = {
            count: vi.fn().mockResolvedValue(1),
            first: vi.fn().mockReturnThis(),
            getAttribute: vi.fn().mockResolvedValue('Token to drop: Select a token'),
            click: tokenClick,
        };
        const form = { locator: vi.fn().mockReturnValue(field) };
        const forms = {
            count: vi.fn().mockResolvedValue(1),
            nth: vi.fn().mockReturnValue(form),
        };
        const row = { first: vi.fn().mockReturnThis(), click: rowClick };
        const list = { getByRole: vi.fn().mockReturnValue(row) };
        const page = {
            locator: vi.fn().mockReturnValue(forms),
            getByRole: vi.fn().mockReturnValue(list),
        };

        await expect(chooseFirstOfferedToken(page, 0))
            .resolves.toBe('Token to drop: Select a token');
        expect(form.locator).toHaveBeenCalledWith('button[aria-label$=": Select a token"]');
        expect(tokenClick).toHaveBeenCalledWith({ timeout: 3_000 });
        expect(list.getByRole).toHaveBeenCalledWith('listitem');
        expect(rowClick).toHaveBeenCalledWith({ timeout: 10_000 });
    });

    it('keeps the default Home-first route and opts desktop into cheap re-entry', async () => {
        const home = vi.fn().mockResolvedValue(undefined);
        const open = vi.fn().mockResolvedValue(undefined);
        const reopen = vi.fn().mockResolvedValue(undefined);
        const settle = vi.fn().mockResolvedValue(undefined);
        const screen = { open, reopen };

        await reachKnownScreen(screen, {
            reentry: true,
            directReentry: false,
            home,
            settle,
        });
        expect(home).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
        expect(reopen).not.toHaveBeenCalled();
        expect(settle).toHaveBeenLastCalledWith(500);

        vi.clearAllMocks();
        await reachKnownScreen(screen, {
            reentry: true,
            directReentry: true,
            home,
            settle,
        });
        expect(home).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
        expect(reopen).toHaveBeenCalledOnce();
        expect(settle).toHaveBeenLastCalledWith(100);
    });

    it('writes extension measurements in the web sweep record shape', async () => {
        const outDir = mkdtempSync(join(tmpdir(), 'xc-extension-measure-'));
        const measured = {
            vw: 360,
            vh: 600,
            title: 'Home',
            pageScrollX: 0,
            pageScrollY: 12,
            offscreen: [],
            clipped: [],
            unreachable: [],
            xScrollers: [],
            yScrollers: [],
            layout: { expectedGutter: 8 },
            narrow: [],
            overlaps: [],
        };
        const rulings = { borderlessFields: ['input "Amount"'] };
        const buttons = [{ name: 'Send', kind: 'action', shared: true, sizes: ['md'], width: 100, height: 35 }];
        const page = {
            evaluate: vi.fn(async (fn) => {
                if (fn === measureInPage) return measured;
                if (fn === measureRulings) return rulings;
                if (fn === measureButtonSizes) return buttons;
                return 16;
            }),
            screenshot: vi.fn().mockResolvedValue(undefined),
        };

        await recordMeasuredScreen(page, {
            venue: 'extension-popup-360x600',
            outDir,
            n: 3,
            label: 'palette: Send',
            shot: '003-palette-send.png',
            onScreen: async (p) => ({ rulings: await p.evaluate(measureRulings) }),
        });

        const record = JSON.parse(readFileSync(join(outDir, 'results.jsonl'), 'utf8').trim());
        expect(record).toEqual({
            venue: 'extension-popup-360x600',
            n: 3,
            label: 'palette: Send',
            shot: '003-palette-send.png',
            ...measured,
            rootFontPx: 16,
            buttons,
            buttonSizeProblems: ['Send: shared md button is 35px, expected at least 36px'],
            rulings,
        });
        expect(page.evaluate).toHaveBeenNthCalledWith(1, measureInPage, { contrast: false });
        // Call 3 is the shared button measurement every shell now records.
        expect(page.evaluate).toHaveBeenNthCalledWith(3, measureButtonSizes);
        expect(page.evaluate).toHaveBeenNthCalledWith(4, measureRulings);
        expect(page.screenshot).toHaveBeenCalledWith({ path: join(outDir, '003-palette-send.png') });
    });
});
