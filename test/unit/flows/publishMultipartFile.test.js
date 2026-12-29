// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/core/src/flows/buildGuards/ownSpend.js',
    async () => (await import('./buildGuards/guardStubs.js')).ownSpendStub());
vi.mock('../../../packages/core/src/flows/buildGuards/multipartPiece.js',
    async () => (await import('./buildGuards/guardStubs.js')).multipartPieceStub());
import { publishMultipartFile } from '../../../packages/core/src/flows/publishMultipartFile.js';
import { handleFileMultipart } from '../../../packages/core/src/flows/fileMultipartRoutes.js';
import { createPendingFileUpload } from '../../../packages/core/src/schemas/pendingFileUpload.js';

const SOURCE = {
    address: 'bcrt1qsource',
    publicKey: `02${'ab'.repeat(32)}`,
    derivationPath: "m/84'/1'/0'/0/0",
};
const HASH = 'cd'.repeat(32);
const DIGESTS = ['11'.repeat(32), '22'.repeat(32)];
const BYTES = Uint8Array.of(7, 8, 9);

function fakePlan() {
    const parts = [Uint8Array.of(1, 2), Uint8Array.of(3, 4)];
    return {
        parts: parts.map((rawData, partIndex) => ({
            partIndex, rawData, digest: DIGESTS[partIndex],
        })),
        fileHash: HASH,
        totalParts: 2,
        totalBytes: 4,
        compression: '',
        manifestParams: {
            fileHash: HASH, totalParts: 2, totalBytes: 4,
            name: 'art.bin', type: 'application/octet-stream', title: '', memo: '',
            gateTicker: '', encryptionMethod: '', keyHash: '', gateMinAmount: '', compression: '',
        },
    };
}

function memoryVault(seed = null, events = []) {
    const rows = new Map(seed ? [[seed.id, seed]] : []);
    const history = [];
    return {
        rows, history,
        pendingFileUploads: {
            put: vi.fn(async (record) => {
                events.push(`put:${record.stage}:${record.wave?.fundingTxid ? 'funded' : 'empty'}`);
                history.push(structuredClone(record));
                rows.set(record.id, structuredClone(record));
            }),
            get: vi.fn(async (id) => rows.get(id) ? structuredClone(rows.get(id)) : null),
        },
    };
}

function txid(number) {
    return number.toString(16).padStart(2, '0').repeat(32);
}

function harness({
    lane = 'envelope', buildMode = 'one_call', multipart = 'complete', signedStart = 0,
    fundingChangeValue = null,
} = {}) {
    const events = [];
    const broadcasts = [];
    let signedNumber = signedStart;
    let actionIndex = 40;
    const outputs = [0, 1, 2].map((vout) => ({
        vout, address: SOURCE.address, value: 400, scriptPubKey: `script-${vout}`,
    }));
    const encoder = {
        createTx: vi.fn(async (opts) => {
            events.push(opts.customOutputs ? 'create:funding' : 'create:piece');
            if (opts.customOutputs) return {
                psbt: 'funding-psbt',
                outputs: opts.customOutputs.map((output, vout) => ({
                    vout, ...output, scriptPubKey: `script-${vout}`,
                })).concat(fundingChangeValue === null ? [] : [{
                    vout: opts.customOutputs.length,
                    address: SOURCE.address,
                    value: fundingChangeValue,
                    scriptPubKey: 'change-script',
                }]),
            };
            if (opts.options?.envelopeCommitHex) return { psbt: 'two-step-reveal' };
            if (lane === 'standard') return { psbt: 'standard-commit', encoding: 'P2SH' };
            return { psbt: 'envelope-commit', revealPsbt: 'envelope-reveal', encoding: 'TAPROOT' };
        }),
        spendP2sh: vi.fn(async () => ({ psbt: 'standard-reveal' })),
        broadcastTx: vi.fn(async (hex) => { broadcasts.push(hex); events.push(`broadcast:${hex}`); }),
        getTxBlock: vi.fn(async () => ({ block_height: 12 })),
        getUTXOs: vi.fn(async () => ({ utxos: [] })),
    };
    const sdk = {
        encoder,
        actions: { createAction: vi.fn(({ params }) => ({ actionString: JSON.stringify(params) })) },
        wallet: { decomposePsbt: vi.fn(() => ({ inputs: [{}], outputs })) },
        waitForAction: vi.fn(async () => ({ actions: [{ action: 'FILE', action_index: actionIndex++ }] })),
        getAction: vi.fn(async () => ({ data: [{ multipart: {
            file_hash: HASH, total_parts: 2, parts_received: 2, total_bytes: 4, status: multipart,
        } }] })),
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => {
            signedNumber += 1;
            return { psbtHex, txid: txid(signedNumber), txHex: `${signedNumber.toString(16).padStart(2, '0')}aa` };
        }),
    };
    const vault = memoryVault(null, events);
    const sdkRegistry = { get: vi.fn(() => sdk) };
    return { events, broadcasts, encoder, sdk, signer, vault, sdkRegistry, lane, buildMode };
}

