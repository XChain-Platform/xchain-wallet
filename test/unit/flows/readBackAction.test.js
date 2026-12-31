// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import sdkModule from 'xchain-sdk';
import {
    assertReadsAs,
    composeTransferString,
    readActionString,
    shownActionParams,
} from '../../../packages/core/src/flows/readBackAction.js';
import { assertActionWasApproved } from '../../../packages/core/src/flows/verifyBuiltAction.js';

const SDK = sdkModule.XChainSDK || sdkModule.default || sdkModule;
const { actions } = new SDK({ network: 'bitcoin-regtest' });
const TO = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';

describe('composeTransferString', () => {
    it.each([
        ['SEND', { TICK: 'GOLD', AMOUNT: '5', DESTINATION: TO }],
        ['SEND', { TICK: 'gold', AMOUNT: '1.50', DESTINATION: TO, MEMO: 'text' }],
        ['SEND', { TICK: '^12', AMOUNT: '0.00000001', DESTINATION: TO, MEMO: '007' }],
        ['SEND', { TICK: 'GOLD', AMOUNT: '123456789012345678.10', DESTINATION: TO }],
        ...['1e3', '1.5e-7', '2.50E2', '0005', '.5', '5.', '0', '0.0', '100', 5, 0.1].map((AMOUNT) => ['SEND', { TICK: 'GOLD', AMOUNT, DESTINATION: TO }]),
        ['SWEEP', { DESTINATION: TO, BALANCES: '1', OWNERSHIPS: '1', ORDERS: '0', SWAPS: '0', DISPENSERS: '0' }],
        ['SWEEP', { DESTINATION: TO, BALANCES: '0', OWNERSHIPS: '1', ORDERS: '1', SWAPS: '1', DISPENSERS: '1', MEMO: 'text' }],
    ])('gives the string the SDK builds for %s %j', (action, params) => {
        expect(composeTransferString(action, params))
            .toBe(actions.composeActionString({ action, params }, { validate: false }).actionString);
    });
});

describe('assertReadsAs', () => {
    const reads = (string, action, fields) => () => assertReadsAs(readActionString(string), action, fields);

    it.each([
        ['ORDER', { GIVE_TICK: 'btc', GIVE_AMOUNT: '1.0', GET_TICK: 'GOLD', GET_AMOUNT: '5' }],
        ['VOTE', { VERSION: '1', POLL_REF: '9', BALLOT: '0' }],
        ['EXECUTE', { CONTRACT_ACTION_INDEX: '1', METHOD: 'pay', PARAMS: ['one', 2, ''] }],
        ['LIST', { TYPE: '1', ITEM: 'GOLD' }],
    ])('accepts what the SDK rewrites in %s %j', (action, params) => {
        const { actionString } = actions.composeActionString({ action, params }, { validate: false });
        expect(reads(actionString, action, params)).not.toThrow();
    });
});

describe('readActionString and shownActionParams', () => {
    it.each([['no string', undefined], ['an unknown action', 'NONSENSE|0|1'], ['an unknown command', 'BATCH|0|SEND|0|GOLD|5;NONSENSE|0|1']])(
        'refuses %s',
        (_name, string) => { expect(() => readActionString(string)).toThrow(/could not be read/); },
    );

    it('gives a BATCH its commands one by one', () => {
        expect(shownActionParams(readActionString(`BATCH|0|SEND|0|GOLD|5|${TO};DESTROY|0|GOLD|1`))).toEqual({
            VERSION: '0',
            COMMAND: `SEND|0|GOLD|5|${TO};DESTROY|0|GOLD|1`,
            COMMANDS: [
                { action: 'SEND', params: { VERSION: '0', TICK: 'GOLD', AMOUNT: '5', DESTINATION: TO } },
                { action: 'DESTROY', params: { VERSION: '0', TICK: 'GOLD', AMOUNT: '1' } },
            ],
        });
    });
});

describe('assertActionWasApproved', () => {
    const approvedActionString = `SEND|0|BTC|0.0001|${TO}`;
    const params = { TICK: 'BTC', AMOUNT: '0.0001', DESTINATION: TO };
    const check = (actionString, changed = {}) => () => assertActionWasApproved({
        approvedActionString, actionString, actionData: { action: 'SEND', params: { ...params, ...changed } },
    });

    it('accepts the approved string and a payment that carries none', () => {
        expect(check(approvedActionString)).not.toThrow();
        expect(check(null)).not.toThrow();
    });
});
