// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Ledger hw-app-btc envelope builder: pure data transform from the
// SDK's normalized PSBT decomposition (§17.4 / §18.2) into the
// `createPaymentTransaction` arguments `@ledgerhq/hw-app-btc`
// expects. Paired with LedgerSigner.signPsbt.
//
// Ledger's `createPaymentTransaction` takes:
//   - inputs: Array<[splitTxOrHex, vout, redeemScript?, sequence?]>
//   - associatedKeysets: string[]       BIP32 path per input
//   - outputScriptHex: string           serialized outputs (varint + outs)
//   - changePath?: string
//   - sigHashType?: number
//   - segwit: boolean
//   - additionals: string[]             e.g. ['bech32'] for native segwit
//
// Ledger needs the full previous transaction for every input, including
// p2wpkh, because it takes the signed outpoint from those bytes. The
// converter therefore requires `nonWitnessUtxoHex` and refuses an input
// that carries only `witnessUtxo`. The caller passes the resulting
// `inputs[i].prevTxHex` to the signer, which runs `app.splitTransaction`
// on it at call time.

import {
    enablesRelativeLock, isDeviceTxVersion, isValidSequence,
} from '../../core/src/signers/verifySignedTx.js';
import { accountPrefix } from '../../core/src/signers/changeOutputs.js';

// The sighash every signer here signs under. A `signingPaths` entry may carry
// a `sighashType` override (Signer.js SigningPathEntry, bridge-spec
// PsbtSigningPath); this seam REFUSES a non-default one rather than dropping
// it, see the guard in toLedgerCreatePayment.
const SIGHASH_ALL = 1;

// Name networks the way the UI does ("Bitcoin testnet"), never by chainId;
// trezorFormat.js keeps the same labels so the wording matches.
const NETWORK_LABELS = Object.freeze({
    'bitcoin-mainnet': 'Bitcoin',
    'bitcoin-testnet': 'Bitcoin testnet',
    'bitcoin-regtest': 'Bitcoin regtest',
    'litecoin-mainnet': 'Litecoin',
    'litecoin-testnet': 'Litecoin testnet',
    'litecoin-regtest': 'Litecoin regtest',
    'dogecoin-mainnet': 'Dogecoin',
    'dogecoin-testnet': 'Dogecoin testnet',
    'dogecoin-regtest': 'Dogecoin regtest',
});

// Which networks Ledger signs (operator ruling 2026-11-15: a hardware wallet
// uses each device's own native test derivation). Sources, read 2026-11-15:
// LedgerHQ/app-bitcoin-new and LedgerHQ/app-bitcoin-legacy Makefiles, and
// @ledgerhq/hw-app-btc 10.21.1 (Btc.js, BtcNew.js).
//   - Bitcoin testnet and regtest sign in the Bitcoin Test app, which the
//     device OS restricts to coin type 1' paths (PATH_APP_LOAD_PARAMS "*/1'").
//     LedgerSigner derives both networks there, so the device's own addresses
//     are the account's addresses. hw-app-btc takes 'bitcoin_testnet' and
//     'bitcoin_regtest' as currencies and speaks the new protocol for both.
//   - The Test app writes addresses with Bitcoin testnet parameters. Regtest
//     shares its base58 versions (111, 196) and differs only in the segwit
//     prefix (tb vs bcrt), which LedgerSigner rewrites; see regtestAddress.
//   - Litecoin (*/2') and Dogecoin (*/3') ship as mainnet apps only; the
//     legacy repo builds no Litecoin or Dogecoin testnet variant, and routing a
//     test network through a mainnet app would show mainnet-form addresses
//     (ltc1, D...), so those networks stay refused.
const NO_TEST_APP_REASON = (coin) => `Ledger has no ${coin} test network app.`;

/**
 * Per-network support for Ledger, one row per XChain network: whether the
 * device can derive and sign it (mainnet at the wallet's mainnet paths, the
 * Bitcoin test networks at the Bitcoin Test app's 1' paths) and the one-line
 * reason when it cannot. core/src/flows/hardwareWallet.js builds
 * HARDWARE_NETWORK_SUPPORT, the connect flow's red-X / green-check table,
 * from this.
 *
 * @type {Readonly<Record<string, { supported: boolean, reason: string|null }>>}
 */
