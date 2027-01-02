// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: the readers the approval window uses for the action string and for the
// outputs of a transaction.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { conservativeTransactionBytes } from '../../../packages/core/src/flows/feeSizeEstimate.js';
import {
    CANNOT_CHECK_FEE, FEE_EXCEEDS_CAP, coSignFeeRefusal, readCoSignCoins,
} from '../../../packages/core/src/flows/coSignCoinFlow.js';
import { dataOutputsNeeded } from '../../../packages/core/src/flows/psbtCarrierOutput.js';
import { readActionString } from '../../../packages/core/src/flows/readBackAction.js';
import { isServiceFeeOutput, unexplainedScriptOutput } from '../../../packages/core/src/shared/approval/psbtOutputCheck.js';
import { describePolicyReason } from '../../../packages/core/src/shared/components/coSignPolicyReasons.js';
import { namesEveryBatchStep, withOwnershipDescription } from '../../../packages/core/src/site_request/ownershipDescription.js';
import { SIGNED_FIELD_FORMATS, readSignedActions } from '../../../packages/core/src/site_request/signedActionFields.js';
import { YES_NO_FIELDS, unclearFlagInActionString } from '../../../packages/core/src/site_request/yesNoFields.js';

const sdkRequire = createRequire(createRequire(import.meta.url).resolve('../../../node_modules/xchain-sdk/package.json'));
const formatsModule = sdkRequire('./src/protocol/formats.js');
const { XChainSDK } = sdkRequire('xchain-sdk');
const FORMATS = [formatsModule, ...Object.values(formatsModule)].find((value) => value?.DISPENSER?.[0]);
const YES_NO_NAME = /^(?:LOCK_\w+|GIVE_OWNERSHIP|GET_OWNERSHIP|BALANCES|OWNERSHIPS|ORDERS|SWAPS|DISPENSERS|UNBIND|REQUIRE_MEMO)$/;

describe('the formats the wallet reads', () => {
    it('are the formats of the installed SDK', () => {
        for (const [action, versions] of Object.entries(SIGNED_FIELD_FORMATS)) {
            for (const [version, format] of Object.entries(versions)) expect(FORMATS[action][version]).toBe(format);
        }
    });

    it('cover every yes/no and ownership field the installed SDK has', () => {
        for (const [action, versions] of Object.entries(FORMATS)) {
            for (const [version, format] of Object.entries(versions)) {
                const names = String(format).split('|');
                const flags = names.filter((name) => YES_NO_NAME.test(name));
                if (flags.length === 0 && !names.includes('TRANSFER')) continue;
                expect(SIGNED_FIELD_FORMATS[action]?.[version], `${action} v${version}`).toBe(format);
                for (const flag of flags) expect(YES_NO_FIELDS[action]).toContain(flag);
            }
        }
    });

    it('are read as the approval screen reads the same string', () => {
        for (const [action, versions] of Object.entries(SIGNED_FIELD_FORMATS)) {
            for (const [version, format] of Object.entries(versions)) {
                const names = format.split('|').slice(1).map((name) => name.replace('...', ''));
                const actionString = [action, version, ...names.map((name, index) => `v${index}`)].join('|');
                const { params } = readActionString(actionString);
                expect(readSignedActions(actionString).actions).toEqual([
                    { action, version: Number(version), fields: Object.fromEntries(names.map((name) => [name, params[name]])) },
                ]);
                const batch = readActionString(`BATCH|0|SEND|0|GOLD|1|x;${actionString}`).commands[1];
                expect(readSignedActions(`BATCH|0|SEND|0|GOLD|1|x;${actionString}`).actions[1].fields).toMatchObject(
                    Object.fromEntries(names.map((name) => [name, batch.params[name]])),
                );
            }
        }
    });

    it('take the version, the short action name and an ISSUE without a version as the network does', () => {
        expect(readSignedActions('issue|0|GOLD|1').actions[0]).toMatchObject({ action: 'ISSUE', version: 0, fields: { MAX_SUPPLY: '1' } });
        for (const [short, name] of [['ADDR', 'ADDRESS'], ['TRANSFER', 'SEND'], ['DROP', 'AIRDROP'], ['CAST', 'BROADCAST'], ['MSG', 'MESSAGE']]) {
            expect(readSignedActions(`${short}|0`).actions[0].action).toBe(name);
            expect(readActionString(`${short}|0|x|x|x|x`).action).toBe(name);
        }
        expect(readSignedActions('ISSUE|GOLD|1').actions[0].fields).toMatchObject({ TICK: 'GOLD', MAX_SUPPLY: '1' });
        expect(unclearFlagInActionString('SWEEP|0|x|1||0')).toBeNull();
        expect(unclearFlagInActionString(null)).toBeNull();
    });
});

