// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = resolve(repoRoot, 'tools/i18n/find-inline-strings.mjs');
const fixtureRoot = 'test/fixtures/i18n/screens/finder';
const SWEEP_FILES = Object.freeze(new Set([
    'actionEntries.js',
    'alertCopy.js',
    'approval/adapter.js',
    'approval/SignApproval.jsx',
    'components/BetMarketCard.jsx',
    'components/BetMyBetsPanel.jsx',
    'components/ConfirmActionModal.jsx',
    'dataUrl.js',
    'hooks/useActionForm.js',
    'hooks/useCoinpayObligations.js',
    'hooks/useDocumentTitle.js',
    'hooks/useDropZone.js',
    'hooks/useFormLeaveGuard.js',
    'hooks/useMultipartQuotePreview.js',
    'hooks/useReachability.js',
    'hooks/useResumeFilePick.js',
    'keyboard/shortcuts.js',
    'routes/Home.jsx',
    'routes/ImportWallet.jsx',
    'routes/IssueTokenForm.jsx',
    'routes/LinkForm.jsx',
    'routes/ListCreateForm.jsx',
    'utils/activeNetworkSwitch.js',
    'utils/activeWalletRemoval.js',
    'utils/contactsCsv.js',
    'utils/demoGraduation.js',
    'utils/fetchWithRetry.js',
    'utils/fiatCurrencies.js',
    'utils/issueAdvancedFields.js',
    'utils/requestTimeout.js',
    'utils/wifImportPreview.js',
    'walletAlerts.js',
].map((file) => `packages/core/src/shared/${file}`)));

function hitsOutside(output, allowed) {
    const lines = output.trimEnd().split('\n');
    const total = lines.pop();
    if (!/^Total: \d+$/.test(total)) throw new Error('Finder output has no Total line');
    return lines.map((entry) => {
        const match = entry.match(/^(.*):(\d+) (.*)$/);
        if (!match) throw new Error(`Malformed finder output: ${entry}`);
        return { file: match[1], line: Number(match[2]), text: match[3] };
    }).filter(({ file }) => !allowed.has(file));
}

describe('inline strings outside open sweeps', () => {
    it('keeps shared files outside the open sweeps clear', () => {
        const output = execFileSync(process.execPath, [tool], {
            cwd: repoRoot,
            encoding: 'utf8',
        });
        const unexpected = hitsOutside(output, SWEEP_FILES);
        const details = unexpected
            .map(({ file, line, text }) => `${file}:${line} ${text}`)
            .join('\n');

        expect(unexpected, details).toEqual([]);
    }, 30_000);

    it('detects finder hits outside an allow list', () => {
        const output = execFileSync(process.execPath, [tool, '--under', fixtureRoot], {
            cwd: repoRoot,
            encoding: 'utf8',
        });
        const fixtureHits = hitsOutside(output, SWEEP_FILES);
        const fixtureFiles = new Set([
            `${fixtureRoot}/all-cases.jsx`,
            `${fixtureRoot}/ignored.jsx`,
            `${fixtureRoot}/nested/one.js`,
            `${fixtureRoot}/zero.js`,
        ]);

        expect(fixtureHits.length).toBeGreaterThan(0);
        expect(fixtureHits.every(({ file }) => file.startsWith(`${fixtureRoot}/`))).toBe(true);
        expect(hitsOutside(output, fixtureFiles)).toEqual([]);
        expect(() => hitsOutside('', SWEEP_FILES)).toThrow('Finder output has no Total line');
    });
});