export const LEDGER_NETWORK_SUPPORT = Object.freeze({
    'bitcoin-mainnet': Object.freeze({ supported: true, reason: null }),
    'bitcoin-testnet': Object.freeze({ supported: true, reason: null }),
    'bitcoin-regtest': Object.freeze({ supported: true, reason: null }),
    'litecoin-mainnet': Object.freeze({ supported: true, reason: null }),
    'litecoin-testnet': Object.freeze({ supported: false, reason: NO_TEST_APP_REASON('Litecoin') }),
    'litecoin-regtest': Object.freeze({ supported: false, reason: NO_TEST_APP_REASON('Litecoin') }),
    'dogecoin-mainnet': Object.freeze({ supported: true, reason: null }),
    'dogecoin-testnet': Object.freeze({ supported: false, reason: NO_TEST_APP_REASON('Dogecoin') }),
    'dogecoin-regtest': Object.freeze({ supported: false, reason: NO_TEST_APP_REASON('Dogecoin') }),
});

/**
 * The refusal for a network Ledger cannot sign, worded like Trezor's
 * (trezorFormat.js chainIdToTrezorCoin) so both vendors say the same thing,
 * with `err.code` 'HW_NETWORK_UNSUPPORTED' for callers to branch on. The name
 * predates the Litecoin and Dogecoin rows; it serves every refused network.
 *
 * @param {string} chainId
 * @returns {Error}
 */
export function unsupportedBitcoinNetworkError(chainId) {
    const label = Object.prototype.hasOwnProperty.call(NETWORK_LABELS, chainId)
        ? NETWORK_LABELS[chainId]
        : 'this network';
    const row = Object.prototype.hasOwnProperty.call(LEDGER_NETWORK_SUPPORT, chainId)
        ? LEDGER_NETWORK_SUPPORT[chainId]
        : null;
    const why = row?.reason ?? 'No Ledger app signs this network.';
    const err = new Error(
        `This hardware device can't be used on ${label} - use a software wallet for this network. (${why})`,
    );
    err.code = 'HW_NETWORK_UNSUPPORTED';
    return err;
}

/**
 * Map an XChain chainId to the Ledger Bitcoin app currency string used
 * for `additionals`. Matches the `format` / `additionals` conventions
 * of `@ledgerhq/hw-app-btc`.
 *
 * @param {string} chainId
 * @returns {string}
 */
export function chainIdToLedgerCurrency(chainId) {
    // Ledger currencies map to installed device apps. There are Bitcoin,
    // Bitcoin Test, Litecoin, and Dogecoin apps, but NO Litecoin or Dogecoin
    // test network app. Bitcoin testnet and regtest both run in the Bitcoin
    // Test app; every other test network is refused with a typed error naming
    // the vendor reason (LEDGER_NETWORK_SUPPORT).
    switch (chainId) {
        case 'bitcoin-mainnet': return 'bitcoin';
        case 'bitcoin-testnet': return 'bitcoin_testnet';
        case 'bitcoin-regtest': return 'bitcoin_regtest';
        case 'litecoin-mainnet': return 'litecoin';
        case 'dogecoin-mainnet': return 'dogecoin';
        default:
            if (Object.prototype.hasOwnProperty.call(LEDGER_NETWORK_SUPPORT, chainId)) {
                throw unsupportedBitcoinNetworkError(chainId);
            }
            throw Object.assign(new Error(
                `ledgerFormat: unsupported chainId "${chainId}"; use a software wallet for this network.`,
            ), { code: 'HW_NETWORK_UNSUPPORTED' });
    }
}

/**
 * Serialize a non-negative integer as a Bitcoin varint.
 *
 * @param {number} n
 * @returns {number[]}  byte values
 */
