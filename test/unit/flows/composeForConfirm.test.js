// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// composeForConfirm single-encode pipeline (§5.3.1).

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import bitcoin from 'bitcoinjs-lib';
import { composeForConfirm } from '../../../packages/core/src/flows/composeForConfirm.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { getFiatRate } from '../../../packages/core/src/flows/priceLookup.js';

// A fixed coin price: a due $5.00 queue is 0.00005 coin = 5,000 sats.
vi.mock('../../../packages/core/src/flows/priceLookup.js', async (importOriginal) => ({
    ...(await importOriginal()),
    refreshFiatRates: vi.fn(async () => ({ updated: [] })),
    getFiatRate: vi.fn(() => ({ rate: 100000, stale: false, chainCoin: 'bitcoin', fiatCurrency: 'USD' })),
}));

function makeHarness({ adsEnabled = false, adsCanSubmit = false } = {}) {
    const createTx = vi.fn(async ({ data, ...opts }) => ({ psbt: 'PSBTHEX', encoding: 'OP_RETURN', _opts: opts }));
    const createAction = vi.fn(() => ({ actionString: 'SEND|0|JDOG|1|addr', action: 'SEND', version: 0 }));
    const sdk = {
        encoder: { createTx },
        actions: { createAction },
        wallet: { getBitcoinNetwork: () => ({ dustThreshold: 546 }) },
    };
    const sdkRegistry = { get: () => sdk };
    // Mainnet: only a mainnet send carries the automatic donation.
    // Use the canonical descriptor coin id so the release-pinned price floor applies.
    const chainRegistry = { get: () => ({ coin: 'bitcoin', networkKind: 'mainnet', adsDonationAddress: adsCanSubmit ? 'donateHere' : 'PLACEHOLDER_REPLACE_BEFORE_MAINNET' }) };
    const defaults = createDefaultSettings();
    // Due: the queue has reached its send-at total; otherwise donations are off.
    const settings = adsEnabled
        ? { ...defaults, ads: { ...defaults.ads, queued: '5', sendAt: '5' } }
        : { ...defaults, ads: { ...defaults.ads, perTransaction: '0' } };
    // Writable: a compose that plans the donation claims the queue first, and
    // one that cannot claim it composes without the donation.
    let stored = structuredClone(settings);
    const vault = {
        settings: {
            get: async () => structuredClone(stored),
            put: vi.fn(async (next) => { stored = structuredClone(next); }),
        },
    };
    return { sdk, sdkRegistry, chainRegistry, vault, createTx, createAction, stored: () => stored };
}

const BASE_ARGS = (h) => ({
    sdkRegistry: h.sdkRegistry, chainRegistry: h.chainRegistry, vault: h.vault,
    chainId: 'btc', actionData: { action: 'SEND', params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'addr' } },
    encoderOpts: { pubkey: 'pub', change: 'chg' }, source: 'chg',
});

