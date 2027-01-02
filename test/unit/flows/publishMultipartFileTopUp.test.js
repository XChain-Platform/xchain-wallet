// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { publishMultipartFile } from '../../../packages/core/src/flows/publishMultipartFile.js';
import { createPendingFileUpload } from '../../../packages/core/src/schemas/pendingFileUpload.js';

const SOURCE = { address: 'bcrt1qsource', publicKey: `02${'ab'.repeat(32)}`, derivationPath: "m/84'/1'/0'/0/0" };
const BYTES = Uint8Array.of(7, 8, 9);
const FILE_HASH = 'cd'.repeat(32);
const FUNDING = 'f0'.repeat(32);
const DESCRIPTOR = { coin: 'bitcoin', ticker: 'BTC', addressTypes: ['p2wpkh'] };
// What the encoder below asks for a commit: 1000 with one input, 68 for each further one.
const NEED = 1000;
const INPUT = 68;
const FLOOR = 100;
const keyOf = (coin) => `${coin.txid}:${coin.vout}`;
const idOf = (text) => createHash('sha256').update(text).digest('hex');
const refusal = (message, data) => Object.assign(new Error(message), { data });

// A chain that refuses spent coins and an encoder that holds the coins of each build.
function chainWith(coins) {
    const state = {
        coins: new Map(coins.map((coin) => [keyOf(coin), coin])),
        spentBy: new Map(),
        sent: new Set(),
        builds: new Map(),
        held: new Map(),
        // Builds that were handed back again do not count.
        created: [],
        built: 0,
        revealBack: 300,
        files: [],
        beforeSend: () => {},
        afterSend: () => {},
        extraFee: 0,
    };
    const unspent = () => [...state.coins.values()].filter((coin) => !state.spentBy.has(keyOf(coin)));
    // Set coins aside for a later wave: it spends the coins it is given, all of them.
    function fund(opts) {
        expect(opts.options).toEqual({ exactInputs: true });
        const total = opts.utxos.reduce((sum, coin) => sum + coin.value, 0);
        const paid = opts.customOutputs.reduce((sum, output) => sum + output.value, 0);
        const fee = 11 + 43 * (opts.customOutputs.length + 1) + INPUT * opts.utxos.length + state.extraFee;
        const id = `fund${state.built}`;
        state.built += 1;
        state.builds.set(id, {
            inputs: opts.utxos.map((coin) => ({ prevTxHash: coin.txid, prevTxIndex: coin.vout, value: coin.value })),
            outputs: [...opts.customOutputs, { address: SOURCE.address, value: total - paid - fee }]
                .map((output) => ({ ...output, scriptPubKeyHex: '0014aa', scriptType: 'p2wpkh' })),
        });
        state.created.push({ id, keys: opts.utxos.map(keyOf), funding: true });
        return { psbt: id, reservation: { id } };
    }
    const encoder = {
        createTx: vi.fn(async (opts) => {
            if (opts.customOutputs) return fund(opts);
            const keys = opts.utxos.map(keyOf);
            const reserved = keys.filter((key) => state.held.has(key));
            if (reserved.length > 0) {
                throw refusal(`options.exactInputs names ${reserved.length} outpoint(s) reserved by a transaction built in the last 5 minutes (${reserved})`);
            }
            const total = opts.utxos.reduce((sum, coin) => sum + coin.value, 0);
            const required = NEED + INPUT * (keys.length - 1);
            if (total < required) {
                throw refusal(`insufficient funds: selected inputs total ${total} but ${required} is required (outputs 600 + fee ${required - 600})`, {
                    reason: 'INSUFFICIENT_FUNDS', available: total, outputs: 600, fee: required - 600,
                });
            }
            const id = `psbt${state.built}`;
            state.built += 1;
            // A raised floor goes onto the data output, and the reveal pays it back.
            const raised = Math.max(0, Number(opts.dust ?? FLOOR) - FLOOR);
            if (total < required + raised) {
                throw refusal('insufficient funds', {
                    reason: 'INSUFFICIENT_FUNDS', available: total, outputs: 600 + raised, fee: required - 600,
                });
            }
            const change = total - required - raised - (keys.length > 1 ? state.extraFee : 0);
            const outputs = [{ scriptType: 'p2tr', address: 'bcrt1pcarrier', value: 600 + raised }];
            if (change >= FLOOR) outputs.push({ address: SOURCE.address, value: change });
            state.builds.set(id, {
                inputs: opts.utxos.map((coin) => ({ prevTxHash: coin.txid, prevTxIndex: coin.vout })), outputs,
            });
            state.builds.set(`${id}r`, {
                inputs: [{ prevTxHash: idOf(id), prevTxIndex: 0 }],
                outputs: [{ address: SOURCE.address, value: state.revealBack + raised }],
            });
            keys.forEach((key) => state.held.set(key, id));
            state.created.push({ id, keys });
            return { psbt: id, revealPsbt: `${id}r`, reservation: { id } };
        }),
        releaseInputs: vi.fn(async (id) => {
            state.held.forEach((by, key) => { if (by === id) state.held.delete(key); });
            state.created = state.created.filter((build) => build.id !== id);
        }),
        broadcastTx: vi.fn(async (txHex) => {
            state.beforeSend(txHex);
            const { inputs, outputs } = state.builds.get(txHex);
            const txid = idOf(txHex);
            if (state.sent.has(txid)) throw new Error('txn-already-in-mempool');
            const spent = inputs.map((input) => `${input.prevTxHash}:${input.prevTxIndex}`);
            if (spent.some((key) => !state.coins.has(key) || state.spentBy.has(key))) {
                throw new Error('bad-txns-inputs-missingorspent');
            }
            spent.forEach((key) => state.spentBy.set(key, txid));
            outputs.forEach((output, vout) => state.coins.set(`${txid}:${vout}`, {
                txid, vout, value: output.value, confirmations: 1, scriptPubKey: '0014aa', foreign: output.address !== SOURCE.address,
            }));
            state.sent.add(txid);
            state.afterSend(txHex);
        }),
        getTxBlock: async (txid) => (txid === FUNDING || state.sent.has(txid) ? { block_height: 12 } : null),
        getUTXOs: async () => ({ utxos: unspent().filter((coin) => !coin.foreign) }),
    };
    let actionIndex = 40;
    const sdk = {
        encoder,
        wallet: {
            decomposePsbt: (id) => state.builds.get(id),
            getBitcoinNetwork: () => ({ dustThreshold: FLOOR }),
        },
        getUnconfirmed: async () => [],
        waitForAction: async (txid) => {
            if (!state.sent.has(txid)) throw new Error('not indexed');
            actionIndex += 1;
            return { actions: [{ action: 'FILE', action_index: actionIndex }] };
        },
        getFiles: async () => ({ data: state.files }),
        getAction: async () => ({ data: [{ multipart: { status: state.assembled ?? 'complete', file_hash: FILE_HASH } }] }),
    };
    return { state, sdk, encoder };
}

