// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: the durable record of a broadcast precedes the broadcast.
//
// submitAction tracks the PendingTx lifecycle through the onProgress callback it
// hands to submitWithSigner: the 'broadcasting' phase is where it durably puts
// `status: 'broadcasting'` with the txid and signed bytes. That callback is async,
// and it runs one line above `broadcastTx`, so the network cannot accept a
// transaction before restart recovery has everything needed to retry those exact
// bytes.
//
// These pin ORDER, and the fail-closed half: a record that cannot be written must
// stop the send, exactly as recordPendingCommit already does for the envelope
// commit. Nothing here asserts what the auto-pay watcher then does with that row.

import { describe, it, expect, vi } from 'vitest';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { faithfulRegistry } from '../../helpers/atomicBuild/faithfulBuild.js';

// A commit with one data leg and a reveal that spends it, as decomposePsbt reads them
const revealLegs = (commitTxid, encoding) => {
    const scriptType = encoding === 'P2WSH' ? 'p2wsh' : 'p2sh';
    const script = { [scriptType === 'p2wsh' ? 'witnessScriptHex' : 'redeemScriptHex']: '0100' };
    return { inputs: [{ prevTxHash: commitTxid, prevTxIndex: 0, scriptType, ...script }], outputs: [{ scriptType, scriptPubKeyHex: '6a00', value: 0 }] };
};

function harness({ progressDelayMs = 0, progressThrows = false } = {}) {
    const trace = [];
    const encoder = {
        createTx: vi.fn(async () => ({ psbt: '70736274ff', encoding: 'OP_RETURN' })),
        broadcastTx: vi.fn(async () => { trace.push('broadcast'); return {}; }),
        spendP2sh: vi.fn(async () => ({ psbt: '70736274ff' })),
    };
    const sdkRegistry = faithfulRegistry({
            encoder,
            actions: { createAction: () => ({ actionString: 'FILE|0|a.txt|text/plain', action: 'FILE', version: 0 }) },
    });
    // Stands in for submitAction's composedOnProgress: async, and the durable put
    // only lands after an await - which is precisely why firing it unawaited raced.
    const onProgress = vi.fn(async (phase) => {
        if (phase !== 'broadcasting') return;
        if (progressDelayMs) await new Promise(r => setTimeout(r, progressDelayMs));
        if (progressThrows) { trace.push('durable-write-failed'); throw new Error('vault write failed'); }
        trace.push('durable-broadcasting');
    });
    return { sdkRegistry, encoder, onProgress, trace };
}

const call = (h) => submitWithSigner({
    sdkRegistry: h.sdkRegistry,
    chainId: 'BTC',
    chainRegistry: { get: () => ({}) },
    actionData: { action: 'FILE', params: {} },
    encoderOpts: { pubkey: '03abc', rawData: 'x' },
    signer: { signPsbt: vi.fn(async () => ({ txHex: 'signed-hex', txid: 'TXID' })) },
    signingPaths: [{ inputIndex: 0, path: "m/86'/0'/0'/0/3" }],
    onProgress: h.onProgress,
});

describe('submitWithSigner durably records the broadcast before making it', () => {

    it('waits for the broadcasting progress write, even when it awaits', async () => {
        const h = harness({ progressDelayMs: 5 });
        await call(h);
        expect(h.trace).toEqual(['durable-broadcasting', 'broadcast']);
        expect(h.onProgress).toHaveBeenCalledWith('broadcasting', {
            txid: 'TXID',
            txHex: 'signed-hex',
        });
    });

    it('a durable write that fails stops the send (no money moves unrecorded)', async () => {
        const h = harness({ progressThrows: true });
        await expect(call(h)).rejects.toThrow(/vault write failed/);
        expect(h.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(h.trace).toEqual(['durable-write-failed']);
    });

    it('a synchronous onProgress (the default caller shape) still broadcasts', async () => {
        const h = harness();
        h.onProgress = (phase) => { if (phase === 'broadcasting') h.trace.push('sync-progress'); };
        await call(h);
        expect(h.trace).toEqual(['sync-progress', 'broadcast']);
    });
});

// A node that already holds these exact bytes answers a re-send with
// txn-already-in-mempool or txn-already-known: the broadcast was delivered.
describe('submitWithSigner reads an already-on-network answer as delivery', () => {
    const IN_MEMPOOL = () => new Error('Encoder RPC error: txn-already-in-mempool');
    const KNOWN = () => new Error('Encoder RPC error: txn-already-known');

    // `answers` scripts each broadcastTx call in order: an Error rejects, anything else resolves.
    function scripted({ encoding = 'OP_RETURN', answers = [] } = {}) {
        let n = 0;
        const encoder = {
            createTx: vi.fn(async () => ({ psbt: 'PHASE1', encoding })),
            broadcastTx: vi.fn(async () => {
                const a = answers[n++];
                if (a instanceof Error) throw a;
                return {};
            }),
            spendP2sh: vi.fn(async () => ({ psbt: 'PHASE2' })),
        };
        const signer = {
            kind: 'software',
            signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: `txid-${psbtHex}` })),
        };
        const args = {
            sdkRegistry: faithfulRegistry({
                encoder,
                actions: { createAction: () => ({ actionString: 'DEPLOY|0|x|1', action: 'DEPLOY', version: 0 }) },
                wallet: { decomposePsbt: () => revealLegs('txid-PHASE1', encoding) },
            }),
            chainId: 'litecoin-regtest',
            chainRegistry: { get: () => ({ id: 'litecoin-regtest', coin: 'litecoin' }) },
            actionData: { action: 'DEPLOY', params: { VERSION: '0', CODE: 'x', GAS_LIMIT: '1' } },
            encoderOpts: { pubkey: 'pub' },
            signer,
            signingPaths: [{ inputIndex: 0, path: 'm/0' }],
        };
        return { encoder, signer, args };
    }

    it.each([['in mempool', IN_MEMPOOL], ['known', KNOWN]])('resolves a single-phase send the node already holds (%s)', async (_label, answer) => {
        const h = scripted({ answers: [answer()] });
        const result = await submitWithSigner(h.args);
        expect(result.txid).toBe('txid-PHASE1');
        expect(h.encoder.broadcastTx).toHaveBeenCalledTimes(1);
    });

    it('continues a P2SH send to phase 2 when phase 1 is already on the network', async () => {
        const h = scripted({ encoding: 'P2SH', answers: [KNOWN(), 'ok'] });
        const result = await submitWithSigner(h.args);
        expect(h.encoder.spendP2sh).toHaveBeenCalledOnce();
        expect(h.encoder.broadcastTx).toHaveBeenCalledTimes(2);
        expect(h.encoder.broadcastTx.mock.calls[1][0]).toBe('TX(PHASE2)');
        expect(result.txid).toBe('txid-PHASE2');
    });

    it('resolves with the phase-2 txid when phase 2 is already in the mempool', async () => {
        const h = scripted({ encoding: 'P2SH', answers: ['ok', IN_MEMPOOL()] });
        const result = await submitWithSigner(h.args);
        expect(result.txid).toBe('txid-PHASE2');
    });

    it.each([
        ['bad-txns-inputs-missingorspent'],
        ['ECONNREFUSED'],
    ])('still throws BroadcastFailedError for %s', async (reason) => {
        const h = scripted({ answers: [new Error(reason)] });
        await expect(submitWithSigner(h.args)).rejects.toMatchObject({
            name: 'BroadcastFailedError', phase: 'phase1', txid: 'txid-PHASE1',
        });
    });
});
