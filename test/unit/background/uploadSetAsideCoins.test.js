// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The coins a saved upload signed for stay out of every other send. Each send takes
// other coins, and is refused with the true reason only when those are not enough.

import { Transaction } from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { prebuiltPsbtFromComposed } from '../../../packages/core/src/flows/prebuiltPsbtFromComposed.js';
import { createPendingFileUpload } from '../../../packages/core/src/schemas/pendingFileUpload.js';
import {
    CHAIN, chainRegistry, people, world,
} from '../../helpers/largeSendWorld.js';

const point = (coin) => `${String(coin.txid).toLowerCase()}:${coin.vout}`;
const TICK = chainRegistry.get(CHAIN).nativeTicker ?? 'DOGE';
const ALL = 'Every coin at this address is set aside for an unfinished upload. Open Publish File and choose Continue or Discard, then try again.';
const CHOSEN = 'A coin this transaction needs is set aside for an unfinished upload. Start over to use other coins, or open Publish File and choose Continue or Discard.';
const REST = 'This is more than the free coins at this address. The other coins are set aside for an unfinished upload. Open Publish File and choose Continue or Discard, then try again.';

const coinsOf = async (w) => (await w.encoder.getUTXOs()).utxos.sort((a, b) => b.value - a.value);
const sum = (coins) => coins.reduce((total, coin) => total + coin.value, 0);
const spentBy = (w, from) => w.sent.slice(from).flatMap((txid) => Transaction.fromBuffer(w.raws.get(txid).toBuffer()).ins
    .map((input) => `${Buffer.from(input.hash).reverse().toString('hex')}:${input.index}`));

const payment = (w, sats, extra = {}) => ({
    chainId: CHAIN, from: w.from, to: people(w.network, 1, 9_000)[0], tick: TICK, amount: (sats / 1e8).toFixed(8), ...extra,
});
const token = (w) => payment(w, 0, { tick: 'XCHAIN', amount: '1', feePerKb: 1000 });
const review = (w, request) => w.call('action.composeForConfirm', request);
const submit = (w, request, composed) => w.call('action.send', { ...request, prebuiltPsbt: prebuiltPsbtFromComposed(composed.result) });
async function send(w, request) {
    const composed = await review(w, request);
    return composed.ok ? submit(w, request, composed) : composed;
}

function savedUpload(w, coin) {
    const record = createPendingFileUpload({
        walletId: w.wallet.id, chainId: CHAIN, sourceAddress: w.own,
        originalSha256: 'aa'.repeat(32), fileHash: 'bb'.repeat(32),
        meta: { name: 'a.bin', type: 'x/y', title: '', memo: '' },
        lane: 'standard', buildMode: 'one_call', gate: null, compression: '', totalParts: 2, totalBytes: 4, approvedRate: 1,
        fundingOutputs: [0, 1, 2].map((vout) => ({ txid: 'f0'.repeat(32), vout, value: 900, scriptPubKey: '0014aa', address: w.own })),
        linkTarget: null,
    });
    record.stage = 'sending';
    Object.assign(record.wave.pieces[0], { txid: 'ab'.repeat(32), resend: ['commit', 'reveal'], added: [coin] });
    return record;
}

// Two coins at the address, the larger one signed for by a saved upload.
async function heldWorld() {
    const w = await world({ sourceValue: 60_000_000 });
    expect(await send(w, payment(w, 20_000_000, { to: w.own }))).toMatchObject({ ok: true });
    const [held, free] = await coinsOf(w);
    expect(held.value).toBeGreaterThan(free.value);
    const upload = savedUpload(w, held);
    await w.vault.pendingFileUploads.put(upload);
    return { w, held, free, upload, from: w.sent.length };
}

const onlyHeld = (w, held) => { w.encoder.getUTXOs = async () => ({ utxos: [held] }); };

// The encoder's own refusal for a build the named coins do not cover.
function refusingShort(w, need) {
    const build = w.encoder.createTx;
    w.encoder.createTx = async (params) => {
        const { outputs, fee } = need(params);
        const available = sum(params.utxos);
        if (available >= outputs + fee) return build(params);
        throw Object.assign(new Error('Encoder RPC error: insufficient funds'), {
            code: 'ENCODER_RPC_ERROR', details: { context: { reason: 'INSUFFICIENT_FUNDS', available, outputs, fee } },
        });
    };
}