const free = (n, value, confirmations = 1) => ({
    txid: idOf(`coin${n}`), vout: n, value, confirmations, scriptPubKey: '0014aa',
});
const setAside = (values, txid) => values.map((value, vout) => ({
    txid, vout, value, confirmations: 1, scriptPubKey: '0014aa', address: SOURCE.address,
}));

// A two-part upload an older wallet funded; `values` are for its manifest, part 0 and part 1.
// More than two parts fill the first wave, and the manifest goes into the next one.
function savedUpload(values, fundingTxid = FUNDING, totalParts = 2) {
    const record = createPendingFileUpload({
        walletId: 'wallet-1',
        chainId: 'bitcoin-regtest',
        sourceAddress: SOURCE.address,
        originalSha256: createHash('sha256').update(BYTES).digest('hex'),
        fileHash: FILE_HASH,
        meta: { name: 'saved.bin', type: 'application/saved', title: '', memo: '' },
        lane: 'envelope',
        buildMode: 'one_call',
        gate: null,
        compression: '',
        totalParts,
        totalBytes: 2 * totalParts,
        approvedRate: 1,
        fundingOutputs: setAside(values, fundingTxid),
        ...(totalParts > 2 ? { wave: {
            index: 0,
            fundingTxid,
            fundingOutputs: setAside(values, fundingTxid),
            pieces: values.map((_value, index) => ({ index, signedTxids: [], txid: null, actionIndex: null })),
        } } : {}),
        linkTarget: null,
    });
    record.wave.fundingTxid = fundingTxid;
    record.stage = 'sending';
    return record;
}

// A gated plan names no byte length for its parts.
function plan(totalParts = 2, gated = false) {
    return {
        parts: Array.from({ length: totalParts }, (_unused, partIndex) => ({
            partIndex, rawData: Uint8Array.of(1, 2), ...(gated ? {} : { byteLength: 2 }), digest: '11'.repeat(32),
        })),
        fileHash: FILE_HASH,
        totalParts,
        totalBytes: 2 * totalParts,
        compression: '',
        manifestParams: {
            fileHash: FILE_HASH, totalParts, totalBytes: 2 * totalParts, name: 'saved.bin', type: 'application/saved',
            title: '', memo: '', gateTicker: '', encryptionMethod: '', keyHash: '', gateMinAmount: '', compression: '',
        },
    };
}