describe('composeForConfirm', () => {

    it('runs createAction -> encoder.createTx and returns the composed PSBT + expectedOutputs', async () => {
        const h = makeHarness();
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(composed.psbt).toBe('PSBTHEX');
        expect(composed.encoding).toBe('OP_RETURN');
        expect(composed.actionString).toBe('SEND|0|JDOG|1|addr');
        expect(composed.expectedOutputs.encoding).toBe('OP_RETURN');
        expect(h.createAction).toHaveBeenCalledOnce();
        expect(h.createTx).toHaveBeenCalledOnce();
    });

    it('uses the Normal chain rate when the form supplies no fee choice', async () => {
        const h = makeHarness();
        h.chainRegistry.get = () => ({ coin: 'bitcoin', networkKind: 'mainnet' });
        await composeForConfirm(BASE_ARGS(h));
        expect(h.createTx.mock.calls[0][0].feePerKb).toBe(6_000);
    });

    it('folds the due donation output into customOutputs pre-modal but does NOT advance the queue', async () => {
        const h = makeHarness({ adsEnabled: true, adsCanSubmit: true });
        const composed = await composeForConfirm(BASE_ARGS(h));
        // The donation output is inside the encoderOpts used to build the PSBT...
        const custom = composed.encoderOpts.customOutputs;
        expect(custom.some((o) => o.address === 'donateHere' && o.value === 5000)).toBe(true);
        // ...and whitelisted-but-flagged in expectedOutputs.
        expect(composed.expectedOutputs.addressed.find((s) => s.address === 'donateHere').isAds).toBe(true);
        // ...the only settings write is the review claim on the queue...
        expect(h.vault.settings.put).toHaveBeenCalledTimes(1);
        expect(h.stored().ads.reserved).toMatchObject({ id: composed.adsPlan.reservationId, fiat: '5', review: true, pendingTxId: null });
        // ...and the queue itself was NOT committed.
        expect(h.stored().ads.queued).toBe('5');
        expect(h.stored().ads.donationCount).toBe(0);
        expect(composed.adsPlan).toMatchObject({ canSubmit: true, donationFiat: '5', currency: 'USD' });
    });

    it('builds without the donation when the address cannot cover it, and says so in the plan', async () => {
        const h = makeHarness({ adsEnabled: true, adsCanSubmit: true });
        h.createTx.mockImplementationOnce(async () => {
            throw Object.assign(new Error('Insufficient funds'), { data: { reason: 'INSUFFICIENT_FUNDS' } });
        });
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(h.createTx.mock.calls[0][0].customOutputs).toEqual([{ address: 'donateHere', value: 5000 }]);
        expect(h.createTx.mock.calls[1][0].customOutputs ?? []).toEqual([]);
        expect(composed.adsPlan).toMatchObject({ canSubmit: false, reason: 'unaffordable' });
        expect(composed.expectedOutputs.addressed.some((s) => s.address === 'donateHere')).toBe(false);
        expect(composed.encoderOpts.customOutputs ?? []).toEqual([]);
        // Rebuilt without it, so the review claim taken for it went back.
        expect(h.stored().ads.reserved).toBeUndefined();
    });

    it('builds once, without a donation, when there is no current price', async () => {
        getFiatRate.mockImplementationOnce(() => null);
        const h = makeHarness({ adsEnabled: true, adsCanSubmit: true });
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(h.createTx).toHaveBeenCalledTimes(1);
        expect(composed.adsPlan).toMatchObject({ canSubmit: false, reason: 'no-price' });
    });

    it('builds once, without a donation, when the converted output is dust', async () => {
        getFiatRate.mockImplementationOnce(() => ({ rate: 1e9, stale: false }));
        const h = makeHarness({ adsEnabled: true, adsCanSubmit: true });
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(h.createTx).toHaveBeenCalledTimes(1);
        expect(composed.adsPlan).toMatchObject({ canSubmit: false, reason: 'dust' });
    });

    it('propagates a createAction failure unwrapped (pre-modal reject path)', async () => {
        const h = makeHarness();
        h.sdk.actions.createAction = () => { throw new Error('bad params'); };
        await expect(composeForConfirm(BASE_ARGS(h))).rejects.toThrow('bad params');
    });

    it('throws when the chain is unknown', async () => {
        const h = makeHarness();
        h.chainRegistry.get = () => null;
        await expect(composeForConfirm(BASE_ARGS(h))).rejects.toThrow(/unknown chain/);
    });

    it('throws when the encoder is not initialized', async () => {
        const h = makeHarness();
        h.sdk.encoder = null;
        await expect(composeForConfirm(BASE_ARGS(h))).rejects.toThrow(/encoder not initialized/);
    });

    //The §5.3.2 check-3 verifier fails CLOSED when it gets no scripts,
    // so dropping them here did not weaken a check, it made every chunk-lane
    // action impossible to send: a three-recipient SEND is past one OP_RETURN,
    // takes the P2SH lane, and the confirm pipeline rejected it as tampered
    // before the modal opened. Every test around the check passed its own
    // scripts in, so this gap was invisible until a browser drove the form.
    it('carries the encoder\'s carrier scripts through to the tamper check', async () => {
        const h = makeHarness();
        h.sdk.encoder.createTx = vi.fn(async () => ({
            psbt: 'PSBTHEX', encoding: 'P2SH', carrierScripts: ['aa11', 'bb22'],
        }));
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(composed.encoding).toBe('P2SH');
        expect(composed.carrierScripts).toEqual(['aa11', 'bb22']);
    });

    it('reports no carrier scripts as an empty list, never undefined', async () => {
        // An encoder that returns none (older build, stripped response) must
        // still produce the shape the check reads, so "missing" reaches the
        // verifier as missing rather than as a malformed argument.
        const h = makeHarness();
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(composed.carrierScripts).toEqual([]);
    });
});