describe('the ownership sentence', () => {
    const say = (actionString, decoded = { summary: '', details: [], warnings: [] }) => withOwnershipDescription(decoded, actionString).summary;

    it.each([
        ['DISPENSER|0|BTC|GOLD||1||BTC|SILVER|5', 'Sell ownership of GOLD for 5 SILVER'],
        ['DISPENSER|0|BTC|GOLD||1||BTC||||USD|25', 'Sell ownership of GOLD for 25 USD'],
        ['DISPENSER|0|BTC|GOLD||1||BTC||||USD||addr', 'Sell ownership of GOLD for an oracle-priced USD amount'],
        ['ISSUE|0|GOLD|1000|||||addr', 'Transfer ownership of GOLD to addr, with max supply 1,000'],
        ['DISPENSER|0|BTC|GOLD||1||BTC||5|addr', 'Sell ownership of GOLD for 5 BTC, paid to addr'],
        ['DISPENSER|0|BTC|GOLD|1||10|BTC||5|addr', 'Create dispenser, paid to addr'],
        [`ISSUE|0|${'G'.repeat(250)}||||||addr`, `Transfer ownership of ${'G'.repeat(250)} to addr`],
    ])('reads %s', (actionString, sentence) => {
        expect(say(actionString)).toBe(sentence);
    });

    it('keeps the name and the amount the described sentence resolved', () => {
        const decoded = { summary: 'Create dispenser on Bitcoin: put ? GOLD up for sale, ? GOLD for 1,000 SILVER each', details: [], warnings: ['w'] };
        expect(withOwnershipDescription(decoded, 'DISPENSER|0|BTC|^12||1||BTC|SILVER|1000')).toEqual({
            ...decoded, summary: 'Sell ownership of GOLD for 1,000 SILVER on Bitcoin',
        });
    });

    it('stands inside the numbered step it belongs to', () => {
        const steps = ['Configure token GOLD on Bitcoin', 'Send 1 SILVER to addr on Bitcoin'];
        const decoded = {
            summary: `Batch of 2 actions on Bitcoin:\n1. ${steps[0]}\n2. ${steps[1]}`,
            details: steps.map((value, index) => ({ label: `Step ${index + 1}`, value })),
            warnings: [],
        };
        const sentence = 'Transfer ownership of GOLD to addr and change its settings on Bitcoin';
        expect(withOwnershipDescription(decoded, 'BATCH|0|ISSUE|0|GOLD||||text||addr;SEND|0|SILVER|1|addr')).toEqual({
            summary: `Batch of 2 actions on Bitcoin:\n1. ${sentence}\n2. ${steps[1]}`,
            details: [{ label: 'Step 1', value: sentence }, { label: 'Step 2', value: steps[1] }],
            warnings: [],
        });
    });

    it('names an ISSUE that leaves the token with its issuer by what it does', () => {
        const at = (summary, actionString) => withOwnershipDescription({ summary, details: [], warnings: [] }, actionString, { source: 'addr' }).summary;
        expect(at('Transfer ownership of GOLD to addr on Bitcoin', 'ISSUE|0|GOLD||||||addr')).toBe('Keep ownership of GOLD at your own address on Bitcoin');
        expect(at('Create token GOLD with max supply 10 on Bitcoin', 'ISSUE|0|GOLD|10|||||addr')).toBe('Create token GOLD with max supply 10 on Bitcoin');
    });

    it('drops an amount warning only when every dispenser it can be about is an ownership sale', () => {
        const warnings = ['Per-fill amount is not positive.', 'Amount for sale is not positive.', 'other'];
        const left = (actionString) => withOwnershipDescription({ summary: '', details: [], warnings }, actionString).warnings;
        const sale = 'DISPENSER|0|BTC|GOLD||1||BTC||5';
        expect(left(sale)).toEqual(['other']);
        expect(left(`BATCH|0|${sale};DISPENSER|0|BTC|GOLD|1||10|BTC||5`)).toEqual(['other']);
        expect(left(`BATCH|0|${sale};DISPENSER|0|BTC|GOLD|||10|BTC||5`)).toEqual([warnings[0], 'other']);
        expect(left('DISPENSER|0|BTC|GOLD|0||0|BTC||5')).toEqual(warnings);
    });

    it('leaves every other description as it is', () => {
        const decoded = { summary: 'Send 1 GOLD', details: [], warnings: [] };
        for (const text of ['SEND|0|GOLD|1|addr', 'ISSUE|0|GOLD|1000', 'DISPENSER|0|BTC|GOLD|1|0|10|BTC||1', 'BATCH|0|SEND|0|GOLD|1|addr', undefined]) {
            expect(withOwnershipDescription(decoded, text)).toBe(decoded);
        }
        expect(withOwnershipDescription(null, 'SEND|0|GOLD|1|addr')).toBeNull();
    });
});

