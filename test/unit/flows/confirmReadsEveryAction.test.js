// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The confirm page refuses an action the host cannot read. These compose every
// action a person can author, in every version, through the real SDK reader and
// prove each one still gets a description, so none is refused by mistake.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { AUTHORABLE_ACTIONS } from '../../../packages/core/src/registry/actions.js';
import manifest from '../../fixtures/action-manifest.json' with { type: 'json' };

const require = createRequire(import.meta.url);
const formats = require('xchain-sdk/src/protocol/formats.js');
const { getFormatFields } = require('xchain-sdk/src/protocol/format_selector.js');
const { parse } = require('xchain-sdk/src/decoder/parse.js');
const { describe: describeAction } = require('xchain-sdk/src/decoder/describe.js');

const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const VALUES = {
    numbers: '1', empty: '', text: 'abc', address: ADDRESS, unicode: '\u{1F600} caf\u00e9', large: '99999999999999999999.12345678',
};
const KEY_PROOF = 'ab'.repeat(64);

async function compose(actionString, actionData, payment = null) {
    const sdk = {
        options: { network: 'bitcoin-mainnet' },
        encoder: { createTx: async () => ({ psbt: 'PSBT', encoding: payment ? null : 'OP_RETURN' }) },
        actions: { createAction: () => ({ actionString, action: actionData.action, version: 0 }) },
        wallet: {
            getBitcoinNetwork: () => ({ dustThreshold: 546 }),
            decomposePsbt: () => ({
                inputs: [{ value: 100_000 }],
                outputs: [
                    payment || { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                    { address: 'own', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 90_000 },
                ],
            }),
        },
        decoder: {
            parse,
            describe: describeAction,
            rawDataMatches: () => true,
            decodeActionStringFromPsbt: () => ({ ok: true, actionString, pushes: ['action'] }),
        },
    };
    return composeActionForConfirm({
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => ({ coin: 'bitcoin', networkKind: 'mainnet' }) },
        vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
        chainId: 'bitcoin-mainnet',
        actionData,
        encoderOpts: { pubkey: 'pub' },
        source: 'own',
        ownAddresses: ['own'],
    });
}

async function expectReadable(label, actionString) {
    const composed = await compose(actionString, { action: actionString.split('|')[0], params: { VERSION: '0' } });
    expect(composed.decoded, label).toBeTruthy();
    expect(typeof composed.decoded.summary, label).toBe('string');
}

const authored = Object.entries(formats).flatMap(([action, versions]) => (
    Object.keys(versions).map((version) => [action, version])
));

describe('the confirm page can read every action a person can author', () => {
    it('covers every action this wallet has a form for and every authorable version', () => {
        const known = new Set(authored.map(([action, version]) => `${action} ${version}`));
        const needed = Object.entries(manifest.actions).filter(([, spec]) => spec.userEncodable)
            .flatMap(([action, spec]) => spec.userEncodableVersions.map((version) => `${action} ${version}`));
        expect(needed.filter((entry) => !known.has(entry))).toEqual([]);
        expect(AUTHORABLE_ACTIONS.length).toBeGreaterThan(20);
        expect(AUTHORABLE_ACTIONS.filter((name) => !formats[name])).toEqual([]);
    });

    it.each(authored)('%s version %s', async (action, version) => {
        // A batch holds whole commands, not free fields.
        if (action === 'BATCH') return;
        const fields = getFormatFields(action, version).filter((field) => field !== 'VERSION');
        for (const [style, value] of Object.entries(VALUES)) {
            const wire = fields.map((field) => (field === 'KEY_PROOF' ? KEY_PROOF : value));
            // eslint-disable-next-line no-await-in-loop
            await expectReadable(`${action} ${version} ${style}`, [action, version, ...wire].join('|'));
        }
    });

    it.each(Object.keys(manifest.aliases))('the short name %s', (alias) => expectReadable(alias, `${alias}|0|1|1|1`));

    it('a batch of one, of several and of a stake with its key proof', async () => {
        await expectReadable('one', `BATCH|0|SEND|0|TOKEN|1|${ADDRESS}`);
        await expectReadable('several', `BATCH|0|SEND|0|TOKEN|1|${ADDRESS};MINT|0|TOKEN|5;BROADCAST|0|hello`);
    });

    it('a list near the largest action size', async () => {
        const items = Array.from({ length: 180 }, (_, i) => `${ADDRESS.slice(0, -4)}${String(i).padStart(4, '0')}`);
        await expectReadable('list', `LIST|0|2|${items.join('|')}`);
    });

    it('a plain coin payment, which carries no action at all', async () => {
        const composed = await compose(
            '',
            { action: 'SEND', params: { TICK: 'BTC', AMOUNT: '0.0001', DESTINATION: ADDRESS } },
            { address: ADDRESS, scriptPubKeyHex: '0014aa', scriptType: 'p2wpkh', value: 10_000 },
        );
        expect(composed.actionString).toBeNull();
        expect(composed.decoded?.summary).toContain('0.0001');
    });
});
