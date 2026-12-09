// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { batchLegActionNames } from '../../../core/src/registry/actions.js';
import { BETTING_ACTIONS, BETTING_REFUSED_ACTIONS } from '../../../core/src/shared/bettingProtocol.js';

// A family whose surface the build hides (shared/bettingProtocol.js) is not
// in this list, so a site's request for it takes the generic
// UNSUPPORTED_ACTION path, and a BATCH carrying it is refused below.
export const SIGN_ACTION_ENABLED = Object.freeze([
    'ADDRESS',
    'AIRDROP',
    'BATCH',
    ...BETTING_ACTIONS.filter((name) => !BETTING_REFUSED_ACTIONS.includes(name)),
    'BROADCAST',
    'CALLBACK',
    'COINPAY',
    'DEPLOY',
    'DEPOSIT',
    'DESTROY',
    'DISPENSER',
    'DIVIDEND',
    'EXECUTE',
    'FILE',
    'ISSUE',
    'LINK',
    'LIST',
    'MESSAGE',
    'MINT',
    'ORDER',
    'PRICE',
    'SEND',
    'SLEEP',
    'SWAP',
    'SWEEP',
    'VOTE',
    'WITHDRAW',
]);

// Apply each refusal to top-level actions and BATCH legs at the bridge boundary.
export const SIGN_ACTION_REFUSED = Object.freeze({
    COLLECT: 'chain-gated',
    DELEGATE: 'chain-gated',
    STAKE: 'chain-gated',
    UNSTAKE: 'chain-gated',
    XBRIDGE: 'chain-gated',
});

export function refusedBatchLeg(action, params) {
    if (String(action || '').trim().toUpperCase() !== 'BATCH') return null;
    return batchLegActionNames(params).find((name) => Object.hasOwn(SIGN_ACTION_REFUSED, name)
        || BETTING_REFUSED_ACTIONS.includes(name)) ?? null;
}

export function isSignActionEnabled(action) {
    return SIGN_ACTION_ENABLED.includes(action);
}
