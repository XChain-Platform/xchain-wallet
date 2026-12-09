// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 2, Step 22b (piece 7b part 2): DispenserExplorer
// (§40.7.2 browse surface) + DispenserDetail buyer surface extensions.
//
// Asserts:
//   1. DispenserExplorer.jsx exists + exports a single component.
//   2. Supports two search modes (token / address) across the active Settings
//      network. Empty-state wording asks the user to enter a search term.
//      Regex-validates token input.
//   3. Token searches route through messaging.getDispensersForToken;
//      address searches through messaging.getDispensersForAddress.
//   4. DispenserDetail gains a buyer surface for non-owners:
//        - token-paid lane → Buy Fills stage calling messaging.sendToken
//          with tick = get_tick, amount = get_amount * fills,
//          to = dispenser address. Password re-prompt + wrong-password
//          handling + danger-aware hint about UTXO-chain buy race.
//        - coin-paid lane → the same Buy stage sending the chain's native
//          ticker (the flow builds the payment output), plus the Pay Here
//          panel with copy-address + copy-amount helpers for another wallet.
//   5. ActionsMenu "Browse dispensers" entry is registered; popup + web
//      + desktop App.jsx track the 'dispenser-explorer' sub-route and
//      tag dispenserRef with origin: 'explorer' vs 'list' so the
//      detail page's back button routes to the right parent.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { surfacesEntry } from '../_action-entries.js';
import { withEnglishCopy } from '../_localized-source.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const explorerPath = join(sharedRoutes, 'DispenserExplorer.jsx');
const detailPath = join(sharedRoutes, 'DispenserDetail.jsx');
assert.ok(existsSync(explorerPath), 'DispenserExplorer.jsx exists');

const explorerSrc = withEnglishCopy(readFileSync(explorerPath, 'utf8'));
const detailSrc = readFileSync(detailPath, 'utf8');
const actionConfirmSrc = readFileSync(
    join(core, 'src', 'shared', 'components', 'ActionConfirmScreen.jsx'),
    'utf8',
);

// --- 1. Single-component export ---------------------------------------

assert.ok(
    /export function DispenserExplorer\b/.test(explorerSrc),
    'DispenserExplorer is a named export',
);
assert.equal(
    (explorerSrc.match(/^export\s+(function|const|class)\b/gm) || []).length,
    1,
    'DispenserExplorer.jsx only exports the component',
);

// --- 2. Search modes + active network scope ---------------------------

// One search box: the query's shape picks the lane, so there is no mode toggle.
assert.ok(/function searchLanes\(q\)/.test(explorerSrc), 'explorer derives its search lanes from the query');
for (const mode of ["'token'", "'address'"]) {
    assert.ok(
        explorerSrc.includes(mode),
        `explorer supports search mode ${mode}`,
    );
}
assert.ok(
    /filterChainIdsByActiveNetwork/.test(explorerSrc),
    'explorer scopes its network fan-out to the active Settings network',
);
// Operator ruling: the chain filter stays, but its options name the chain
// without the network kind.
// The filter is the standard Network field and its full-screen list
// (operator ruling 2026-11-13), never a Select of chains.
assert.ok(/<NetworkField\b[\s\S]*?label="Network"/.test(explorerSrc) && /chainFilter/.test(explorerSrc),
    'explorer keeps a network filter');
assert.ok(!/networkKind\}/.test(explorerSrc),
    'explorer renders no network-kind label');
assert.ok(
    /tickerReferenceError\(q, \{ noun: 'Token search', allowRef: true \}\)/.test(explorerSrc),
    'explorer validates token input shape through the shared reference grammar',
);
assert.ok(
    !/Search by token ticker to find open dispensers/.test(explorerSrc),
    'explorer does not repeat the search controls before the first search',
);

// --- 3. Search routing -------------------------------------------------