function varint(n) {
    if (n < 0xfd) return [n];
    if (n <= 0xffff) return [0xfd, n & 0xff, (n >> 8) & 0xff];
    if (n <= 0xffffffff) {
        return [
            0xfe,
            n & 0xff,
            (n >> 8) & 0xff,
            (n >> 16) & 0xff,
            (n >>> 24) & 0xff,
        ];
    }
    throw new Error('ledgerFormat: varint > u32 not supported');
}

/**
 * Little-endian 8-byte encoding of a non-negative integer value.
 * Uses BigInt internally so values above 2^53 serialize correctly.
 *
 * @param {number|string|bigint} n   decomposePsbt emits an exact decimal string above 2^53-1
 * @returns {number[]}
 */
function u64le(n) {
    const out = new Array(8);
    let v = BigInt(n);
    for (let i = 0; i < 8; i += 1) {
        out[i] = Number(v & 0xffn);
        v >>= 8n;
    }
    return out;
}

function hexToBytes(hex) {
    const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
    if (clean.length % 2 !== 0) {
        throw new Error('ledgerFormat: hex string has odd length');
    }
    const out = new Array(clean.length / 2);
    for (let i = 0; i < out.length; i += 1) {
        out[i] = parseInt(clean.substr(i * 2, 2), 16);
    }
    return out;
}

function bytesToHex(bytes) {
    let out = '';
    for (const b of bytes) out += b.toString(16).padStart(2, '0');
    return out;
}

/**
 * Serialize the outputs section of a Bitcoin tx: varint(count) +
 * for each output 8-byte LE value + varint(scriptLen) + script.
 *
 * @param {Array<{ value: number|string, scriptPubKeyHex: string }>} outputs
 * @returns {string}  hex
 */
export function serializeOutputs(outputs) {
    const buf = [];
    buf.push(...varint(outputs.length));
    for (const out of outputs) {
        buf.push(...u64le(out.value));
        const scriptBytes = hexToBytes(out.scriptPubKeyHex);
        buf.push(...varint(scriptBytes.length));
        buf.push(...scriptBytes);
    }
    return bytesToHex(buf);
}

/**
 * Build a minimal raw transaction hex placing the given output at
 * `vout`, with the other inputs and outputs zeroed. This helper remains
 * useful for deterministic fixtures and explicit carrier construction,
 * but its output is not the previous transaction of a real PSBT input.
 * Hardware signing must receive the transaction whose hash is the
 * outpoint named by the PSBT, never a structure synthesized from its output.
 *
 * Layout (non-segwit): version(4 LE) + inputCount(varint) + inputs +
 * outputCount(varint) + outputs + locktime(4 LE).
 *
 * NOT USABLE FOR BUILDING A SPEND, and no longer used by
 * `toLedgerCreatePayment`. Ledger takes the outpoint it signs
 * from the bytes of the prev tx it is handed, and a synthesized tx
 * hashes to a different txid than the real one by construction, so
 * feeding this in makes the device sign a spend of an outpoint that
 * does not exist. Kept only as a carrier for scriptPubKey + value in
 * contexts where the txid is irrelevant.
 *
 * @param {number} vout
 * @param {number|string} value   satoshis; exact decimal string above 2^53-1
 * @param {string} scriptPubKeyHex
 * @returns {string}  raw tx hex
 */
export function synthesizeMinimalPrevTx(vout, value, scriptPubKeyHex) {
    if (!Number.isInteger(vout) || vout < 0) {
        throw new Error('synthesizeMinimalPrevTx: vout must be a non-negative integer');
    }
    const buf = [];
    // nVersion = 1
    buf.push(0x01, 0x00, 0x00, 0x00);
    // one dummy input: null prev hash + 0xffffffff vout + empty script + max sequence
    buf.push(0x01);
    for (let i = 0; i < 32; i += 1) buf.push(0x00);
    buf.push(0xff, 0xff, 0xff, 0xff);
    buf.push(0x00);
    buf.push(0xff, 0xff, 0xff, 0xff);
    // outputs: (vout+1) entries; the target sits at [vout], others are
    // zero-value zero-script placeholders.
    buf.push(...varint(vout + 1));
    for (let i = 0; i < vout; i += 1) {
        buf.push(...u64le(0));
        buf.push(0x00);
    }
    buf.push(...u64le(value));
    const scriptBytes = hexToBytes(scriptPubKeyHex);
    buf.push(...varint(scriptBytes.length));
    buf.push(...scriptBytes);
    // locktime = 0
    buf.push(0x00, 0x00, 0x00, 0x00);
    return bytesToHex(buf);
}

