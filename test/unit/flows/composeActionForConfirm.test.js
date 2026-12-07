// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// composeActionForConfirm (§5.3): the HOST half of the single-encode
// pipeline. Wraps composeForConfirm and runs the tamper check host-side
// (decomposePsbt + decodeActionFromPsbt live here), returning a serializable,
// already-verified HostComposeEnvelope. A tamper throws.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { TamperDetectedError } from '../../../packages/core/src/flows/confirmChecks.js';

const BITCOIN_REGTEST_FEE_DESTINATION = 'mfeesX6rLE6V3WPg9tsbL2fHNS7E4rDAim';

// Harness: an SDK with encoder/actions (for compose) plus wallet.decomposePsbt
// and decoder.decodeActionStringFromPsbt (the raw self-sign byte-match uses the
// policy-free extractor, not the co-signer's decodeActionFromPsbt). `outputs`
// and `decoded` control what the tamper check sees.
function makeHarness({ outputs, decoded, inputs } = {}) {
    const sdk = {
        options: { network: 'bitcoin-regtest' },
        encoder: { createTx: vi.fn(async () => ({ psbt: 'PSBTHEX', encoding: 'OP_RETURN' })) },
        actions: { createAction: vi.fn(() => ({ actionString: 'SEND|0|JDOG|1|addr', action: 'SEND', version: 0 })) },
        wallet: {
            // A bitcoin-regtest SDK, so the native fee pads to Bitcoin's dust floor.
            getBitcoinNetwork: () => ({ dustThreshold: 546 }),
            decomposePsbt: vi.fn(() => ({
                ...(inputs ? { inputs } : {}),
                outputs: outputs || [
                    { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 }, // OP_RETURN carrier
                    { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100 },        // change to own
                ],
            })),
        },
        decoder: {
            decodeActionStringFromPsbt: vi.fn(() => decoded || {
                ok: true, actionString: 'SEND|0|JDOG|1|addr', pushes: ['action'],
            }),
            rawDataMatches: vi.fn((_, rawData) => rawData === null),
            // The intent is described by the SDK, so the double is the
            // SDK's describer. Deliberately NOT a copy of the real wording -
            // a stub that imitates product copy invites assertions that pass on
            // the stub's phrasing; this one only echoes what it was handed, so
            // the tests below can only be about provenance.
            describe: vi.fn((parsed) => ({
                summary: `described:${JSON.stringify(parsed.params)}`,
                details: [],
                warnings: [],
            })),
        },
    };
    const sdkRegistry = { get: () => sdk };
    const chainRegistry = { get: () => ({ coin: 'bitcoin', networkKind: 'regtest', adsDonationAddress: 'XXXX' }) };
    const vault = { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } };
    return { sdk, sdkRegistry, chainRegistry, vault };
}

const ARGS = (h) => ({
    vault: h.vault, chainRegistry: h.chainRegistry, sdkRegistry: h.sdkRegistry,
    chainId: 'btc',
    actionData: { action: 'SEND', params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'addr' } },
    encoderOpts: { pubkey: 'pub' },
    source: 'chg',
    ownAddresses: ['chg'],
});