function setup({ values = [5000, 5000, 900], coins = [free(1, 9000)], others = [], held = [], parts = 2, gated = false } = {}) {
    const record = savedUpload(values, FUNDING, parts);
    const chain = chainWith([
        ...setAside(values, FUNDING), ...others.flatMap((other) => other.wave.fundingOutputs), ...coins,
    ]);
    const rows = new Map([record, ...others].map((row) => [row.id, structuredClone(row)]));
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => ({ psbtHex, txid: idOf(psbtHex), txHex: psbtHex })),
    };
    const press = ({ run = publishMultipartFile, ...extra } = {}) => run({
        vault: {
            pendingFileUploads: {
                put: async (row) => { rows.set(row.id, structuredClone(row)); },
                get: async (id) => structuredClone(rows.get(id) ?? null),
                findBy: async (field, value) => [...rows.values()].filter((row) => row[field] === value),
            },
        },
        walletId: 'wallet-1',
        chainId: 'bitcoin-regtest',
        from: SOURCE,
        bytes: BYTES,
        resumeId: record.id,
        signer,
        sdkRegistry: { get: () => chain.sdk },
        chainRegistry: { get: () => DESCRIPTOR },
        outputFloor: FLOOR,
        sizes: { envelopePairVbytes: () => 800, standardPairBytes: () => 800 },
        planMultipartFile: async () => plan(parts, gated),
        heldCoins: async () => held,
        sleep: async () => {},
        indexPatienceMs: 1,
        multipartPollMs: 1,
        ...extra,
    });
    // Ask for the price, approve it and go on.
    const agree = async (extra = {}) => press({ ...extra, ...yes((await press(extra)).topUp) });
    return { ...chain, rows, signer, press, agree };
}

const yes = ({ more, cost, plan: approvedPlan }) => ({ approvedTopUp: more, approvedCost: cost, approvedPlan });

const commitsOnChain = ({ state }) => state.created.filter(({ id }) => state.sent.has(idOf(id)));
const atAddress = ({ state }) => [...state.coins.values()]
    .filter((coin) => !coin.foreign && !state.spentBy.has(keyOf(coin))).reduce((sum, coin) => sum + coin.value, 0);
const toppedUp = ({ state }) => state.created.filter(({ keys }) => keys.length > 1);

