// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PC-38: the chunked-DEPLOY orchestrator. What these pin are the three
// consensus rules the flow is built around (xchain-indexer actions/deploy/index.js):
// carriers all come from ONE deployer, each carrier is INDEXED before the next
// leg is built, and a resumed run only skips chunks the chain still reports
// valid for this group + position. Getting any of them wrong burns real fees:
// every leg is its own transaction.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({
    submitAction: vi.fn(),
}));
vi.mock('../../../packages/core/src/flows/composeActionForConfirm.js', () => ({
    composeActionForConfirm: vi.fn(),
}));
vi.mock('../../../packages/core/src/flows/sendToken.js', () => ({
    normalizeSource: vi.fn((from) => ({
        address: from.address, publicKey: from.publicKey,
        derivationPath: from.derivationPath || null, addressId: from.addressId || null,
    })),
    assertValidDestination: vi.fn(),
}));

import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { TamperDetectedError } from '../../../packages/core/src/flows/confirmChecks.js';
import {
    planChunkedDeploy,
    chunkCarrierParams,
    assembleParams,
    verifyRecordedChunks,
    deployChunkedRun,
} from '../../../packages/core/src/flows/deployChunked.js';

const FROM = { address: 'addr-1', publicKey: '02ab', derivationPath: "m/84'/1'/0'/0/0", addressId: 'a1' };
const HASH = 'a'.repeat(64);
const LOAD_REFUSAL = 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)';

/** The load limit in force: the long source is refused, a small one is priced. */
function quoteWithLoadLimit() {
    return vi.fn(async ({ params }) => (String(params.CODE).length > 100
        ? { supported: true, valid: false, error: LOAD_REFUSAL }
        : { supported: true, valid: null, xchainFee: '1', constructorFees: { least: {}, chosenLimit: {} } }));
}

function checkedCompose(actionData, sequence) {
    return {
        psbt: `checked-psbt-${sequence}`,
        encoding: 'OP_RETURN',
        actionString: `DEPLOY|${actionData.params.VERSION}|${actionData.params.CHUNK_INDEX ?? 'assemble'}`,
        version: actionData.params.VERSION,
        deferredFeeOutput: null,
        deferredOutputs: [],
        revealOpts: null,
        revealPsbt: null,
        envelope: null,
        adsPlan: { canSubmit: false },
        compression: null,
        tamperVerified: true,
    };
}

beforeEach(() => {
    let sequence = 0;
    composeActionForConfirm.mockReset();
    composeActionForConfirm.mockImplementation(async ({ actionData }) => {
        sequence += 1;
        return checkedCompose(actionData, sequence);
    });
});

// A stand-in for the SDK's planner; the real consensus math is pinned in the
// SDK's own chunkHelper suite, so here we only need a deterministic shape.
function fakeSdk(overrides = {}) {
    return {
        planDeploy: vi.fn((code) => (String(code).length > 100
            ? { codeHash: HASH, single: false, parts: ['p0', 'p1', 'p2'], totalChunks: 3 }
            : { codeHash: HASH, single: true, parts: null, totalChunks: 0 })),
        waitForAction: vi.fn(async () => ({ status: 'valid' })),
        getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH, chunk_index: 0 })),
        ...overrides,
    };
}
function registryOf(sdk) {
    return { get: vi.fn(() => sdk) };
}
function fakeVault() {
    const store = new Map();
    return {
        store,
        pendingDeploys: {
            put: vi.fn(async (r) => { store.set(r.id, r); return r; }),
            get: vi.fn(async (id) => store.get(id) || null),
            delete: vi.fn(async (id) => { store.delete(id); }),
            findBy: vi.fn(async () => [...store.values()]),
        },
    };
}
function baseOpts(extra = {}) {
    const sdk = extra.sdk || fakeSdk();
    return {
        sdk,
        opts: {
            vault: extra.vault || fakeVault(),
            walletId: 'w1',
            password: 'pw',
            chainRegistry: {},
            sdkRegistry: registryOf(sdk),
            chainId: 'c',
            from: FROM,
            code: 'x'.repeat(500),
            gasLimit: '100000',
            name: 'Thing',
            ...(extra.opts || {}),
        },
    };
}

describe('PC-38 param builders', () => {
    it('chunkCarrierParams emits the DEPLOY v4 carrier wire fields as strings', () => {
        expect(chunkCarrierParams({ codeHash: HASH, index: 2, totalChunks: 5, part: 'abc' })).toEqual({
            VERSION: '4', CODE_HASH: HASH, CHUNK_INDEX: '2', TOTAL_CHUNKS: '5', CODE_PART: 'abc',
        });
    });

    it('assembleParams emits v2 with CODE_HASH and no inline CODE', () => {
        const p = assembleParams({ codeHash: HASH, gasLimit: '100000' });
        expect(p.VERSION).toBe('2');
        expect(p.CODE_HASH).toBe(HASH);
        expect('CODE' in p).toBe(false);
    });

    it('assembleParams switches to v3 and defaults SLASH_DESTINATION to BURN when staking is set', () => {
        const p = assembleParams({ codeHash: HASH, gasLimit: '1', cooldownBlocks: '144' });
        expect(p.VERSION).toBe('3');
        expect(p.COOLDOWN_BLOCKS).toBe('144');
        expect(p.SLASH_DESTINATION).toBe('BURN');
    });

    it('assembleParams never emits NAME: DEPLOY has no name field in any version', () => {
        // Verified on chain: an assembling leg built with a name still emitted
        // `DEPLOY|2|<hash>|<gas>` - the serializer drops it. Emitting it would
        // be a field the protocol cannot carry, so it must not be built at all.
        const p = assembleParams({ codeHash: HASH, gasLimit: '1', name: 'Escrow' });
        expect('NAME' in p).toBe(false);
        expect(Object.keys(p)).toEqual(['VERSION', 'CODE_HASH', 'GAS_LIMIT']);
    });

    // v2 declares `...CONSTRUCTOR_PARAMS` - a REST field, so the serializer
    // emits one wire segment per array entry and must be handed the ARRAY.
    // Pre-joining with '|' yields one value CONTAINING pipes, which the SDK
    // rejects ("CONSTRUCTOR_PARAMS[0] cannot contain pipe"); that is exactly
    // how the first live run of this leg failed, so these pin the shape.
    it('assembleParams passes v2 CONSTRUCTOR_PARAMS through as an ARRAY, never pipe-joined', () => {
        const p = assembleParams({ codeHash: HASH, gasLimit: '1', constructorParams: ['a', 'b'] });
        expect(p.CONSTRUCTOR_PARAMS).toEqual(['a', 'b']);
    });

    it('assembleParams splits a pipe-delimited string into the array the wire wants', () => {
        const p = assembleParams({ codeHash: HASH, gasLimit: '1', constructorParams: 'a|b|c' });
        expect(p.CONSTRUCTOR_PARAMS).toEqual(['a', 'b', 'c']);
    });

    it('assembleParams drops empty segments so a trailing pipe cannot inject a blank arg', () => {
        const p = assembleParams({ codeHash: HASH, gasLimit: '1', constructorParams: 'a||b|' });
        expect(p.CONSTRUCTOR_PARAMS).toEqual(['a', 'b']);
    });

    it('assembleParams refuses multiple constructor args on stakeable v3 (single plain field)', () => {
        expect(() => assembleParams({
            codeHash: HASH, gasLimit: '1', cooldownBlocks: '144', constructorParams: ['a', 'b'],
        })).toThrow(/single field and accepts one entry/);
    });

    it('assembleParams keeps a lone v3 constructor arg as a scalar', () => {
        const p = assembleParams({ codeHash: HASH, gasLimit: '1', cooldownBlocks: '144', constructorParams: ['only'] });
        expect(p.CONSTRUCTOR_PARAMS).toBe('only');
    });
});

