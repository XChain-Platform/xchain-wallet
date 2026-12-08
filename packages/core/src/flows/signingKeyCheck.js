// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Whether 64 hex characters name an Ed25519 public key that can sign.
//
// The indexer checks a delegated key's format only, so a DELEGATE to any 64
// hex characters indexes valid and the fee is spent. A value that is not a
// point on the curve can never produce a signature, and a small-order point
// (the identity among them) is a key whose signatures anyone can forge, so the
// stake would sign with nothing or with everyone. Both are refused before a
// delegation to them is composed or signed.

import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { tickerForCoin } from '../registry/coinTicker.js';

export const UNUSABLE_SIGNING_KEY_MESSAGE = 'This is not a usable Ed25519 public key. Check the key and try again.';

/**
 * @param {unknown} hex  64 hex characters, either case
 * @returns {string | null}  the refusal to show, or null for a usable key
 */
export function signingKeyRefusal(hex) {
    const value = typeof hex === 'string' ? hex.trim() : '';
    if (!/^[0-9a-fA-F]{64}$/.test(value)) return UNUSABLE_SIGNING_KEY_MESSAGE;
    let point;
    try {
        point = ed25519.ExtendedPoint.fromHex(value.toLowerCase());
    } catch {
        return UNUSABLE_SIGNING_KEY_MESSAGE;
    }
    return point.isSmallOrder() ? UNUSABLE_SIGNING_KEY_MESSAGE : null;
}

function signingSeedBytes(value) {
    if (typeof value === 'string' && /^[0-9a-fA-F]{64}$/.test(value)) {
        return hexToBytes(value);
    }
    if (ArrayBuffer.isView(value) && value.byteLength === 32) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    throw new Error('key proof signing seed must be 32 bytes or 64 hex characters');
}

/**
 * Chain id -> first block at which the indexer refuses a new-key STAKE v1,
 * STAKE v3, DELEGATE v0 or DELEGATE v1 that carries no KEY_PROOF. These mirror
 * the indexer's STAKE_KEY_PROOF_ACTIVATION row; a chain missing here never
 * requires the proof. A proof sent before the height is ignored, so the form
 * asks for it on every scheduled chain whatever the tip.
 */
export const KEY_PROOF_ACTIVATION_HEIGHTS = Object.freeze({
    'bitcoin-mainnet': 0,
    'bitcoin-testnet': 165210,
    'bitcoin-regtest': 0,
    'litecoin-mainnet': 0,
    'litecoin-testnet': 5133800,
    'litecoin-regtest': 0,
    'dogecoin-mainnet': 0,
    'dogecoin-testnet': 68146200,
    'dogecoin-regtest': 0,
});

/**
 * @param {string} chainId
 * @param {Record<string, number>} [heights]  test override
 * @returns {boolean}  whether the chain schedules the key-proof requirement
 */
export function keyProofRequired(chainId, heights = KEY_PROOF_ACTIVATION_HEIGHTS) {
    return Object.hasOwn(heights, String(chainId)) && Number.isFinite(heights[chainId]);
}

/**
 * Reads the secret half of a validator signing key as operators hold it: a
 * bare 64-hex seed, or the SIGNING_PRIVKEY_SECRET line of a key sidecar file.
 *
 * @param {unknown} text
 * @returns {string | null}  the lowercase 64-hex seed, or null for any other shape
 */
export function parseSigningKeySecret(text) {
    const raw = typeof text === 'string' ? text.trim() : '';
    const sidecar = raw.match(/^SIGNING_PRIVKEY_SECRET=([0-9a-fA-F]{64})$/m);
    const seed = sidecar ? sidecar[1] : raw;
    return /^[0-9a-fA-F]{64}$/.test(seed) ? seed.toLowerCase() : null;
}

/**
 * @param {{ network?: string, networkKind?: string, coin: string, source: string, action: string,
 *           version: string | number, targetContractIndex?: unknown, tick?: unknown }} context
 * @returns {string}
 */
