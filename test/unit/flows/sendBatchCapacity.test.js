// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { buildSendParams } from '../../../packages/core/src/flows/sendLegs.js';
import {
    legsThatFit,
    MAX_SEND_LEGS,
    sendBatchCapacity,
    sendBatchEncoderOptions,
} from '../../../packages/core/src/flows/sendBatchCapacity.js';
import {
    MAX_VERIFIABLE_ACTION_BYTES,
    variadicActionBytes,
} from '../../../packages/core/src/flows/variadicActionSize.js';
import { ENVELOPE_MAX_PAYLOAD } from '../../../packages/core/src/flows/fileSizeLimits.js';
import { requireSdkDeep } from '../../helpers/sdkDeepPaths.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const sdk = new XChainSDK({ network: 'bitcoin-mainnet', preflight: false });

const addresses = [
    bitcoin.payments.p2pkh({ hash: Buffer.alloc(20, 1) }).address,
    bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, 2) }).address,
    bitcoin.address.toBech32(Buffer.alloc(32, 3), 1, 'bc'),
];

const legs = (count) => Array.from({ length: count }, (_, index) => ({
    to: addresses[index % addresses.length],
    tick: 'PEPE',
    amount: String(index + 1),
}));

function sdkCompiledBytes(params) {
    const actionString = sdk.actions.createAction({ action: 'SEND', params }).actionString;
    return bitcoin.script.compile([Buffer.from(actionString, 'utf8')]).length;
}

describe('sendBatchCapacity', () => {
    it.each([1, 2, 145, 7000])('sizes %i mixed-address legs exactly like the SDK', (count) => {
        const params = buildSendParams(legs(count));
        expect(variadicActionBytes('SEND', params)).toBe(sdkCompiledBytes(params));
    });

    it('matches the SDK when differing ticks or memos select SEND v2 or v3', () => {
        const v2 = buildSendParams([
            { ...legs(1)[0], tick: 'PEPE' },
            { ...legs(2)[1], tick: 'DANK' },
        ]);
        const v3 = buildSendParams([
            { ...legs(1)[0], memo: 'first' },
            { ...legs(2)[1], memo: 'second' },
        ]);
        expect(variadicActionBytes('SEND', v2)).toBe(sdkCompiledBytes(v2));
        expect(variadicActionBytes('SEND', v3)).toBe(sdkCompiledBytes(v3));
    });

    it('uses an envelope only when both the chain and signer support it', () => {
        const registry = defaultRegistry();
        const BTC = registry.get('bitcoin-mainnet');
        const LTC = registry.get('litecoin-mainnet');
        const DOGE = registry.get('dogecoin-mainnet');

        expect(sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: true }))
            .toEqual({ carrier: 'envelope', maxBytes: ENVELOPE_MAX_PAYLOAD });
        expect(sendBatchCapacity({ chain: LTC, signerSupportsEnvelope: true }))
            .toEqual({ carrier: 'envelope', maxBytes: ENVELOPE_MAX_PAYLOAD });
        expect(sendBatchCapacity({ chain: DOGE, signerSupportsEnvelope: true }))
            .toEqual({ carrier: 'data', maxBytes: MAX_VERIFIABLE_ACTION_BYTES });
        expect(sendBatchCapacity({ chain: BTC, signerSupportsEnvelope: false }))
            .toEqual({ carrier: 'data', maxBytes: MAX_VERIFIABLE_ACTION_BYTES });
    });

    it('selects the TAPROOT build mode from the source address type', () => {
        expect(sendBatchEncoderOptions({ carrier: 'envelope', addressType: 'p2pkh' }))
            .toEqual({
                exactInputs: true,
                signerSupportsTapscript: true,
                twoStepEnvelope: true,
            });
        expect(sendBatchEncoderOptions({ carrier: 'envelope', addressType: 'p2wpkh' }))
            .toEqual({ exactInputs: true, signerSupportsTapscript: true });
        expect(sendBatchEncoderOptions({ carrier: 'data', addressType: 'p2pkh' }))
            .toEqual({ exactInputs: true });
    });

    it('names an unsupported source address type in the TAPROOT refusal', () => {
        expect(() => sendBatchEncoderOptions({ carrier: 'envelope', addressType: 'p2wsh' }))
            .toThrow('address type "p2wsh" cannot carry a TAPROOT batch');
    });

    it('counts the consecutive prefix that fits each carrier', () => {
        const all = legs(7000);
        const data = { carrier: 'data', maxBytes: MAX_VERIFIABLE_ACTION_BYTES };
        const envelope = { carrier: 'envelope', maxBytes: ENVELOPE_MAX_PAYLOAD };
        const dataCount = legsThatFit(all, data);
        const envelopeCount = legsThatFit(all, envelope);

        expect(dataCount).toBeGreaterThan(0);
        expect(dataCount).toBeLessThan(envelopeCount);
        expect(envelopeCount).toBe(1000);
        expect(variadicActionBytes('SEND', buildSendParams(all.slice(0, dataCount))))
            .toBeLessThanOrEqual(data.maxBytes);
        expect(variadicActionBytes('SEND', buildSendParams(all.slice(0, dataCount + 1))))
            .toBeGreaterThan(data.maxBytes);
    });

    it('stops at the indexer SEND cap of 1,000 legs on every carrier', () => {
        const all = legs(1001);
        for (const carrier of ['envelope', 'data']) {
            expect(legsThatFit(all, { carrier, maxBytes: Number.MAX_SAFE_INTEGER })).toBe(1000);
            expect(legsThatFit(all.slice(0, 1000), { carrier, maxBytes: Number.MAX_SAFE_INTEGER }))
                .toBe(1000);
        }
    });

    // The wallet keeps its own copy of the cap. SDK 1.0.2 and later mirror the
    // indexer value as MAX_TOUCHED_KEYS_PER_TX, and from that pin on the two
    // must agree; an SDK at or past 1.0.2 without the export is red, never a
    // skip. Below 1.0.2 the platform check
    // that pins this cap to the indexer rule covers it instead.
    it('keeps MAX_SEND_LEGS equal to the SDK touched-key cap once the SDK carries it', () => {
        const { version } = require('xchain-sdk/package.json');
        const { MAX_TOUCHED_KEYS_PER_TX } = requireSdkDeep('preflightConstants');
        const [major, minor, patch] = version.split('.').map(Number);
        const carriesCap = major > 1 || (major === 1 && (minor > 0 || patch >= 2));
        if (carriesCap || MAX_TOUCHED_KEYS_PER_TX !== undefined) {
            expect(Number.isSafeInteger(MAX_TOUCHED_KEYS_PER_TX)).toBe(true);
            expect(MAX_SEND_LEGS).toBe(MAX_TOUCHED_KEYS_PER_TX);
        } else {
            expect(MAX_SEND_LEGS).toBe(1000);
        }
    });
});