describe('coins a saved upload signed for', () => {
    it.each([
        ['a payment that was reviewed', (w) => send(w, payment(w, 1_000_000))],
        ['a payment built when it is signed', (w) => w.call('action.send', payment(w, 1_000_000))],
        ['a token send that was reviewed', (w) => send(w, token(w))],
        ['a token send built when it is signed', (w) => w.call('action.send', token(w))],
    ])('stay out of %s, which spends the other coin', async (_name, act) => {
        const { w, held, free, from } = await heldWorld();
        const answer = await act(w);
        expect(answer.error?.message).toBeUndefined();
        const spent = spentBy(w, from);
        expect(spent).toContain(point(free));
        expect(spent).not.toContain(point(held));
    });

    it.each([
        ['is reviewed', review],
        ['is built when it is signed', (w, request) => w.call('action.send', request)],
    ])('are named when no other coin is left and a payment %s', async (_name, act) => {
        const { w, held, from } = await heldWorld();
        onlyHeld(w, held);
        const refused = await act(w, payment(w, 100_000));
        expect(refused).toMatchObject({ ok: false, error: { name: 'CoinsHeldError', message: ALL } });
        expect((await w.call('action.quoteMaxSendable', payment(w, 100_000))).result)
            .toMatchObject({ coinsHeld: true, heldForUpload: true });
        expect(w.sent).toHaveLength(from);
    });

    it('are named when the other coins do not cover a payment, and only then', async () => {
        const { w, free } = await heldWorld();
        refusingShort(w, (params) => ({ outputs: params.customOutputs.reduce((total, out) => total + Number(out.value), 0), fee: 1_000 }));
        expect(await review(w, payment(w, free.value + 100_000)))
            .toMatchObject({ ok: false, error: { name: 'CoinsHeldError', message: REST } });
        const beyond = await review(w, payment(w, 900_000_000));
        expect(beyond).toMatchObject({ ok: false });
        expect(beyond.error.name).not.toBe('CoinsHeldError');
    });

    it('are named when the other coins do not cover the fee of a token send', async () => {
        const { w, free } = await heldWorld();
        refusingShort(w, () => ({ outputs: 0, fee: free.value + 1 }));
        expect(await review(w, token(w)))
            .toMatchObject({ ok: false, error: { name: 'CoinsHeldError', message: REST } });
    });

    it('refuse a payment reviewed before the upload took them, and a new one goes out', async () => {
        const w = await world({ sourceValue: 60_000_000 });
        await send(w, payment(w, 20_000_000, { to: w.own }));
        const request = payment(w, 1_000_000);
        const composed = await review(w, request);
        const [held] = await coinsOf(w);
        await w.vault.pendingFileUploads.put(savedUpload(w, held));
        const from = w.sent.length;
        expect(await submit(w, request, composed)).toMatchObject({ ok: false, error: { name: 'CoinsHeldError', message: CHOSEN } });
        expect(w.sent).toHaveLength(from);
        expect(await send(w, request)).toMatchObject({ ok: true });
        expect(spentBy(w, from)).not.toContain(point(held));
    });

    it('are refused when a person picks them, before anything is built', async () => {
        const { w, held } = await heldWorld();
        const builds = w.selections.length;
        expect(await review(w, payment(w, 100_000, { utxos: [held] })))
            .toMatchObject({ ok: false, error: { name: 'CoinsHeldError', message: CHOSEN } });
        expect(w.selections).toHaveLength(builds);
    });

    it('are marked in the coin list and left out of the balance a form offers', async () => {
        const { w, held, free } = await heldWorld();
        w.sdk.getUTXOs = w.encoder.getUTXOs;
        w.sdk.getBalances = async () => ({ total: 0, data: [] });
        w.sdk.getAddress = async () => ({ address: w.own, balances: { confirmed: String((held.value + free.value) / 1e8) } });
        const at = { chainId: CHAIN, address: w.own };
        const marks = (await w.call('utxos.address', at)).result.utxos.map((coin) => [point(coin), coin.setAside, coin.forUpload]);
        expect(marks).toHaveLength(2);
        expect(marks).toEqual(expect.arrayContaining([[point(held), true, true], [point(free), undefined, undefined]]));
        const { native } = (await w.call('balances.address', at)).result;
        expect(native).toMatchObject({ quantity: String(free.value), heldForUpload: String(held.value) });
        expect(native).not.toHaveProperty('heldForLargeSend');
    });

    it('are free again once the upload is discarded', async () => {
        const { w, held, upload, from } = await heldWorld();
        onlyHeld(w, held);
        expect(await w.call('pendingFileUploads.discard', { id: upload.id })).toMatchObject({ ok: true });
        expect(await send(w, payment(w, 1_000_000))).toMatchObject({ ok: true });
        expect(spentBy(w, from)).toEqual([point(held)]);
    });
});

describe('an address without a saved upload', () => {
    it('is paid from as before, with no coin named and no extra read of its coins', async () => {
        const w = await world({ sourceValue: 60_000_000 });
        const read = w.encoder.getUTXOs;
        let reads = 0;
        w.encoder.getUTXOs = async () => { reads += 1; return read(); };
        const asked = [];
        const build = w.encoder.createTx;
        w.encoder.createTx = async (params) => { asked.push([params.utxos, reads]); return build(params); };
        expect(await send(w, payment(w, 1_000_000))).toMatchObject({ ok: true });
        expect(asked).toEqual([[undefined, 0]]);
    });
});