function options(h, overrides = {}) {
    return {
        vault: h.vault,
        walletId: 'wallet-1',
        chainId: 'bitcoin-regtest',
        from: SOURCE,
        bytes: BYTES,
        meta: { name: 'art.bin', type: 'application/octet-stream' },
        signer: h.signer,
        sdkRegistry: h.sdkRegistry,
        lane: h.lane,
        buildMode: h.buildMode,
        rate: 1,
        outputFloor: 100,
        sizes: { envelopePairVbytes: () => 8, standardPairBytes: () => 8 },
        planMultipartFile: vi.fn(async () => fakePlan()),
        sleep: vi.fn(async () => {}),
        ...overrides,
    };
}

function originalDigest() {
    return createHash('sha256').update(BYTES).digest('hex');
}

function resumedRecord() {
    const record = createPendingFileUpload({
        walletId: 'wallet-1', chainId: 'bitcoin-regtest', sourceAddress: SOURCE.address,
        originalSha256: originalDigest(), fileHash: HASH, meta: {}, gate: null,
        compression: '', totalParts: 2, totalBytes: 4, partDigests: DIGESTS,
        fundingOutputs: [0, 1, 2].map((vout) => ({
            txid: txid(90), vout, value: 400, scriptPubKey: `script-${vout}`,
        })),
        linkTarget: null,
    });
    record.wave.fundingTxid = txid(90);
    record.stage = 'sending';
    record.wave.pieces = [
        { index: -1, signedTxids: [txid(7), txid(8)], txid: txid(8), actionIndex: null },
        { index: 0, signedTxids: [txid(1), txid(2)], txid: txid(2), actionIndex: '31' },
        { index: 1, signedTxids: [txid(3), txid(4)], txid: txid(4), actionIndex: null },
    ];
    return record;
}

describe('multipart publish funding and envelope delivery', () => {
    it('refuses unsupported reveal signers before planning, recording or funding', async () => {
        for (const lane of ['standard', 'envelope']) {
            for (const kind of ['ledger', 'trezor', undefined]) {
                const h = harness({ lane });
                h.signer.kind = kind;
                const opts = options(h);
                await expect(publishMultipartFile(opts)).rejects.toMatchObject({
                    name: 'MultipartSignerCapabilityError',
                    code: 'FILE_MULTIPART_SIGNER_UNSUPPORTED',
                    lane,
                });
                expect(opts.planMultipartFile).not.toHaveBeenCalled();
                expect(h.signer.signPsbt).not.toHaveBeenCalled();
                expect(h.vault.pendingFileUploads.put).not.toHaveBeenCalled();
                expect(h.encoder.broadcastTx).not.toHaveBeenCalled();
            }
        }
    });

    it('checkpoints the record and signed recovery pairs before broadcast', async () => {
        const h = harness();
        const result = await publishMultipartFile(options(h));
        expect(result.record.stage).toBe('complete');
        expect(result.multipart.status).toBe('complete');
        expect(result.quote.outputs).toEqual([400, 400, 400]);
        expect(h.broadcasts).toHaveLength(7);
        expect(h.events.indexOf('put:funding:empty')).toBeLessThan(h.events.indexOf('create:funding'));
        const firstPieceBuild = h.events.indexOf('create:piece');
        const firstBroadcast = h.events.indexOf('broadcast:02aa');
        expect(h.events.slice(firstPieceBuild, firstBroadcast)
            .filter((event) => event === 'put:sending:funded'))
            .toHaveLength(2);
        const sent = h.vault.history.findLast((record) => record.wave?.pieces.every(
            (piece) => piece.actionIndex !== null,
        ));
        expect(sent.wave.pieces.every((piece) => piece.signedTxids.length === 2)).toBe(true);
    });

    it('keeps exact large change values through funding output matching', async () => {
        const h = harness({ fundingChangeValue: '9007199254740993' });
        const result = await publishMultipartFile(options(h));
        expect(result.record.stage).toBe('complete');
        const funded = h.vault.history.find((record) => record.wave?.fundingTxid ?? record.fundingTxid);
        const fundingOutputs = funded.wave?.fundingOutputs ?? funded.fundingOutputs;
        expect(fundingOutputs).toHaveLength(3);
        expect(fundingOutputs.every((output) => Number.isSafeInteger(output.value))).toBe(true);
        expect(h.broadcasts).toHaveLength(7);
    });
});

