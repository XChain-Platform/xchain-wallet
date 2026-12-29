// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A label publication submitted without approved bytes (the host's
// publishLabelsNow route with no preparation) is built by the encoder and
// signed in one go. Nobody compared those bytes to the request, so the submit
// path checks them itself: a build that pays a foreign address in its only
// non-data output is refused before the signer is asked, and an honest build
// signs exactly the bytes the encoder returned.

import { describe, it, expect, vi } from 'vitest';
import { submitLabelsPublication } from '../../../../packages/core/src/flows/labelSync.js';
import { carrierOutputFor, faithfulDecoder } from '../../../helpers/atomicBuild/faithfulBuild.js';

const CHAIN_ID = 'bitcoin-regtest';
const SOURCE = 'bcrt1qsource';
const FOREIGN = 'bcrt1qforeign';
const LABELS = JSON.stringify([{ address: 'bcrt1qdest', label: 'rent' }]);
const ACTION = 'FILE|0|labels.json|application/json';
const descriptor = { id: CHAIN_ID, coin: 'bitcoin', networkKind: 'regtest' };

function harness({ changeTo }) {
    const sdk = {
        encoder: {
            createTx: vi.fn(async () => ({ psbt: 'LABELS-COMMIT', encoding: 'OP_RETURN' })),
            broadcastTx: vi.fn(async () => ({})),
        },
        actions: { createAction: vi.fn(() => ({ actionString: ACTION, action: 'FILE', version: 0 })) },
        wallet: {
            decomposePsbt: () => ({
                inputs: [{ address: SOURCE, value: 100_000 }],
                outputs: [
                    { address: null, scriptPubKeyHex: '6a0458434e48', scriptType: 'nulldata', value: 0 },
                    { address: changeTo, scriptPubKeyHex: '0014' + 'dd'.repeat(20), scriptType: 'p2wpkh', value: 90_000 },
                ],
            }),
        },
        decoder: faithfulDecoder(() => ACTION),
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => ({ signedPsbtHex: psbtHex, txHex: `TX(${psbtHex})`, txid: 'txid-labels' })),
    };
    const run = () => submitLabelsPublication({
        vault: { settings: { get: async () => ({}), put: async () => {} } },
        walletId: 'w1',
        signer,
        chainRegistry: { get: () => descriptor },
        sdkRegistry: { get: () => sdk },
        trackPendingTx: false,
        preparation: {
            chainId: CHAIN_ID,
            from: { address: SOURCE, publicKey: '02' + '11'.repeat(32), derivationPath: "m/84'/1'/0'/0/0" },
            actionData: { action: 'FILE', params: { NAME: 'labels.json', TYPE: 'application/json' } },
            encoderOpts: { sourceAddress: SOURCE, change: SOURCE, rawData: LABELS },
            discoveryName: 'labels',
            sizeBytes: LABELS.length,
        },
    });
    return { sdk, signer, run };
}

describe('a label publication with no approved bytes', () => {
    it('is refused unsigned when the build pays a foreign address', async () => {
        const h = harness({ changeTo: FOREIGN });
        await expect(h.run()).rejects.toMatchObject({ name: 'TamperDetectedError', message: expect.stringMatching(/did not approve/) });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('signs the exact bytes of an honest build', async () => {
        const h = harness({ changeTo: SOURCE });
        const result = await h.run();
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(1);
        expect(h.signer.signPsbt.mock.calls[0][0].psbtHex).toBe('LABELS-COMMIT');
        expect(result.txid).toBe('txid-labels');
    });

    it('is refused unsigned when a chunk build carries a carrier the request never asked for', async () => {
        const h = harness({ changeTo: SOURCE });
        h.sdk.encoder.createTx.mockResolvedValue({ psbt: 'LABELS-COMMIT', encoding: 'P2SH', carrierScripts: ['51'] });
        h.sdk.wallet.decomposePsbt = () => ({
            inputs: [{ address: SOURCE, value: 100_000 }],
            outputs: [carrierOutputFor('P2SH', '51'), carrierOutputFor('P2SH', '52'), { address: SOURCE, value: 90_000 }],
        });
        await expect(h.run()).rejects.toMatchObject({ name: 'TamperDetectedError' });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });
});