describe('composeActionForConfirm', () => {

    it('returns a serializable, tamper-verified ComposedAction on a clean build', async () => {
        const h = makeHarness();
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.tamperVerified).toBe(true);
        expect(composed.psbt).toBe('PSBTHEX');
        expect(composed.actionString).toBe('SEND|0|JDOG|1|addr');
        // No encoderOpts leaks over the wire (dropped from the envelope).
        expect(composed.encoderOpts).toBeUndefined();
        expect(h.sdk.wallet.decomposePsbt).toHaveBeenCalled();
        expect(h.sdk.decoder.decodeActionStringFromPsbt).toHaveBeenCalled();
        // The chain travels with the envelope so display code can resolve
        // chain-scoped formatting without every call site threading it.
        expect(composed.chainId).toBe('btc');
    });

    // §5.2.5: the confirm surface must show the fee these bytes actually pay,
    // not the caller's rate estimate.
    it('reports the EXACT network fee of the built PSBT', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }, { value: 1000 }] });
        const composed = await composeActionForConfirm(ARGS(h));
        // 6000 in - (0 carrier + 100 change) out = 5900.
        expect(composed.networkFeeSats).toBe(5900);
    });

    for (const { coin, ticker, floor } of [
        { coin: 'bitcoin', ticker: 'BTC', floor: 546 },
        { coin: 'litecoin', ticker: 'LTC', floor: 5_460 },
        { coin: 'dogecoin', ticker: 'DOGE', floor: 100_000 },
    ]) {
        it(`marks a ${ticker} payment whose sub-dust remainder is folded into its exact fee`, async () => {
            const destination = `${ticker.toLowerCase()}-recipient`;
            const paymentSats = floor * 2;
            const requestedFee = 600;
            const remainder = floor - 1;
            const h = makeHarness({
                inputs: [{ value: paymentSats + requestedFee + remainder }],
                outputs: [
                    { address: destination, scriptPubKeyHex: '0014aa', scriptType: 'p2wpkh', value: paymentSats },
                ],
            });
            h.chainRegistry.get = () => ({ coin, networkKind: 'regtest', adsDonationAddress: 'XXXX' });
            h.sdk.wallet.getBitcoinNetwork = () => ({ dustThreshold: floor });
            h.sdk.encoder.createTx.mockResolvedValue({ psbt: 'PSBTHEX', encoding: null });
            const amount = (paymentSats / 1e8).toFixed(8).replace(/0+$/, '').replace(/\.$/, '');

            const composed = await composeActionForConfirm({
                ...ARGS(h),
                actionData: {
                    action: 'SEND',
                    params: { TICK: ticker, AMOUNT: amount, DESTINATION: destination },
                },
                encoderOpts: { pubkey: 'pub', fee: requestedFee },
            });

            // The requested fee plus every unreturned input satoshi is the fee
            // of the bytes the user reviews. The remainder is one unit below
            // this chain's floor, so a change output would itself be dust.
            expect(composed.networkFeeSats).toBe(requestedFee + remainder);
            expect(composed.dustChangeLimitSats).toBe(floor);
        });
    }

    it('does not report folded change when the PSBT has a spendable change output', async () => {
        const destination = 'bc1qrecipient';
        const h = makeHarness({
            inputs: [{ value: 20_000 }],
            outputs: [
                { address: destination, scriptPubKeyHex: '0014aa', scriptType: 'p2wpkh', value: 9_000 },
                { address: 'chg', scriptPubKeyHex: '0014bb', scriptType: 'p2wpkh', value: 10_000 },
            ],
        });
        h.sdk.encoder.createTx.mockResolvedValue({ psbt: 'PSBTHEX', encoding: null });

        const composed = await composeActionForConfirm({
            ...ARGS(h),
            actionData: {
                action: 'SEND',
                params: { TICK: 'BTC', AMOUNT: '0.00009', DESTINATION: destination },
            },
            encoderOpts: { pubkey: 'pub', fee: 1_000 },
        });

        expect(composed.networkFeeSats).toBe(1_000);
        expect(composed.dustChangeLimitSats).toBe(null);
    });

    // §5.2.3: deltas are computed host-side from the PARSED COMPOSED action, so
    // every confirm surface gets them without wiring its own simulator (they
    // all passed simulation={null}, leaving the section dead everywhere).
    it('projects balance deltas from the parsed composed action', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }, { value: 1000 }] });
        // The canonical source is the composed action string, not the caller's
        // form params: parse() is what feeds the simulator.
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'SEND',
            params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'dest' },
        }));
        h.sdk.getBalances = vi.fn(async () => ([{ tick: 'JDOG', quantity: '10', divisibility: 8 }]));
        h.sdk.getAddress = vi.fn(async () => ({ balance: '100000000' }));
        h.chainRegistry.descriptorFor = () => ({ coin: 'bitcoin', networkKind: 'regtest' });

        const composed = await composeActionForConfirm(ARGS(h));
        expect(h.sdk.decoder.parse).toHaveBeenCalledWith('SEND|0|JDOG|1|addr');
        expect(composed.simulation).toBeTruthy();
    });

    it('passes the source address to the simulator', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }, { value: 1000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'SEND',
            params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'chg' },
        }));
        h.sdk.getBalances = vi.fn(async () => ([{ tick: 'JDOG', quantity: '1000000000', divisibility: 8 }]));
        h.sdk.getAddress = vi.fn(async () => ({ balance: '100000000' }));
        h.chainRegistry.descriptorFor = () => ({ coin: 'bitcoin', networkKind: 'regtest' });

        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.simulation.deltas.find((d) => d.tick === 'JDOG')).toBeUndefined();
        expect(composed.simulation.notes).toContain('Sent to the same address; only the fee leaves.');
    });

    // §1.1 / §5.2.2. The decisive case: the caller's params and the composed
    // action string DISAGREE. That is the mirror-drift hazard - a form
    // that hand-builds wire params can produce a self-consistent PSBT for the
    // wrong action, and the previous surface would have described the form's
    // version of events while signing the encoder's. The intent must state
    // what was composed.
    it('describes the COMPOSED action, not the caller form params', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'SEND',
            // What the encoder actually built: a different tick and amount
            // from the ARGS() form params below.
            params: { TICK: 'REALTICK', AMOUNT: '42', DESTINATION: 'realdest' },
        }));
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.decoded.summary).toContain('42');
        expect(composed.decoded.summary).toContain('REALTICK');
        expect(composed.decoded.summary).toContain('realdest');
        // And emphatically NOT the form's claim.
        expect(composed.decoded.summary).not.toContain('JDOG');
    });

    // The describer itself is the SDK's (§3.2), not the wallet's own
    // copy. Two implementations of "what does this action say" is two things to
    // drift, and the wallet copy had already fallen behind: it described 13
    // actions to the SDK's 30, so ORDER, SWAP, STAKE, VOTE, DEPLOY and the rest
    // reached the SIGNING screen on the generic "no plain-English summary"
    // fallback.
    it('describes via sdk.decoder.describe, handed the parsed composed action', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        const parsed = { ok: true, action: 'SEND', params: { TICK: 'REALTICK', AMOUNT: '42', DESTINATION: 'realdest' } };
        h.sdk.decoder.parse = vi.fn(() => parsed);
        await composeActionForConfirm(ARGS(h));
        expect(h.sdk.decoder.describe).toHaveBeenCalledOnce();
        const [handed, ctx] = h.sdk.decoder.describe.mock.calls[0];
        expect(handed).toBe(parsed);
        // §3.2 extended ctx: own addresses so a destination the user already
        // controls is marked as such on the screen where it matters.
        expect(ctx.ownAddresses).toContain('chg');
        expect(ctx.chainId).toBe('btc');
    });

    it('describes zero list edits as removals on the signing review', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'ORDER',
            version: 2,
            params: { ORDER_ACTION_INDEX: '42', ALLOW_LIST: '0', BLOCK_LIST: '0' },
        }));
        h.sdk.decoder.describe = vi.fn(() => ({
            summary: 'Edit order #42',
            details: [
                { label: 'Allow list', value: '0' },
                { label: 'Block list', value: '0' },
            ],
            warnings: [],
        }));

        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.decoded.details).toEqual([
            { label: 'Allow list', value: 'Remove allow list' },
            { label: 'Block list', value: 'Remove block list' },
        ]);
    });

    it('lists every constructor argument of a deploy on the signing review', async () => {
        // The SDK's DEPLOY description carries no constructor arguments, and a
        // constructor runs once on an immutable deploy.
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'DEPLOY',
            version: 0,
            params: { CODE_ENCODING: 'YQ==', GAS_LIMIT: '200000', CONSTRUCTOR_PARAMS: ['alpha', 'beta'] },
        }));
        h.sdk.decoder.describe = vi.fn(() => ({
            summary: 'Deploy smart contract',
            details: [{ label: 'Gas limit', value: '200000' }],
            warnings: [],
        }));

        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.decoded.details).toEqual([
            { label: 'Gas limit', value: '200000' },
            { label: 'Constructor argument 1', value: 'alpha' },
            { label: 'Constructor argument 2', value: 'beta' },
        ]);
    });

    it('leaves the intent null when the composed action cannot be described', async () => {
        // Null, and nothing substitutes for it: the confirm screen renders
        // intent only from composed.decoded, so an undescribable action shows
        // no intent line rather than one rebuilt from form params.
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({ ok: false, code: 'UNKNOWN_ACTION' }));
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.decoded).toBe(null);
        expect(composed.tamperVerified).toBe(true);
    });

    it('leaves the simulation null when it cannot be computed', async () => {
        // A delta the wallet cannot compute must be ABSENT, never a zero that
        // reads as "nothing changes". The harness has no balances source.
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({ ok: true, action: 'SEND', params: {} }));
        h.sdk.getBalances = vi.fn(async () => { throw new Error('explorer down'); });
        h.sdk.getAddress = vi.fn(async () => { throw new Error('explorer down'); });
        h.chainRegistry.descriptorFor = () => ({ coin: 'bitcoin', networkKind: 'regtest' });
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.simulation).toBe(null);
        // The rest of the envelope still stands: a dead explorer must not
        // block composing or signing.
        expect(composed.tamperVerified).toBe(true);
    });

    //`networkFeeSats` is inputs-minus-outputs, so a protocol fee paid
    // as an OUTPUT is excluded from it by construction - and the confirm screen
    // was projecting that number as the whole cost. The quote that sized the
    // output is already on the envelope, so the projection can use it.
    it('projects the native-coin protocol fee on top of the exact miner fee', async () => {
        const h = makeHarness({
            inputs: [{ value: 500000 }],
            outputs: [
                { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                { address: BITCOIN_REGTEST_FEE_DESTINATION,
                  scriptPubKeyHex: '0014fe', scriptType: 'p2wpkh', value: 2000 },
                { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 497000 },
            ],
        });
        h.sdk.quoteNativeFee = vi.fn(async () => ({
            supported: true, valid: true, requiredFeeSats: 2000,
            feeDestination: BITCOIN_REGTEST_FEE_DESTINATION,
        }));
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'ISSUE',
            params: { VERSION: '0', TICK: 'S19FEE', MAX_SUPPLY: '1000', MINT_SUPPLY: '1000' },
        }));
        h.sdk.getBalances = vi.fn(async () => ({ data: [] }));
        h.sdk.getAddress = vi.fn(async () => ({ balances: { confirmed: '3' } }));
        h.chainRegistry.descriptorFor = () => ({ coin: 'bitcoin', networkKind: 'regtest' });

        const composed = await composeActionForConfirm({
            ...ARGS(h),
            encoderOpts: { pubkey: 'pub', payFeeInNativeCoin: true },
        });

        // The miner fee stays what the bytes pay: 500000 in, 499000 out.
        expect(composed.networkFeeSats).toBe(1000);
        expect(composed.protocolFeeSats).toBe(2000);
        const protocolRow = composed.simulation.deltas.find((d) => d.isProtocolFee);
        expect(protocolRow.feeAmount).toBe('0.00002');
        // 3 BTC less the 1000-sat miner fee less the 2000-sat protocol fee.
        const coinRow = composed.simulation.deltas.find((d) => d.isCoin && d.before !== '');
        expect(coinRow.after).toBe('2.99997');

        // D-119: WHICH LANE has to cross the boundary too. This envelope is a
        // whitelist, and a field the popup cannot see may as well not exist -
        // the confirm screen used it to ask the network dry run the right
        // question, and without it a payer with no XCHAIN was told a correct
        // action would fail. The unit test on the hook passed throughout,
        // because it stubs the compose; only the live drive and this
        // assertion see the gap.
        expect(composed.payFeeInNativeCoin,
            'the composed envelope does not say it pays the protocol fee in coin')
            .toBe(true);
    });

    it('reports no protocol fee when the action pays it in XCHAIN', async () => {
        // Nothing was quoted on that lane, and a fee the wallet has not been
        // told is a fee it must not invent.
        const h = makeHarness({ inputs: [{ value: 5000 }] });
        h.sdk.decoder.parse = vi.fn(() => ({ ok: true, action: 'SEND', params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'dest' } }));
        h.sdk.getBalances = vi.fn(async () => ([]));
        h.sdk.getAddress = vi.fn(async () => ({ balance: '300000000' }));
        h.chainRegistry.descriptorFor = () => ({ coin: 'bitcoin', networkKind: 'regtest' });
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.protocolFeeSats).toBe(null);
        expect(composed.simulation.deltas.some((d) => d.isProtocolFee)).toBe(false);
    });

    //The confirm screen's XCHAIN-lane fee line used to have exactly
    // one source, the Tier-1 dry-run report - which is best-effort and drops
    // out on a busy venue, taking the fee statement with it and leaving that
    // screen behind. So the envelope carries the wallet's own quote too.
    describe('the XCHAIN-lane protocol fee on the envelope', () => {
        const quoting = (quote) => {
            const h = makeHarness({ inputs: [{ value: 5000 }] });
            h.sdk.quoteNativeFee = vi.fn(async () => quote);
            return h;
        };

        it('carries the quoted XCHAIN fee as the decimal string the wire sent', async () => {
            const h = quoting({ supported: true, valid: true, xchainFee: '1.00000000' });
            const composed = await composeActionForConfirm(ARGS(h));
            expect(composed.xchainFee).toBe('1.00000000');
            // Asked about the action being composed, from the source paying it.
            expect(h.sdk.quoteNativeFee).toHaveBeenCalledWith(
                ARGS(h).actionData, expect.objectContaining({ source: 'chg' }),
            );
        });

        it('does not quote at all in native-coin mode', async () => {
            // That lane already has a quote it sized a real output from, and a
            // second XCHAIN figure beside a coin debit reads as a second charge.
            const h = quoting({
                supported: true, valid: true, xchainFee: '1.00000000',
                requiredFeeSats: 1000, feeDestination: BITCOIN_REGTEST_FEE_DESTINATION,
            });
            h.sdk.wallet.decomposePsbt = vi.fn(() => ({
                inputs: [{ value: 5000 }],
                outputs: [
                    { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                    { address: BITCOIN_REGTEST_FEE_DESTINATION,
                      scriptPubKeyHex: '0014fe', scriptType: 'p2wpkh', value: 1000 },
                    { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100 },
                ],
            }));
            const composed = await composeActionForConfirm({
                ...ARGS(h), encoderOpts: { pubkey: 'pub', payFeeInNativeCoin: true },
            });
            expect(composed.xchainFee).toBe(null);
            // Exactly ONE quote on this lane - the one applyNativeFeePreflight
            // sizes the FEE_DESTINATION output from. A second call here would
            // mean the display path was quoting on top of the spending path.
            expect(h.sdk.quoteNativeFee).toHaveBeenCalledTimes(1);
        });

        it('marks an ISSUE update with a valid zero quote as known free', async () => {
            const h = quoting({ supported: true, valid: true, xchainFee: '0.00000000' });
            const actionData = {
                action: 'ISSUE',
                params: { TICK: 'EXISTING', DESCRIPTION: 'Updated description' },
            };
            h.sdk.actions.createAction.mockReturnValue({
                actionString: 'ISSUE|1|EXISTING|Updated description',
                action: 'ISSUE',
                version: 1,
            });
            h.sdk.decoder.decodeActionStringFromPsbt.mockReturnValue({
                ok: true,
                actionString: 'ISSUE|1|EXISTING|Updated description',
                pushes: ['action'],
            });
            const composed = await composeActionForConfirm({ ...ARGS(h), actionData });
            expect(composed.xchainFee).toBe(null);
            expect(composed.protocolFeeKnownFree).toBe(true);
            expect(h.sdk.quoteNativeFee).toHaveBeenCalledWith(
                actionData,
                expect.objectContaining({ source: 'chg' }),
            );
        });

        it('does not mark a refused or missing quote as known free', async () => {
            expect((await composeActionForConfirm(ARGS(
                quoting({ supported: true, valid: false, xchainFee: '1.00000000' }),
            ))).protocolFeeKnownFree).toBe(false);
            expect((await composeActionForConfirm(ARGS(
                quoting({ supported: false }),
            ))).protocolFeeKnownFree).toBe(false);
            // An SDK too old to quote, and a venue that throws: a line the
            // wallet cannot draw must never be a compose that fails.
            const old = makeHarness({ inputs: [{ value: 5000 }] });
            expect((await composeActionForConfirm(ARGS(old))).protocolFeeKnownFree).toBe(false);
            const dead = quoting(null);
            dead.sdk.quoteNativeFee = vi.fn(async () => { throw new Error('explorer down'); });
            expect((await composeActionForConfirm(ARGS(dead))).protocolFeeKnownFree).toBe(false);
        });

        it('still prices a static (unvalidated) quote, where valid is null', async () => {
            // DEPLOY/EXECUTE are priced from the gas schedule without a dry
            // run. `valid: null` is the third answer, not a refusal, and those
            // two are the actions most in need of a stated fee.
            const h = quoting({ supported: true, valid: null, staticQuote: true, xchainFee: '0.50000000' });
            expect((await composeActionForConfirm(ARGS(h))).xchainFee).toBe('0.50000000');
        });

        it('does not quote a bare native payment', async () => {
            // No XChain action, so no protocol fee to state - and this
            // is the wallet's commonest operation, so it pays no round trip.
            // A bare payment carries no OP_RETURN, so the harness's outputs are
            // the payment and the change; the default carrier output would fail
            // the tamper check here for an unrelated reason.
            const h = makeHarness({
                inputs: [{ value: 200000000 }],
                outputs: [
                    { address: 'addr', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100000000 },
                    { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 99999000 },
                ],
            });
            h.sdk.quoteNativeFee = vi.fn(async () => ({ supported: true, valid: true, xchainFee: '1.00000000' }));
            const composed = await composeActionForConfirm({
                ...ARGS(h),
                actionData: { action: 'SEND', params: { TICK: 'BTC', AMOUNT: '1', DESTINATION: 'addr' } },
            });
            expect(composed.xchainFee).toBe(null);
            expect(h.sdk.quoteNativeFee).not.toHaveBeenCalled();
        });
    });

    it('reports a null fee when the PSBT omits an input value', async () => {
        // Without every input value the difference is an underestimate, and a
        // too-small fee shown on a signing screen is worse than "unavailable".
        const h = makeHarness({ inputs: [{ value: 5000 }, { value: null }] });
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.networkFeeSats).toBe(null);
    });

    // ...and the projection has to say so too. The fee line went honest and
    // the balance line beside it did not: the simulator was handed '0', which
    // it can only read as "free", so a 1 BTC send from 10 BTC printed a flat
    // 10 -> 9 with the unknown charge nowhere on a signing screen.
    it('does not project a post-balance when the fee could not be read', async () => {
        const h = makeHarness({ inputs: [{ value: 5000 }, { value: null }] });
        h.sdk.decoder.parse = vi.fn(() => ({
            ok: true,
            action: 'SEND',
            params: { TICK: 'BTC', AMOUNT: '1', DESTINATION: 'dest' },
        }));
        h.sdk.getBalances = vi.fn(async () => ({ data: [] }));
        h.sdk.getAddress = vi.fn(async () => ({ balances: { confirmed: '10' } }));
        h.chainRegistry.descriptorFor = () => ({ coin: 'bitcoin', networkKind: 'regtest' });

        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.networkFeeSats).toBe(null);
        const coinRow = composed.simulation.deltas.find((d) => d.isCoin && !d.isFee);
        expect(coinRow.before).toBe('10');
        expect(coinRow.after).not.toBe('9');
        expect(coinRow.afterUnknown).toBe(true);
        expect(composed.simulation.notes.some((n) => /network fee could not be read/i.test(n)))
            .toBe(true);
    });

    it('throws a tamper error when the PSBT carries an output the user did not approve', async () => {
        const h = makeHarness({
            outputs: [
                { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                { address: 'ATTACKER', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 999 },
            ],
        });
        await expect(composeActionForConfirm(ARGS(h))).rejects.toThrow(TamperDetectedError);
        await expect(composeActionForConfirm(ARGS(h))).rejects.toThrow(/did not approve/);
    });

    it('throws a tamper error when the encoded action bytes do not match', async () => {
        const h = makeHarness({ decoded: { ok: true, actionString: 'SEND|0|JDOG|1|ATTACKER' } });
        await expect(composeActionForConfirm(ARGS(h))).rejects.toThrow(/does not match/);
    });

    it('treats the source address as own even when ownAddresses omits it', async () => {
        const h = makeHarness();
        const composed = await composeActionForConfirm({ ...ARGS(h), ownAddresses: [] });
        // change to 'chg' (the source) must still pass as own-change.
        expect(composed.tamperVerified).toBe(true);
    });

    it('requires a pubkey in encoderOpts', async () => {
        const h = makeHarness();
        await expect(composeActionForConfirm({ ...ARGS(h), encoderOpts: {} }))
            .rejects.toThrow(/pubkey is required/);
    });
});

