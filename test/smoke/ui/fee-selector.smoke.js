// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §44 Fee UX, Step 1: FeeSelector primitive.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

const cmp = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'ui', 'FeeSelector.jsx'),
    'utf8',
);
const css = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'ui', 'FeeSelector.module.css'),
    'utf8',
);
const indexJs = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'ui', 'index.js'),
    'utf8',
);
const sendMessages = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'send.js'),
    'utf8',
);
const uiMessages = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'ui.js'),
    'utf8',
);

// --- public API --------------------------------------------------------

assert.match(cmp, /export function FeeSelector/, 'named export');
assert.match(
    indexJs,
    /export \{ FeeSelector \} from '\.\/FeeSelector\.jsx'/,
    'ui/index re-exports FeeSelector',
);

// --- slider control ----------------------------------------------------
// The fee picker is a range slider with discrete Low / Normal / Fast /
// Custom stops (chosen over a radiogroup; it is a11y-valid via a labelled
// range input + aria-valuetext that announces the active tier).

assert.match(cmp, /type="range"/, 'fee control is a range slider');
assert.match(cmp, /aria-label=\{t\('send\.networkFee'\)\}/, 'slider uses the network-fee label');
assert.match(sendMessages, /'send\.networkFee': 'Network fee'/, 'slider label resolves to "Network fee"');
assert.match(cmp, /aria-valuetext=/, 'slider announces the active tier via aria-valuetext');
assert.match(cmp, /aria-label=\{speedLabel\(s\)\}/, 'each discrete tick is labelled by speed');
assert.match(cmp, /aria-label=\{t\('ui\.feeSelector\.customFeeRate'/, 'custom rate input labelled');

// --- presets render from `tiers` prop ----------------------------------

assert.match(cmp, /TIER_SPEEDS = \['low', 'normal', 'fast'\]/, 'three preset tiers');
assert.match(cmp, /tiers\[speed\]/, 'tier estimates read from the tiers prop');

// --- selection wiring --------------------------------------------------

assert.match(
    cmp,
    /onChange\(\{ mode: speed \}\)/,
    'tier pick writes mode',
);
assert.match(
    cmp,
    /onChange\(\{ mode: 'custom', customRate: seedCustomRate\(\) \}\)/,
    'landing on Custom seeds a starting rate',
);
assert.match(
    cmp,
    /onChange\(\{ mode: 'custom', customRate: Number\.isFinite\(n\) \? n : 0 \}\)/,
    'custom rate change writes back',
);

// --- click-to-edit readout (exact fee + rate) --------------------------
// Clicking the fee amount opens an exact-fee input; the typed fee is
// converted to the equivalent rate so onChange keeps the
// { mode: 'custom', customRate } contract. Clicking the tier rate jumps
// to Custom seeded with that tier's rate. Both gated on allowCustom.

assert.match(cmp, /const feeToDisplayRate = /, 'exact fee converts to a display rate');
assert.match(
    cmp,
    /const customRate = Number\.isFinite\(n\) && n >= 0 \? feeToDisplayRate\(n\) : 0/,
    'fee edit derives the custom rate',
);
assert.match(
    cmp,
    /onChange\(\{\s*mode: 'custom',\s*customRate,/,
    'fee edit emits custom mode with the derived rate',
);
assert.match(
    cmp,
    /customRate: activeEstimate\?\.rateValue \?\? seedCustomRate\(\)/,
    'rate click enters Custom seeded with the active tier rate',
);
assert.match(cmp, /aria-label=\{t\('ui\.feeSelector\.editExactFeeAmount'\)\}/, 'fee figure uses the edit label');
assert.match(uiMessages, /'ui\.feeSelector\.editExactFeeAmount': 'Edit exact fee amount'/, 'fee figure is an accessible edit button');
assert.match(cmp, /aria-label=\{t\('ui\.feeSelector\.editFeeRate'/, 'rate figure is an accessible edit button');
assert.match(
    cmp,
    /if \(disabled \|\| !allowCustom\) return;/,
    'edit affordances are gated on allowCustom',
);
assert.match(
    cmp,
    /aria-label=\{\(coinTicker \? t\('ui\.feeSelector\.networkFeeAmountTicker'/,
    'exact-fee input is labelled',
);

// --- empty state -------------------------------------------------------

assert.match(cmp, /resolveFeeUnit\(chainRegistry\.get\(chainId\)\)/, 'empty state resolves the chain fee unit');
assert.match(cmp, /const opensOnCustom = noEstimate && Boolean\(chainId\)/, 'empty state requires a selected chain');
assert.match(cmp, /if \(opensOnCustom && value\?\.mode !== 'custom'\)/, 'empty state selects Custom once');

// --- contextual help (§37 / G122 InfoTip) ------------------------------

// Anchor on the InfoTip's actual help-copy key and its English value rather than
// its `aria` string, which can be renamed without changing this behavior.
assert.match(
    cmp,
    /<InfoTip[\s\S]{0,160}?label=\{t\('ui\.feeSelector\.pickHowFastThisTransaction'\)\}/,
    'fee selector carries the fee-priority InfoTip',
);
assert.match(
    uiMessages,
    /'ui\.feeSelector\.pickHowFastThisTransaction':\s*\n\s*'Pick how fast this transaction confirms\./,
    'fee-priority InfoTip key resolves to its help copy',
);

// --- CSS hooks ---------------------------------------------------------

for (const cls of ['wrap', 'label', 'sliderBlock', 'slider', 'sliderTicks', 'sliderTick', 'sliderTickActive', 'sliderReadout', 'customRow', 'customInput', 'customUnit', 'placeholder', 'readoutEdit', 'feeInput']) {
    assert.match(css, new RegExp(`\\.${cls}\\b`), `CSS hook .${cls}`);
}

// The full-width slider drops the browser's range-input side margin so it
// ends at the page gutter, not 2px past it.
assert.match(css, /\.slider \{[^}]*margin-inline: 0;/, 'slider has no side margin');

console.log('fee-selector smoke OK');
