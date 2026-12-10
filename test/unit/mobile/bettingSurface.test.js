// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface's twins (operator ruling 2026-12-09, App Review
// 2.5.19): the Apple App Store builds swap every module in
// SURFACE_TWINS.betting for its `.hidden` twin. The built bundles are scanned
// by `pnpm test:apple-store`; this pins the twins themselves.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
    SURFACE_LOCALE_KEYS,
    SURFACE_MODULES,
    SURFACE_TWINS,
} from '../../../packages/web/src/surfaces/registry.js';
import {
    dropLocaleModules,
    hiddenLocaleRulesFor,
    renameSharedKeys,
    stripLocaleSource,
    twinPathOf,
} from '../../../packages/web/surfaceBuild.js';
import * as realProtocol from '../../../packages/core/src/shared/bettingProtocol.js';
import * as hiddenProtocol from '../../../packages/core/src/shared/bettingProtocol.hidden.js';
import * as realSurface from '../../../packages/core/src/shared/bettingSurface.js';
import * as hiddenSurface from '../../../packages/core/src/shared/bettingSurface.hidden.js';
import * as realDecoder from '../../../packages/core/src/decoder/bettingDecoder.js';
import * as hiddenDecoder from '../../../packages/core/src/decoder/bettingDecoder.hidden.js';
import { SIGN_ACTION_ENABLED, refusedBatchLeg } from '../../../packages/extension/src/bridge/signActionEnabled.js';
import { COMMON_ACTIONS, isActionDataOfferedInBuild, isActionOfferedInBuild } from '../../../packages/core/src/registry/actions.js';

const here = dirname(fileURLToPath(import.meta.url));
const packagesRoot = join(here, '..', '..', '..', 'packages');

/** Twins whose real module only adds methods to a barrel through `export *`. */
const METHOD_MODULES = Object.freeze([
    'core/src/flows/bettingFlows.js',
    'web/src/bettingMessaging.js',
    'desktop/renderer/bettingMessaging.js',
]);

