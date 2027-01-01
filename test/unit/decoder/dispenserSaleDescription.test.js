// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Runs the SDK's own describer, so a change to its wording fails here.

import { createRequire } from 'node:module';
import { Psbt } from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import {
    dispenserFindingWords,
    withDispenserSaleDescriptions,
} from '../../../packages/core/src/decoder/dispenser_sale_description.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { withOwnershipDescription } from '../../../packages/core/src/site_request/ownershipDescription.js';

const require = createRequire(import.meta.url);
const { describe: sdkDescribe } = require('xchain-sdk/src/decoder/describe.js');
const { parse: sdkParse } = require('xchain-sdk/src/decoder/parse.js');

const words = (action, params) => {
    const parsed = { action, params };
    return withDispenserSaleDescriptions(sdkDescribe(parsed, { chainId: 'bitcoin' }), parsed);
};
const everything = (decoded) => JSON.stringify(decoded);

const CREATE = {
    VERSION: '0', GIVE_TICK: 'XCHAIN', GIVE_AMOUNT: '1', GIVE_ESCROW: '1', GET_COIN: 'BTC', GET_AMOUNT: '0.00001',
};

describe('withDispenserSaleDescriptions', () => {
    it('says a new dispenser puts tokens up for sale', () => {
        const decoded = words('DISPENSER', CREATE);

        expect(decoded.summary).toMatch(/: put 1 XCHAIN up for sale, 1 XCHAIN for 0\.00001 BTC each$/);
        expect(decoded.details).toContainEqual({ label: 'Amount for sale', value: '1' });
        expect(everything(decoded)).not.toMatch(/lock|escrow/i);
    });

    it('words a token-paid dispenser as the same sale', () => {
        const decoded = words('DISPENSER', { ...CREATE, GET_COIN: '', GET_TICK: 'PEPECASH', GET_AMOUNT: '500' });

        expect(decoded.summary).toMatch(/up for sale, 1 XCHAIN for 500 PEPECASH each$/);
    });

    it('words a refill, a cancel and the amount warnings', () => {
        const refill = words('DISPENSER', { VERSION: '2', DISPENSER_ACTION_INDEX: '7', GIVE_ESCROW: '5' });
        const cancel = words('DISPENSER', { VERSION: '1', DISPENSER_ACTION_INDEX: '7' });
        const empty = words('DISPENSER', { ...CREATE, GIVE_ESCROW: '0' });
        const short = words('DISPENSER', { ...CREATE, GIVE_AMOUNT: '2' });

        expect(refill.details).toContainEqual({ label: 'More for sale', value: '5' });
        expect(cancel.warnings.join(' ')).toContain('returns what is still for sale to the owner');
        expect(empty.warnings).toContain('Amount for sale is not positive.');
        expect(short.warnings).toContain('Less is for sale than one fill, so the dispenser will never dispense.');
        for (const decoded of [refill, cancel, empty, short]) expect(everything(decoded)).not.toMatch(/escrow/i);
    });

    it('words a dispenser inside a batch', () => {
        const parsed = { action: 'BATCH' };
        const inner = sdkDescribe({ action: 'DISPENSER', params: CREATE }, { chainId: 'bitcoin' });
        const decoded = withDispenserSaleDescriptions({
            summary: `Batch of 1 action:\n1. ${inner.summary}`,
            details: [{ label: 'Step 1', value: inner.summary }],
            warnings: [],
        }, parsed);

        expect(everything(decoded)).not.toMatch(/: lock /);
        expect(decoded.summary.split('\n')[1]).toMatch(/^1\. Create dispenser.*: put 1 XCHAIN up for sale/);
    });

    it('leaves a memo that reads like the old words exactly as entered', () => {
        const memo = 'Create dispenser: lock 9 A, give 9 A per 9 B';
        const decoded = words('DISPENSER', { ...CREATE, MEMO: memo });

        expect(decoded.details).toContainEqual({ label: 'Memo', value: memo });
    });

    it('leaves every other action alone', () => {
        const decoded = { summary: 'Lock XCHAIN (minting)', details: [], warnings: [] };

        expect(withDispenserSaleDescriptions(decoded, { action: 'ISSUE' })).toBe(decoded);
        expect(withDispenserSaleDescriptions(null, { action: 'DISPENSER' })).toBeNull();
    });
});

