// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Every imported, site-supplied or replacement PSBT is signed by signPsbtFlow.

import { describe, expect, it, vi } from 'vitest';
import { signMultisigLocally } from '../../../packages/core/src/flows/multisigSignLocally.js';
import { signPsbtFlow } from '../../../packages/core/src/flows/signFlows.js';
import { FEE_DESTINATION_BY_CHAIN } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { psbtCarrying, sdkWithQuote } from '../../helpers/batchExecutePsbt.js';

const CALL = 'BATCH|0|EXECUTE|0|6441|spin';
const DEPOSIT_AND_CALL = 'BATCH|0|DEPOSIT|0|6441|XCHAIN|1;EXECUTE|0|6441|fund';

async function sign({ chainId, action, native, carrier, gas = 50_000, quote, quoteError }) {
    const quoteNativeFee = vi.fn(async () => {
        if (quoteError) throw quoteError;
        return quote ?? ({
        supported: true, valid: true, validated: true, estimatedGasCost: gas,
        });
    });
    const sdk = sdkWithQuote(chainId, quoteNativeFee);
    const { psbtHex, source } = psbtCarrying({
        sdk, action, carrier, payTo: native ? FEE_DESTINATION_BY_CHAIN[chainId] : undefined,
    });
    const signer = { signPsbt: vi.fn(async () => ({ signedPsbtHex: 'signed' })) };
    const outcome = await signPsbtFlow({
        vault: {},
        chainRegistry: {},
        sdkRegistry: { get: () => sdk },
        chainId,
        psbtHex,
        signingPaths: [{ inputIndex: 0, path: "m/84'/2'/0'/0/0" }],
        signer,
    }).catch((err) => err);
    return { outcome, quoteNativeFee, signer, source };
}

describe('signPsbtFlow on a batched contract call', () => {
    it.each([
        ['litecoin-mainnet', 'OP_RETURN'],
        ['dogecoin-mainnet', 'OP_RETURN'],
        ['bitcoin-mainnet', 'OP_RETURN'],
        ['dogecoin-mainnet', 'P2SH'],
        ['litecoin-mainnet', 'P2WSH'],
        ['bitcoin-mainnet', 'TAPROOT'],
    ])('refuses one that pays its fee natively on %s over %s', async (chainId, carrier) => {
        const { outcome, signer } = await sign({ chainId, action: DEPOSIT_AND_CALL, native: true, carrier });
        expect(outcome).toMatchObject({ name: 'BatchExecuteGasError' });
        expect(signer.signPsbt).not.toHaveBeenCalled();
    });

    it('refuses on Litecoin even without a fee output, which the network would reject', async () => {
        const { outcome, signer } = await sign({ chainId: 'litecoin-mainnet', action: CALL, native: false });
        expect(outcome).toMatchObject({ name: 'BatchExecuteGasError' });
        expect(signer.signPsbt).not.toHaveBeenCalled();
    });

    it('asks for a retry when the fee quote fails instead of claiming the call has little gas', async () => {
        const { outcome, signer } = await sign({
            chainId: 'litecoin-mainnet',
            action: CALL,
            native: true,
            quoteError: new Error('offline'),
        });
        expect(outcome.message).toContain("protocol fee couldn't be checked");
        expect(outcome.message).toContain('Try again');
        expect(outcome.message).not.toContain('little gas');
        expect(signer.signPsbt).not.toHaveBeenCalled();
    });

    it('signs a call measured within the ceiling, quoted for the spending address', async () => {
        const { quoteNativeFee, signer, source } = await sign({
            chainId: 'litecoin-mainnet', action: CALL, native: true, gas: 1052,
        });
        expect(signer.signPsbt).toHaveBeenCalledOnce();
        expect(quoteNativeFee).toHaveBeenCalledWith('EXECUTE|0|6441|spin', expect.objectContaining({ source }));
    });

    it('signs a later call accepted by a complete whole-batch quote', async () => {
        const quote = {
            supported: true,
            valid: true,
            validated: true,
            subCommands: [
                { action: 'DEPOSIT', position: 0, status: 'valid', refused: null },
                { action: 'EXECUTE', position: 1, status: 'valid', refused: null },
            ],
        };
        const { quoteNativeFee, signer, source } = await sign({
            chainId: 'litecoin-mainnet', action: DEPOSIT_AND_CALL, native: true, quote,
        });
        expect(signer.signPsbt).toHaveBeenCalledOnce();
        expect(quoteNativeFee).toHaveBeenCalledWith(DEPOSIT_AND_CALL, expect.objectContaining({ source }));
    });

    it.each(['P2SH', 'TAPROOT'])('refuses a call revealed from a %s script, whose sender the PSBT does not name', async (carrier) => {
        const { outcome, quoteNativeFee, signer } = await sign({
            chainId: 'litecoin-mainnet', action: CALL, native: true, carrier, gas: 1052,
        });
        expect(outcome).toMatchObject({ name: 'BatchExecuteGasError' });
        expect(quoteNativeFee).not.toHaveBeenCalled();
        expect(signer.signPsbt).not.toHaveBeenCalled();
    });

    it('signs a Bitcoin batch paid from an XCHAIN balance, which gets full gas', async () => {
        const { signer, quoteNativeFee } = await sign({
            chainId: 'bitcoin-mainnet', action: DEPOSIT_AND_CALL, native: false,
        });
        expect(signer.signPsbt).toHaveBeenCalledOnce();
        expect(quoteNativeFee).not.toHaveBeenCalled();
    });

    it.each(['EXECUTE|0|6441|spin', 'BATCH|0|MINT|0|RAREPEPE|1;MINT|0|PEPE|1'])(
        'signs an action with no batched call: %s', async (action) => {
            const { signer } = await sign({ chainId: 'litecoin-mainnet', action, native: true });
            expect(signer.signPsbt).toHaveBeenCalledOnce();
        },
    );
});

