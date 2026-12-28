// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// The phase-2 reveal is built with what the phase-1 commit was built with.
//
// On the prebuilt path submitWithSigner does no rebuild, so `effectiveEncoderOpts`
// is the SUBMIT flow's opts, not the ones composeForConfirm handed the encoder.
// Building the reveal from those sent its surplus sweep (P2SH) or floor pad
// (P2WSH) to the spending address while the commit's change went to the freshly
// rotated internal one - the rotation defeated and the address reused on chain.
// Flows that set no change at all (DEPLOY passes pubkey/fee only) fell through
// to the encoder's caller-address default, with the same reuse.

import { describe, it, expect, vi } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { faithfulAtomicBuilds } from '../../helpers/atomicBuild/faithfulBuild.js';
import { signedTxFor } from '../../helpers/signedTx.js';
import {
    WALLET_POLICY_ACTIVATION_CASES,
    walletPolicyTicker,
} from '../../helpers/walletPolicyActivations.js';

// A commit with one data leg and a reveal that spends it, as decomposePsbt reads them
const revealLegs = (commitTxid, encoding) => {
    const scriptType = encoding === 'P2WSH' ? 'p2wsh' : 'p2sh';
    const script = { [scriptType === 'p2wsh' ? 'witnessScriptHex' : 'redeemScriptHex']: '0100' };
    return { inputs: [{ prevTxHash: commitTxid, prevTxIndex: 0, scriptType, ...script }], outputs: [{ scriptType, scriptPubKeyHex: '6a00', value: 0 }] };
};

const SPENDER = 'bcrt1qspender';
const ROTATED = 'bcrt1qrotatedinternal';

function revealFeeFixture({ outputValue = 9_000 } = {}) {
    const outputScript = `0014${'22'.repeat(20)}`;
    const txid = '11'.repeat(32);
    const signed = signedTxFor({
        inputs: [{ type: 'p2wpkh', value: 10_000, txid }],
        outputs: [{ script: outputScript, value: outputValue }],
    });
    const psbt = new bitcoin.Psbt({ network: bitcoin.networks.regtest });
    psbt.setVersion(2);
    psbt.addInput({
        hash: txid, index: 0, sequence: 0xfffffffd,
        witnessUtxo: {
            script: Buffer.from(signed.prevouts[0].scriptPubKeyHex, 'hex'),
            value: 10_000,
        },
    });
    psbt.addOutput({ script: Buffer.from(outputScript, 'hex'), value: outputValue });
    const tx = bitcoin.Transaction.fromHex(signed.txHex);
    return { psbt: psbt.toHex(), txHex: signed.txHex, txid: tx.getId() };
}

function makeHarness({
    encoderOpts,
    prebuiltPsbt,
    encoding = 'P2SH',
    chainId = 'litecoin-regtest',
    descriptor = { id: chainId, coin: 'litecoin', feeStrategy: { rbfSupported: true } },
    revealFixture,
    blockHeight,
}) {
    const createTx = vi.fn(async () => ({ psbt: 'COMMIT', encoding }));
    const spendP2sh = vi.fn(async () => ({ psbt: revealFixture?.psbt || 'REVEAL' }));
    const broadcastTx = vi.fn(async () => ({}));
    const sdk = {
        encoder: { createTx, spendP2sh, broadcastTx },
        actions: { createAction: vi.fn(() => ({ actionString: 'DEPLOY|0|x|1', action: 'DEPLOY', version: 0 })) },
        wallet: { decomposePsbt: () => revealLegs('txid-COMMIT', encoding) },
        explorer: { coin: walletPolicyTicker(chainId) },
        getStatus: vi.fn(async () => ({
            last_block: { [walletPolicyTicker(chainId)]: blockHeight },
        })),
    };
    faithfulAtomicBuilds(sdk);
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => (psbtHex === revealFixture?.psbt
            ? { txHex: revealFixture.txHex, txid: revealFixture.txid }
            : { txHex: `TX(${psbtHex})`, txid: `txid-${psbtHex}` })),
    };
    return {
        spendP2sh,
        broadcastTx,
        getStatus: sdk.getStatus,
        args: {
            sdkRegistry: { get: () => sdk },
            chainRegistry: { get: () => descriptor },
            chainId,
            actionData: { action: 'DEPLOY', params: { VERSION: '0', CODE: 'x', GAS_LIMIT: '1' } },
            encoderOpts,
            prebuiltPsbt,
            signer,
            signingPaths: [{ inputIndex: 0, path: 'm/0' }],
        },
    };
}