describe('PC-38 planChunkedDeploy', () => {
    it('refuses an SDK build without the planner rather than guessing the chunk math', () => {
        expect(() => planChunkedDeploy({
            sdkRegistry: registryOf({}), chainId: 'c', code: 'x',
        })).toThrow(/planDeploy/);
    });
});

describe('assembler size limit', () => {
    // The assembling DEPLOY v2 ends in a repeating CONSTRUCTOR_PARAMS field. Over
    // 8192 compiled bytes it rides a Taproot envelope the wallet cannot verify,
    // after every chunk before it is paid for.
    const manyArgs = Array.from({ length: 300 }, (_, i) => String(i).padStart(44, 'x'));

    it('refuses a chunked plan whose constructor arguments cannot be verified', () => {
        expect(() => planChunkedDeploy({
            sdkRegistry: registryOf(fakeSdk()), chainId: 'c', code: 'x'.repeat(500), gasLimit: '100000',
            constructorParams: manyArgs,
        })).toThrow('This deploy has 300 arguments (13,583 bytes), but one action holds 8,192 bytes, '
            + 'which fits 180 of them. Remove 120 arguments.');
    });

    it('plans a chunked deploy with arguments that fit', () => {
        const plan = planChunkedDeploy({
            sdkRegistry: registryOf(fakeSdk()), chainId: 'c', code: 'x'.repeat(500), gasLimit: '100000',
            constructorParams: manyArgs.slice(0, 100),
        });
        expect(plan.single).toBe(false);
    });

    it('leaves a stakeable deploy, whose argument is one plain field, to the SDK', () => {
        const plan = planChunkedDeploy({
            sdkRegistry: registryOf(fakeSdk()), chainId: 'c', code: 'x'.repeat(500), gasLimit: '100000',
            constructorParams: ['y'.repeat(9000)], cooldownBlocks: '144',
        });
        expect(plan.single).toBe(false);
    });

    it('sends no chunk when the assembler cannot be verified', async () => {
        submitAction.mockReset();
        const { opts } = baseOpts({ opts: { constructorParams: manyArgs } });
        await expect(deployChunkedRun(opts)).rejects.toThrow(/This deploy has 300 arguments/);
        expect(submitAction).not.toHaveBeenCalled();
    });
});