describe('signMultisigLocally on a batched contract call', () => {
    it('refuses one that pays its fee natively before unlocking a key', async () => {
        const chainId = 'bitcoin-mainnet';
        const sdk = sdkWithQuote(chainId, vi.fn());
        const { psbtHex } = psbtCarrying({
            sdk, action: DEPOSIT_AND_CALL, payTo: FEE_DESTINATION_BY_CHAIN[chainId],
        });
        const cosignerPubkeys = [`02${'aa'.repeat(32)}`, `02${'bb'.repeat(32)}`];
        const cosigners = cosignerPubkeys.map((pubkey, i) => ({ pubkey, origin: i === 0 ? 'local' : 'remote' }));
        await expect(signMultisigLocally({
            vault: {
                multisigSigningSessions: {
                    get: async () => ({
                        id: 's1', walletId: 'w1', chainId, psbtHex, cosignerPubkeys, scheme: 'taproot-musig2',
                        status: 'collecting-nonces', threshold: 2, nonces: [], signatures: [], partialSigs: [],
                    }),
                },
                wallets: { get: async () => ({ id: 'w1', multisigs: [{ cosigners }] }) },
            },
            chainRegistry: {},
            sdkRegistry: { get: () => sdk },
            sessionId: 's1',
            password: 'pw',
        })).rejects.toMatchObject({
            name: 'BatchExecuteGasError',
            message: expect.stringContaining("protocol fee couldn't be checked"),
        });
    });
});

describe('the MuSig2 co-signer', () => {
    it('already refuses every BATCH in the SDK, so it needs no guard of its own', () => {
        const sdk = sdkWithQuote('bitcoin-mainnet', vi.fn());
        const { psbtHex } = psbtCarrying({ sdk, action: CALL });
        expect(sdk.coSigner.decodeActionFromPsbt(psbtHex)).toMatchObject({ ok: false, reason: 'BATCH_UNSUPPORTED' });
    });
});