function envelope(extra = {}) {
    return {
        psbtHex: 'COMMIT', encoding: 'P2SH', actionString: 'DEPLOY|0|x|1', version: 0,
        deferredFeeOutput: null, deferredOutputs: [],
        ...extra,
    };
}

describe('the prebuilt reveal is built with the commit compose-side opts', () => {

    // The sendToken shape: the submit flow names the SPENDING address as change
    // while the compose rotated onto a fresh internal one.
    it('sweeps to the rotated change the commit used, not the submit-side one', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER, sourceAddress: SPENDER },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rawData: null } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh).toHaveBeenCalledOnce();
        expect(h.spendP2sh.mock.calls[0][0].change).toBe(ROTATED);
    });

    // The DEPLOY shape: the confirm-only flow sets no change at all, so the
    // encoder fell through to resolveCallerAddress(pubkey).
    it('uses the carried change when the submit flow set none', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub' },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rawData: null } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].change).toBe(ROTATED);
    });

    it('carries the compose-side rawData too', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rawData: 'RAW' } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].rawData).toBe('RAW');
    });

    // An envelope built before the carry existed must behave exactly as it did.
    it('falls back to the submit-side opts for an envelope with no revealOpts', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER, rawData: 'SUBMIT-RAW' },
            prebuiltPsbt: envelope(),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].change).toBe(SPENDER);
        expect(h.spendP2sh.mock.calls[0][0].rawData).toBe('SUBMIT-RAW');
    });

    // ...and so must a null carry, which is what an off-chunk-lane compose emits.
    it('falls back when the carried change is null', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER },
            prebuiltPsbt: envelope({ revealOpts: { change: null, rawData: null } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].change).toBe(SPENDER);
    });

    it('passes the requested RBF signal to the phase-2 reveal', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER, rbf: true },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rawData: null } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].rbf).toBe(true);
    });

    it('uses the carried RBF and fee policy above the gate', async () => {
        const revealFixture = revealFeeFixture();
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER, fee: 999, feePerKb: 20_000 },
            prebuiltPsbt: envelope({
                revealOpts: {
                    change: ROTATED, rawData: null, rbf: true, fee: 123, feePerKb: 1_000,
                },
            }),
            revealFixture,
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0]).toMatchObject({
            rbf: true, fee: 123, feePerKb: 1_000,
        });
    });

    it('caps carried RBF and keeps a carried false value', async () => {
        const unsupported = makeHarness({
            encoderOpts: { pubkey: 'pub' },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rbf: true } }),
            descriptor: { id: 'litecoin-regtest', coin: 'litecoin', feeStrategy: { rbfSupported: false } },
        });
        const disabled = makeHarness({
            encoderOpts: { pubkey: 'pub', rbf: true },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rbf: false } }),
        });
        await submitWithSigner(unsupported.args);
        await submitWithSigner(disabled.args);
        expect(unsupported.spendP2sh.mock.calls[0][0].rbf).toBe(false);
        expect(disabled.spendP2sh.mock.calls[0][0].rbf).toBe(false);
    });

    it('keeps the legacy submit-side policy below the gate', async () => {
        const revealFixture = revealFeeFixture();
        const h = makeHarness({
            chainId: 'litecoin-mainnet',
            descriptor: { id: 'litecoin-mainnet', coin: 'litecoin', feeStrategy: { rbfSupported: false } },
            encoderOpts: { pubkey: 'pub', rbf: true, fee: 44, feePerKb: 1_000 },
            prebuiltPsbt: envelope({
                revealOpts: { change: ROTATED, rbf: false, fee: 88, feePerKb: 2_000 },
            }),
            revealFixture,
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0]).toMatchObject({
            rbf: true, fee: 44, feePerKb: 1_000,
        });
    });

    it.each(WALLET_POLICY_ACTIVATION_CASES)(
        'switches %s from submit-side to carried reveal policy at the activation boundary',
        async (chainId, activation) => {
            const runAt = async (blockHeight) => {
                const coin = chainId.split('-')[0];
                const h = makeHarness({
                    chainId,
                    descriptor: { id: chainId, coin, feeStrategy: { rbfSupported: true } },
                    blockHeight,
                    encoderOpts: { pubkey: 'pub', change: SPENDER, rbf: false, fee: 44, feePerKb: 1_000 },
                    prebuiltPsbt: envelope({
                        revealOpts: { change: ROTATED, rbf: true, fee: 88, feePerKb: 2_000 },
                    }),
                    revealFixture: revealFeeFixture(),
                });
                await submitWithSigner(h.args);
                return h.spendP2sh.mock.calls[0][0];
            };

            expect(await runAt(activation - 1)).toMatchObject({ rbf: false, fee: 44, feePerKb: 1_000 });
            expect(await runAt(activation)).toMatchObject({ rbf: true, fee: 88, feePerKb: 2_000 });
        },
    );

    it('reads the chain height once for both signing policy checks', async () => {
        const h = makeHarness({
            chainId: 'bitcoin-mainnet',
            descriptor: {
                id: 'bitcoin-mainnet',
                coin: 'bitcoin',
                feeStrategy: { rbfSupported: true },
            },
            blockHeight: WALLET_POLICY_ACTIVATION_CASES.find(([chainId]) => (
                chainId === 'bitcoin-mainnet'
            ))[1],
            encoderOpts: { pubkey: 'pub', change: SPENDER },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED } }),
        });

        await submitWithSigner(h.args);

        expect(h.getStatus).toHaveBeenCalledOnce();
    });

    it('refuses an underpriced signed reveal before either transaction broadcasts', async () => {
        const revealFixture = revealFeeFixture();
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub' },
            prebuiltPsbt: envelope({
                revealOpts: { change: ROTATED, feePerKb: 100_000 },
            }),
            revealFixture,
        });
        await expect(submitWithSigner(h.args)).rejects.toMatchObject({ name: 'SignedFeeRateError' });
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    // The atomic path builds both halves itself and has nothing to carry.
    it('leaves the atomic path on its own opts', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', change: SPENDER },
            prebuiltPsbt: undefined,
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].change).toBe(SPENDER);
    });
});

describe('the reveal preserves the commit compression choice', () => {
    it('does not compress carried stored bytes again', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub' },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rawData: 'STORED' } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0]).toMatchObject({ compress: false, rawData: 'STORED' });
    });

    it('keeps a carried commit opt-out explicit', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', compress: false },
            prebuiltPsbt: envelope({ revealOpts: { change: ROTATED, rawData: 'RAW' } }),
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].compress).toBe(false);
    });

    it('forwards an atomic commit opt-out', async () => {
        const h = makeHarness({
            encoderOpts: { pubkey: 'pub', compress: false },
            prebuiltPsbt: undefined,
        });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].compress).toBe(false);
    });

    it('leaves the atomic default policy unset', async () => {
        const h = makeHarness({ encoderOpts: { pubkey: 'pub' }, prebuiltPsbt: undefined });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].compress).toBeUndefined();
    });

    it('leaves an older prebuilt envelope on the default policy', async () => {
        const h = makeHarness({ encoderOpts: { pubkey: 'pub' }, prebuiltPsbt: envelope() });
        await submitWithSigner(h.args);
        expect(h.spendP2sh.mock.calls[0][0].compress).toBeUndefined();
    });
});
