// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A network fee is far above the wallet's rate when it pays more than
// FEE_FAR_ABOVE_RATE times the fast rate for the size the transaction will have.

import { Psbt, networks, payments } from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { FEE_FAR_ABOVE_RATE, isFeeFarAboveRate } from '../../../packages/core/src/flows/psbtFeeRate.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const chainRegistry = defaultRegistry();
const FAST = 20;
const messaging = { estimateFee: async () => ({ low: { rate: 5 }, normal: { rate: 10 }, fast: { rate: FAST } }) };
const script = payments.p2wpkh({ hash: Buffer.alloc(20, 1), network: networks.regtest }).output;
function paying(fee) {
    const psbt = new Psbt({ network: networks.regtest });
    psbt.addInput({ hash: 'aa'.repeat(32), index: 0, witnessUtxo: { script, value: 100_000_000 } });
    psbt.addOutput({ script, value: 100_000_000 - fee });
    return psbt;
}
const ask = (psbts, extra = {}) => isFeeFarAboveRate({ psbts, messaging, chainId: 'bitcoin-mainnet', chainRegistry, ...extra });
// One input and one output: 82 bytes unsigned, 110 more for the signature.
const LIMIT = FEE_FAR_ABOVE_RATE * FAST * (82 + 110);

describe('a fee far above the wallet\'s own rate', () => {
    it('starts above the limit, not at it', async () => {
        expect(await ask([paying(LIMIT).toHex()])).toBe(false);
        expect(await ask([paying(LIMIT + 1).toHex()])).toBe(true);
    });

    it('reads a pasted base64 transaction and the second of a pair', async () => {
        expect(await ask([paying(LIMIT + 1).toBase64()])).toBe(true);
        expect(await ask([paying(1_000).toHex(), paying(LIMIT + 1).toHex()])).toBe(true);
    });

    it('follows the wallet\'s rate, and uses the built-in one when the network gives none', async () => {
        const fee = paying(LIMIT + 1).toHex();
        expect(await ask([fee], { messaging: { estimateFee: async () => ({ fast: { rate: FAST * 2 } }) } })).toBe(false);
        for (const estimateFee of [async () => null, async () => { throw new Error('offline'); }]) {
            expect(await ask([paying(5_000_000).toHex()], { messaging: { estimateFee } })).toBe(true);
            expect(await ask([paying(1_000).toHex()], { messaging: { estimateFee } })).toBe(false);
        }
    });

    it('says nothing about a transaction it cannot read or a chain it does not know', async () => {
        expect(await ask([undefined, null, '', 'zz', '70736274ff01'])).toBe(false);
        expect(await ask([paying(5_000_000).toHex()], { chainId: 'unknown' })).toBe(false);
    });
});
