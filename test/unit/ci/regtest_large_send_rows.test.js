// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SEND_LIST_PAGE_SIZE } from '../../../packages/core/src/flows/largeMultiSend/reviewSendList.js';
import { legsThatFit, sendBatchCapacity } from '../../../packages/core/src/flows/sendBatchCapacity.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const MAX_CI_ROWS = 200;
const ci = readFileSync(join(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf8');
const spec = readFileSync(join(
    process.cwd(), 'test', 'e2e', 'tests', 'large-multisend', 'large-multisend.regtest.spec.js',
), 'utf8');

// Read only the job-level env, which every step of the regtest job inherits.
function regtestJobEnv() {
    const job = ci.split(/^ {2}(?=[\w-]+:\s*$)/m).find((part) => part.startsWith('e2e-regtest:'));
    expect(job, 'ci.yml has no e2e-regtest job').toBeTruthy();
    const env = job.match(/^ {4}env:\s*\n((?: {6,}.*\n)+)/m);
    expect(env, 'the e2e-regtest job has no env block').not.toBeNull();
    return env[1];
}

function ciRows() {
    const row = regtestJobEnv().match(/^ {6}XC_LARGE_MULTISEND_ROWS: ['"]?(\d+)['"]?\s*$/m);
    expect(row, 'the e2e-regtest job does not size the large send').not.toBeNull();
    return Number(row[1]);
}

describe('regtest large send size', () => {
    it('keeps the shared venue run at 200 rows or fewer', () => {
        expect(ciRows()).toBeLessThanOrEqual(MAX_CI_ROWS);
    });

    it('still needs a second review page and more than one plain data action', () => {
        const rows = ciRows();
        const legs = Array.from({ length: MAX_CI_ROWS }, (_unused, index) => ({
            to: `bcrt1q${'q'.repeat(38)}`,
            tick: 'XCHAIN',
            amount: String((index % 97) + 1),
        }));
        const capacity = sendBatchCapacity({
            chain: defaultRegistry().get('bitcoin-regtest'), signerSupportsEnvelope: false,
        });
        expect(rows).toBeGreaterThan(SEND_LIST_PAGE_SIZE);
        expect(rows).toBeGreaterThan(legsThatFit(legs, capacity));
    });

    it('keeps the 2,000-row default for runs that set no size', () => {
        expect(spec).toMatch(/process\.env\.XC_LARGE_MULTISEND_ROWS \|\| 2_000\)/);
    });

    it('names the configured row count in the test and step titles', () => {
        const titles = [...spec.matchAll(/\btest(?:\.step)?\(\s*(['"`])(.*?)\1/g)].map((match) => match[2]);
        expect(titles.length).toBeGreaterThan(1);
        expect(titles.filter((title) => /2,?000/.test(title))).toEqual([]);
        expect(titles.filter((title) => title.includes('${ROWS_TEXT}'))).toHaveLength(2);
    });

    it('matches row counts against their own labels, not any text on the screen', () => {
        expect(spec.match(/toContainText\((?:ROWS_TEXT|\(ROW_COUNT \+ 1\)).*/g) ?? []).toEqual([]);
    });
});