describe('PC-38 deployChunkedRun', () => {
    beforeEach(() => submitAction.mockReset());

    function okSubmit() {
        let n = 0;
        submitAction.mockImplementation(async () => {
            n += 1;
            return { txid: `tx${n}`, indexed: { action_index: 1000 + n } };
        });
    }

    it('refuses a source that fits one action (that is deployAction s job)', async () => {
        const { opts } = baseOpts({ opts: { code: 'small' } });
        await expect(deployChunkedRun(opts)).rejects.toThrow(/single DEPLOY/);
        expect(submitAction).not.toHaveBeenCalled();
    });

    it.each([
        ['bitcoin paid in XCHAIN', false],
        ['bitcoin paid in bitcoin', true],
        ['litecoin', true],
        ['dogecoin', true],
    ])('checks the complete source before part 1 on %s', async (_lane, payFeeInNativeCoin) => {
        const vault = fakeVault();
        const sdk = fakeSdk({
            quoteNativeFee: quoteWithLoadLimit(),
        });
        const { opts } = baseOpts({ vault, sdk, opts: { payFeeInNativeCoin, approvedNativeFeeSats: '1000', approvedXchainFee: '1' } });

        await expect(deployChunkedRun(opts)).rejects.toMatchObject({ name: 'DeployStoppedError', code: 'contract-refused' });
        expect(composeActionForConfirm).not.toHaveBeenCalled();
        expect(submitAction).not.toHaveBeenCalled();
        expect(vault.store.size).toBe(0);
    });

    it('saves the complete-source refusal on resume before checking another part', async () => {
        const vault = fakeVault();
        vault.store.set('resume-1', {
            schemaVersion: 1,
            id: 'resume-1',
            walletId: 'w1',
            chainId: 'c',
            sourceAddress: FROM.address,
            codeHash: HASH,
            code: 'x'.repeat(500),
            totalChunks: 3,
            chunks: [
                { index: 0, txid: 'tx0', actionIndex: '1000' },
                { index: 1, txid: null, actionIndex: null },
                { index: 2, txid: null, actionIndex: null },
            ],
            assembleParams: { VERSION: '2', CODE_HASH: HASH, GAS_LIMIT: '100000' },
            deployTxid: null,
            contractActionIndex: null,
            stage: 'chunking',
            createdAt: new Date().toISOString(),
            name: 'Thing',
        });
        const sdk = fakeSdk({
            quoteNativeFee: quoteWithLoadLimit(),
        });
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'resume-1', approvedXchainFee: '1' } });

        await expect(deployChunkedRun(opts)).rejects.toMatchObject({ name: 'DeployStoppedError', code: 'contract-refused' });
        expect(composeActionForConfirm).not.toHaveBeenCalled();
        expect(vault.store.get('resume-1')).toMatchObject({
            stage: 'failed',
            failureCode: 'contract-refused',
            failureReason: LOAD_REFUSAL,
        });
    });

    it('sends every carrier in order, then the assembler last', async () => {
        okSubmit();
        const { opts } = baseOpts();
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent).toHaveLength(4);
        expect(sent.slice(0, 3).map((p) => [p.VERSION, p.CHUNK_INDEX, p.CODE_PART]))
            .toEqual([['4', '0', 'p0'], ['4', '1', 'p1'], ['4', '2', 'p2']]);
        expect(sent[3].VERSION).toBe('2');
        expect(sent[3].CODE_HASH).toBe(HASH);
    });

    it('tamper-checks and fee-checks every leg, then signs those exact composed bytes', async () => {
        okSubmit();
        const { opts } = baseOpts({ opts: { feePerKb: 4321, payFeeInNativeCoin: true } });
        await deployChunkedRun(opts);

        expect(composeActionForConfirm).toHaveBeenCalledTimes(4);
        expect(submitAction).toHaveBeenCalledTimes(4);
        for (let i = 0; i < 4; i++) {
            const composed = composeActionForConfirm.mock.calls[i][0];
            const submitted = submitAction.mock.calls[i][0];
            expect(composed.actionData).toEqual(submitted.actionData);
            expect(composed.encoderOpts).toEqual(submitted.encoderOpts);
            expect(composed.encoderOpts).toMatchObject({
                sourceAddress: FROM.address,
                change: FROM.address,
                feePerKb: 4321,
                payFeeInNativeCoin: true,
            });
            expect(composed).toMatchObject({
                source: FROM.address,
                ownAddresses: [FROM.address],
                signer: FROM,
            });
            expect(submitted.prebuiltPsbt).toMatchObject({
                psbtHex: `checked-psbt-${i + 1}`,
                actionString: `DEPLOY|${submitted.actionData.params.VERSION}`
                    + `|${submitted.actionData.params.CHUNK_INDEX ?? 'assemble'}`,
            });
        }
    });

    it('stops before signing a leg when its host-side tamper check fails', async () => {
        let sequence = 0;
        composeActionForConfirm.mockImplementation(async ({ actionData }) => {
            sequence += 1;
            if (sequence === 2) {
                throw new TamperDetectedError('The action encoded in the transaction does not match what you approved.');
            }
            return checkedCompose(actionData, sequence);
        });
        submitAction.mockResolvedValue({ txid: 'tx1', indexed: { action_index: 1001 } });
        const { opts } = baseOpts();

        await expect(deployChunkedRun(opts)).rejects.toThrow(TamperDetectedError);
        expect(composeActionForConfirm).toHaveBeenCalledTimes(2);
        expect(submitAction).toHaveBeenCalledTimes(1);
        expect(submitAction.mock.calls[0][0].actionData.params.CHUNK_INDEX).toBe('0');
    });

    it('pins every leg to the SAME source address (chunks are gathered per-deployer)', async () => {
        okSubmit();
        const { opts } = baseOpts();
        await deployChunkedRun(opts);
        for (const call of submitAction.mock.calls) {
            expect(call[0].encoderOpts.sourceAddress).toBe(FROM.address);
            expect(call[0].encoderOpts.change).toBe(FROM.address);
        }
    });

    it('waits for the indexer on every leg (carriers must precede the assembly)', async () => {
        okSubmit();
        const { opts } = baseOpts();
        await deployChunkedRun(opts);
        for (const call of submitAction.mock.calls) {
            expect(typeof call[0].waitForTxid).toBe('function');
        }
    });

    it('asks for the built-transaction check on every carrier and the assembler', async () => {
        okSubmit();
        const { opts } = baseOpts();
        await deployChunkedRun(opts);
        expect(submitAction.mock.calls).toHaveLength(4);
        // Each leg signs the PSBT composeActionForConfirm already tamper-checked;
        // verifyBuiltTx stays set so a leg built without one is still checked.
        for (const [i, call] of submitAction.mock.calls.entries()) {
            expect(call[0].verifyBuiltTx).toBe(true);
            expect(call[0].prebuiltPsbt).toMatchObject({ psbtHex: `checked-psbt-${i + 1}` });
        }
    });

    it('persists each confirmed chunk BEFORE the next leg, so a crash loses nothing', async () => {
        const vault = fakeVault();
        const putsAtSubmit = [];
        submitAction.mockImplementation(async () => {
            // snapshot how many chunk action_indexes are already persisted
            const rec = [...vault.store.values()][0];
            putsAtSubmit.push(rec ? rec.chunks.filter((c) => c.actionIndex).length : 0);
            return { txid: 'tx', indexed: { action_index: 7 } };
        });
        const { opts } = baseOpts({ vault });
        await deployChunkedRun(opts);
        // leg N sees exactly N-1 chunks already recorded
        expect(putsAtSubmit).toEqual([0, 1, 2, 3]);
    });

    it('stops (resumably) when a carrier does not index instead of assembling a broken group', async () => {
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: null }));
        const { opts } = baseOpts();
        await expect(deployChunkedRun(opts)).rejects.toThrow(/did not index/);
        expect(submitAction).toHaveBeenCalledTimes(1);
    });

    // Found by driving a full three-leg deploy on Bitcoin regtest.
    //
    // `waitForTxid` settles from two different shapes and every test above
    // models only one of them. The WEBSOCKET fast path settles with a
    // NEW_ACTION event (`action_index` at the top level); the POLLING fallback
    // settles with the explorer's TRANSACTION row, which carries the index
    // inside `actions[]` and nothing at the top. Reading only the first field
    // meant that on any venue without a live socket - the ordinary case - leg 1
    // resolved fine and then read `null`, so the run aborted with "chunk 1 did
    // not index" over a chunk that was on chain, valid, and paid for.
    it('reads the leg index from the POLLING shape, not just the websocket one', async () => {
        let n = 0;
        submitAction.mockImplementation(async () => {
            n += 1;
            return {
                txid: `tx${n}`,
                // Exactly what explorer.getTransaction returns, which is what
                // ActionWaiter's poll path resolves with.
                indexed: {
                    tx_hash: `tx${n}`,
                    block_index: 100 + n,
                    actions: [{ action_index: 2000 + n, action: 'DEPLOY', status: 'valid' }],
                },
            };
        });
        const vault = fakeVault();
        const { opts } = baseOpts({ vault });
        await deployChunkedRun(opts);
        expect(submitAction).toHaveBeenCalledTimes(4);
        const record = [...vault.store.values()][0];
        expect(record.chunks.map((c) => c.actionIndex)).toEqual(['2001', '2002', '2003']);
        expect(record.contractActionIndex).toBe('2004');
        expect(record.stage).toBe('done');
    });

    it('still prefers the websocket event index when both shapes are present', async () => {
        submitAction.mockImplementation(async () => ({
            txid: 'tx',
            indexed: { action_index: 11, actions: [{ action_index: 99, action: 'DEPLOY' }] },
        }));
        const vault = fakeVault();
        const { opts } = baseOpts({ vault });
        await deployChunkedRun(opts);
        expect([...vault.store.values()][0].chunks.map((c) => c.actionIndex))
            .toEqual(['11', '11', '11']);
    });

    it('still refuses when the transaction carries no action at all', async () => {
        // The honest negative: a transaction row with an empty action list is
        // NOT a leg that indexed, and treating it as one would assemble a group
        // whose carrier the indexer never saw.
        submitAction.mockImplementation(async () => ({
            txid: 'tx', indexed: { tx_hash: 'tx', block_index: 5, actions: [] },
        }));
        const { opts } = baseOpts();
        await expect(deployChunkedRun(opts)).rejects.toThrow(/did not index/);
        expect(submitAction).toHaveBeenCalledTimes(1);
    });

    it('refuses to resume a record whose source changed (CODE_HASH mismatch)', async () => {
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: 'b'.repeat(64), totalChunks: 3, chunks: [], stage: 'chunking',
        });
        const { opts } = baseOpts({ vault, opts: { resumeId: 'r1' } });
        await expect(deployChunkedRun(opts)).rejects.toThrow(/CODE_HASH mismatch/);
    });

    it('refuses to resume from a different address (would orphan the paid-for chunks)', async () => {
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: 'someone-else',
            codeHash: HASH, totalChunks: 3, chunks: [], stage: 'chunking',
        });
        const { opts } = baseOpts({ vault, opts: { resumeId: 'r1' } });
        await expect(deployChunkedRun(opts)).rejects.toThrow(/same address/);
    });

    it('resume re-sends only the chunks the chain does not confirm', async () => {
        okSubmit();
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: HASH, code: 'x'.repeat(500), totalChunks: 3, stage: 'chunking',
            assembleParams: {}, deployTxid: null, contractActionIndex: null,
            chunks: [
                { index: 0, txid: 't0', actionIndex: '900' },
                { index: 1, txid: null, actionIndex: null },
                { index: 2, txid: 't2', actionIndex: '902' },
            ],
        });
        const sdk = fakeSdk({
            getAction: vi.fn(async (idx) => ({
                status: 'valid', code_hash: HASH, chunk_index: idx === '900' ? 0 : 2,
            })),
        });
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        // only chunk 1 re-sent, then the assembler
        expect(sent).toHaveLength(2);
        expect([sent[0].VERSION, sent[0].CHUNK_INDEX]).toEqual(['4', '1']);
        expect(sent[1].VERSION).toBe('2');
        // A resumed run's re-sent legs are checked like a fresh run's.
        expect(submitAction.mock.calls.map((c) => c[0].verifyBuiltTx)).toEqual([true, true]);
    });
});