// The explorer can know a piece transaction before the indexer numbers its FILE
// action (the rail showed this at part 70 of 101): the piece is read again.
describe('multipart publish piece action indexes', () => {
    it('reads a piece again until the indexer gives its FILE action an index', async () => {
        const h = harness();
        const numbered = h.sdk.waitForAction.getMockImplementation();
        h.sdk.waitForAction.mockImplementationOnce(async () => ({ actions: [{ action: 'FILE', action_index: null }] }));
        h.sdk.waitForAction.mockImplementation(numbered);
        const result = await publishMultipartFile(options(h));
        expect(result.record.stage).toBe('complete');
        const sent = h.vault.history.findLast((record) => record.wave?.pieces.every(
            (piece) => piece.actionIndex !== null,
        ));
        expect(sent).toBeDefined();
    });
});

describe('multipart publish fee rate fallback', () => {
    it('prices from the encoder fee tiers, never the transaction-building estimate, when no rate is given', async () => {
        const h = harness();
        h.encoder.estimateFee = vi.fn(async (params) => h.encoder.createTx(params));
        h.encoder.getFeeTiers = vi.fn(async () => ({ low: 1, medium: 2, high: 3 }));
        const result = await publishMultipartFile(options(h, { rate: undefined }));
        expect(result.record.stage).toBe('complete');
        expect(h.encoder.getFeeTiers).toHaveBeenCalledTimes(1);
        expect(h.encoder.estimateFee).not.toHaveBeenCalled();
        const funding = h.encoder.createTx.mock.calls.map(([arg]) => arg).find((arg) => arg.customOutputs);
        expect(funding.feePerKb).toBe(3000);
    });

    it('reads the tiers from the SDK when it carries them, and refuses a missing high tier', async () => {
        const h = harness();
        h.sdk.getFeeTiers = vi.fn(async () => ({ low: 1, medium: 2 }));
        await expect(publishMultipartFile(options(h, { rate: undefined })))
            .rejects.toThrow(/invalid high fee rate/);
        expect(h.sdk.getFeeTiers).toHaveBeenCalledTimes(1);
    });

    it('refuses to guess a rate when the encoder cannot read fee tiers', async () => {
        const h = harness();
        await expect(publishMultipartFile(options(h, { rate: undefined })))
            .rejects.toThrow(/fee rate is required/);
    });
});

