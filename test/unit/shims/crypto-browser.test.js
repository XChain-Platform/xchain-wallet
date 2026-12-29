// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Hold the browser crypto shim's Ed25519 createPublicKey and verify to Node's own answers,
// and check every key, algorithm or input shape outside the SDK's call fails closed.
// @vitest-environment node

import { describe, it, expect } from 'vitest';
import nodeCrypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import * as shim from '../../../packages/core/src/shims/crypto-browser.js';
import checkpoint from 'xchain-sdk/src/checkpoint.js';
import FIXTURE from '../../fixtures/spv/tbtc-action-662-proof.json';

const SPKI_PREFIX = '302a300506032b6570032100';
const X25519_SPKI_PREFIX = '302a300506032b656e032100';
const ED25519_ORDER = (1n << 252n) + 27742317777372353535851937790883648493n;
const payload = Buffer.from(checkpoint.canonicalCheckpoint(FIXTURE.checkpoint), 'utf8');
const sigs = FIXTURE.checkpoint.validator_signatures;
const spki = (pubkeyHex, prefix = SPKI_PREFIX) => ({ key: Buffer.from(prefix + pubkeyHex, 'hex'), format: 'der', type: 'spki' });

function bothVerify(pubkeyHex, signature, data = payload) {
    const node = nodeCrypto.verify(null, data, nodeCrypto.createPublicKey(spki(pubkeyHex)), signature);
    const browser = shim.verify(null, data, shim.createPublicKey(spki(pubkeyHex)), signature);
    return { node, browser };
}

function withScalarPlusOrder(sigHex) {
    const sig = Buffer.from(sigHex, 'hex');
    const s = BigInt('0x' + Buffer.from(sig.subarray(32)).reverse().toString('hex')) + ED25519_ORDER;
    const sBytes = Buffer.from(s.toString(16).padStart(64, '0'), 'hex').reverse();
    return Buffer.concat([sig.subarray(0, 32), sBytes]);
}

describe('crypto browser shim', () => {
    it('agrees with Node on every 662 checkpoint signature', () => {
        for (const { pubkey, sig } of sigs) {
            expect({ pubkey, ...bothVerify(pubkey, Buffer.from(sig, 'hex')) }).toEqual({ pubkey, node: true, browser: true });
        }
    });

    it('agrees with Node that an altered signature byte, payload byte or signer fails', () => {
        const { pubkey, sig } = sigs[0];
        const altered = Buffer.from(sig, 'hex');
        altered[5] ^= 1;
        expect(bothVerify(pubkey, altered)).toEqual({ node: false, browser: false });
        const payloadAltered = Buffer.from(payload);
        payloadAltered[3] ^= 1;
        expect(bothVerify(pubkey, Buffer.from(sig, 'hex'), payloadAltered)).toEqual({ node: false, browser: false });
        expect(bothVerify(sigs[1].pubkey, Buffer.from(sig, 'hex'))).toEqual({ node: false, browser: false });
    });

    it('agrees with Node in rejecting a malleated signature whose scalar exceeds the group order', () => {
        const { pubkey, sig } = sigs[0];
        expect(bothVerify(pubkey, withScalarPlusOrder(sig))).toEqual({ node: false, browser: false });
    });

    it('returns false for a signature of the wrong length, as Node does', () => {
        const { pubkey, sig } = sigs[0];
        expect(bothVerify(pubkey, Buffer.from(sig, 'hex').subarray(0, 63))).toEqual({ node: false, browser: false });
    });

    it('takes the createPublicKey input in place of a key object', () => {
        const { pubkey, sig } = sigs[0];
        expect(shim.verify(null, payload, spki(pubkey), Buffer.from(sig, 'hex'))).toBe(true);
        expect(shim.verify(undefined, payload, spki(pubkey), Buffer.from(sig, 'hex'))).toBe(true);
    });

    it('answers through a callback when one is given', async () => {
        const { pubkey, sig } = sigs[0];
        const key = shim.createPublicKey(spki(pubkey));
        const answer = await new Promise((resolve, reject) => {
            const sync = shim.verify(null, payload, key, Buffer.from(sig, 'hex'), (err, ok) => (err ? reject(err) : resolve(ok)));
            expect(sync).toBeUndefined();
        });
        expect(answer).toBe(true);
    });

    it('throws on any key shape other than Ed25519 DER SPKI', () => {
        const { pubkey } = sigs[0];
        const pem = nodeCrypto.createPublicKey(spki(pubkey)).export({ format: 'pem', type: 'spki' });
        expect(() => shim.createPublicKey(pem)).toThrow(TypeError);
        expect(() => shim.createPublicKey(Buffer.from(SPKI_PREFIX + pubkey, 'hex'))).toThrow(TypeError);
        expect(() => shim.createPublicKey({ key: pem, format: 'pem', type: 'spki' })).toThrow(TypeError);
        expect(() => shim.createPublicKey({ ...spki(pubkey), type: 'pkcs1' })).toThrow(TypeError);
        expect(() => shim.createPublicKey(spki(pubkey, X25519_SPKI_PREFIX))).toThrow(TypeError);
        expect(() => shim.createPublicKey(spki(pubkey + '00'))).toThrow(TypeError);
        expect(() => shim.createPublicKey({ key: pubkey, format: 'der', type: 'spki' })).toThrow(TypeError);
    });

    it('throws on a digest algorithm or a non-byte payload or signature', () => {
        const { pubkey, sig } = sigs[0];
        const key = shim.createPublicKey(spki(pubkey));
        expect(() => shim.verify('sha256', payload, key, Buffer.from(sig, 'hex'))).toThrow(TypeError);
        expect(() => shim.verify(null, payload.toString('utf8'), key, Buffer.from(sig, 'hex'))).toThrow(TypeError);
        expect(() => shim.verify(null, payload, key, sig)).toThrow(TypeError);
        expect(() => shim.verify(null, payload, { type: 'public' }, Buffer.from(sig, 'hex'))).toThrow(TypeError);
    });

    it('keeps the crypto-browserify surface the SDK uses elsewhere', () => {
        expect(shim.createHash('sha256').update('abc').digest('hex'))
            .toBe(nodeCrypto.createHash('sha256').update('abc').digest('hex'));
        expect(shim.randomBytes(16)).toHaveLength(16);
        expect(typeof shim.createECDH).toBe('function');
        expect(typeof shim.createCipheriv).toBe('function');
    });
});