describe('PC-38 verifyRecordedChunks fails toward re-sending', () => {
    const record = {
        codeHash: HASH,
        chunks: [{ index: 0, txid: 't', actionIndex: '900' }],
    };

    it('counts a valid, matching row as confirmed', async () => {
        const sdk = fakeSdk({ getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH, chunk_index: 0 })) });
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record })).confirmed]).toEqual([0]);
    });

    it('does NOT confirm an invalid row', async () => {
        const sdk = fakeSdk({ getAction: vi.fn(async () => ({ status: 'invalid: whatever', code_hash: HASH, chunk_index: 0 })) });
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record })).confirmed]).toEqual([]);
    });

    it('does NOT confirm a row belonging to a different code hash', async () => {
        const sdk = fakeSdk({ getAction: vi.fn(async () => ({ status: 'valid', code_hash: 'b'.repeat(64), chunk_index: 0 })) });
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record })).confirmed]).toEqual([]);
    });

    it('does NOT confirm a row at a different chunk position', async () => {
        const sdk = fakeSdk({ getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH, chunk_index: 5 })) });
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record })).confirmed]).toEqual([]);
    });

    it('does NOT confirm when the read throws (a reorg-dropped chunk must be re-sent)', async () => {
        const sdk = fakeSdk({ getAction: vi.fn(async () => { throw new Error('gone'); }) });
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record })).confirmed]).toEqual([]);
    });
});

// Found by interrupting a real two-chunk run on Bitcoin regtest during
// leg 2's indexer wait. The result was THREE carriers: 2223 (chunk 0), 2224
// (chunk 1, from the interrupted run) and 2225 (chunk 1 again, from the resume).
// Rule 3 dedups by position so nothing corrupted, but 2225 was a fee paid for
// nothing - against a banner that promises "Finishing costs only the remaining
// ones".
//
// The cause is a WINDOW, not a wrong check: a chunk's action_index is only
// knowable after the indexer answers, so the record held nothing for a chunk
// that was already broadcast. The txid is knowable at broadcast.
describe('a chunk broadcast but not yet indexed is recoverable from its txid', () => {
    const txidRecord = {
        codeHash: HASH,
        chunks: [{ index: 0, txid: 'abc', actionIndex: null }],
    };
    const txWith = (actions) => vi.fn(async () => ({ tx_hash: 'abc', actions }));

    it('resolves the txid to its action and counts the chunk as confirmed', async () => {
        const sdk = fakeSdk({
            getTransaction: txWith([{ action: 'DEPLOY', action_index: '2224' }]),
            getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH, chunk_index: 0 })),
        });
        const out = await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record: txidRecord });
        expect([...out.confirmed]).toEqual([0]);
        // And the recovered index is handed back so the caller can persist it:
        // a second interruption should not have to re-derive it.
        expect(out.backfilled).toEqual([{ index: 0, actionIndex: '2224' }]);
        expect(sdk.getAction).toHaveBeenCalledWith('2224');
    });

    it('holds a txid-resolved chunk to the SAME standard as a recorded index', async () => {
        // An indexed-but-INVALID carrier is not a chunk the assembler can use;
        // skipping it would buy an assembly that cannot succeed.
        const sdk = fakeSdk({
            getTransaction: txWith([{ action: 'DEPLOY', action_index: '2224' }]),
            getAction: vi.fn(async () => ({ status: 'invalid: insufficient funds (GAS)', code_hash: HASH, chunk_index: 0 })),
        });
        const out = await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record: txidRecord });
        expect([...out.confirmed]).toEqual([]);
        expect(out.backfilled).toEqual([]);
    });

    it('does not confirm a txid the chain has no action for yet', async () => {
        const sdk = fakeSdk({ getTransaction: txWith([]) });
        const out = await verifyRecordedChunks({ sdkRegistry: registryOf(sdk), chainId: 'c', record: txidRecord });
        expect([...out.confirmed]).toEqual([]);
    });

    it('does not confirm when the transaction read throws, or the SDK cannot do it', async () => {
        const throwing = fakeSdk({ getTransaction: vi.fn(async () => { throw new Error('nope'); }) });
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(throwing), chainId: 'c', record: txidRecord })).confirmed])
            .toEqual([]);
        const older = fakeSdk({});
        delete older.getTransaction;
        expect([...(await verifyRecordedChunks({ sdkRegistry: registryOf(older), chainId: 'c', record: txidRecord })).confirmed])
            .toEqual([]);
    });

    it('records the txid at BROADCAST, not after the indexer answers', async () => {
        // The write side of the same defect: without this the record is empty
        // for the whole indexer wait, which is the window the interruption fell
        // into. `submitWithSigner` emits 'waiting' with the final txid right
        // after broadcast.
        const vault = fakeVault();
        const seenAtWaiting = [];
        submitAction.mockImplementation(async (args) => {
            args.onProgress('waiting', { txid: 'tx-in-flight' });
            const rec = [...vault.store.values()][0];
            seenAtWaiting.push((rec.chunks || []).filter((c) => c.txid).map((c) => c.txid));
            return { txid: 'tx-in-flight', indexed: { action_index: 7 } };
        });
        const { opts } = baseOpts({ vault });
        await deployChunkedRun(opts);
        // Leg 1's txid is in the record DURING leg 1, before its wait returned.
        expect(seenAtWaiting[0]).toEqual(['tx-in-flight']);
    });
});

