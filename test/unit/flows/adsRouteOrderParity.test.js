// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { composeForConfirm } from '../../../packages/core/src/flows/composeForConfirm.js';
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { faithfulAtomicBuilds } from '../../helpers/atomicBuild/faithfulBuild.js';
import { psbtForSignedTx } from '../../helpers/atomicBuild/signedTxPsbt.js';
import { signedTxFor } from '../../helpers/signedTx.js';

// A fixed coin price, so the due $25.00 queue is 0.0005 coin = 50,000 sats.
vi.mock('../../../packages/core/src/flows/priceLookup.js', async (importOriginal) => ({
    ...(await importOriginal()),
    refreshFiatRates: vi.fn(async () => ({ updated: [] })),
    getFiatRate: vi.fn(() => ({ rate: 50000, stale: false, chainCoin: 'bitcoin', fiatCurrency: 'USD' })),
}));

const CHAIN_ID = 'bitcoin-regtest';
const REVEAL = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const REVEAL_PSBT = psbtForSignedTx(REVEAL);
const SOURCE = 'bcrt1qsource';
const EXISTING = { address: 'bcrt1qrecipient', value: 7000 };
// The native fee pre-flight pays only the destination pinned for the SDK's own
// chain and network, so the regtest double carries both.
const NATIVE_FEE = { address: 'mfeesX6rLE6V3WPg9tsbL2fHNS7E4rDAim', value: 6000 };
const ORACLE_FEE = { address: 'bcrt1qoracle', value: 3000 };
const DONATION = { address: 'bcrt1qdonation', value: 50000 };
const ACTION_DATA = {
    action: 'DISPENSER',
    params: {
        GIVE_ESCROW: '10',
        GIVE_COIN: 'BTC',
        GET_COIN: 'BTC',
        ORACLE_ADDRESS: ORACLE_FEE.address,
    },
};

function harness({ encoding = 'OP_RETURN' } = {}) {
    const defaults = createDefaultSettings();
    let settings = { ...defaults, ads: { ...defaults.ads, queued: '25', sendAt: '25' } };
    const createTx = vi.fn(async () => ({ psbt: 'COMMIT-PSBT', encoding }));
    const spendP2sh = vi.fn(async () => ({ psbt: REVEAL_PSBT }));
    const sdk = {
        options: { network: 'bitcoin-regtest' },
        actions: {
            createAction: vi.fn(() => ({
                actionString: 'DISPENSER|0|10|BTC|BTC|bcrt1qoracle',
                action: 'DISPENSER',
                version: 0,
            })),
        },
        encoder: {
            createTx,
            spendP2sh,
            broadcastTx: vi.fn(async () => undefined),
        },
        explorer: {
            getOracleFeeQuote: vi.fn(async () => ({
                valid: true,
                belowDust: false,
                requiredFeeSats: ORACLE_FEE.value,
                oracleAddress: ORACLE_FEE.address,
            })),
        },
        quoteNativeFee: vi.fn(async () => ({
            supported: true,
            valid: true,
            requiredFeeSats: NATIVE_FEE.value,
            feeDestination: NATIVE_FEE.address,
        })),
        wallet: {
            getBitcoinNetwork: () => ({ dustThreshold: 546 }),
            decomposePsbt: (psbt) => psbt === REVEAL_PSBT
                ? {
                    inputs: [{
                        prevTxHash: 'a'.repeat(64),
                        prevTxIndex: 0,
                        scriptType: 'p2sh',
                        redeemScriptHex: '0100',
                    }],
                    // The marker, then exactly the deferred outputs spendP2sh was asked to emit.
                    outputs: [
                        { scriptType: 'unknown', scriptPubKeyHex: '6a00', value: 0 },
                        ...(spendP2sh.mock.calls.at(-1)?.[0]?.customOutputs ?? [])
                            .map((o) => ({ address: o.address, value: o.value, scriptType: 'p2wpkh' })),
                    ],
                }
                : { inputs: [{}], outputs: [{ scriptType: 'p2sh' }] },
        },
    };
    // The atomic lane checks its commit against the request before signing.
    faithfulAtomicBuilds(sdk);
    // Only a mainnet send carries the automatic donation, and the ADS gate
    // reads the descriptor's network kind; the native fee pin reads the SDK's
    // own network above, so the regtest fee destination still applies.
    const descriptor = {
        // Use the canonical descriptor coin id so the release-pinned price floor applies.
        coin: 'bitcoin',
        networkKind: 'mainnet',
        adsDonationAddress: DONATION.address,
        feeStrategy: { rbfSupported: true },
    };
    return {
        createTx,
        spendP2sh,
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => descriptor },
        vault: {
            settings: {
                get: async () => settings,
                put: async (next) => { settings = next; },
            },
        },
    };
}

function encoderOpts() {
    return {
        pubkey: '02'.padEnd(66, '1'),
        sourceAddress: SOURCE,
        change: SOURCE,
        payFeeInNativeCoin: true,
        customOutputs: [{ ...EXISTING }],
    };
}