describe('the betting twins', () => {
    for (const twin of SURFACE_TWINS.betting) {
        const real = join(packagesRoot, twin);
        const hidden = twinPathOf(real);

        if (METHOD_MODULES.includes(twin)) {
            // Re-exported through `export *`, so the twin adds no method at
            // all and the messaging object or flows barrel simply lacks them.
            it(`${twin}'s twin exports nothing`, async () => {
                const [a, b] = await Promise.all([import(real), import(hidden)]);
                expect(Object.keys(a).length).toBeGreaterThan(0);
                expect(Object.keys(b)).toEqual([]);
            });
        } else {
            it(`${twin} and its twin export the same names`, async () => {
                const [a, b] = await Promise.all([import(real), import(hidden)]);
                expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
            });
        }

        it(`${twin}'s twin imports nothing`, () => {
            const src = readFileSync(hidden, 'utf8');
            expect(src).not.toMatch(/^\s*import\s/m);
            expect(src).not.toMatch(/\bimport\s*\(/);
            expect(src).not.toMatch(/\brequire\s*\(/);
        });
    }

    it('names every betting route module as a surface module', () => {
        for (const mod of ['shared/routes/BetFeedsList.jsx', 'shared/routes/BetFeedDetail.jsx', 'shared/routes/CreateBetFeedForm.jsx', 'shared/routes/OracleConsole.jsx', 'flows/betActions.js']) {
            expect(SURFACE_MODULES.betting).toContain(mod);
        }
    });
});

describe('the protocol twin', () => {
    it('signs, offers and labels BET in a build with the surface', () => {
        expect(realProtocol.BETTING_ACTIONS).toEqual(['BET']);
        expect(realProtocol.BETTING_REFUSED_ACTIONS).toEqual([]);
        expect(SIGN_ACTION_ENABLED).toContain('BET');
        expect(COMMON_ACTIONS).toContain('BET');
        expect(isActionOfferedInBuild('BET')).toBe(true);
        expect(refusedBatchLeg('BATCH', { COMMAND: 'BET|2|1|1|5' })).toBeNull();
        expect(realDecoder.decodeBettingAction('BET', { version: '2', amount: '5', outcome: '1', feedActionIndex: '9' }, '', {
            str: String,
            isPositiveDecimal: () => true,
        }).summary).toBe('Buy 5 of outcome 1 in market 9');
    });

    it('refuses BET and carries none of its copy in a build without it', () => {
        expect(hiddenProtocol.BETTING_ACTIONS).toEqual([]);
        expect(hiddenProtocol.BETTING_REFUSED_ACTIONS).toEqual(['BET']);
        expect(hiddenProtocol.BETTING_HOST_ROUTES_ENABLED).toBe(false);
        expect(hiddenDecoder.decodeBettingAction()).toBeNull();
        expect(realDecoder.decodeBettingAction('SEND', {}, '', { str: String, isPositiveDecimal: () => true })).toBeNull();
        expect(hiddenSurface.bettingActionLabels()).toEqual({});
        expect(Object.keys(realSurface.bettingActionLabels((key, vars, fallback) => fallback))).toEqual(['BET', 'BET_EXPIRE', 'BET_EDIT']);
        expect(hiddenProtocol.bettingConfirmKinds()).toEqual({});
        expect(hiddenProtocol.bettingWarningIds('BET', '0')).toEqual([]);
        const src = readFileSync(join(packagesRoot, 'core/src/shared/bettingProtocol.hidden.js'), 'utf8')
            .replace(/^\s*\/\/.*$/gm, '');
        expect(src).not.toMatch(/predict|parimutuel|wager|market/i);
    });

    it('lets the advanced composer refuse BET and a BATCH carrying it when the surface is hidden', () => {
        // The build-time list decides; with the real twin nothing is refused.
        expect(isActionDataOfferedInBuild({ action: 'BATCH', params: { COMMAND: 'SEND|1;BET|2|1' } })).toBe(true);
        expect(isActionDataOfferedInBuild({ action: 'BATCH', params: { COMMAND: 'ORDER|1' } }, { hasDexSurface: false })).toBe(false);
    });
});

describe('the locale strip', () => {
    const rules = hiddenLocaleRulesFor('apple-store');

    it('applies only to the Apple App Store profile', () => {
        expect(hiddenLocaleRulesFor('store').prefixes).toEqual([]);
        expect(hiddenLocaleRulesFor('default').modules).toEqual([]);
        expect(rules.modules).toEqual(SURFACE_LOCALE_KEYS.betting.modules);
    });

    it('drops betting entries, keeps shared ones, and renames them out of the namespace', () => {
        const src = [
            'const messages = {',
            "    'walletMenu.row.betting': 'Prediction markets',",
            "    'screen.BetFeedsList.title':",
            "        'Markets',",
            "    'screen.CreateBetFeedForm.chooseAllowList': 'Choose allow list',",
            "    'send.title': 'Send',",
            '};',
        ].join('\n');
        const { code, dropped } = stripLocaleSource(src, rules);
        expect(dropped).toEqual(['walletMenu.row.betting', 'screen.BetFeedsList.title']);
        expect(code).toContain("'send.title'");
        expect(renameSharedKeys(code, rules)).toContain("'screen.sharedFormCopy.chooseAllowList'");
        expect(renameSharedKeys("t('components.betMarketCard.noBets')", rules)).toBe("t('components.questionCardCopy.empty')");
    });

    it('drops a betting-only locale module from both index shapes', () => {
        const explicit = "import batch from './batch.js';\nimport betCreate from './betCreate.js';\nconst m = {\n    ...batch,\n    ...betCreate,\n};\n";
        expect(dropLocaleModules(explicit, rules)).toBe("import batch from './batch.js';\nconst m = {\n    ...batch,\n};\n");
        const globbed = "const modules = import.meta.glob(\n    ['./*.js', '!./index.js'],\n);\n";
        expect(dropLocaleModules(globbed, rules)).toContain("['./*.js', '!./index.js', '!./betCreate.js']");
    });
});