// that second window, found by re-driving the fix for the first one: a chunk
// whose txid is recorded but which the chain carries no action for YET, because
// the transaction is still unmined. Measured live - a resume re-sent a chunk that
// was in the mempool and confirmed a moment later, so one position ended up with
// two paid carriers. The txid is known, so the honest move is to WAIT on it.
describe('a recorded txid that has not been mined yet is waited on, not re-sent', () => {
    beforeEach(() => submitAction.mockReset());

    function resumableVault(chunk0) {
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: HASH, code: 'x'.repeat(500), totalChunks: 3, stage: 'chunking',
            assembleParams: { VERSION: '2', CODE_HASH: HASH, GAS_LIMIT: '100000' },
            chunks: [chunk0,
                { index: 1, txid: null, actionIndex: null },
                { index: 2, txid: null, actionIndex: null }],
        });
        return vault;
    }

    it('waits on the txid and skips the chunk when it confirms', async () => {
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: { action_index: 1 } }));
        // Unresolvable at verify time (still in the mempool), then it confirms.
        const sdk = fakeSdk({
            getTransaction: vi.fn(async () => ({ tx_hash: 'in-flight', actions: [] })),
            getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH, chunk_index: 0 })),
            waitForAction: vi.fn(async () => ({
                tx_hash: 'in-flight', actions: [{ action: 'DEPLOY', action_index: '2233' }],
            })),
        });
        const vault = resumableVault({ index: 0, txid: 'in-flight', actionIndex: null });
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        // Chunk 0 was NOT re-sent: only chunks 1 and 2, then the assembler.
        expect(sent.filter((p) => p.VERSION === '4').map((p) => p.CHUNK_INDEX)).toEqual(['1', '2']);
        expect(sdk.waitForAction).toHaveBeenCalledWith('in-flight', undefined);
        // And the recovered index is persisted, so a later interruption sees it.
        expect([...vault.store.values()][0].chunks[0].actionIndex).toBe('2233');
    });

    it('re-sends when the recorded txid never confirms', async () => {
        // The honest fallback: a transaction that is genuinely gone must not
        // block the run forever, and rule 3 makes a duplicate harmless.
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: { action_index: 1 } }));
        const sdk = fakeSdk({
            getTransaction: vi.fn(async () => ({ tx_hash: 'dead', actions: [] })),
            waitForAction: vi.fn(async () => { throw new Error('CONFIRMATION_TIMEOUT'); }),
        });
        const vault = resumableVault({ index: 0, txid: 'dead', actionIndex: null });
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent.filter((p) => p.VERSION === '4').map((p) => p.CHUNK_INDEX)).toEqual(['0', '1', '2']);
    });

    it('does not skip a chunk whose awaited action belongs to another group', async () => {
        // A txid that confirmed as something else entirely is not this chunk;
        // skipping it would assemble a group with a hole in it.
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: { action_index: 1 } }));
        const sdk = fakeSdk({
            getTransaction: vi.fn(async () => ({ tx_hash: 'other', actions: [] })),
            waitForAction: vi.fn(async () => ({
                tx_hash: 'other', actions: [{ action: 'DEPLOY', action_index: '5000' }],
            })),
            getAction: vi.fn(async () => ({ status: 'valid', code_hash: 'b'.repeat(64), chunk_index: 0 })),
        });
        const vault = resumableVault({ index: 0, txid: 'other', actionIndex: null });
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent.filter((p) => p.VERSION === '4').map((p) => p.CHUNK_INDEX)).toEqual(['0', '1', '2']);
    });
});

// The assembling leg on a resume must be the one that was PLANNED.
describe('a resumed run assembles from the record, not from current arguments', () => {
    // Own the mock's state: these read `mock.calls` to find the ASSEMBLER, and a
    // call recorded by an earlier describe would shift which leg that is.
    beforeEach(() => submitAction.mockReset());

    it('uses the stored assembleParams rather than rebuilding from opts', async () => {
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: HASH, code: 'x'.repeat(500), totalChunks: 3, stage: 'chunking',
            // What the ORIGINAL deploy planned: a stakeable v3 with a constructor arg.
            assembleParams: {
                VERSION: '3', CODE_HASH: HASH, GAS_LIMIT: '250000',
                CONSTRUCTOR_PARAMS: 'seed', COOLDOWN_BLOCKS: '144', SLASH_DESTINATION: 'BURN',
            },
            chunks: [
                { index: 0, txid: 't0', actionIndex: '900' },
                { index: 1, txid: 't1', actionIndex: '901' },
                { index: 2, txid: null, actionIndex: null },
            ],
        });
        const sdk = fakeSdk({
            getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH, chunk_index: 0 })),
        });
        // Deliberately WRONG current arguments - the shape a resume actually has,
        // since the form's resume button restores only the code and the name.
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: { action_index: 1 } }));
        const { opts } = baseOpts({
            vault,
            sdk,
            opts: { resumeId: 'r1', gasLimit: '999', constructorParams: undefined, cooldownBlocks: undefined },
        });
        // getAction is stubbed to report chunk_index 0 for every read, so only
        // chunk 0 verifies; chunks 1 and 2 are re-sent. What matters here is the
        // ASSEMBLER, which is the last leg.
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        const assembler = sent[sent.length - 1];
        expect(assembler.VERSION, 'a stakeable v3 deploy resumed as a non-stakeable v2').toBe('3');
        expect(assembler.GAS_LIMIT, 'the resumed assembler used the current field, not the planned limit')
            .toBe('250000');
        expect(assembler.CONSTRUCTOR_PARAMS, 'the constructor argument was dropped on resume').toBe('seed');
        expect(assembler.COOLDOWN_BLOCKS).toBe('144');
        expect(assembler.SLASH_DESTINATION).toBe('BURN');
    });

    it('still rebuilds from opts for a FRESH run, and when the stored params are for another source', async () => {
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: { action_index: 1 } }));
        const { opts } = baseOpts({ opts: { gasLimit: '123456' } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent[sent.length - 1].GAS_LIMIT).toBe('123456');

        // A record whose stored params carry a different CODE_HASH cannot be
        // trusted for this group; fall back to rebuilding rather than assembling
        // someone else's plan.
        submitAction.mockReset();
        submitAction.mockImplementation(async () => ({ txid: 'tx', indexed: { action_index: 1 } }));
        const vault = fakeVault();
        vault.store.set('r2', {
            id: 'r2', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: HASH, code: 'x'.repeat(500), totalChunks: 3, stage: 'chunking',
            assembleParams: { VERSION: '2', CODE_HASH: 'c'.repeat(64), GAS_LIMIT: '777' },
            chunks: [{ index: 0, txid: null, actionIndex: null },
                { index: 1, txid: null, actionIndex: null },
                { index: 2, txid: null, actionIndex: null }],
        });
        const { opts: o2 } = baseOpts({ vault, opts: { resumeId: 'r2', gasLimit: '4242' } });
        await deployChunkedRun(o2);
        const sent2 = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent2[sent2.length - 1].GAS_LIMIT).toBe('4242');
    });
});

