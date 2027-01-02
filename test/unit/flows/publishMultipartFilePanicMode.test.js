// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('./buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('../../../packages/core/src/flows/buildGuards/multipartPiece.js',
    async () => (await import('./buildGuards/guardStubs.js')).multipartPieceStub());
import { publishMultipartFile } from '../../../packages/core/src/flows/publishMultipartFile.js';
import {
    __resetPanicModePersistenceForTests,
    activatePanicMode,
    clearPanicModeState,
    PanicModeActiveError,
} from '../../../packages/core/src/flows/panicMode.js';

const SOURCE = {
    address: 'bcrt1qsource',
    publicKey: `02${'ab'.repeat(32)}`,
    derivationPath: "m/84'/1'/0'/0/0",
};
const FILE_HASH = 'cd'.repeat(32);

function plan() {
    return {
        parts: [{ partIndex: 0, rawData: Uint8Array.of(1, 2), digest: '11'.repeat(32) }],
        fileHash: FILE_HASH,
        totalParts: 1,
        totalBytes: 2,
        compression: '',
        manifestParams: {
            fileHash: FILE_HASH,
            totalParts: 1,
            totalBytes: 2,
            name: 'art.bin',
            type: 'application/octet-stream',
            title: '',
            memo: '',
            gateTicker: '',
            encryptionMethod: '',
            keyHash: '',
            gateMinAmount: '',
            compression: '',
        },
    };
}

function txid(number) {
    return number.toString(16).padStart(2, '0').repeat(32);
}

function createEncoder(outputs, broadcasts, onBroadcast) {
    let funded = [];
    return {
        createTx: vi.fn(async (opts) => {
            if (opts.customOutputs) {
                funded = opts.customOutputs.map(({ value }, vout) => ({ txid: txid(1), vout, value }));
                return {
                    psbt: 'funding-psbt',
                    outputs: opts.customOutputs.map((output, vout) => ({
                        vout,
                        ...output,
                        scriptPubKey: `script-${vout}`,
                    })),
                };
            }
            return { psbt: 'commit-psbt', revealPsbt: 'reveal-psbt', encoding: 'TAPROOT' };
        }),
        broadcastTx: vi.fn(async (hex) => {
            broadcasts.push(hex);
            onBroadcast?.(hex);
        }),
        getTxBlock: vi.fn(async () => ({ block_height: 12 })),
        getUTXOs: vi.fn(async () => ({ utxos: funded })),
    };
}

function createSdk(encoder, outputs) {
    let actionIndex = 40;
    return {
        encoder,
        actions: { createAction: vi.fn(({ params }) => ({ actionString: JSON.stringify(params) })) },
        wallet: { decomposePsbt: vi.fn(() => ({ inputs: [{}], outputs })) },
        waitForAction: vi.fn(async () => ({
            actions: [{ action: 'FILE', action_index: actionIndex++ }],
        })),
        getAction: vi.fn(async () => ({ data: [{ multipart: {
            file_hash: FILE_HASH,
            total_parts: 1,
            parts_received: 1,
            total_bytes: 2,
            status: 'complete',
        } }] })),
    };
}

function createSigner(onSign) {
    let signed = 0;
    return {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => {
            signed += 1;
            onSign?.({ number: signed, psbtHex });
            return { psbtHex, txid: txid(signed), txHex: `${String(signed).padStart(2, '0')}aa` };
        }),
    };
}

function createPendingFileUploads(history) {
    let latest = null;
    return {
        put: vi.fn(async (record) => {
            latest = structuredClone(record);
            history.push(latest);
        }),
        get: vi.fn(async (id) => (latest?.id === id ? structuredClone(latest) : null)),
    };
}