/**
 * Resolve the full previous transaction to feed into Ledger's
 * splitTransaction. Every input requires its real nonWitnessUtxoHex.
 * A witnessUtxo alone is refused because a synthesized transaction
 * would make the device sign a different outpoint.
 *
 * @param {import('../../core/src/signers/types.js').DecomposedPsbtInput} inp
 * @returns {string}
 * @throws {Error} when the full previous transaction is unavailable
 */
function prevTxHexForInput(inp) {
    if (inp.nonWitnessUtxoHex) return inp.nonWitnessUtxoHex;

    // A synthesized prev tx cannot build a valid spend for a witnessUtxo-only
    // input.
    // Ledger derives the outpoint it signs from the bytes of the prev tx it
    // is handed, and a synthesized tx hashes to a different txid than the
    // real one by construction. The device happily produced a fully-formed,
    // correctly-witnessed transaction that spent an outpoint which does not
    // exist, so it could never be broadcast. Verified on a real device: the
    // signed input matched the synthesized txid, not the PSBT's.
    //
    // The encoder emits witnessUtxo alone unless attachPrevTx is requested.
    // Wallet device compose paths request it at build time, but an external
    // PSBT may not. Fail closed instead of signing the wrong outpoint. See
    // test/README-hardware.md for the compose-time requirement and device
    // verification procedure. The check belongs here as the final boundary
    // because imported PSBTs can bypass wallet composition entirely.
    if (inp.witnessUtxoScriptHex) {
        throw new Error(
            'ledgerFormat: input has only a witnessUtxo, so the previous transaction is '
            + 'unavailable. Ledger takes the outpoint from the previous transaction it is '
            + 'given, so signing here would spend a different outpoint than this PSBT names. '
            + 'Supply the input\'s nonWitnessUtxo (the full previous transaction) to sign it '
            + 'on hardware.',
        );
    }
    throw new Error(
        'ledgerFormat: input has neither nonWitnessUtxoHex nor witnessUtxoScriptHex',
    );
}

// The input script types `createPaymentTransaction` can actually sign. The
// API signs SINGLE-KEY inputs only; a multisig input needs the wallet-policy
// registerWallet flow that LedgerSigner.signMultisigPsbt refuses outright, and
// taproot is not expressible in this API at all. The sibling seam has always
// declared this (trezorFormat.js INPUT_SCRIPT_TYPE); this one inferred it, so
// a p2wsh / p2sh-p2wsh / p2sh / p2tr / unknown input was handed over as if it
// were a single-key spend, with only the BIP44 purpose in `associatedKeysets`
// telling the device otherwise. The witnessUtxo-only case happened to die in
// prevTxHexForInput, but that is prev-tx availability, not a type check: a PSBT
// carrying nonWitnessUtxo for such an input passed straight through.
const SIGNABLE_INPUT_SCRIPT_TYPES = new Set(['p2pkh', 'p2wpkh', 'p2sh-p2wpkh']);

/**
 * @param {string} scriptType
 * @returns {boolean}  whether the whole tx should sign as segwit for Ledger
 *
 * Only the signable types are answered: anything else is refused by
 * SIGNABLE_INPUT_SCRIPT_TYPES before this is reached, and claiming a
 * p2wsh / p2sh-p2wsh answer advertises a capability this seam lacks.
 */
function isSegwitScriptType(scriptType) {
    return scriptType === 'p2wpkh'
        || scriptType === 'p2sh-p2wpkh';
}