export function keyProofMessage(context) {
    const action = String(context.action || '').toUpperCase();
    const version = String(context.version);
    const contractClaim = (action === 'STAKE' && version === '3')
        || (action === 'DELEGATE' && version === '1');
    const fields = [
        'XCHAIN-KEY-PROOF', '1', String(context.network ?? context.networkKind ?? '').toLowerCase(),
        String(context.coin || '').toUpperCase(), context.source, action, version,
    ];
    if (contractClaim) {
        if (context.targetContractIndex === undefined || context.tick === undefined) {
            throw new Error('contract key proof requires TARGET_CONTRACT_INDEX and TICK');
        }
        fields.push(String(context.targetContractIndex), String(context.tick));
    }
    if (fields.slice(2).some((field) => typeof field !== 'string' || !field || field.includes('|'))) {
        throw new Error('key proof fields must be non-empty strings without pipe characters');
    }
    return fields.join('|');
}

/**
 * @param {Uint8Array | string} signingKeySeed
 * @param {string} claimedPubkey
 * @param {Parameters<typeof keyProofMessage>[0]} context
 * @returns {string}
 */
export function signKeyProof(signingKeySeed, claimedPubkey, context) {
    const seed = Uint8Array.from(signingSeedBytes(signingKeySeed));
    try {
        if (bytesToHex(ed25519.getPublicKey(seed)) !== String(claimedPubkey || '').toLowerCase()) {
            throw new Error('key proof signing seed does not match the claimed public key');
        }
        return bytesToHex(ed25519.sign(utf8ToBytes(keyProofMessage(context)), seed));
    } finally {
        seed.fill(0);
    }
}

function proofContext(context) {
    const descriptor = context.chainRegistry?.get(context.chainId);
    return {
        network: descriptor?.networkKind,
        coin: tickerForCoin(descriptor?.coin),
        source: context.source,
        action: context.action,
        version: context.version,
        targetContractIndex: context.targetContractIndex,
        tick: context.tick,
    };
}

/**
 * Adds a canonical KEY_PROOF when the caller supplies the claimed Ed25519 seed.
 * Non-claiming versions drop a stray proof so it cannot select another format.
 *
 * @param {Record<string, unknown>} params
 * @param {object} context
 * @returns {Record<string, unknown>}
 */
export function withKeyProof(params, context) {
    const clean = { ...params };
    const supplied = clean.KEY_PROOF;
    delete clean.KEY_PROOF;
    if (context.applies === false) return clean;
    const claimed = String(clean[context.pubkeyField] || '').toLowerCase();
    const messageContext = proofContext(context);
    if (context.signingKeySeed == null) {
        if (supplied == null || supplied === '') return clean;
        const proof = String(supplied).toLowerCase();
        let valid = false;
        try {
            valid = /^[0-9a-f]{128}$/.test(proof)
                && ed25519.verify(proof, utf8ToBytes(keyProofMessage(messageContext)), claimed);
        } catch {
            valid = false;
        }
        if (!valid) {
            throw new Error(`key proof does not verify for ${context.pubkeyField}`);
        }
        clean.KEY_PROOF = proof;
        return clean;
    }
    try {
        clean.KEY_PROOF = signKeyProof(
            context.signingKeySeed,
            claimed,
            messageContext,
        );
    } catch (err) {
        if (/does not match/.test(err.message)) {
            throw new Error(`key proof signing seed does not match ${context.pubkeyField}`);
        }
        throw err;
    }
    return clean;
}

export function assertPrebuiltKeyProof(prebuiltPsbt, params) {
    if (!prebuiltPsbt || !params.KEY_PROOF) return;
    if (!String(prebuiltPsbt.actionString || '').endsWith(`|${params.KEY_PROOF}`)) {
        throw new Error('prebuilt transaction does not carry the generated key proof');
    }
}
