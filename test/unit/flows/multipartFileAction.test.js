// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('./buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('../../../packages/core/src/flows/buildGuards/multipartPiece.js',
    async () => (await import('./buildGuards/guardStubs.js')).multipartPieceStub());
import { publishMultipartFile } from '../../../packages/core/src/flows/publishMultipartFile.js';

const SOURCE = {
    address: 'bcrt1qsource',
    publicKey: `02${'ab'.repeat(32)}`,
    derivationPath: "m/84'/1'/0'/0/0",
};
const HASH = 'cd'.repeat(32);
const BYTES = Uint8Array.of(7, 8, 9);

function plan(overrides = {}) {
    const manifestParams = {
        fileHash: HASH,
        totalParts: 1,
        totalBytes: 3,
        name: 'art.png',
        type: 'image/png',
        title: '',
        memo: 'm',
        gateTicker: '',
        encryptionMethod: '',
        keyHash: '',
        gateMinAmount: '',
        compression: '',
        ...overrides.manifestParams,
    };
    return {
        parts: [{ partIndex: 0, rawData: BYTES, digest: '11'.repeat(32) }],
        fileHash: HASH,
        totalParts: 1,
        totalBytes: 3,
        compression: '',
        ...overrides,
        manifestParams,
    };
}

function txid(number) {
    return number.toString(16).padStart(2, '0').repeat(32);
}

function harness(planOverrides = {}) {
    const pieceRequests = [];
    let signed = 0;
    let actionIndex = 40;
    const encoder = {
        createTx: vi.fn(async (request) => {
            if (request.customOutputs) {
                return {
                    psbt: 'funding',
                    outputs: request.customOutputs.map((output, vout) => ({
                        ...output,
                        vout,
                        scriptPubKey: `script-${vout}`,
                    })),
                };
            }
            pieceRequests.push(request);
            return { psbt: 'commit', revealPsbt: 'reveal' };
        }),
        broadcastTx: vi.fn(async () => {}),
        getTxBlock: vi.fn(async () => ({ block_height: 12 })),
        getUTXOs: vi.fn(async () => ({ utxos: [] })),
    };
    const sdk = {
        encoder,
        actions: {
            createAction: vi.fn((actionData) => ({
                actionString: `SDK:${actionData.action}:${actionData.params.VERSION}`,
            })),
        },
        wallet: { decomposePsbt: vi.fn(() => ({ inputs: [{}], outputs: [] })) },
        waitForAction: vi.fn(async () => ({
            actions: [{ action: 'FILE', action_index: actionIndex++ }],
        })),
        getAction: vi.fn(async () => ({ data: [{ multipart: {
            file_hash: HASH,
            total_parts: 1,
            parts_received: 1,
            total_bytes: 3,
            status: 'complete',
        } }] })),
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async () => {
            signed += 1;
            return { txid: txid(signed), txHex: `${signed.toString(16).padStart(2, '0')}aa` };
        }),
    };
    const records = new Map();
    const vault = {
        pendingFileUploads: {
            put: vi.fn(async (record) => records.set(record.id, structuredClone(record))),
            get: vi.fn(async (id) => records.get(id)),
        },
    };
    return {
        pieceRequests,
        sdk,
        opts: {
            vault,
            walletId: 'wallet-1',
            chainId: 'bitcoin-regtest',
            from: SOURCE,
            bytes: BYTES,
            meta: { name: 'art.png', type: 'image/png' },
            signer,
            sdkRegistry: { get: () => sdk },
            lane: 'envelope',
            buildMode: 'one_call',
            rate: 1,
            outputFloor: 100,
            sizes: { envelopePairVbytes: () => 8, standardPairBytes: () => 8 },
            planMultipartFile: vi.fn(async () => plan(planOverrides)),
            waitForFunding: vi.fn(async () => ({ block_height: 12 })),
            sleep: vi.fn(async () => {}),
        },
    };
}

describe('multipart FILE wire strings in the publishing flow', () => {
    it('serializes format 2 parts and ordered format 1 manifests with trailing fields trimmed', async () => {
        const run = harness();

        await publishMultipartFile(run.opts);

        expect(run.pieceRequests.map(({ data }) => data)).toEqual([
            `FILE|2|${HASH}|0`,
            `FILE|1|${HASH}|1|3|art.png|image/png||m`,
        ]);
        expect(run.sdk.actions.createAction).not.toHaveBeenCalled();
    });

    it('rejects a field that would shift later wire fields', async () => {
        const run = harness({ manifestParams: { name: 'art|work.png' } });

        await expect(publishMultipartFile(run.opts)).rejects.toMatchObject({
            code: 'FILE_MULTIPART_FIELD_INVALID',
            message: 'Invalid multi-part FILE field: NAME',
        });
    });

    it.each([
        ['an older FILE format', { action: 'FILE', params: { VERSION: '0' } }, 'SDK:FILE:0'],
        ['a different action', { action: 'BATCH', params: { VERSION: '1' } }, 'SDK:BATCH:1'],
    ])('delegates %s to the SDK', async (_label, actionData, expected) => {
        const run = harness();
        run.opts.manifestActionData = vi.fn(() => actionData);

        await publishMultipartFile(run.opts);

        expect(run.sdk.actions.createAction).toHaveBeenCalledOnce();
        expect(run.sdk.actions.createAction).toHaveBeenCalledWith(actionData);
        expect(run.pieceRequests.at(-1).data).toBe(expected);
    });
});