/**
 * Build the Ledger `createPaymentTransaction` payload as a pure JS
 * object. The signer then feeds each `inputs[i].prevTxHex` through
 * `app.splitTransaction(...)` at call time.
 *
 * @param {Object} opts
 * @param {import('../../core/src/signers/types.js').DecomposedPsbt} opts.decomposed
 * @param {string} opts.chainId
 * @param {Array<{inputIndex: number, path: string, sighashType?: number}>} opts.signingPaths
 * @param {Array<{outputIndex: number, address: string, path: string}>} [opts.changeOutputs]
 * @param {number} [opts.lockTime]
 * @returns {{
 *   inputs: Array<{ prevTxHex: string, vout: number, redeemScriptHex: (string|null), sequence: number }>,
 *   associatedKeysets: string[],
 *   outputScriptHex: string,
 *   lockTime: number,
 *   segwit: boolean,
 *   additionals: string[],
 *   currency: string,
 *   changePath?: string,
 * }}
 */
export function toLedgerCreatePayment({
    decomposed, chainId, signingPaths, changeOutputs, lockTime,
}) {
    if (!decomposed || !Array.isArray(decomposed.inputs)) {
        throw new Error('toLedgerCreatePayment: decomposed PSBT is required');
    }
    if (!Array.isArray(signingPaths) || signingPaths.length === 0) {
        throw new Error('toLedgerCreatePayment: signingPaths must be non-empty');
    }

    /** @type {Map<number, { path: string }>} */
    const pathByIndex = new Map();
    for (const sp of signingPaths) {
        if (typeof sp.inputIndex !== 'number' || !sp.path) {
            throw new Error(
                'toLedgerCreatePayment: every signingPaths entry needs { inputIndex, path }',
            );
        }
        // REFUSE a sighash override; never drop one. The shared signing
        // contract carries an optional per-input `sighashType` that no
        // hardware seam can honour: trezorFormat.js refuses it the same way
        // (Trezor Connect has no per-input sighash key, so a forwarded value
        // is silently unconsumed). Neither seam may read only inputIndex and
        // path, or the same PSBT + signingPaths would sign under SIGHASH_ALL
        // with nothing surfaced. A wrong-sighash signature is worse than a
        // refused one.
        //
        // Refusing rather than forwarding, deliberately. hw-app-btc takes a
        // single transaction-level `sigHashType` (see the envelope list
        // above), so the per-input contract is not expressible here anyway;
        // and this signer returns a fully serialized tx rather than a PSBT
        // (LedgerSigner.signPsbt), so a SIGHASH_SINGLE or ANYONECANPAY
        // signature would leave the seam with no PSBT lane to recombine on
        // and no check that a matching output index exists. Threading the
        // flag would be new device behaviour no wallet flow exercises. Every
        // signingPaths builder that reaches Ledger today (the auth.signPsbt.hw
        // handler and the core flows) sets only inputIndex and path, so this
        // side refuses nothing that is being asked for today - which is also
        // why it is only half the contract: the flag a PASTED PSBT declares
        // per input is refused in the decomposed-input pass below.
        if (sp.sighashType !== undefined && sp.sighashType !== null
            && sp.sighashType !== SIGHASH_ALL) {
            throw new Error(
                `toLedgerCreatePayment: Ledger cannot sign under sighashType ${sp.sighashType} `
                + `(input ${sp.inputIndex}); this signer supports only the default SIGHASH_ALL `
                + `(${SIGHASH_ALL}). Re-request the signature without a sighash override.`,
            );
        }
        pathByIndex.set(sp.inputIndex, sp);
    }

    // Validate every input BEFORE anything is derived from it. The guards
    // below key off the decomposed PSBT rather than the signingPaths entry,
    // which is what the guard in the loop above could not see.
    decomposed.inputs.forEach((inp, idx) => {
        if (!SIGNABLE_INPUT_SCRIPT_TYPES.has(inp.scriptType)) {
            throw new Error(
                `toLedgerCreatePayment: unsupported input scriptType "${inp.scriptType}" at index ${idx}`,
            );
        }
        // The PSBT carries its OWN per-input sighash (sdk.wallet.decomposePsbt
        // emits it; types.js DecomposedPsbtInput.sighashType). The signingPaths
        // refusal above never reads it, so a pasted PSBT asking for
        // SIGHASH_SINGLE / ANYONECANPAY was signed under the device default and
        // reported as success: exactly the silent wrong-sighash outcome that
        // guard exists to prevent. auth.signPsbt.hw builds signingPaths as
        // { inputIndex, path } only, so this is the only side that can fire there.
        if (inp.sighashType !== undefined && inp.sighashType !== null
            && inp.sighashType !== SIGHASH_ALL) {
            throw new Error(
                `toLedgerCreatePayment: PSBT input ${idx} requests sighashType ${inp.sighashType}; `
                + `this signer supports only the default SIGHASH_ALL (${SIGHASH_ALL}). `
                + 'Re-request the signature without a sighash override.',
            );
        }
        // The device picks the version, and the version decides whether a
        // sequence with the BIP68 disable bit clear is a relative timelock,
        // so such an input is refused rather than signed with its lock in doubt.
        if (!isValidSequence(inp.sequence)) {
            throw new Error(
                `toLedgerCreatePayment: PSBT input ${idx} has no valid sequence (${String(inp.sequence)})`,
            );
        }
        if (enablesRelativeLock(inp.sequence)) {
            throw new Error(
                `toLedgerCreatePayment: PSBT input ${idx} sets a relative timelock `
                + `(sequence 0x${inp.sequence.toString(16)}); this signer cannot promise the `
                + 'transaction version that lock depends on. Re-request the signature without one.',
            );
        }
    });

    // Refuse mixed script types: createPaymentTransaction signs every input
    // under the ONE account type the segwit/bech32 flags below select.
    const firstType = decomposed.inputs[0]?.scriptType;
    decomposed.inputs.forEach((inp, idx) => {
        if (inp.scriptType !== firstType) {
            throw new Error(
                `toLedgerCreatePayment: PSBT input ${idx} is "${inp.scriptType}" but input 0 is "${firstType}"; `
                + "Ledger's createPaymentTransaction signs every input under one script type. "
                + 'Sign the inputs of each script type in a separate transaction.',
            );
        }
    });

    // REFUSE a version outside 1 and 2: hw-app-btc picks 1 (legacy protocol) or 2
    // at runtime, so no other comes back as approved (verifySignedTx.js header).
    if (!isDeviceTxVersion(decomposed.txVersion)) {
        throw new Error(
            `toLedgerCreatePayment: PSBT asks for transaction version ${String(decomposed.txVersion)}; `
            + 'this signer can sign only version 1 or 2. '
            + 'Re-request the signature at version 2.',
        );
    }

    const segwit = decomposed.inputs.every((i) => isSegwitScriptType(i.scriptType));
    const anyNative = decomposed.inputs.some((i) => i.scriptType === 'p2wpkh');
    const additionals = anyNative ? ['bech32'] : [];

    const inputs = decomposed.inputs.map((inp, idx) => {
        const sp = pathByIndex.get(idx);
        if (!sp) throw new Error(`toLedgerCreatePayment: no signingPath for input index ${idx}`);
        return {
            prevTxHex: prevTxHexForInput(inp),
            vout: inp.prevTxIndex,
            // Withhold the wrapped-segwit 0014 program: the legacy app signs slot 2
            // as the scriptCode, and both library paths rebuild it from the pubkey.
            redeemScriptHex: inp.scriptType === 'p2sh-p2wpkh' ? null : (inp.redeemScriptHex ?? null),
            sequence: inp.sequence,
        };
    });

    const associatedKeysets = inputs.map((_, idx) => pathByIndex.get(idx).path);

    let changePath;
    if (changeOutputs !== undefined) {
        if (!Array.isArray(changeOutputs)) {
            throw new Error('toLedgerCreatePayment: changeOutputs must be an array');
        }
        const seen = new Set();
        const inputAccount = accountPrefix(associatedKeysets[0]);
        for (const entry of changeOutputs) {
            if (!Number.isInteger(entry?.outputIndex)
                || entry.outputIndex < 0
                || entry.outputIndex >= decomposed.outputs.length) {
                throw new Error('toLedgerCreatePayment: change output index is out of range');
            }
            if (seen.has(entry.outputIndex)) {
                throw new Error(`toLedgerCreatePayment: duplicate change output index ${entry.outputIndex}`);
            }
            seen.add(entry.outputIndex);
            const output = decomposed.outputs[entry.outputIndex];
            if (!output?.address || output.address !== entry.address) {
                throw new Error(`toLedgerCreatePayment: change output ${entry.outputIndex} address does not match`);
            }
            const parts = typeof entry.path === 'string' ? entry.path.split('/') : [];
            const branch = parts.at(-2);
            if (branch !== '1' || accountPrefix(entry.path) !== inputAccount) continue;
            if (changePath === undefined) changePath = entry.path;
        }
    }

    const outputScriptHex = serializeOutputs(
        decomposed.outputs.map((o) => ({
            value: o.value,
            scriptPubKeyHex: o.scriptPubKeyHex,
        })),
    );

    return {
        inputs,
        associatedKeysets,
        outputScriptHex,
        lockTime: typeof lockTime === 'number' ? lockTime : decomposed.locktime || 0,
        segwit,
        additionals,
        currency: chainIdToLedgerCurrency(chainId),
        ...(changePath ? { changePath } : {}),
    };
}