describe('multipart publish lane-specific builds', () => {
    it('uses two create calls for each non-segwit envelope piece', async () => {
        const h = harness({ buildMode: 'two_step' });
        await publishMultipartFile(options(h));
        const pieceCalls = h.encoder.createTx.mock.calls.map(([arg]) => arg)
            .filter((arg) => !arg.customOutputs);
        expect(pieceCalls.filter((arg) => arg.options.twoStepEnvelope)).toHaveLength(3);
        expect(pieceCalls.filter((arg) => arg.options.envelopeCommitHex)).toHaveLength(3);
        expect(h.encoder.spendP2sh).not.toHaveBeenCalled();
    });

    it('stores signed commit hex in each standard recovery record', async () => {
        const h = harness({ lane: 'standard' });
        const result = await publishMultipartFile(options(h));
        expect(h.encoder.spendP2sh).toHaveBeenCalledTimes(3);
        const sent = h.vault.history.findLast((record) => record.wave?.pieces.every(
            (piece) => piece.actionIndex !== null,
        ));
        expect(sent.wave.pieces.every((piece) => piece.signedTxids.length === 3)).toBe(true);
        expect(sent.wave.pieces.every((piece) => piece.signedTxids[0].endsWith('aa'))).toBe(true);
    });
});

describe('multipart publish activation and terminal mismatch', () => {
    it('fails closed before writing or signing on an unarmed network', async () => {
        const h = harness();
        await expect(publishMultipartFile(options(h, {
            chainId: 'bitcoin-mainnet',
            activationTimes: { mainnet: 'UNARMED', testnet: 0, regtest: 0 },
        }))).rejects.toMatchObject({ code: 'MULTIPART_NOT_ACTIVE' });
        expect(h.vault.pendingFileUploads.put).not.toHaveBeenCalled();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('persists mismatch as a terminal stage', async () => {
        const h = harness({ multipart: 'mismatch' });
        await expect(publishMultipartFile(options(h))).rejects.toMatchObject({
            code: 'FILE_MULTIPART_MISMATCH',
        });
        expect([...h.vault.rows.values()][0].stage).toBe('mismatch');
    });
});

describe('multipart publish resume safety', () => {
    it('waits on mined and mempool pieces and re-sends only a missing funded piece', async () => {
        const record = resumedRecord();
        const h = harness({ signedStart: 100 });
        h.vault = memoryVault(record, h.events);
        h.encoder.getTxBlock.mockImplementation(async (id) => (
            [record.wave.fundingTxid, txid(2), txid(8)].includes(id)
                ? { block_height: 12 } : null
        ));
        h.encoder.getUTXOs.mockResolvedValue({ utxos: [
            { txid: record.wave.fundingTxid, vout: 0, confirmations: 1 },
            { txid: record.wave.fundingTxid, vout: 2, confirmations: 1 },
        ] });
        const result = await publishMultipartFile(options(h, { resumeId: record.id }));
        expect(result.record.stage).toBe('complete');
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(2);
        expect(h.broadcasts).toHaveLength(2);
        expect(h.sdk.waitForAction).toHaveBeenCalledTimes(2);
        const sent = h.vault.history.findLast((saved) => saved.wave?.pieces.every(
            (piece) => piece.actionIndex !== null,
        ));
        expect(sent.wave.pieces.find((piece) => piece.index === 0).txid).toBe(txid(2));
        expect(sent.wave.pieces.find((piece) => piece.index === 1).txid).toBe(txid(102));
    });

    it('refuses a re-picked file before any chain or signing effect', async () => {
        const record = resumedRecord();
        record.originalSha256 = 'ff'.repeat(32);
        const h = harness();
        h.vault = memoryVault(record, h.events);
        await expect(publishMultipartFile(options(h, { resumeId: record.id })))
            .rejects.toMatchObject({ code: 'RESUME_ORIGINAL_MISMATCH' });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.encoder.getTxBlock).not.toHaveBeenCalled();
    });

    it.each([
        ['RESUME_PLAN_MISMATCH', {
            planMultipartFile: vi.fn(async () => ({ ...fakePlan(), fileHash: 'ee'.repeat(32) })),
        }],
        ['RESUME_SOURCE_MISMATCH', {
            from: { ...SOURCE, address: 'bcrt1qother' },
        }],
    ])('refuses %s before reading the saved transactions', async (code, overrides) => {
        const record = resumedRecord();
        const h = harness();
        h.vault = memoryVault(record, h.events);
        await expect(publishMultipartFile(options(h, { resumeId: record.id, ...overrides })))
            .rejects.toMatchObject({ code });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.encoder.getTxBlock).not.toHaveBeenCalled();
    });
});