// Deferred assembly (the indexer's DEPLOY_DEFERRED_ASSEMBLY rule): a chunk group
// deploys at whichever piece COMPLETES it, so the contract's action_index is not
// the assembler's whenever the pieces confirmed out of order - which a reorg can
// do to a run this flow sequenced correctly. Two consequences the wallet has to
// carry, and both cost real money if it does not:
//
//   - a resume that re-sends an already-broadcast assembler lands it against a
//     COMPLETE group, which the indexer deploys inline: a second contract, at a
//     second index, paid for twice;
//   - recording the assembler's own index as the contract addresses a contract
//     that is not there.
//
// The explorer answers both on the assembler's action detail, with
// `deployed_contract_index` and the `assembly_status` that makes the poll
// terminate.
describe('a resumed assembler asks what it already produced before re-sending', () => {
    // Braces on purpose: `mockReset()` RETURNS the mock, and a beforeEach that
    // returns a function hands vitest a teardown hook, which it then calls -
    // invoking the mock itself with no arguments after every test.
    beforeEach(() => { submitAction.mockReset(); });

    const ASM = '3000';
    const CONTRACT = '3002';

    /** A record interrupted DURING the assembling leg's indexer wait. */
    function assemblingVault(extra = {}) {
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: HASH, code: 'x'.repeat(500), totalChunks: 3, stage: 'assembling',
            assembleParams: { VERSION: '2', CODE_HASH: HASH, GAS_LIMIT: '100000' },
            deployTxid: 'tx-assembler', contractActionIndex: null,
            chunks: [
                { index: 0, txid: 't0', actionIndex: '900' },
                { index: 1, txid: 't1', actionIndex: '901' },
                { index: 2, txid: 't2', actionIndex: '902' },
            ],
            ...extra,
        });
        return vault;
    }

    /**
     * getAction has to answer for two different kinds of row here: the carrier
     * rows `verifyRecordedChunks` reads on a fall-through, and the assembler's
     * detail carrying the deferred-assembly fields.
     */
    function sdkWithAssembler(assemblerDetails) {
        const details = [...assemblerDetails];
        return fakeSdk({
            getTransaction: vi.fn(async () => ({
                tx_hash: 'tx-assembler', actions: [{ action: 'DEPLOY', action_index: ASM }],
            })),
            getAction: vi.fn(async (idx) => {
                if (['900', '901', '902'].includes(String(idx))) {
                    return { status: 'valid', code_hash: HASH, chunk_index: Number(idx) - 900 };
                }
                return details.length > 1 ? details.shift() : details[0];
            }),
        });
    }

    it('submits NOTHING when the group already deployed, and records the looked-up index', async () => {
        const vault = assemblingVault();
        const sdk = sdkWithAssembler([{
            action_index: ASM,
            status: 'pending: CODE_HASH (awaiting chunks)',
            deployed_contract_index: Number(CONTRACT),
            assembly_status: 'valid',
        }]);
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        const res = await deployChunkedRun(opts);

        expect(submitAction).not.toHaveBeenCalled();
        expect(sdk.waitForAction).not.toHaveBeenCalled();
        const record = vault.store.get('r1');
        expect(record.contractActionIndex).toBe(CONTRACT);
        expect(record.stage).toBe('done');
        expect(res.contractActionIndex).toBe(CONTRACT);
        expect(res.txid).toBe('tx-assembler');
    });

    it('polls while the group is still assembling, then takes the index it lands on', async () => {
        const vault = assemblingVault();
        const pending = {
            action_index: ASM,
            status: 'pending: CODE_HASH (awaiting chunks)',
            deployed_contract_index: null,
            assembly_status: 'pending: CODE_HASH (awaiting chunks)',
        };
        const sdk = sdkWithAssembler([
            pending,
            pending,
            {
                action_index: ASM,
                status: 'pending: CODE_HASH (awaiting chunks)',
                deployed_contract_index: CONTRACT,
                assembly_status: 'valid',
            },
        ]);
        const { opts } = baseOpts({
            vault, sdk, opts: { resumeId: 'r1', waitOpts: { timeout: 5000, pollInterval: 1 } },
        });
        await deployChunkedRun(opts);

        expect(submitAction).not.toHaveBeenCalled();
        expect(sdk.getAction).toHaveBeenCalledTimes(3);
        expect(vault.store.get('r1').contractActionIndex).toBe(CONTRACT);
    });

    it('stops resumably, without re-sending, when the poll runs out on a pending group', async () => {
        const vault = assemblingVault();
        const sdk = sdkWithAssembler([{
            action_index: ASM,
            deployed_contract_index: null,
            assembly_status: 'pending: CODE_HASH (awaiting chunks)',
        }]);
        const { opts } = baseOpts({
            vault, sdk, opts: { resumeId: 'r1', waitOpts: { timeout: 5, pollInterval: 1 } },
        });
        await expect(deployChunkedRun(opts)).rejects.toThrow(/can be resumed/);
        expect(submitAction).not.toHaveBeenCalled();
        expect(vault.store.get('r1').stage).toBe('assembling');
    });

    it('re-sends exactly one assembler when the first one failed terminally', async () => {
        // A consumed assembler (the completing piece hashed to something else)
        // keeps a null index forever, so the status is the only terminator. The
        // group is complete, so the re-sent assembler deploys inline.
        const vault = assemblingVault();
        const sdk = sdkWithAssembler([{
            action_index: ASM,
            deployed_contract_index: null,
            assembly_status: 'invalid: CODE_HASH (mismatch)',
        }]);
        submitAction.mockImplementation(async () => ({ txid: 'tx-2', indexed: { action_index: 3100 } }));
        sdk.getAction.mockImplementation(async (idx) => (String(idx) === '3100'
            ? { action_index: 3100, deployed_contract_index: 3100, assembly_status: 'valid' }
            : String(idx) === ASM
                ? { action_index: ASM, deployed_contract_index: null, assembly_status: 'invalid: CODE_HASH (mismatch)' }
                : { status: 'valid', code_hash: HASH, chunk_index: Number(idx) - 900 }));
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);

        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent).toHaveLength(1);
        expect(sent[0].VERSION).toBe('2');
        expect(vault.store.get('r1')).toMatchObject({ stage: 'done', contractActionIndex: '3100' });
    });

    it('waits on the txid first when the assembling leg has not indexed yet', async () => {
        const vault = assemblingVault();
        const sdk = fakeSdk({
            // Still unmined at resume time, so the txid resolves to no action.
            getTransaction: vi.fn(async () => ({ tx_hash: 'tx-assembler', actions: [] })),
            waitForAction: vi.fn(async () => ({
                tx_hash: 'tx-assembler', actions: [{ action: 'DEPLOY', action_index: ASM }],
            })),
            getAction: vi.fn(async () => ({
                action_index: ASM, deployed_contract_index: CONTRACT, assembly_status: 'valid',
            })),
        });
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);

        expect(sdk.waitForAction).toHaveBeenCalledWith('tx-assembler', undefined);
        expect(submitAction).not.toHaveBeenCalled();
        expect(vault.store.get('r1').contractActionIndex).toBe(CONTRACT);
    });

    it('records the assembling leg s txid at BROADCAST, so a resume has something to ask about', async () => {
        // The write side of the same defect: `stampChunkTxid` is a no-op for the
        // assembler (it carries no chunk index), so without this stamp an
        // interrupted run resumes with stage `assembling` and no txid, and re-sends.
        const vault = fakeVault();
        const seen = [];
        submitAction.mockImplementation(async (args) => {
            const isAssembler = args.actionData.params.VERSION !== '4';
            args.onProgress('waiting', { txid: isAssembler ? 'tx-asm' : 'tx-chunk' });
            if (isAssembler) {
                const rec = [...vault.store.values()][0];
                seen.push({ deployTxid: rec.deployTxid, stage: rec.stage });
            }
            return { txid: isAssembler ? 'tx-asm' : 'tx-chunk', indexed: { action_index: 7 } };
        });
        const { opts } = baseOpts({ vault });
        await deployChunkedRun(opts);
        // In the record DURING the assembling leg, before its indexer wait returned.
        expect(seen).toEqual([{ deployTxid: 'tx-asm', stage: 'assembling' }]);
    });
});