// A plain native-coin payment carries no XChain action.
//
// It used to compose `SEND|0|BTC|...`, which the indexer rejects outright (it
// has no native-coin ledger, so the TICK is unknown). That cost an output on
// every send and, once the pre-flight dry-run became reachable, surfaced as a
// "Will likely fail" verdict that disabled Approve on the wallet's most common
// operation. A payment with nothing to say is now just a payment.
describe('composeForConfirm bare native payments', () => {
    const NATIVE_ARGS = (h, params = {}) => ({
        ...BASE_ARGS(h),
        actionData: {
            action: 'SEND',
            params: { TICK: 'BTC', AMOUNT: '0.01', DESTINATION: 'bcrt1qdest', ...params },
        },
    });

    it('composes NO action and sends no data to the encoder', async () => {
        const h = makeHarness();
        const composed = await composeForConfirm(NATIVE_ARGS(h));

        expect(h.createAction).not.toHaveBeenCalled();
        expect(h.createTx.mock.calls[0][0].data).toBeUndefined();
        expect(composed.bareNativePayment).toBe(true);
        // Null, not '': callers must branch, not be handed an empty action that
        // looks parseable.
        expect(composed.actionString).toBeNull();
    });

    it('expects NO carrier output, so a stray OP_RETURN would be tamper', async () => {
        // The encoder still reports encoding 'OP_RETURN' (downstream single-tx
        // branches key off it). Passing that through would let the output-set
        // matcher wave through exactly the output this transaction must not have.
        const h = makeHarness();
        const composed = await composeForConfirm(NATIVE_ARGS(h));
        expect(composed.expectedOutputs.encoding).toBe('');
    });

    it('still pays the recipient', async () => {
        const h = makeHarness();
        await composeForConfirm(NATIVE_ARGS(h));
        const outs = h.createTx.mock.calls[0][0].customOutputs || [];
        expect(outs.some((o) => o.address === 'bcrt1qdest' && String(o.value) === '1000000')).toBe(true);
    });

    // A caller that pre-supplies the payment, as sendToken does on the atomic
    // path, must not pay twice: the tamper check reads the same customOutputs,
    // so it would approve the double payment.
    it.each([
        ['a bare payment', {}],
        ['a payment carrying a MEMO', { MEMO: 'hello' }],
    ])('pays a pre-supplied recipient output once on %s', async (_label, params) => {
        const h = makeHarness();
        const args = NATIVE_ARGS(h, params);
        args.encoderOpts = { ...args.encoderOpts, customOutputs: [{ address: 'bcrt1qdest', value: '1000000' }] };
        const composed = await composeForConfirm(args);
        const outs = h.createTx.mock.calls[0][0].customOutputs || [];
        expect(outs.filter((o) => o.address === 'bcrt1qdest')).toHaveLength(1);
        expect(composed.expectedOutputs.addressed.filter((s) => s.address === 'bcrt1qdest')).toHaveLength(1);
    });

    it('keeps the action when a MEMO is present: a memo needs a carrier', async () => {
        const h = makeHarness();
        const composed = await composeForConfirm(NATIVE_ARGS(h, { MEMO: 'hello' }));
        expect(composed.bareNativePayment).toBe(false);
        expect(h.createAction).toHaveBeenCalledOnce();
        expect(h.createTx.mock.calls[0][0].data).toBe('SEND|0|JDOG|1|addr');
    });

    it('leaves token sends completely alone', async () => {
        const h = makeHarness();
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(composed.bareNativePayment).toBe(false);
        expect(composed.actionString).toBe('SEND|0|JDOG|1|addr');
        expect(composed.expectedOutputs.encoding).toBe('OP_RETURN');
    });
});