/** @type {Record<string, number>} */
const HEADER_BASE_BY_ADDRESS_TYPE = {
    p2pkh: 31,          // compressed p2pkh
    'p2sh-p2wpkh': 35,  // compressed segwit nested
    p2wpkh: 39,         // compressed native segwit
};

/**
 * Address type implied by a BIP44 path's purpose component. Matches
 * the purpose constants used across xchain-wallet address derivation.
 *
 * @param {string} path
 * @returns {'p2pkh'|'p2sh-p2wpkh'|'p2wpkh'}
 */
export function addressTypeFromPath(path) {
    const m = /^m\/(\d+)'/.exec(path);
    const purpose = m?.[1];
    if (purpose === '84') return 'p2wpkh';
    if (purpose === '49') return 'p2sh-p2wpkh';
    if (purpose === '44') return 'p2pkh';
    throw new Error(`ledgerFormat: cannot infer address type from path "${path}"`);
}

/**
 * Ledger's `signMessage` returns `{ v, r, s }` with `v` as the
 * recovery id (0 or 1). Bitcoin's compact message-signature format is
 * 65 bytes: [header][r:32][s:32] where the header byte encodes both
 * the recovery id and the address type. This function composes the
 * header from the address type implied by the path, concatenates the
 * 32-byte r + s, and base64-encodes the result, matching xchain-sdk's
 * `auth.signMessage` output so verification can round-trip.
 *
 * @param {{ v: number, r: string, s: string }} sig
 * @param {string} path
 * @returns {string}  base64-encoded 65-byte compact signature
 */