describe('a fresh run records the contract index the explorer resolves', () => {
    beforeEach(() => { submitAction.mockReset(); });

    it('takes deployed_contract_index over the assembling leg s own index', async () => {
        let n = 0;
        submitAction.mockImplementation(async () => {
            n += 1;
            return { txid: `tx${n}`, indexed: { action_index: 1000 + n } };
        });
        const vault = fakeVault();
        const sdk = fakeSdk({
            getAction: vi.fn(async () => ({
                // The assembler landed pending and a carrier completed the group.
                status: 'pending: CODE_HASH (awaiting chunks)',
                deployed_contract_index: 1006,
                assembly_status: 'valid',
            })),
        });
        const { opts } = baseOpts({ vault, sdk });
        const res = await deployChunkedRun(opts);
        const record = [...vault.store.values()][0];
        // The assembling leg indexed at 1004; the contract is at 1006.
        expect(record.contractActionIndex).toBe('1006');
        expect(res.contractActionIndex).toBe('1006');
        expect(record.stage).toBe('done');
    });

    it('falls back to the leg s own index only when the explorer serves neither field', async () => {
        let n = 0;
        submitAction.mockImplementation(async () => {
            n += 1;
            return { txid: `tx${n}`, indexed: { action_index: 1000 + n } };
        });
        const vault = fakeVault();
        // An explorer predating the field: a `valid` assembler IS the contract.
        const sdk = fakeSdk({
            getAction: vi.fn(async () => ({ status: 'valid', code_hash: HASH })),
        });
        const { opts } = baseOpts({ vault, sdk });
        await deployChunkedRun(opts);
        expect([...vault.store.values()][0].contractActionIndex).toBe('1004');
    });

    it.each(['out_of_resource', 'failed', 'reverted'])
    ('keeps a final transaction with status %s out of the published state', async (status) => {
        let n = 0;
        submitAction.mockImplementation(async () => {
            n += 1;
            return { txid: `tx${n}`, indexed: { action_index: 1000 + n } };
        });
        const vault = fakeVault();
        const sdk = fakeSdk({
            getAction: vi.fn(async () => ({
                status,
                deployed_contract_index: null,
                assembly_status: status,
            })),
        });
        const { opts } = baseOpts({ vault, sdk });

        await expect(deployChunkedRun(opts)).rejects.toMatchObject({ code: 'start-up-failed' });
        const record = [...vault.store.values()][0];
        expect(record).toMatchObject({
            stage: 'assembling',
            contractActionIndex: null,
            failureCode: 'start-up-failed',
            failureReason: status,
        });
    });
});

