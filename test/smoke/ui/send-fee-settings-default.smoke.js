// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §44 Fee UX, Step 5: Send starts from the fee saved for its chain
// under settings.fees, through the hook every form with a fee picker uses.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const core = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'core', 'src');
const read = (...path) => readFileSync(join(core, ...path), 'utf8');

const sendSrc = read('shared', 'routes', 'Send.jsx');
const hookSrc = read('shared', 'hooks', 'useFeeChoice.js');
const choiceSrc = read('flows', 'savedFeeChoice.js');

assert.match(sendSrc, /\[feePick, setFeePick\] = useFeeChoice\(chainId/, 'Send starts from the saved choice');
assert.doesNotMatch(sendSrc, /chainFees\.strategy/, 'Send keeps no seed of its own');

assert.match(hookSrc, /savedFeeChoice\(/, 'the hook reads the saved choice');
assert.match(choiceSrc, /resolveFeeConfig\(/, 'a missing entry follows the chain default');
assert.match(
    choiceSrc,
    /settingsCustomToDisplayRate\(resolveFeeUnit\(descriptor\), saved\.customSatsPerKb\)/,
    'the saved rate is shown in the unit the descriptor declares',
);

// A coin-name check here left the registry's own unit unused and misconverted
// custom rates on any chain that declares a per-kB unit under another coin.
for (const source of [sendSrc, hookSrc, choiceSrc]) {
    assert.doesNotMatch(source, /=== 'dogecoin' \? 'DOGE\/kB'/, 'no coin-name fee-unit check');
}

console.log('send-fee-settings-default smoke OK');