export function composeBitcoinCompactSignature(sig, path) {
    if (!sig || typeof sig.v !== 'number' || typeof sig.r !== 'string' || typeof sig.s !== 'string') {
        throw new Error('composeBitcoinCompactSignature: sig must be { v, r, s }');
    }
    const addressType = addressTypeFromPath(path);
    const headerBase = HEADER_BASE_BY_ADDRESS_TYPE[addressType];
    if (typeof headerBase !== 'number') {
        throw new Error(`composeBitcoinCompactSignature: no header base for "${addressType}"`);
    }
    const recId = sig.v & 1;
    const header = headerBase + recId;
    const r = sig.r.padStart(64, '0');
    const s = sig.s.padStart(64, '0');
    const bytes = [header, ...hexToBytes(r), ...hexToBytes(s)];
    if (bytes.length !== 65) {
        throw new Error(`composeBitcoinCompactSignature: expected 65 bytes, got ${bytes.length}`);
    }
    // Node Buffer is available in extension + Electron renderers; web
    // pages get Buffer via vite-plugin-node-polyfills. btoa with
    // String.fromCharCode is the pure-JS fallback, but Buffer keeps
    // this aligned with the rest of xchain-wallet.
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(bytes).toString('base64');
    }
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return globalThis.btoa(bin);
}