describe('the steps of a BATCH', () => {
    const rows = (...values) => ({ details: values.map((value, index) => ({ label: `Step ${index + 1}`, value })) });
    const batch = 'BATCH|0|SEND|0|GOLD|1|addr;SWEEP|0|addr';

    it('are named when the description has one readable row for each', () => {
        expect(namesEveryBatchStep(rows('Send', 'Sweep'), batch)).toBe(true);
        for (const decoded of [
            null, rows(), rows('Send'), rows('Send', ''), rows('Send', 'Sweep', 'Send'), rows('Send', 'Unknown command'),
            rows('Send', 'Command 2 could not be decoded (EMPTY)'), { details: [{ label: 'Step 2', value: 'Sweep' }, { label: 'Step 1', value: 'Send' }] },
        ]) expect(namesEveryBatchStep(decoded, batch)).toBe(false);
        expect(namesEveryBatchStep(rows(), 'BATCH|0|')).toBe(false);
    });
});

describe('the outputs of a transaction beside its action', () => {
    const key = (byte) => `21${byte.repeat(33)}`;
    const data = { address: null, value: 786, scriptPubKeyHex: `51${key('02')}${key('03')}${key('02')}53ae` };
    const action = { carrier: 'MULTISIGN', carrierOutputs: 1 };

    it('accept the data outputs of the action', () => {
        expect(unexplainedScriptOutput([data, { address: 'x', value: 1 }], action, 'bitcoin')).toBeNull();
        expect(unexplainedScriptOutput([data, { ...data }], { ...action, carrierOutputs: 2 }, 'bitcoin')).toBeNull();
        expect(unexplainedScriptOutput([{ address: null, value: 0 }], { carrier: 'OP_RETURN', carrierOutputs: 1 })).toBeNull();
    });

    it.each([
        ['bitcoin', (dust) => (dust / 182) * 262],
        ['litecoin', (dust) => (dust / 182) * 262],
        ['dogecoin', (dust) => dust * 10],
    ])('hold in a data output on %s the coin the encoder puts there', (coin, unitsOf) => {
        const { dustThreshold } = new XChainSDK({ network: `${coin}-mainnet` }).wallet.getBitcoinNetwork();
        const units = unitsOf(dustThreshold);
        expect(unexplainedScriptOutput([{ ...data, value: units }], action, coin)).toBeNull();
    });

    it('follow the length of the action', () => {
        // One output holds 60 bytes, and a text of up to 75 has one length byte.
        expect(dataOutputsNeeded({ actionString: 'x'.repeat(59) })).toBe(1);
        expect(dataOutputsNeeded({ actionString: 'x'.repeat(60) })).toBe(2);
        expect(dataOutputsNeeded({ actionString: 'é'.repeat(59) })).toBe(2);
        expect(dataOutputsNeeded({ actionString: 'x'.repeat(300) })).toBe(6);
        const file = 'FILE|0|a.txt|text/plain|a';
        const pushes = [Buffer.from(file), Buffer.alloc(200)];
        expect(dataOutputsNeeded({ actionString: file, pushes })).toBe(4);
        expect(dataOutputsNeeded({ actionString: `BATCH|0|${file}`, pushes })).toBe(4);
        expect(dataOutputsNeeded({})).toBeNull();
        const long = { carrier: 'MULTISIGN', carrierOutputs: 2, carrierOutputsNeeded: 2 };
        expect(unexplainedScriptOutput([data, { ...data }], long, 'bitcoin')).toBeNull();
    });

    it('name a service fee on the output that pays the quoted address', () => {
        expect(isServiceFeeOutput({ address: 'fee' }, 'fee')).toBe(true);
        expect(isServiceFeeOutput({ address: 'other' }, 'fee')).toBe(false);
    });
});

describe('the network fee of a co-sign request', () => {
    const account = { chainId: 'bitcoin-mainnet', aggregateAddress: 'agent' };
    const read = (inputs, outputs) => readCoSignCoins({
        sdk: { wallet: { decomposePsbt: () => ({ inputs, outputs }) } }, psbt: 'aa', account,
    });
    const limit = 1000 * conservativeTransactionBytes(1, 1);

    it('is allowed up to the highest rate of the wallet and refused above it', () => {
        const at = read([{ address: 'agent', value: 10_000_000 }], [{ address: 'agent', value: 10_000_000 - limit }]);
        expect(at).toMatchObject({ accountInSats: '10000000', feeSats: String(limit), maxFeeSats: String(limit), leaving: [] });
        expect(coSignFeeRefusal(at)).toBeNull();
        const over = read([{ address: 'agent', value: 10_000_000 }], [{ address: 'agent', value: 10_000_000 - limit - 1 }]);
        expect(coSignFeeRefusal(over)).toBe(FEE_EXCEEDS_CAP);
    });

    it('is refused when it cannot be worked out', () => {
        expect(coSignFeeRefusal(read([{ address: 'agent', value: null }], [{ address: 'agent', value: 1 }]))).toBe(CANNOT_CHECK_FEE);
        expect(coSignFeeRefusal(readCoSignCoins({ sdk: {}, psbt: 'aa', account }))).toBe(CANNOT_CHECK_FEE);
    });

    it('has a plain reason', () => {
        for (const code of [FEE_EXCEEDS_CAP, CANNOT_CHECK_FEE]) expect(describePolicyReason(code)).toEqual(expect.any(String));
    });
});