describe('automatic donation output order parity', () => {
    it('places protocol fees before ADS in atomic and confirmation composition', async () => {
        const composedHarness = harness();
        await composeForConfirm({
            ...composedHarness,
            chainId: CHAIN_ID,
            actionData: ACTION_DATA,
            encoderOpts: encoderOpts(),
            source: SOURCE,
        });

        const atomicHarness = harness();
        await submitAction({
            ...atomicHarness,
            walletId: 'wallet-1',
            chainId: CHAIN_ID,
            actionData: ACTION_DATA,
            encoderOpts: encoderOpts(),
            signingPaths: [{ inputIndex: 0, path: "m/84'/0'/0'/0/0" }],
            signer: {
                kind: 'software',
                signPsbt: vi.fn(async () => ({
                    signedPsbtHex: '70736274ff',
                    txHex: '02000000',
                    txid: 'a'.repeat(64),
                })),
            },
        });

        const composedOutputs = composedHarness.createTx.mock.calls[0][0].customOutputs;
        const atomicOutputs = atomicHarness.createTx.mock.calls[0][0].customOutputs;
        expect(composedOutputs).toEqual([EXISTING, NATIVE_FEE, ORACLE_FEE, DONATION]);
        expect(atomicOutputs).toEqual(composedOutputs);
    });

    it('keeps the ordered output set visible to an atomic chunk reveal', async () => {
        const h = harness({ encoding: 'P2SH' });
        await submitAction({
            ...h,
            walletId: 'wallet-1',
            chainId: CHAIN_ID,
            actionData: ACTION_DATA,
            encoderOpts: encoderOpts(),
            signingPaths: [{ inputIndex: 0, path: "m/84'/0'/0'/0/0" }],
            signer: {
                kind: 'software',
                signPsbt: vi.fn(async ({ psbtHex }) => ({
                    signedPsbtHex: psbtHex,
                    txHex: psbtHex === REVEAL_PSBT ? REVEAL.txHex : `TX(${psbtHex})`,
                    txid: psbtHex === 'COMMIT-PSBT' ? 'a'.repeat(64) : 'b'.repeat(64),
                })),
            },
        });

        expect(h.createTx.mock.calls[0][0].customOutputs)
            .toEqual([EXISTING, NATIVE_FEE, ORACLE_FEE, DONATION]);
        expect(h.spendP2sh.mock.calls[0][0].customOutputs)
            .toEqual([EXISTING, NATIVE_FEE, ORACLE_FEE, DONATION]);
    });
});

const PAYEE = { address: 'bcrt1qpayee', value: '50000000' };
const NATIVE_SEND = {
    action: 'SEND',
    params: { TICK: 'BTC', AMOUNT: '0.5', DESTINATION: PAYEE.address },
};
const NATIVE_SEND_WITH_MEMO = {
    action: 'SEND',
    params: { ...NATIVE_SEND.params, MEMO: 'rent' },
};

function nativeOpts(extra = {}) {
    return {
        pubkey: '02'.padEnd(66, '1'),
        sourceAddress: SOURCE,
        change: SOURCE,
        ...extra,
    };
}

async function atomicOutputsFor(actionData, opts) {
    const h = harness();
    await submitAction({
        ...h,
        walletId: 'wallet-1',
        chainId: CHAIN_ID,
        actionData,
        encoderOpts: opts,
        signingPaths: [{ inputIndex: 0, path: "m/84'/0'/0'/0/0" }],
        signer: {
            kind: 'software',
            signPsbt: vi.fn(async () => ({
                signedPsbtHex: '70736274ff',
                txHex: '02000000',
                txid: 'a'.repeat(64),
            })),
        },
    });
    return h.createTx.mock.calls[0][0].customOutputs;
}

async function composedOutputsFor(actionData, opts) {
    const h = harness();
    await composeForConfirm({
        ...h,
        chainId: CHAIN_ID,
        actionData,
        encoderOpts: opts,
        source: SOURCE,
    });
    return h.createTx.mock.calls[0][0].customOutputs;
}

describe('native-coin payment order parity', () => {
    it('pays a bare native send before the ADS donation on every route', async () => {
        // The in-wallet Send composes with no caller outputs.
        const composed = await composedOutputsFor(NATIVE_SEND, nativeOpts());
        // The dApp bridge (sendToken) seeds the payment as a caller output.
        const bridged = await atomicOutputsFor(NATIVE_SEND, nativeOpts({ customOutputs: [{ ...PAYEE }] }));
        // The generic advanced route hands over no outputs at all.
        const advanced = await atomicOutputsFor(NATIVE_SEND, nativeOpts());

        expect(composed).toEqual([PAYEE, DONATION]);
        expect(bridged).toEqual(composed);
        expect(advanced).toEqual(composed);
    });

    it('keeps the payment at the caller position ahead of a native protocol fee', async () => {
        const composed = await composedOutputsFor(
            NATIVE_SEND_WITH_MEMO, nativeOpts({ payFeeInNativeCoin: true }));
        const bridged = await atomicOutputsFor(
            NATIVE_SEND_WITH_MEMO,
            nativeOpts({ payFeeInNativeCoin: true, customOutputs: [{ ...PAYEE }] }));

        expect(composed).toEqual([PAYEE, NATIVE_FEE, DONATION]);
        expect(bridged).toEqual(composed);
    });

    it('folds the payment ahead of a native protocol fee when the caller supplied none', async () => {
        const composed = await composedOutputsFor(
            NATIVE_SEND_WITH_MEMO, nativeOpts({ payFeeInNativeCoin: true }));
        // The generic advanced route hands over no outputs, so the atomic path folds the payment itself.
        const advanced = await atomicOutputsFor(
            NATIVE_SEND_WITH_MEMO, nativeOpts({ payFeeInNativeCoin: true }));

        expect(composed).toEqual([PAYEE, NATIVE_FEE, DONATION]);
        expect(advanced).toEqual(composed);
    });
});