// The P2SH/P2WSH chunk lanes, which check 2 skips and check 3 owns.
//
// Found by driving a three-recipient SEND through the real form on regtest: the
// action is past one OP_RETURN, so the encoder picks P2SH, and the confirm
// pipeline refused it with "The action encoded in the transaction does not
// match what you approved" before the modal ever opened. The verifier was
// working exactly as designed (it fails CLOSED with SCRIPTS_MISSING); it was
// being handed `undefined`, because composeForConfirm dropped the scripts the
// encoder returned. Every existing test around check 3 supplies its own
// scripts, so nothing in the suite could see the wiring gap.
describe('composeActionForConfirm on a chunk lane', () => {
    const ACTION = 'SEND|1|^1|7|alice|3|bob|1|carol';

    function makeChunkHarness({ carrierScripts } = {}) {
        const verifyCarrierScripts = vi.fn(({ carrierScripts: scripts }) => (
            Array.isArray(scripts) && scripts.length
                ? { ok: true, reason: null, checked: scripts.length }
                : { ok: false, reason: 'SCRIPTS_MISSING', checked: 0 }
        ));
        const sdk = {
            encoder: {
                createTx: vi.fn(async () => ({
                    psbt: 'PSBTHEX',
                    encoding: 'P2SH',
                    ...(carrierScripts ? { carrierScripts } : {}),
                })),
            },
            actions: { createAction: vi.fn(() => ({ actionString: ACTION, action: 'SEND', version: 1 })) },
            wallet: {
                decomposePsbt: vi.fn(() => ({
                    outputs: [
                        // The P2SH data carrier, and change back to the source.
                        { address: null, scriptPubKeyHex: 'a9149394bd65916e6dd0035bf9e12be4f8d276c27f6887', scriptType: 'p2sh', value: 546 },
                        { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100 },
                    ],
                })),
            },
            decoder: {
                // Never consulted on this lane (check 2 skips a non-OP_RETURN
                // encoding); present so a call would be visible if that changed.
                decodeActionStringFromPsbt: vi.fn(() => ({ ok: true, actionString: ACTION })),
                describe: vi.fn(() => ({ summary: 'described', details: [], warnings: [] })),
                verifyCarrierScripts,
            },
            config: { network: 'regtest' },
        };
        return {
            sdk,
            verifyCarrierScripts,
            sdkRegistry: { get: () => sdk },
            chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest', adsDonationAddress: 'XXXX' }) },
            vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
        };
    }

    const CHUNK_ARGS = (h) => ({
        vault: h.vault, chainRegistry: h.chainRegistry, sdkRegistry: h.sdkRegistry,
        chainId: 'btc',
        actionData: { action: 'SEND', params: { legs: [] } },
        encoderOpts: { pubkey: 'pub' },
        source: 'chg',
        ownAddresses: ['chg'],
    });

    it('hands the verifier the scripts create_tx committed to', async () => {
        const h = makeChunkHarness({ carrierScripts: ['aa11'] });
        const composed = await composeActionForConfirm(CHUNK_ARGS(h));
        expect(composed.tamperVerified).toBe(true);
        expect(h.verifyCarrierScripts).toHaveBeenCalledTimes(1);
        const args = h.verifyCarrierScripts.mock.calls[0][0];
        expect(args.carrierScripts).toEqual(['aa11']);
        // The verifier reads the outputs off the PSBT being signed, and the
        // action it compares against is the composed one, not form params.
        expect(args.psbt).toBe('PSBTHEX');
        expect(args.encoding).toBe('P2SH');
        expect(args.actionString).toBe(ACTION);
    });

    it('still fails closed when the encoder returns no scripts at all', async () => {
        // The point of the fix is delivery, not leniency: an encoder that
        // cannot say what it committed to is still unverifiable, and this lane
        // carries the largest payloads in the protocol.
        const h = makeChunkHarness();
        await expect(composeActionForConfirm(CHUNK_ARGS(h))).rejects.toThrow(TamperDetectedError);
    });
});