// An indexer can hold a mined block for several minutes (a price time-sync
// barrier on Dogecoin testnet is one real cause), which outlasts one round of
// the SDK's indexer wait. A leg the chain already holds must keep waiting,
// and must never be sent twice.
describe('a leg that outlasts one indexer-wait round keeps waiting while it is on chain', () => {
    const ROUND_MS = 120000;
    const MINED = 67937853;

    beforeEach(() => {
        submitAction.mockReset();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-09-26T12:00:00Z'));
    });
    afterEach(() => { vi.useRealTimers(); });

    function timeoutError(txid) {
        return Object.assign(new Error(`Transaction ${txid} was not indexed within ${ROUND_MS}ms. `
            + 'It may still be in the mempool awaiting a block; check the transaction '
            + 'before rebuilding it, since re-sending would spend the same inputs again.'), {
            code: 'CONFIRMATION_TIMEOUT',
        });
    }

    /**
     * A waiter that spends one full round (on the faked clock) before timing
     * out, `timeouts[txid]` times per txid, then answers with the leg indexed.
     */
    function roundWaiter(timeouts) {
        const left = { ...timeouts };
        let next = 5000;
        return vi.fn(async (txid) => {
            if ((left[txid] ?? 0) !== 0) {
                if (left[txid] > 0) left[txid] -= 1;
                vi.setSystemTime(Date.now() + ROUND_MS);
                throw timeoutError(txid);
            }
            next += 1;
            return { tx_hash: txid, actions: [{ action: 'DEPLOY', action_index: String(next), status: 'valid' }] };
        });
    }

    /** submitAction the way submitWithSigner drives it: stamp at broadcast, then wait. */
    function submitThroughWait() {
        let n = 0;
        submitAction.mockImplementation(async (args) => {
            n += 1;
            const txid = `tx${n}`;
            args.onProgress('waiting', { txid });
            const indexed = await args.waitForTxid(txid, args.waitOpts);
            return { txid, indexed };
        });
    }

    function encoderSaying({ block = null, utxos = [] } = {}) {
        return {
            getTxBlock: vi.fn(async () => (block ? { block_hash: 'bh', block_height: block } : null)),
            getUTXOs: vi.fn(async () => ({ utxos })),
        };
    }

    it('continues to the next chunk once a confirmed chunk indexes on a later round', async () => {
        submitThroughWait();
        const sdk = fakeSdk({ waitForAction: roundWaiter({ tx1: 2 }), encoder: encoderSaying({ block: MINED }) });
        const vault = fakeVault();
        const events = [];
        const { opts } = baseOpts({ vault, sdk, opts: { onProgress: (phase, data) => events.push([phase, data]) } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        // Every chunk once, in order, then the assembler: nothing was re-sent.
        expect(sent.map((p) => p.CHUNK_INDEX || 'asm')).toEqual(['0', '1', '2', 'asm']);
        expect(sdk.waitForAction.mock.calls.filter((c) => c[0] === 'tx1')).toHaveLength(3);
        const record = [...vault.store.values()][0];
        expect(record.stage).toBe('done');
        expect(record.chunks[0]).toMatchObject({ txid: 'tx1', actionIndex: '5001' });
        expect(record.indexerWait).toBeNull();
        expect(events.filter(([phase]) => phase === 'chunk-indexer-wait')).toHaveLength(2);
    });

    it('reports the waiting state through the progress callback and on the record', async () => {
        submitThroughWait();
        const sdk = fakeSdk({
            waitForAction: roundWaiter({ tx1: 1 }),
            encoder: encoderSaying({ utxos: [{ txid: 'tx1', vout: 1, confirmations: 0 }] }),
        });
        const vault = fakeVault();
        const notes = [];
        const put = vault.pendingDeploys.put;
        vault.pendingDeploys.put = vi.fn(async (r) => { if (r.indexerWait) notes.push(r.indexerWait); return put(r); });
        const events = [];
        const { opts } = baseOpts({ vault, sdk, opts: { onProgress: (phase, data) => events.push([phase, data]) } });
        await deployChunkedRun(opts);
        const waits = events.filter(([phase]) => phase === 'chunk-indexer-wait').map(([, d]) => d);
        expect(waits).toEqual([expect.objectContaining({ index: 0, total: 3, txid: 'tx1', chainState: 'mempool' })]);
        expect(notes[0]).toMatchObject({ leg: 0, total: 3, txid: 'tx1', chainState: 'mempool' });
        expect(typeof notes[0].since).toBe('string');
    });

    it('fails after the patience runs out when the chunk is confirmed but never indexed', async () => {
        submitThroughWait();
        const sdk = fakeSdk({ waitForAction: roundWaiter({ tx1: -1 }), encoder: encoderSaying({ block: MINED }) });
        const vault = fakeVault();
        const { opts } = baseOpts({ vault, sdk });
        const started = Date.now();
        const err = await deployChunkedRun(opts).catch((e) => e);
        expect(err).toBeInstanceOf(Error);
        expect(err.chainState).toBe('confirmed');
        expect(err.message).toMatch(/Chunk 1 of 3 \(tx1\) is confirmed on chain/);
        expect(err.message).toMatch(/Do not send it again/);
        expect(err.message).not.toMatch(/re-sending would spend|send this chunk again/);
        expect(Date.now() - started).toBeGreaterThanOrEqual(15 * 60 * 1000);
        expect(submitAction).toHaveBeenCalledTimes(1);
        // The txid stays on the record, so a resume waits on it instead of re-sending.
        expect([...vault.store.values()][0].chunks[0]).toMatchObject({ txid: 'tx1', actionIndex: null });
    });

    it('fails with the dropped message when the chunk is neither confirmed nor in the mempool', async () => {
        submitThroughWait();
        const sdk = fakeSdk({ waitForAction: roundWaiter({ tx1: -1 }), encoder: encoderSaying() });
        const { opts } = baseOpts({ sdk });
        const err = await deployChunkedRun(opts).catch((e) => e);
        expect(err.chainState).toBe('dropped');
        expect(err.message).toMatch(/neither confirmed on chain nor still pending/);
        expect(err.message).toMatch(/send this chunk again/);
        // Two readings a round apart, not the whole patience.
        expect(sdk.waitForAction).toHaveBeenCalledTimes(2);
    });

    function interruptedVault() {
        const vault = fakeVault();
        vault.store.set('r1', {
            id: 'r1', walletId: 'w1', chainId: 'c', sourceAddress: FROM.address,
            codeHash: HASH, code: 'x'.repeat(500), totalChunks: 3, stage: 'chunking',
            assembleParams: { VERSION: '2', CODE_HASH: HASH, GAS_LIMIT: '100000' },
            chunks: [
                { index: 0, txid: 'mined', actionIndex: null },
                { index: 1, txid: null, actionIndex: null },
                { index: 2, txid: null, actionIndex: null },
            ],
        });
        return vault;
    }

    it('a resume waits out the indexer on a mined chunk instead of re-sending it', async () => {
        submitThroughWait();
        const sdk = fakeSdk({
            // The explorer transaction record comes from the indexer that is behind.
            getTransaction: vi.fn(async () => ({ tx_hash: 'mined', actions: [] })),
            waitForAction: roundWaiter({ mined: 3 }),
            encoder: encoderSaying({ block: MINED }),
        });
        const vault = interruptedVault();
        const { opts } = baseOpts({ vault, sdk, opts: { resumeId: 'r1' } });
        await deployChunkedRun(opts);
        const sent = submitAction.mock.calls.map((c) => c[0].actionData.params);
        expect(sent.filter((p) => p.VERSION === '4').map((p) => p.CHUNK_INDEX)).toEqual(['1', '2']);
        expect(vault.store.get('r1').chunks[0].actionIndex).toBe('5001');
    });

    it('a resume stops without sending anything when a mined chunk is still not indexed', async () => {
        submitThroughWait();
        const sdk = fakeSdk({
            getTransaction: vi.fn(async () => ({ tx_hash: 'mined', actions: [] })),
            waitForAction: roundWaiter({ mined: -1 }),
            encoder: encoderSaying({ block: MINED }),
        });
        const { opts } = baseOpts({ vault: interruptedVault(), sdk, opts: { resumeId: 'r1' } });
        await expect(deployChunkedRun(opts)).rejects.toThrow(/Chunk 1 of 3 \(mined\) is confirmed on chain/);
        expect(submitAction).not.toHaveBeenCalled();
    });
});