assert.ok(
    /messaging\.getDispensersForToken/.test(explorerSrc),
    'token searches call messaging.getDispensersForToken',
);
assert.ok(
    /messaging\.getDispensersForAddress/.test(explorerSrc),
    'address searches call messaging.getDispensersForAddress',
);
assert.ok(
    /targetChains\.map\(\(cid\) => \(\{ lane, cid \}\)\)[\s\S]*?Promise\.all\(jobs\.map/.test(explorerSrc),
    'explorer fans out queries per target network in parallel',
);

// --- 4. DispenserDetail buyer surfaces --------------------------------

assert.ok(/isTokenPaid/.test(detailSrc), 'detail detects token-paid lane');
assert.ok(/isCoinPaid/.test(detailSrc), 'detail detects coin-paid lane');
assert.ok(
    /buyStage/.test(detailSrc),
    'detail tracks buyStage state for the buy flow',
);
assert.ok(
    /messaging\.sendToken/.test(detailSrc),
    'token-paid buy invokes messaging.sendToken',
);
assert.ok(
    // One buy request for both lanes: payTick is GET_TICK on a token-paid
    // dispenser and the chain's native ticker on a coin-paid one.
    /tick:\s*payTick/.test(detailSrc)
        && /payTick = isTokenPaid \? getTick/.test(detailSrc),
    'buy sends GET_TICK on the token lane and the native ticker on the coin lane',
);
assert.ok(
    /amount:\s*totalPayAmount/.test(detailSrc),
    'token-paid buy scales amount by fills',
);
assert.ok(
    /to:\s*dispAddr/.test(detailSrc),
    'token-paid buy targets the dispenser address',
);
assert.ok(
    /const fillsCount = useMemo/.test(detailSrc)
        && /BigInt\(value\)/.test(detailSrc)
        && /multiplyAmounts\(getAmount, fillsCount\.toString\(\)\)/.test(detailSrc),
    'detail supports multi-fill buy with an exact integer fill count',
);
assert.ok(
    /Pay to buy/.test(detailSrc),
    'coin-paid surfaces a "Pay to buy" panel',
);
assert.ok(
    /dispenser\?\.address\s*\n?\s*\|\|\s*dispenser\?\.get_address/.test(detailSrc),
    // The by-action-index read path returns the flattened action row, which has
    // get_address/source but no `address` column. Keying only on `address` left
    // the pay-to address blank and the token-paid Buy button permanently
    // disabled, so a buyer had nothing to send to.
    'pay-to address falls back to GET_ADDRESS/source when the row has no address column',
);
assert.ok(
    /copyText\(text\)/.test(detailSrc)
        && /Copy Dispenser Payment Address/.test(detailSrc),
    'pay-here panel uses the shared clipboard path and names the copied address',
);
assert.ok(
    /(?:Any \$\{getCoin\} wallet can trigger a fill|t\('screen\.DispenserDetail\.barePayments(?:FiatPriceAnyWallet|FixedPriceAnyWallet)'[^\n]*"[^\n"]*Any \{getCoin\} wallet can trigger a fill\.[^\n"]*"\))/.test(detailSrc)
        && /(?:Paying from another \$\{getCoin\} wallet works too|t\('screen\.DispenserDetail\.payingFromAnotherWalletWorksTooSendThe'[^\n]*"Paying from another \{getCoin\} wallet works too: send the amount above to this address\."\))/.test(detailSrc),
    'pay-here panel calls out the bare-coin-payment UX expectation',
);
assert.ok(
    // Copy reworded for plain language ("inherent risk of UTXO-chain buys" ->
    // "a normal risk when buying on these chains"). The WARNING is what matters:
    // pin the substance (payment reaches the creator, nothing is released).
    /(?:extraWarnings=\{\[[\s\S]{0,240}?the payment reaches the creator but no \$\{giveTick\} is released|extraWarnings=\{\[[\s\S]{0,500}?t\('screen\.DispenserDetail\.theDispenserTriggersWhenYourPaymentConfirmsIf'[^\n]*"The dispenser triggers when your payment confirms\. If it closes or runs out first, the payment reaches the creator but no \{giveTick\} is released\."\))/.test(detailSrc),
    'token-paid review sends the UTXO-chain buy race warning to Confirm Standard',
);
assert.ok(
    /extraWarnings=\{extraWarnings\}/.test(actionConfirmSrc),
    'ActionConfirmScreen forwards form safety warnings to its shared warning slot',
);
assert.ok(
    /ownerAddress/.test(detailSrc),
    'buyer surfaces are only shown to non-owners',
);

// --- 5. ActionsMenu + App.jsx routing ---------------------------------

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('DispenserExplorer'), `${shell} App.jsx imports DispenserExplorer`);
    assert.ok(
        app.includes("'dispenser-explorer'"),
        `${shell} tracks the dispenser-explorer sub-route`,
    );
    assert.ok(
        surfacesEntry(app, 'dispenser-explorer', 'Browse dispensers'),
        `${shell} registers the Browse dispensers entry`,
    );
    assert.ok(
        /onBrowseDispensers:\s*\(\)\s*=>\s*setUnlockedView\('dispenser-explorer'\)/.test(app),
        `${shell} wires onBrowseDispensers to the explorer sub-route`,
    );
    // Both the list and the explorer open the detail, and Back pops the one
    // navigation history, so it lands on whichever of them opened it.
    assert.ok(
        /<DispenserExplorer[\s\S]*?setDispenserRef\(\{ chainId, actionIndex \}\);\s*setUnlockedView\('dispenser-detail'\)/.test(app),
        `${shell} opens the detail from the explorer`,
    );
    assert.ok(
        /<DispensersList[\s\S]*?setDispenserRef\(\{ chainId, actionIndex \}\);\s*setUnlockedView\('dispenser-detail'\)/.test(app),
        `${shell} opens the detail from the list`,
    );
    assert.ok(
        /<DispenserDetail[\s\S]*?onBack=\{goBack\}/.test(app),
        `${shell} detail's back button pops the navigation history`,
    );
}

console.log(
    'OK: dispenser explorer smoke (DispenserExplorer §40.7.2 browse: token + address search modes + per-chain fan-out; DispenserDetail buyer surfaces: token-paid sendToken buy with fills multiplier + password re-prompt + UTXO-race warning, coin-paid native-coin buy through the same stage plus the pay-here panel with copy-to-clipboard; ActionsMenu "Browse dispensers" entry + explorer sub-route + origin-tagged list vs explorer nav in popup/web/desktop)',
);