describe('a saved upload with a part funded too low', () => {
    it('names the cost first, with nothing signed or sent, then finishes once it is approved', async () => {
        const h = setup();
        const asked = await h.press();
        // 100 missing and one more input. A part keeps what neither half pays back.
        const cost = 2 * (NEED - 300) + (900 + 168 - 300);
        expect(asked).toEqual({
            topUp: {
                ticker: 'BTC',
                more: '168',
                setAside: '10900',
                back: String(10_900 + 168 - cost),
                cost: String(cost),
                plan: expect.stringMatching(/^[0-9a-f]{64}$/),
            },
        });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.encoder.broadcastTx).not.toHaveBeenCalled();

        const before = atAddress(h);
        const done = await h.press(yes(asked.topUp));
        expect(done.record.stage).toBe('complete');
        expect(before - atAddress(h)).toBe(cost);
        expect(commitsOnChain(h)).toHaveLength(3);
        // Its own coin stays the first input of the one commit that took more.
        expect(toppedUp(h).map(({ keys }) => keys)).toEqual([[`${FUNDING}:2`, expect.any(String)]]);
    });

    it('asks again when less than the cost was approved', async () => {
        const h = setup();
        const { topUp } = await h.press();
        expect((await h.press({ ...yes(topUp), approvedTopUp: '167' })).topUp).toEqual(topUp);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('covers two short parts from one coin, the second with the change of the first', async () => {
        const h = setup({ values: [900, 5000, 800] });
        const { topUp } = await h.press();
        expect(topUp.more).toBe(String(168 + 268));
        expect((await h.press(yes(topUp))).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('says exactly what is missing, and that sum is enough', async () => {
        const h = setup({ values: [5000, 5000, 400], coins: [] });
        expect((await h.press()).topUp).toEqual({ ticker: 'BTC', missing: '668' });
        const less = free(5, 667);
        h.state.coins.set(keyOf(less), less);
        expect((await h.press()).topUp.missing).toBeDefined();
        h.state.coins.delete(keyOf(less));
        h.state.coins.set(keyOf(free(6, 668)), free(6, 668));
        expect((await h.agree()).record.stage).toBe('complete');
    });

    it('leaves coins held by another send or set aside for another upload alone', async () => {
        const other = savedUpload([7000, 7000, 7000], 'e0'.repeat(32));
        const h = setup({ held: [free(1, 9000)], others: [other] });
        expect((await h.press()).topUp.missing).toBeDefined();
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('stops unsigned when it cannot read which coins are held', async () => {
        const h = setup();
        const heldCoins = async () => { throw new Error('queue unreadable'); };
        await expect(h.press({ approvedTopUp: '9999', approvedCost: '9999', heldCoins })).rejects.toThrow('queue unreadable');
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('never signs a part that costs more than was approved', async () => {
        const h = setup({ values: [900, 5000, 5000] });
        const low = await h.press();
        h.state.extraFee = 50;
        const { topUp } = await h.press(yes(low.topUp));
        expect(Number(topUp.cost)).toBe(Number(low.topUp.cost) + 50);
        expect(topUp.more).toBe('218');
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        const before = atAddress(h);
        expect((await h.press(yes(topUp))).record.stage).toBe('complete');
        expect(before - atAddress(h)).toBe(Number(topUp.cost));
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('signs nothing when the real build takes more than the priced one did', async () => {
        const h = setup({ values: [900, 5000, 5000] });
        const { topUp } = await h.press();
        h.encoder.createTx.mockClear();
        const build = h.encoder.createTx.getMockImplementation();
        h.encoder.createTx.mockImplementation((opts) => {
            // The price takes three builds: what is missing, a part and the file list.
            if (h.encoder.createTx.mock.calls.length > 3) h.state.extraFee = 50;
            return build(opts);
        });
        const again = await h.press(yes(topUp));
        expect(Number(again.topUp.cost)).toBe(Number(topUp.cost) + 50);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('asks again when less than the cost was approved for the whole upload', async () => {
        const h = setup();
        const { topUp } = await h.press();
        const again = await h.press({ ...yes(topUp), approvedCost: String(Number(topUp.cost) - 1) });
        expect(again.topUp).toEqual(topUp);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('asks again before it signs a pair that would cost more than was shown', async () => {
        const h = setup({ values: [900, 5000, 5000] });
        const { topUp } = await h.press();
        // The reveals of this run pay back less than those the price was worked out from.
        const sign = h.signer.signPsbt.getMockImplementation();
        h.signer.signPsbt.mockImplementation(async (args) => {
            h.state.revealBack = 299;
            return sign(args);
        });
        const before = atAddress(h);
        const again = await h.press(yes(topUp));
        expect(Number(again.topUp.cost)).toBe(2 * (NEED - 300) + 1);
        expect(before - atAddress(h)).toBeLessThanOrEqual(Number(topUp.cost));
        // One pair is out; of the next, nothing is signed, sent or saved.
        expect(commitsOnChain(h)).toHaveLength(1);
        expect(h.signer.signPsbt).toHaveBeenCalledTimes(2);
        expect([...h.rows.values()][0].wave.pieces.map((piece) => Boolean(piece.txid))).toEqual([true, false, false]);
        // Every build is handed back, so the new approval finds its coins free.
        expect((await h.press(yes(again.topUp))).record.stage).toBe('complete');
        expect(before - atAddress(h)).toBeLessThanOrEqual(Number(topUp.cost) + 2);
    });

    it('pays back what is too small for change instead of leaving it to the fee', async () => {
        const plenty = (await setup({ values: [900, 5000, 5000] }).press()).topUp;
        const h = setup({ values: [900, 5000, 5000], coins: [free(1, 250)] });
        const { topUp } = await h.press();
        expect(topUp).toMatchObject({ more: '250', cost: plenty.cost });
        const before = atAddress(h);
        expect((await h.press(yes(topUp))).record.stage).toBe('complete');
        expect(before - atAddress(h)).toBe(Number(topUp.cost));
    });

    it('prices and finishes a gated upload, whose parts name no byte length', async () => {
        const h = setup({ values: [900, 5000, 5000], gated: true });
        expect((await h.press()).topUp.more).toBe('168');
        expect((await h.agree()).record.stage).toBe('complete');
    });

    it('takes an approval for no other plan, and none at all without one', async () => {
        const h = setup();
        const { topUp } = await h.press();
        const all = yes(topUp);
        for (const wrong of [
            { approvedTopUp: all.approvedTopUp },
            { ...all, approvedPlan: undefined },
            { ...all, approvedPlan: 'ab'.repeat(32) },
            { ...all, approvedTopUp: '99999' },
            { ...all, approvedCost: '99999' },
            { ...all, approvedCost: undefined },
        ]) expect((await h.press(wrong)).topUp).toEqual(topUp);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('takes an approval only for the chain and address the upload is on', async () => {
        const h = setup();
        const wrong = { code: 'RESUME_SOURCE_MISMATCH' };
        await expect(h.press({ approvedTopUp: '202', chainId: 'litecoin-regtest' })).rejects.toMatchObject(wrong);
        await expect(h.press({ approvedTopUp: '202', from: { ...SOURCE, address: 'bcrt1qother' } })).rejects.toMatchObject(wrong);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('passes over a coin another build holds', async () => {
        const h = setup({ values: [900, 5000, 5000], coins: [free(1, 9000), free(2, 9500)] });
        h.state.held.set(keyOf(free(1, 9000)), 'another build');
        expect((await h.agree()).record.stage).toBe('complete');
        expect(toppedUp(h)[0].keys[1]).toBe(keyOf(free(2, 9500)));
    });

    it('calls no coin missing that another build only holds for now', async () => {
        const h = setup({ values: [900, 5000, 5000], coins: [free(1, 9000)] });
        h.state.held.set(keyOf(free(1, 9000)), 'another build');
        await expect(h.press()).rejects.toThrow(/reserved/);
        expect(h.state.sent.size).toBe(0);
        h.state.held.clear();
        expect((await h.agree()).record.stage).toBe('complete');
    });
});

describe('a stuck upload of two waves', () => {
    const PARTS = 100;
    const waves = () => setup({
        parts: PARTS,
        values: Array.from({ length: PARTS }, (_unused, index) => (index === PARTS - 1 ? 900 : 5000)),
        coins: [free(1, 90_000)],
    });
    const fundings = ({ state }) => state.created.filter(({ id, funding }) => funding && state.sent.has(idOf(id)));

    it('is named one price for all that is left, and never takes more', async () => {
        const h = waves();
        const { topUp } = await h.press();
        const before = atAddress(h);
        const done = await h.press(yes(topUp));
        expect(done.record.stage).toBe('complete');
        // 101 pairs and the funding of the second wave.
        expect(Number(topUp.cost)).toBe(101 * (NEED - 300) + INPUT + 11 + 2 * 43 + INPUT);
        expect(before - atAddress(h)).toBe(Number(topUp.cost));
        expect(fundings(h)).toHaveLength(1);
    });

    it('asks again, unsigned, when setting coins aside for the second wave costs more', async () => {
        const h = waves();
        const { topUp } = await h.press();
        h.state.afterSend = () => { h.state.extraFee = h.state.sent.size >= 2 * PARTS ? 50 : 0; };
        const again = await h.press(yes(topUp));
        expect(again.topUp).toMatchObject({ setAside: '0' });
        expect(fundings(h)).toHaveLength(0);
        h.state.held.clear();
        const before = atAddress(h);
        expect((await h.press(yes(again.topUp))).record.stage).toBe('complete');
        expect(before - atAddress(h)).toBe(Number(again.topUp.cost));
    });

    it('sends the saved funding when the wallet closed before it went out', async () => {
        const h = waves();
        const { topUp } = await h.press();
        const before = atAddress(h);
        h.state.beforeSend = (txHex) => { if (txHex.startsWith('fund')) throw new Error('closed'); };
        await expect(h.press(yes(topUp))).rejects.toThrow('closed');
        h.state.beforeSend = () => {};
        h.state.held.clear();
        const inBlock = h.encoder.getTxBlock;
        h.encoder.getTxBlock = async (txid) => inBlock(txid);
        expect((await h.press()).record.stage).toBe('complete');
        expect(fundings(h)).toHaveLength(1);
        expect(before - atAddress(h)).toBe(Number(topUp.cost));
    });

    it('asks before the second wave is paid for when the wallet closed between the two', async () => {
        const h = waves();
        const { topUp } = await h.press();
        const write = h.rows.set.bind(h.rows);
        h.rows.set = (id, row) => {
            write(id, row);
            if (row.wave?.index === 1) throw new Error('closed');
        };
        await expect(h.press(yes(topUp))).rejects.toThrow('closed');
        h.rows.set = write;
        h.state.held.clear();
        const next = await h.press();
        expect(next.topUp).toMatchObject({ setAside: '0' });
        expect(fundings(h)).toHaveLength(0);
        expect((await h.press(yes(next.topUp))).record.stage).toBe('complete');
    });
});

describe('a topped-up part is never paid twice', () => {
    const isToppedUp = (h, suffix) => (txHex) => toppedUp(h).some(({ id }) => `${id}${suffix}` === txHex);
    const closeBefore = (h, suffix) => {
        const hit = isToppedUp(h, suffix);
        h.state.beforeSend = (txHex) => { if (hit(txHex)) throw new Error('closed'); };
    };
    const reopen = (h) => {
        h.state.beforeSend = () => {};
        h.state.held.clear();
    };

    it.each([['commit', ''], ['reveal', 'r']])('when the server answers an error although its %s went out', async (_name, suffix) => {
        const h = setup();
        const hit = isToppedUp(h, suffix);
        h.state.afterSend = (txHex) => { if (hit(txHex)) throw new Error('socket hang up'); };
        await expect(h.agree()).rejects.toThrow('socket hang up');
        h.state.afterSend = () => {};
        reopen(h);
        expect((await h.press()).record.stage).toBe('complete');
        expect(toppedUp(h)).toHaveLength(1);
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it.each([['commit', ''], ['reveal', 'r']])('when the wallet closes after noting the part and before its %s', async (_name, suffix) => {
        const h = setup();
        closeBefore(h, suffix);
        await expect(h.agree()).rejects.toThrow('closed');
        reopen(h);
        expect((await h.press()).record.stage).toBe('complete');
        expect(toppedUp(h)).toHaveLength(1);
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('when the added coin was spent elsewhere before the part went out', async () => {
        const h = setup({ values: [900, 5000, 5000], coins: [free(1, 9000), free(2, 9500)] });
        closeBefore(h, '');
        await expect(h.agree()).rejects.toThrow('closed');
        reopen(h);
        h.state.spentBy.set(keyOf(free(1, 9000)), 'elsewhere');
        const { topUp } = await h.press();
        expect(topUp.more).toBe('168');
        expect((await h.press(yes(topUp))).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('when two windows press Continue at once', async () => {
        const h = setup();
        const approval = yes((await h.press()).topUp);
        const both = await Promise.allSettled([h.press(approval), h.press(approval)]);
        expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(both.find(({ status }) => status === 'rejected').reason.message).toMatch(/already running/);
        expect((await h.press()).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });
});

describe('a saved pair that never went out', () => {
    const coin = free(1, 9000);
    async function stopped(options) {
        const h = setup({ values: [900, 5000, 5000], ...options });
        h.state.beforeSend = () => { throw new Error('closed'); };
        await expect(h.agree()).rejects.toThrow('closed');
        h.state.beforeSend = () => {};
        h.state.held.clear();
        h.broadcasts = h.encoder.broadcastTx.mock.calls.length;
        return h;
    }
    const saved = (h) => [...h.rows.values()].find((row) => row.wave?.fundingTxid === FUNDING).wave.pieces[0];

    it('is built anew with another coin once something else holds its added one', async () => {
        const h = await stopped({ coins: [coin, free(2, 9500)] });
        expect(saved(h).added).toEqual([{ txid: coin.txid, vout: coin.vout }]);
        const heldCoins = async () => [coin];
        const { topUp } = await h.press({ heldCoins });
        expect(topUp.more).toBe('168');
        expect(h.encoder.broadcastTx).toHaveBeenCalledTimes(h.broadcasts);
        // The old pair gives the coin free for whatever holds it now.
        expect(saved(h).resend).toBeUndefined();
        expect(saved(h).added).toBeUndefined();

        const done = await h.press({ heldCoins, ...yes(topUp) });
        expect(done.record.stage).toBe('complete');
        expect(h.state.spentBy.has(keyOf(coin))).toBe(false);
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('is asked for again when the wallet closes while its new pair is being saved', async () => {
        const h = await stopped({ coins: [coin, free(2, 9500)] });
        const heldCoins = async () => [coin];
        const write = h.rows.set.bind(h.rows);
        let saves = 0;
        h.rows.set = (id, row) => {
            if (row.wave?.pieces[0].resend && (saves += 1) > 1) throw new Error('disk stopped');
            return write(id, row);
        };
        await expect(h.agree({ heldCoins })).rejects.toThrow('disk stopped');
        h.rows.set = write;
        h.state.held.clear();
        expect((await h.agree({ heldCoins })).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('goes out as it is when only its own first transaction holds the coin', async () => {
        const h = await stopped();
        const heldCoins = async () => [{ ...coin, sent: true, sentBy: saved(h).signedTxids[0] }];
        expect((await h.press({ heldCoins })).record.stage).toBe('complete');
        expect(toppedUp(h)).toHaveLength(1);
    });

    it('goes on with its second half although something claims a coin its first one spent', async () => {
        const h = setup({ values: [900, 5000, 5000] });
        h.state.beforeSend = (txHex) => { if (txHex.endsWith('r')) throw new Error('closed'); };
        await expect(h.agree()).rejects.toThrow('closed');
        h.state.beforeSend = () => {};
        h.state.held.clear();
        expect((await h.press({ heldCoins: async () => [coin] })).record.stage).toBe('complete');
        expect(toppedUp(h)).toHaveLength(1);
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it.each([
        ['names what is missing while that is the only coin', [coin], undefined],
        ['lets the other upload take a different coin', [coin, free(2, 9500)], 'complete'],
    ])('keeps its coin from another upload: %s', async (_name, coins, stage) => {
        const other = savedUpload([900, 5000, 5000], 'e0'.repeat(32));
        const h = await stopped({ others: [other], coins });
        const first = await h.press({ resumeId: other.id });
        if (!stage) expect(first.topUp.missing).toBeDefined();
        else expect((await h.press({ resumeId: other.id, ...yes(first.topUp) })).record.stage).toBe(stage);
        expect(h.state.spentBy.has(keyOf(coin))).toBe(false);
        expect((await h.press()).record.stage).toBe('complete');
        expect(h.state.spentBy.has(keyOf(coin))).toBe(true);
    });

    it('is not sent again while the chain cannot be read', async () => {
        const h = await stopped();
        const away = async () => { throw new Error('unavailable'); };
        h.encoder.getTxBlock = away;
        h.sdk.getUnconfirmed = away;
        h.sdk.waitForAction = away;
        await expect(h.press()).rejects.toThrow();
        const again = h.encoder.broadcastTx.mock.calls.slice(h.broadcasts).map(([txHex]) => txHex);
        expect(again.filter((txHex) => saved(h).resend.includes(txHex))).toEqual([]);
    });
});

describe('a stop at any other moment', () => {
    it.each([1, 2])('while signing step %s costs nothing', async (step) => {
        const h = setup({ values: [900, 5000, 5000] });
        const sign = h.signer.signPsbt.getMockImplementation();
        let calls = 0;
        h.signer.signPsbt.mockImplementation(async (args) => {
            calls += 1;
            if (calls === step) throw new Error('closed while signing');
            return sign(args);
        });
        await expect(h.agree()).rejects.toThrow('closed while signing');
        expect(h.state.sent.size).toBe(0);
        h.state.held.clear();
        expect((await h.agree()).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('while the pair is being saved leaves its coin free for the part', async () => {
        const h = setup({ values: [900, 5000, 5000] });
        const write = h.rows.set.bind(h.rows);
        h.rows.set = (id, row) => {
            if (!row.wave?.pieces.some((piece) => piece.resend && piece.txid)) return write(id, row);
            h.rows.set = write;
            throw new Error('disk stopped');
        };
        await expect(h.agree()).rejects.toThrow('disk stopped');
        h.state.held.clear();
        expect((await h.agree()).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });

    it('in two separate wallets never publishes a part twice', async () => {
        const second = await import('../../../packages/core/src/flows/publishMultipartFile.js?second');
        const h = setup({ values: [900, 5000, 5000] });
        const approval = yes((await h.press()).topUp);
        const both = await Promise.allSettled([
            h.press(approval), h.press({ ...approval, run: second.publishMultipartFile }),
        ]);
        expect(both.some(({ status }) => status === 'fulfilled')).toBe(true);
        expect(commitsOnChain(h)).toHaveLength(3);
    });
});

describe('a store that holds the signed pairs', () => {
    // Each pair is as long as the longest one of a full part.
    const PAIR = 2_200_000;
    function shortThroughout() {
        const h = setup({ values: [900, 900, 900], coins: [1, 2, 3, 4].map((n) => free(n, 9000)) });
        h.signer.signPsbt.mockImplementation(async ({ psbtHex }) => (
            { psbtHex, txid: idOf(psbtHex), txHex: psbtHex.padEnd(PAIR / 2, ' ') }
        ));
        const send = h.encoder.broadcastTx.getMockImplementation();
        h.encoder.broadcastTx.mockImplementation((txHex) => send(txHex.trim()));
        return h;
    }
    const savedSize = (row) => (row.wave?.pieces ?? []).flatMap((piece) => piece.resend ?? []).join('').length;
    const paidParts = (h) => commitsOnChain(h).filter(({ keys }) => keys.some((key) => key.startsWith(FUNDING)));

    it('drops a long pair once its part is numbered, before it signs the next one', async () => {
        const h = shortThroughout();
        let most = 0;
        const put = h.rows.set.bind(h.rows);
        h.rows.set = (id, row) => { most = Math.max(most, savedSize(row)); return put(id, row); };
        expect((await h.agree()).record.stage).toBe('complete');
        expect(most).toBe(PAIR);
        expect([...h.rows.values()].map(savedSize)).toEqual([0]);
        expect(paidParts(h)).toHaveLength(3);
    });

    it('keeps the pair of a part that is not numbered yet, and signs no other', async () => {
        const h = shortThroughout();
        const numbered = h.sdk.waitForAction;
        h.sdk.waitForAction = async () => { throw new Error('the chain cannot be read'); };
        await expect(h.agree()).rejects.toThrow('the chain cannot be read');
        const [row] = h.rows.values();
        expect(row.wave.pieces.filter((piece) => piece.resend && piece.added)).toHaveLength(1);
        expect(paidParts(h)).toHaveLength(1);

        h.sdk.waitForAction = numbered;
        expect((await h.agree()).record.stage).toBe('complete');
        expect(paidParts(h)).toHaveLength(3);
    });
});

describe('a network that asks for more than the saved rate', () => {
    const refusals = {
        'the encoder': 'feePerKb 1000 base units/kB produces fee 400, below the node relay minimum 800 base units for a ~400-byte transaction',
        'the node': 'min relay fee not met, 400 < 800',
    };

    it.each(Object.entries(refusals))('is named as the reason when %s refuses', async (who, message) => {
        const h = setup({ values: [900, 5000, 5000] });
        const { topUp } = await h.press();
        const call = who === 'the node' ? h.encoder.broadcastTx : h.encoder.createTx;
        call.mockImplementation(async () => { throw new Error(message); });
        await expect(h.press(yes(topUp))).rejects.toMatchObject({ code: 'FILE_FEE_TOO_LOW' });
        expect(h.state.sent.size).toBe(0);
    });
});

describe('an upload another device worked on', () => {
    function spentElsewhere() {
        const h = setup({ values: [5000, 5000, 5000] });
        const record = [...h.rows.values()][0];
        record.wave.pieces[0].txid = 'aa'.repeat(32);
        record.wave.pieces[0].signedTxids = ['bb'.repeat(32), 'aa'.repeat(32)];
        h.state.spentBy.set(`${FUNDING}:0`, 'elsewhere');
        h.state.files = [
            { source: 'bcrt1qsomebody', action_index: 70, tx_hash: '70'.repeat(32) },
            { source: SOURCE.address, action_index: 71, tx_hash: '71'.repeat(32) },
        ];
        return h;
    }

    it('is complete here too once the chain holds the whole file', async () => {
        const h = spentElsewhere();
        const done = await h.press();
        expect(done).toMatchObject({ fileId: '71', txid: '71'.repeat(32), record: { stage: 'complete' } });
        expect([...h.rows.values()][0].stage).toBe('complete');
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('asks for nothing when this device never signed the part the other one sent', async () => {
        const h = setup({ values: [900, 5000, 5000] });
        const [record] = h.rows.values();
        record.wave.pieces[1].txid = 'cc'.repeat(32);
        record.wave.pieces[1].signedTxids = ['cc'.repeat(32)];
        h.state.sent.add('cc'.repeat(32));
        h.state.spentBy.set(`${FUNDING}:0`, 'elsewhere');
        h.state.files = [{ source: SOURCE.address, action_index: 71, tx_hash: '71'.repeat(32) }];
        expect(await h.press()).toMatchObject({ fileId: '71', record: { stage: 'complete' } });
        expect(h.encoder.createTx).not.toHaveBeenCalled();
    });

    it('still says a coin is gone while the file is not whole', async () => {
        const h = spentElsewhere();
        h.state.assembled = 'pending';
        await expect(h.press()).rejects.toMatchObject({ code: 'FUNDING_OUTPUT_SPENT' });
    });

    it('never advises to discard when the chain cannot be asked', async () => {
        const h = spentElsewhere();
        h.sdk.getFiles = async () => { throw new Error('explorer away'); };
        await expect(h.press()).rejects.toThrow('explorer away');
    });
});

describe('a coin this upload set aside is gone', () => {
    it.each([['a part', 1], ['the file list', 2]])('stops before it asks or signs when it was for %s', async (_name, vout) => {
        const h = setup({ values: [900, 5000, 5000] });
        h.state.spentBy.set(`${FUNDING}:${vout}`, 'elsewhere');
        const before = atAddress(h);
        await expect(h.press()).rejects.toMatchObject({ code: 'FUNDING_OUTPUT_SPENT' });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.encoder.createTx).not.toHaveBeenCalled();
        expect(atAddress(h)).toBe(before);
    });

    it('is complete when the chain holds the whole file, with nothing sent from here before', async () => {
        const h = setup();
        [0, 1, 2].forEach((vout) => h.state.spentBy.set(`${FUNDING}:${vout}`, 'elsewhere'));
        h.state.files = [{ source: SOURCE.address, action_index: 71, tx_hash: '71'.repeat(32) }];
        expect(await h.press()).toMatchObject({ fileId: '71', record: { stage: 'complete' } });
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('says nothing about a coin while the coin list cannot be read', async () => {
        const h = setup();
        h.encoder.getUTXOs = async () => { throw new Error('coin list away'); };
        await expect(h.press()).rejects.toThrow('coin list away');
    });
});

describe('a wallet that closes in the middle of an ordinary part', () => {
    async function closedAt(hit) {
        const h = setup({ values: [5000, 5000, 5000] });
        h.state.beforeSend = (txHex) => { if (hit(txHex)) throw new Error('closed'); };
        await expect(h.press()).rejects.toThrow('closed');
        h.state.beforeSend = () => {};
        h.state.held.clear();
        return h;
    }

    it('sends the second half of it later', async () => {
        const h = await closedAt((txHex) => txHex.endsWith('r'));
        expect(h.state.sent.size).toBe(1);
        expect((await h.press()).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
        expect([...h.rows.values()][0].wave?.pieces.some((piece) => piece.sending) ?? false).toBe(false);
    });

    it('builds it again when nothing of it went out', async () => {
        const h = await closedAt(() => true);
        expect((await h.press()).record.stage).toBe('complete');
        expect(commitsOnChain(h)).toHaveLength(3);
    });
});

describe('a saved upload that is not short', () => {
    it('continues without a question and without a trial build', async () => {
        const h = setup({ values: [5000, 5000, 5000] });
        expect((await h.press()).record.stage).toBe('complete');
        expect(h.encoder.createTx).toHaveBeenCalledTimes(3);
    });

    it('tries a part set aside under the new estimate before it asks for anything', async () => {
        const h = setup({ values: [5000, 5000, 1000], coins: [] });
        expect((await h.press()).record.stage).toBe('complete');
        expect(h.encoder.releaseInputs).toHaveBeenCalledTimes(1);
        expect(toppedUp(h)).toHaveLength(0);
    });
});