function harness({ onSign, onBroadcast } = {}) {
    const history = [];
    const broadcasts = [];
    const outputs = [0, 1].map((vout) => ({
        vout,
        address: SOURCE.address,
        value: 400,
        scriptPubKey: `script-${vout}`,
    }));
    const encoder = createEncoder(outputs, broadcasts, onBroadcast);
    const sdk = createSdk(encoder, outputs);
    const signer = createSigner(onSign);
    const pendingFileUploads = createPendingFileUploads(history);
    return {
        broadcasts,
        encoder,
        history,
        pendingFileUploads,
        signer,
        opts: {
            vault: { pendingFileUploads },
            walletId: 'wallet-1',
            chainId: 'bitcoin-regtest',
            from: SOURCE,
            bytes: Uint8Array.of(7, 8, 9),
            meta: { name: 'art.bin', type: 'application/octet-stream' },
            signer,
            sdkRegistry: { get: vi.fn(() => sdk) },
            lane: 'envelope',
            buildMode: 'one_call',
            rate: 1,
            outputFloor: 100,
            sizes: { envelopePairVbytes: () => 8, standardPairBytes: () => 8 },
            planMultipartFile: vi.fn(async () => plan()),
            sleep: vi.fn(async () => {}),
        },
    };
}

function armFreeze() {
    activatePanicMode({ nowMs: Date.now() });
}

afterEach(() => {
    clearPanicModeState();
    __resetPanicModePersistenceForTests();
    localStorage.clear();
});

describe('multipart publishing panic-mode boundaries', () => {
    it('refuses an active freeze before planning or recording', async () => {
        const h = harness();
        armFreeze();

        await expect(publishMultipartFile(h.opts)).rejects.toBeInstanceOf(PanicModeActiveError);

        expect(h.opts.planMultipartFile).not.toHaveBeenCalled();
        expect(h.pendingFileUploads.put).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('rolls back a funding checkpoint when the freeze arms after signing', async () => {
        const h = harness({ onSign: ({ number }) => { if (number === 1) armFreeze(); } });

        await expect(publishMultipartFile(h.opts)).rejects.toBeInstanceOf(PanicModeActiveError);

        expect(h.broadcasts).toEqual([]);
        expect(h.history.at(-1).wave.fundingTxid).toBeNull();
    });

    it('resumes after a freeze arms at the funding boundary', async () => {
        let freezeAtFunding = true;
        const h = harness();
        h.opts.onProgress = (event) => {
            if (event === 'funding-broadcast' && freezeAtFunding) {
                freezeAtFunding = false;
                armFreeze();
            }
        };

        await expect(publishMultipartFile(h.opts)).rejects.toBeInstanceOf(PanicModeActiveError);

        expect(h.broadcasts).toEqual(['01aa']);
        expect(h.history.at(-1).wave.fundingTxid).toBe(txid(1));
        const resumeId = h.history.at(-1).id;
        clearPanicModeState();

        await expect(publishMultipartFile({ ...h.opts, resumeId }))
            .resolves.toMatchObject({ pendingFileUploadId: resumeId });
        expect(h.broadcasts).toEqual(['01aa', '02aa', '03aa', '04aa', '05aa']);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(5);
    });

    it('clears a piece checkpoint when the freeze arms before its commit broadcast', async () => {
        const h = harness({ onSign: ({ number }) => { if (number === 3) armFreeze(); } });

        await expect(publishMultipartFile(h.opts)).rejects.toBeInstanceOf(PanicModeActiveError);

        expect(h.broadcasts).toEqual(['01aa']);
        const piece = h.history.at(-1).wave.pieces.find((item) => item.index === 0);
        expect(piece).toMatchObject({ signedTxids: [], txid: null });
    });
});

describe('multipart publishing panic-mode boundaries (part 2)', () => {
    it('finishes a commit and reveal pair when the freeze arms during the commit', async () => {
        const h = harness({ onBroadcast: (hex) => { if (hex === '02aa') armFreeze(); } });

        await expect(publishMultipartFile(h.opts)).rejects.toBeInstanceOf(PanicModeActiveError);

        expect(h.broadcasts).toEqual(['01aa', '02aa', '03aa']);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(3);
    });
});
