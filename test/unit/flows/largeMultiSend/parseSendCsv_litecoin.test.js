// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { parseSendCsv } from '../../../../packages/core/src/flows/largeMultiSend/parseSendCsv.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');

function forms(chainId) {
    const network = new XChainSDK({ network: chainId, preflight: false }).wallet.getBitcoinNetwork();
    const hash = createHash('sha256').update(`csv-${chainId}`).digest().subarray(0, 20);
    return {
        bech32: bitcoin.address.toBech32(hash, 0, network.bech32),
        p2pkh: bitcoin.address.toBase58Check(hash, network.pubKeyHash),
        p2sh: bitcoin.address.toBase58Check(hash, network.scriptHash),
    };
}

const OPTIONS = (chainId) => ({
    chain: defaultRegistry().get(chainId), defaultTick: 'XCHAIN', divisibilityByTick: { XCHAIN: 8 },
});

describe('large multi-send CSV on litecoin', () => {
    it('accepts the native SegWit, legacy and script-hash forms a litecoin airdrop can carry', () => {
        const a = forms('litecoin-mainnet');
        const csv = `${a.bech32},1\n${a.p2pkh},2\n${a.p2sh},3`;
        const parsed = parseSendCsv(csv, OPTIONS('litecoin-mainnet'));

        expect(parsed.invalid).toEqual([]);
        expect(parsed.rows.map((row) => row.address)).toEqual([a.bech32, a.p2pkh, a.p2sh]);
        expect(a.bech32.startsWith('ltc1q')).toBe(true);
        expect(a.p2pkh.startsWith('L')).toBe(true);
        expect(a.p2sh.startsWith('M')).toBe(true);
    });

    it('publishes an upper-case bech32 recipient in lower case', () => {
        const a = forms('litecoin-mainnet');
        const parsed = parseSendCsv(`${a.bech32.toUpperCase()},1`, OPTIONS('litecoin-mainnet'));

        expect(parsed.invalid).toEqual([]);
        expect(parsed.rows[0].address).toBe(a.bech32);
    });

    it('refuses bitcoin, dogecoin-style and testnet addresses in a litecoin-mainnet list', () => {
        const main = forms('litecoin-mainnet');
        const test = forms('litecoin-testnet');
        const csv = [
            '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs,1',
            'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4,1',
            `${test.bech32},1`,
            `${test.p2pkh},1`,
            `${main.bech32.slice(0, -1)}q,1`,
        ].join('\n');
        const parsed = parseSendCsv(csv, OPTIONS('litecoin-mainnet'));

        expect(parsed.rows).toEqual([]);
        expect(parsed.invalid).toHaveLength(5);
    });

    it('takes testnet addresses on litecoin-testnet and refuses the mainnet ones', () => {
        const main = forms('litecoin-mainnet');
        const test = forms('litecoin-testnet');
        const parsed = parseSendCsv(`${test.bech32},1\n${test.p2pkh},1\n${main.bech32},1`, OPTIONS('litecoin-testnet'));

        expect(parsed.rows.map((row) => row.address)).toEqual([test.bech32, test.p2pkh]);
        expect(parsed.invalid).toHaveLength(1);
        expect(test.bech32.startsWith('tltc1q')).toBe(true);
    });
});