describe('multipart publish failure as the route reports it', () => {
    const throughRoute = (h, overrides = {}) => handleFileMultipart({
        walletId: 'wallet-1', chainId: 'bitcoin-regtest', sourceAddress: SOURCE.address, bytes: BYTES,
        ...(overrides.resumeId ? { resumeId: overrides.resumeId } : {}),
    }, {
        sdkRegistry: h.sdkRegistry, vault: h.vault, chainRegistry: {}, signer: h.signer,
        publishMultipartFile: (opts) => publishMultipartFile(options(h, { ...overrides, onProgress: opts.onProgress })),
    });
    const refuseBroadcast = (h, position, reason) => {
        let sent = 0;
        h.encoder.broadcastTx.mockImplementation(async () => {
            sent += 1;
            if (sent === position) throw new Error(reason);
        });
    };
    const CHECK = { code: 'CHECK_ACTIVITY_FIRST', message: 'Check your activity first: it may already have gone through.' };

    it.each([['the first part', 2], ['a reveal', 3]])('says to check first when %s is refused after the funding went out', async (_name, position) => {
        const h = harness();
        refuseBroadcast(h, position, 'dust');
        await expect(throughRoute(h)).rejects.toMatchObject(CHECK);
    });

    it('says to check first when the funding went out and never confirmed', async () => {
        const h = harness();
        h.encoder.getTxBlock.mockResolvedValue(null);
        h.sdk.getUnconfirmed = vi.fn(async () => []);
        await expect(throughRoute(h, { fundingDropGraceMs: 0 })).rejects.toMatchObject(CHECK);
    });

    it('keeps the reason when the funding itself was refused', async () => {
        const h = harness();
        refuseBroadcast(h, 1, 'dust');
        await expect(throughRoute(h)).rejects.toThrow(/^dust$/);
    });

    it('keeps a reason that names its own next step', async () => {
        await expect(throughRoute(harness({ multipart: 'mismatch' }))).rejects.toMatchObject({ code: 'FILE_MULTIPART_MISMATCH' });
        const h = harness();
        h.encoder.broadcastTx.mockImplementationOnce(async () => {}).mockImplementationOnce(async () => {
            throw Object.assign(new Error('frozen'), { name: 'PanicModeActiveError' });
        });
        await expect(throughRoute(h)).rejects.toMatchObject({ name: 'PanicModeActiveError' });
    });

    it('says to check first when a continued upload fails', async () => {
        const record = resumedRecord();
        const h = harness();
        h.vault = memoryVault(record, h.events);
        h.encoder.getTxBlock.mockResolvedValue(null);
        const waitForFunding = async () => { throw new Error('offline'); };
        await expect(throughRoute(h, { resumeId: record.id, waitForFunding })).rejects.toMatchObject(CHECK);
    });
});

// The tracker sees a just-broadcast funding transaction seconds later, and the
// explorer's mempool rows never list a plain funding transaction, so the first
// readings after the broadcast find it nowhere.
function fundingSeenOnThirdReading(h) {
    let readings = 0;
    h.encoder.getTxBlock.mockImplementation(async () => {
        readings += 1;
        return readings > 2 ? { block_height: 12 } : null;
    });
    h.sdk.getUnconfirmed = vi.fn(async () => []);
}

describe('multipart publish funding wait after the broadcast', () => {
    it('keeps waiting while a fresh funding transaction is not yet visible', async () => {
        const h = harness();
        fundingSeenOnThirdReading(h);
        const result = await publishMultipartFile(options(h));
        expect(result.record.stage).toBe('complete');
        expect(h.encoder.getTxBlock.mock.calls.length).toBeGreaterThanOrEqual(3);
    });

    it('still ends on two dropped readings once the grace has passed', async () => {
        const h = harness();
        fundingSeenOnThirdReading(h);
        await expect(publishMultipartFile(options(h, { fundingDropGraceMs: 0 })))
            .rejects.toMatchObject({ code: 'FILE_FUNDING_NOT_CONFIRMED', chainState: 'dropped' });
        expect(h.encoder.createTx.mock.calls.filter(([opts]) => !opts.customOutputs)).toHaveLength(0);
    });
});