// A BET composed on a chain where the native coin is the ONLY fee lane.
//
// This is the ledger's verify line one layer below the chain: compose a BET with
// the native-fee mode on and confirm a FEE_DESTINATION output is present in the
// PSBT the user is about to approve. It has to be HERE, inside the composed
// bytes, rather than added at submit time: the confirm page previews and the
// tamper check verifies exactly these outputs, so a fee output that appeared
// later would either be invisible to the user or read as tampering.
describe('composeForConfirm native-coin protocol fee (BET on LTC)', () => {
    const FEE_DEST = 'mfeesJdVLx23zhtsCveA8EEfmHX7qSV2Ls';

    function betHarness({ quote } = {}) {
        const createTx = vi.fn(async ({ data, ...opts }) => ({ psbt: 'PSBTHEX', encoding: 'OP_RETURN', _opts: opts }));
        const createAction = vi.fn(() => ({
            actionString: 'BET|2|2308|0|5', action: 'BET', version: 2,
        }));
        const sdk = {
            options: { network: 'litecoin-regtest' },
            encoder: { createTx },
            actions: { createAction },
            // A litecoin-regtest SDK, so the native fee pads to Litecoin's dust floor.
            wallet: { getBitcoinNetwork: () => ({ dustThreshold: 5460 }) },
            quoteNativeFee: vi.fn(async () => quote),
        };
        return {
            createTx,
            sdk,
            args: {
                sdkRegistry: { get: () => sdk },
                chainRegistry: { get: () => ({ coin: 'LTC', networkKind: 'regtest', adsDonationAddress: 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX' }) },
                vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
                chainId: 'litecoin-regtest',
                actionData: { action: 'BET', params: { VERSION: 2, FEED_ACTION_INDEX: '2308', OUTCOME: '0', AMOUNT: '5' } },
                encoderOpts: { pubkey: 'pub', change: 'chg', payFeeInNativeCoin: true },
                source: 'chg',
            },
        };
    }

    it('sizes a FEE_DESTINATION output from the quote and hides the flag from the encoder', async () => {
        const h = betHarness({
            quote: { supported: true, valid: true, feeDestination: FEE_DEST, requiredFeeSats: 31337 },
        });
        const composed = await composeForConfirm(h.args);

        const outs = composed.encoderOpts.customOutputs || [];
        expect(outs.some((o) => o.address === FEE_DEST && o.value === 31337)).toBe(true);
        // The same outputs the encoder was actually handed, not a parallel list.
        const built = h.createTx.mock.calls[0][0].customOutputs || [];
        expect(built.some((o) => o.address === FEE_DEST && o.value === 31337)).toBe(true);
        // `payFeeInNativeCoin` is the wallet's own control word; forwarding it
        // to the encoder would be an unknown param on the wire path.
        expect('payFeeInNativeCoin' in h.createTx.mock.calls[0][0]).toBe(false);
        expect(h.sdk.quoteNativeFee).toHaveBeenCalledOnce();
    });

    it('refuses to build the transaction when the fee cannot be priced', async () => {
        // Refusing costs nothing; building would spend a miner fee on an action
        // the chain rejects, and the native fee itself is never refunded.
        const h = betHarness({ quote: { supported: false, error: 'no oracle round' } });
        await expect(composeForConfirm(h.args)).rejects.toThrow(/native-coin fee pre-flight failed/);
        expect(h.createTx).not.toHaveBeenCalled();
    });

    it('adds nothing when the market is free (a zero-fee quote is still valid)', async () => {
        // Short markets fall inside the shared free window, so the quote is
        // valid with requiredFeeSats 0; a dust output there would be waste.
        const h = betHarness({
            quote: { supported: true, valid: true, feeDestination: FEE_DEST, requiredFeeSats: 0 },
        });
        const composed = await composeForConfirm(h.args);
        expect((composed.encoderOpts.customOutputs || []).some((o) => o.address === FEE_DEST)).toBe(false);
    });
});

// Where the native-coin protocol fee output goes on the
// two-phase (chunk) lane, and - the half found - where it must still be
// declared so the reveal can afford it.
//
// The reveal's only inputs are the commit's script outputs, and the encoder
// sizes those from the customOutputs it was given (XChainEncoder.js folds their
// value and reveal-side bytes in, then skips emitting them on the commit).
// Withholding the fee output from the build therefore reserved nothing and the
// reveal could not balance: measured on litecoin-regtest as "Outputs are
// spending more than Inputs" at a ~0.069 LTC quote. It hid on dogecoin-regtest
// only because 2084 sats fitted the commit's incidental slack.
describe('composeForConfirm native-fee placement on the chunk lane', () => {
    const FEE_DEST = 'mfeesJdVLx23zhtsCveA8EEfmHX7qSV2Ls';
    const FEE_SATS = 6946667;

    function deployHarness({ encoding = 'P2SH' } = {}) {
        const createTx = vi.fn(async ({ data, ...opts }) => ({
            psbt: 'PSBTHEX', encoding, carrierScripts: ['aa11'], _opts: opts,
        }));
        // Long enough that the encoder would pick a chunk lane for it, which is
        // the case the placement decision exists for.
        const createAction = vi.fn(() => ({
            actionString: `DEPLOY|0|${'Q'.repeat(400)}|100000`, action: 'DEPLOY', version: 0,
        }));
        const sdk = {
            options: { network: 'litecoin-regtest' },
            encoder: { createTx },
            actions: { createAction },
            // A litecoin-regtest SDK, so the native fee pads to Litecoin's dust floor.
            wallet: { getBitcoinNetwork: () => ({ dustThreshold: 5460 }) },
            quoteNativeFee: vi.fn(async () => ({
                supported: true, valid: null, feeDestination: FEE_DEST, requiredFeeSats: FEE_SATS,
            })),
        };
        return {
            createTx,
            sdk,
            args: {
                sdkRegistry: { get: () => sdk },
                chainRegistry: { get: () => ({ coin: 'LTC', networkKind: 'regtest', adsDonationAddress: 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX' }) },
                vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
                chainId: 'litecoin-regtest',
                actionData: { action: 'DEPLOY', params: { VERSION: '0', CODE: 'x', GAS_LIMIT: '100000' } },
                encoderOpts: { pubkey: 'pub', change: 'chg', payFeeInNativeCoin: true },
                source: 'chg',
            },
        };
    }

    it('hands the fee output to the phase-1 build so the commit reserves its value', async () => {
        const h = deployHarness();
        await composeForConfirm(h.args);
        const built = h.createTx.mock.calls[0][0].customOutputs || [];
        expect(built).toContainEqual({ address: FEE_DEST, value: FEE_SATS });
    });

    it('reports it as deferred so the submit path emits it on the reveal', async () => {
        const h = deployHarness();
        const composed = await composeForConfirm(h.args);
        expect(composed.deferredFeeOutput).toEqual({ address: FEE_DEST, value: FEE_SATS });
    });

    // The phase-1 transaction genuinely does not carry the output, so the
    // §5.3.2 output-set check must not claim it does.
    it('keeps it OUT of the expected-output set for the previewed PSBT', async () => {
        const h = deployHarness();
        const composed = await composeForConfirm(h.args);
        expect(composed.expectedOutputs.addressed.some((s) => s.address === FEE_DEST)).toBe(false);
    });

    // Every OTHER deferred output has to leave the expected set too, and the
    // output-set check is now fail-CLOSED on an unconsumed requirement, so
    // leaving one in would flag every chunk-lane action as tampered rather
    // than merely mis-describing the transaction. The oracle usage fee below
    // stands in for the whole class (ADS donation, native payment output).
    it('keeps EVERY deferred output out of the expected set, not just the fee', async () => {
        const h = deployHarness();
        const ORACLE = { address: 'mOracleFeeDest11111111111111111111', value: '5005464' };
        h.args.encoderOpts = { ...h.args.encoderOpts, customOutputs: [ORACLE] };
        const composed = await composeForConfirm(h.args);

        // The commit still RESERVES it (the reveal spends that reservation)...
        expect(h.createTx.mock.calls[0][0].customOutputs).toContainEqual(ORACLE);
        // ...and it rides the envelope so the submit path emits it on the reveal...
        expect(composed.deferredOutputs).toContainEqual(ORACLE);
        // ...but the phase-1 transaction does not carry it, so nothing may
        // require it of the previewed PSBT.
        expect(composed.expectedOutputs.addressed).toEqual([]);
    });

    // Placement is read off the encoding the encoder chose, not predicted from
    // the action's size, so a long action the encoder still packs into one
    // transaction pays its fee there and defers nothing.
    it('does not defer when the encoder chose a single-transaction encoding', async () => {
        const h = deployHarness({ encoding: 'OP_RETURN' });
        const composed = await composeForConfirm(h.args);
        expect(composed.deferredFeeOutput).toBe(null);
        expect(h.createTx.mock.calls[0][0].customOutputs)
            .toContainEqual({ address: FEE_DEST, value: FEE_SATS });
        expect(composed.expectedOutputs.addressed.some((s) => s.address === FEE_DEST)).toBe(true);
    });
});

const MULTISIGN_PSBT = readFileSync(
    resolve(import.meta.dirname, '../../fixtures/multisign-send.psbt.txt'), 'utf8').trim();

function multisignPsbtWithFee(feeSats) {
    const psbt = bitcoin.Psbt.fromBase64(MULTISIGN_PSBT);
    const tx = psbt.data.globalMap.unsignedTx.tx;
    const inputValue = bitcoin.Transaction.fromBuffer(psbt.data.inputs[0].nonWitnessUtxo)
        .outs[tx.ins[0].index].value;
    const fixedOutputs = tx.outs.slice(0, -1).reduce((sum, output) => sum + output.value, 0);
    tx.outs[tx.outs.length - 1].value = inputValue - fixedOutputs - feeSats;
    return psbt.toBase64();
}

function opReturnPsbtWithFee(feeSats = 700) {
    const psbt = new bitcoin.Psbt();
    const inputValue = 20_000;
    psbt.addInput({
        hash: Buffer.alloc(32, 9),
        index: 0,
        witnessUtxo: {
            script: bitcoin.script.compile([bitcoin.opcodes.OP_0, Buffer.alloc(20, 8)]),
            value: inputValue,
        },
    });
    psbt.addOutput({
        script: bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, Buffer.from('SEND|0|JDOG|1|addr')]),
        value: 0,
    });
    psbt.addOutput({
        script: bitcoin.script.compile([bitcoin.opcodes.OP_0, Buffer.alloc(20, 7)]),
        value: inputValue - feeSats,
    });
    return psbt.toBase64();
}

describe('composeForConfirm sigop-adjusted carrier fees', () => {
    it('drops an unaffordable donation when the scaled MULTISIGN rebuild fails', async () => {
        const h = makeHarness({ adsEnabled: true, adsCanSubmit: true });
        const releaseInputs = vi.fn(async () => {});
        h.sdk.encoder.releaseInputs = releaseInputs;
        h.createTx
            .mockResolvedValueOnce({
                psbt: multisignPsbtWithFee(2_300),
                encoding: 'MULTISIGN',
                reservation: { id: 'donation-first' },
            })
            .mockRejectedValueOnce(new Error('Insufficient funds'))
            .mockResolvedValueOnce({
                psbt: multisignPsbtWithFee(5_246),
                encoding: 'MULTISIGN',
                reservation: { id: 'without-donation' },
            });

        const composed = await composeForConfirm({
            ...BASE_ARGS(h),
            encoderOpts: { ...BASE_ARGS(h).encoderOpts, feePerKb: 4_300 },
        });

        expect(h.createTx).toHaveBeenCalledTimes(3);
        expect(h.createTx.mock.calls[1][0].customOutputs).toContainEqual({ address: 'donateHere', value: 5000 });
        expect(h.createTx.mock.calls[2][0].customOutputs ?? []).toEqual([]);
        expect(releaseInputs).toHaveBeenCalledWith('donation-first');
        expect(composed.adsPlan).toMatchObject({ canSubmit: false, reason: 'unaffordable' });
        expect(composed.encoderOpts.customOutputs ?? []).toEqual([]);
        expect(h.stored().ads.reserved).toBeUndefined();
    });

    it('recomposes a MULTISIGN carrier at a scaled rate and accepts the funded result', async () => {
        const h = makeHarness();
        const releaseInputs = vi.fn(async () => {});
        h.sdk.encoder.releaseInputs = releaseInputs;
        const acceptedFee = 5_246;
        h.createTx
            .mockResolvedValueOnce({
                psbt: multisignPsbtWithFee(2_300),
                encoding: 'MULTISIGN',
                reservation: { id: 'first-compose' },
            })
            .mockResolvedValueOnce({
                psbt: multisignPsbtWithFee(acceptedFee),
                encoding: 'MULTISIGN',
                reservation: { id: 'second-compose' },
            });

        const composed = await composeForConfirm({
            ...BASE_ARGS(h),
            encoderOpts: { ...BASE_ARGS(h).encoderOpts, feePerKb: 4_300 },
        });

        const firstTx = bitcoin.Psbt.fromBase64(MULTISIGN_PSBT).data.globalMap.unsignedTx.tx;
        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(h.createTx.mock.calls[1][0].feePerKb)
            .toBe(Math.ceil(4_300 * 1_220 / firstTx.virtualSize()));
        expect(releaseInputs).toHaveBeenCalledWith('first-compose');
        expect(composed.psbt).toBe(multisignPsbtWithFee(acceptedFee));
        expect(acceptedFee / composed.networkFeeVsize).toBeGreaterThanOrEqual(4.3);
        expect(composed.networkFeeVsize).toBe(1_220);
    });

    it('does not recompose an OP_RETURN transaction whose adjusted size equals its raw size', async () => {
        const h = makeHarness();
        h.createTx.mockResolvedValue({
            psbt: opReturnPsbtWithFee(),
            encoding: 'OP_RETURN',
            reservation: { id: 'op-return-compose' },
        });

        const composed = await composeForConfirm({
            ...BASE_ARGS(h),
            encoderOpts: { ...BASE_ARGS(h).encoderOpts, feePerKb: 6_000 },
        });

        expect(h.createTx).toHaveBeenCalledOnce();
        expect(composed.networkFeeVsize).toBe(composed.rawVsize);
    });

    it('carries the chosen and attainable rates when the second MULTISIGN compose is clamped', async () => {
        const h = makeHarness();
        const releaseInputs = vi.fn(async () => {});
        h.sdk.encoder.releaseInputs = releaseInputs;
        h.createTx
            .mockResolvedValueOnce({
                psbt: multisignPsbtWithFee(2_300),
                encoding: 'MULTISIGN',
                reservation: { id: 'first-compose' },
            })
            .mockResolvedValueOnce({
                psbt: multisignPsbtWithFee(2_301),
                encoding: 'MULTISIGN',
                reservation: { id: 'second-compose' },
            });

        let refusal;
        try {
            await composeForConfirm({
                ...BASE_ARGS(h),
                encoderOpts: { ...BASE_ARGS(h).encoderOpts, feePerKb: 4_300 },
            });
        } catch (error) {
            refusal = error;
        }

        expect(refusal).toMatchObject({
            name: 'ComposedFeeRateError',
            chosenRate: 4.3,
            bestRate: 1.88,
        });

        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(releaseInputs).toHaveBeenCalledWith('first-compose');
        expect(releaseInputs).toHaveBeenCalledWith('second-compose');
    });

    it('checks both PSBTs in a two-transaction carrier separately', async () => {
        const h = makeHarness();
        h.sdk.encoder.releaseInputs = vi.fn(async () => {});
        const envelope = {
            commitTxid: '11'.repeat(32),
            commitVout: 0,
            commitValue: 10_000,
            commitAddress: 'bc1penvelope',
            tapleafHash: '22'.repeat(32),
        };
        h.createTx
            .mockResolvedValueOnce({
                psbt: opReturnPsbtWithFee(),
                revealPsbt: multisignPsbtWithFee(2_300),
                encoding: 'TAPROOT',
                envelope,
                reservation: { id: 'first-pair' },
            })
            .mockResolvedValueOnce({
                psbt: opReturnPsbtWithFee(),
                revealPsbt: multisignPsbtWithFee(5_246),
                encoding: 'TAPROOT',
                envelope,
                reservation: { id: 'second-pair' },
            });

        const composed = await composeForConfirm({
            ...BASE_ARGS(h),
            encoderOpts: { ...BASE_ARGS(h).encoderOpts, feePerKb: 4_300 },
        });

        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(composed.transactionVsizes).toHaveLength(2);
        expect(composed.transactionVsizes[1].adjustedVsize).toBe(1_220);
    });
});

// The internal compose result, PINNED rather than merely described.
//
// Nothing typechecks this package, so the `ComposedAction` typedef drifted six
// fields behind its own return while three shells restated a ninth-field
// subset of the envelope built from it. This reads the typedef's @property
// names back out of the source and compares them to the keys the function
// returns, so the next field to be added has to be documented or go red.
describe('composeForConfirm result shape', () => {
    const SRC = readFileSync(
        resolve(import.meta.dirname, '../../../packages/core/src/flows/composeForConfirm.js'), 'utf8');

    it('the ComposedAction typedef names exactly the keys the result carries', async () => {
        const start = SRC.indexOf('@typedef {Object} ComposedAction');
        expect(start).toBeGreaterThan(-1);
        const block = SRC.slice(start, SRC.indexOf('*/', start));
        // Greedy to the LAST brace on the line: several of these types nest
        // braces, and a lazy match stops at the inner one and drops the row.
        const documented = [...block.matchAll(/^\s*\*\s*@property\s+\{.+\}\s+(\w+)/gm)].map((m) => m[1]);

        const h = makeHarness();
        const composed = await composeForConfirm(BASE_ARGS(h));
        expect(documented.sort()).toEqual(Object.keys(composed).sort());
    });
});