// The host boundary contract, ENFORCED rather than declared.
//
// Nothing typechecks core, extension, web or desktop, so the JSDoc on this
// route was free to drift and did: the producer grew to twenty fields while
// three shells each restated a nine-field subset of it and one shell declared
// nothing at all. These assertions read the typedef's own @property names back
// out of the source and compare them to the keys the function returns, so a
// field added on one side and not the other goes red instead of quietly
// becoming a fourth wrong declaration.
describe('composeActionForConfirm host envelope shape', () => {
    const SRC = readFileSync(
        join(process.cwd(), 'packages', 'core', 'src', 'flows', 'composeActionForConfirm.js'), 'utf8');

    function documentedEnvelopeKeys() {
        const start = SRC.indexOf('@typedef {Object} HostComposeEnvelope');
        expect(start).toBeGreaterThan(-1);
        const end = SRC.indexOf('*/', start);
        const block = SRC.slice(start, end);
        // Greedy up to the LAST brace on the line: half these types nest
        // braces of their own ({{ address, value }|null}), and a lazy match
        // stops at the inner one and silently drops the property.
        return [...block.matchAll(/^\s*\*\s*@property\s+\{.+\}\s+(\w+)/gm)].map((m) => m[1]);
    }

    it('the typedef names exactly the keys the envelope carries', async () => {
        const h = makeHarness();
        const composed = await composeActionForConfirm(ARGS(h));
        expect([...documentedEnvelopeKeys()].sort()).toEqual(Object.keys(composed).sort());
    });

    // The host/internal boundary itself: build material stays host-side.
    // `encoderOpts` carries the ADS-folded customOutputs and `carrierScripts`
    // is what the tamper check already consumed here; neither is actionable in
    // the popup and both were dropped on purpose.
    it('drops the internal ComposedAction build material', async () => {
        const h = makeHarness();
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed).not.toHaveProperty('encoderOpts');
        expect(composed).not.toHaveProperty('carrierScripts');
    });

    // The key-set test above is symmetric, so a ComposedAction field missing
    // from BOTH the typedef and the return passes it. This one reads the
    // producer's typedef and holds every field to "carried or dropped on purpose".
    const DROPPED = [
        'encoderOpts',          // ADS-folded build opts; host-side only
        'carrierScripts',       // consumed by the host tamper check
        'approvedActionString', // consumed by the host envelope reveal check
    ];

    function composedActionKeys() {
        const src = readFileSync(
            join(process.cwd(), 'packages', 'core', 'src', 'flows', 'composeForConfirm.js'), 'utf8');
        const start = src.indexOf('@typedef {Object} ComposedAction');
        expect(start).toBeGreaterThan(-1);
        const block = src.slice(start, src.indexOf('*/', start));
        return [...block.matchAll(/^\s*\*\s*@property\s+\{.+\}\s+(\w+)/gm)].map((m) => m[1]);
    }

    it('carries every ComposedAction field that is not dropped on purpose', async () => {
        const producer = composedActionKeys();
        expect(producer.length).toBeGreaterThan(10);
        for (const k of DROPPED) expect(producer, `DROPPED names a non-field ${k}`).toContain(k);
        const h = makeHarness();
        const composed = await composeActionForConfirm(ARGS(h));
        const documented = documentedEnvelopeKeys();
        const missing = producer.filter((k) => !DROPPED.includes(k)
            && !(documented.includes(k) && Object.hasOwn(composed, k)));
        expect(missing, 'ComposedAction fields the envelope silently drops').toEqual([]);
    });

    it('carries the encoder compression report the success screen reads', async () => {
        const report = { compressed: false, rawLength: 4000, storedLength: 4000, reason: 'not-smaller' };
        const h = makeHarness();
        h.sdk.encoder.createTx = vi.fn(async () => ({ psbt: 'PSBTHEX', encoding: 'OP_RETURN', compression: report }));
        const composed = await composeActionForConfirm(ARGS(h));
        expect(composed.compression).toEqual(report);
    });

    it('carries a null compression report when the encoder reported none', async () => {
        const composed = await composeActionForConfirm(ARGS(makeHarness()));
        expect(composed.compression).toBe(null);
    });

    it('carries the oracle usage fee quote a Mode B dispenser priced', async () => {
        const quote = { valid: true, requiredFeeSats: 1500, belowDust: false, oracleAddress: 'oracle1' };
        const h = makeHarness({
            outputs: [
                { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                { address: 'oracle1', scriptPubKeyHex: '0014aa', scriptType: 'p2wpkh', value: 1500 },
                { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100 },
            ],
        });
        h.sdk.explorer = { getOracleFeeQuote: vi.fn(async () => quote) };
        const composed = await composeActionForConfirm({
            ...ARGS(h),
            actionData: {
                action: 'DISPENSER',
                params: { GIVE_ESCROW: '10', ORACLE_ADDRESS: 'oracle1', FIAT_CODE: 'USD' },
            },
        });
        expect(h.sdk.explorer.getOracleFeeQuote).toHaveBeenCalled();
        expect(composed.oracleFeeQuote).toEqual(quote);
    });

    it('carries a null oracle quote on an action that owes none', async () => {
        const composed = await composeActionForConfirm(ARGS(makeHarness()));
        expect(composed.oracleFeeQuote).toBe(null);
    });

    // The nullability the shell declarations denied. A bare native payment has
    // no XChain action at all, so three of the fields the shells typed as
    // plain strings are null on the wallet's commonest operation.
    it('a bare native payment nulls the action fields the shells typed as strings', async () => {
        const h = makeHarness({
            outputs: [
                { address: 'bcrt1qdest', scriptPubKeyHex: '0014dd', scriptType: 'p2wpkh', value: '100000000' },
                { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100 },
            ],
        });
        const composed = await composeActionForConfirm({
            ...ARGS(h),
            actionData: { action: 'SEND', params: { TICK: 'BTC', AMOUNT: '1', DESTINATION: 'bcrt1qdest' } },
        });
        expect(composed.bareNativePayment).toBe(true);
        expect(composed.actionString).toBe(null);
        expect(composed.action).toBe(null);
        expect(composed.version).toBe(null);
        expect(composed.encoding).toBe(null);
        expect(composed.tamperVerified).toBe(true);
    });
});