describe('the two places that show the SDK description', () => {
    const wording = /: put 1 XCHAIN up for sale, 1 XCHAIN for 0\.00001 BTC each$/;
    const sdkRegistry = (sdk) => ({ get: () => sdk });
    const describeParsed = (parsed) => sdkDescribe(parsed, { chainId: 'bitcoin' });

    it('words the confirm screen of a composed dispenser', async () => {
        const actionString = 'DISPENSER|0|BTC|XCHAIN|1|0|1|BTC||0.00001';
        const sdk = {
            options: { network: 'bitcoin-regtest' },
            encoder: { createTx: async () => ({ psbt: 'PSBTHEX', encoding: 'OP_RETURN' }) },
            actions: { createAction: () => ({ actionString, action: 'DISPENSER', version: 0 }) },
            wallet: {
                getBitcoinNetwork: () => ({ dustThreshold: 546 }),
                decomposePsbt: () => ({
                    outputs: [{ address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 }],
                }),
            },
            decoder: {
                decodeActionStringFromPsbt: () => ({ ok: true, actionString, pushes: ['action'] }),
                rawDataMatches: (_, rawData) => rawData === null,
                parse: sdkParse,
                describe: describeParsed,
            },
        };

        const composed = await composeActionForConfirm({
            vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
            chainRegistry: { get: () => ({ coin: 'bitcoin', networkKind: 'regtest', adsDonationAddress: 'XXXX' }) },
            sdkRegistry: sdkRegistry(sdk),
            chainId: 'btc',
            actionData: { action: 'DISPENSER', params: CREATE },
            encoderOpts: { pubkey: 'pub' },
            source: 'chg',
            ownAddresses: ['chg'],
        });

        expect(composed.decoded.summary).toMatch(wording);
        expect(everything(composed.decoded)).not.toMatch(/lock|escrow/i);
    });

    it('words the description the extension host answers with', async () => {
        const host = createBackgroundHost({
            vault: {},
            chainRegistry: { get: () => ({ id: 'bitcoin-regtest' }) },
            sdkRegistry: sdkRegistry({ decoder: { describe: describeParsed } }),
            broadcastQueueStorage: null,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });

        const response = await host.handle({
            type: 'action.describe',
            request: { chainId: 'bitcoin-regtest', action: 'DISPENSER', params: CREATE },
        });

        expect(response.result.summary).toMatch(wording);
        expect(everything(response.result)).not.toMatch(/lock|escrow/i);
    });

    it('words the description of a transaction a site asks to have signed', async () => {
        const actionString = 'DISPENSER|0|BTC|XCHAIN|1|0|1|BTC||0.00001';
        const host = createBackgroundHost({
            vault: {},
            chainRegistry: { get: () => ({ id: 'bitcoin-regtest' }) },
            sdkRegistry: sdkRegistry({
                wallet: { decomposePsbt: () => ({ inputs: [], outputs: [] }) },
                decoder: {
                    decodeActionStringFromPsbt: () => ({ ok: true, actionString }),
                    parse: sdkParse,
                    describe: describeParsed,
                },
            }),
            broadcastQueueStorage: null,
            signThrottleStorage: null,
            logConsoleStorage: null,
        });

        const response = await host.handle({
            type: 'psbt.parse',
            request: { chainId: 'bitcoin-regtest', psbtHex: new Psbt().toHex() },
        });

        expect(response.result.action.summary).toMatch(wording);
        expect(everything(response.result.action.details)).not.toMatch(/lock|escrow/i);
    });
});

// The signing screen reads the reworded sentence back to name the price and payee.
describe('the reworded sentence on the signing screen', () => {
    const OUTSIDE = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
    const signed = (actionString) => {
        const parsed = sdkParse(actionString);
        const decoded = withDispenserSaleDescriptions(sdkDescribe(parsed, { chainId: 'bitcoin' }), parsed);
        return withOwnershipDescription(decoded, actionString, { source: 'me', ownAddresses: ['me'] });
    };

    it('keeps the sentence and names an outside payee', () => {
        const { summary } = signed(`DISPENSER|0|BTC|XCHAIN|1|0|1|BTC||0.00001|${OUTSIDE}`);

        expect(summary).toBe(
            `Create dispenser on bitcoin: put 1 XCHAIN up for sale, 1 XCHAIN for 0.00001 BTC each, paid to ${OUTSIDE}`,
        );
    });

    it('names an ownership sale with its chain and price, without the amount warnings', () => {
        const { summary, warnings } = signed('DISPENSER|0|BTC|XCHAIN||1||BTC||0.00001');

        expect(summary).toBe('Sell ownership of XCHAIN for 0.00001 BTC on bitcoin');
        expect(warnings.join(' ')).not.toMatch(/amount is not positive|for sale is not positive/);
    });
});

describe('dispenserFindingWords', () => {
    it('words the dispenser checks and leaves other diagnostics alone', () => {
        expect(dispenserFindingWords('Balance of XCHAIN (0) does not cover the escrow (1).'))
            .toBe('Balance of XCHAIN (0) does not cover the amount for sale (1).');
        expect(dispenserFindingWords('Balance of XCHAIN (0) does not cover the send.'))
            .toBe('Balance of XCHAIN (0) does not cover the send.');
    });
});
