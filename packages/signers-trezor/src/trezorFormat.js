// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Trezor Connect envelope builder: pure data transform from the
// SDK's normalized PSBT decomposition (§17.3 / §18.1) into the
// `signTransaction` arguments `@trezor/connect(-web)` expects. Keeps
// all Trezor-specific knowledge (coin-name mapping, SPEND/PAYTO
// script-type enum, address_n integer-array path format, refTxs
// shape) in one file so the signer class itself stays narrow.
//
// The wallet's Signer interface carries signingPaths alongside the
// PSBT; each entry is `{ inputIndex, path, sighashType? }`. This
// converter pairs paths with decomposed inputs by index.

import {
    enablesRelativeLock, isDeviceTxVersion, isValidSequence,
} from '../../core/src/signers/verifySignedTx.js';
import { accountPrefix } from '../../core/src/signers/changeOutputs.js';
import { toTrezorRefTx } from './trezorRefTx.js';

/**
 * Convert a BIP32 path string into Trezor's `address_n` integer
 * array form. Hardened components (`"0'"`) get the top bit set.
 *
 * @param {string} path
 * @returns {number[]}
 */
export function pathToAddressN(path) {
    if (typeof path !== 'string' || !path.startsWith('m/')) {
        throw new Error(`trezorFormat: invalid BIP32 path "${path}"`);
    }
    const out = [];
    for (const seg of path.slice(2).split('/')) {
        if (seg.length === 0) continue;
        const hardened = seg.endsWith("'");
        const raw = hardened ? seg.slice(0, -1) : seg;
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 0 || n > 0x7fffffff) {
            throw new Error(`trezorFormat: invalid path segment "${seg}"`);
        }
        out.push(hardened ? (n | 0x80000000) >>> 0 : n);
    }
    return out;
}

/** @type {Record<string, string>} */
const INPUT_SCRIPT_TYPE = {
    p2wpkh: 'SPENDWITNESS',
    'p2sh-p2wpkh': 'SPENDP2SHWITNESS',
    p2pkh: 'SPENDADDRESS',
};

const OUTPUT_SCRIPT_TYPE = {
    p2wpkh: 'PAYTOWITNESS',
    'p2sh-p2wpkh': 'PAYTOP2SHWITNESS',
    p2pkh: 'PAYTOADDRESS',
};

// The only sighash this seam signs under; see the refusal in
// toTrezorSignTransaction for why an override is refused, never forwarded.
const SIGHASH_ALL = 1;

/**
 * The data payload of a nulldata (OP_RETURN) scriptPubKey, or `null` when the
 * script is not one. Returned WITHOUT the 6a opcode or the push prefix, which
 * is the shape Trezor Connect's `op_return_data` takes.
 *
 * Strict on purpose: the payload is consensus-visible data the device shows
 * and signs, so a push whose declared length does not match the bytes that
 * follow, or a push opcode this parser does not know, throws rather than
 * emitting a truncated or padded payload.
 *
 * @param {string} scriptPubKeyHex
 * @returns {string | null}
 */
export function opReturnPayloadHex(scriptPubKeyHex) {
    if (typeof scriptPubKeyHex !== 'string') return null;
    const hex = scriptPubKeyHex.toLowerCase();
    if (!hex.startsWith('6a')) return null;
    if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/.test(hex)) {
        throw new Error('trezorFormat: OP_RETURN scriptPubKey is not valid hex');
    }
    // A bare OP_RETURN carries no payload.
    if (hex.length === 2) return '';
    const opcode = parseInt(hex.slice(2, 4), 16);
    let dataStart;
    let dataLen;
    if (opcode >= 0x01 && opcode <= 0x4b) {
        dataStart = 4;
        dataLen = opcode;
    } else if (opcode === 0x4c) {
        // OP_PUSHDATA1: one length byte.
        dataStart = 6;
        dataLen = parseInt(hex.slice(4, 6), 16);
    } else if (opcode === 0x4d) {
        // OP_PUSHDATA2: two length bytes, little-endian.
        dataStart = 8;
        dataLen = parseInt(hex.slice(4, 6), 16) | (parseInt(hex.slice(6, 8), 16) << 8);
    } else {
        throw new Error(
            `trezorFormat: unsupported OP_RETURN push opcode 0x${hex.slice(2, 4)}; `
            + 'only a single direct push, OP_PUSHDATA1 or OP_PUSHDATA2 is carried',
        );
    }
    if (Number.isNaN(dataLen) || hex.length - dataStart !== dataLen * 2) {
        throw new Error(
            'trezorFormat: OP_RETURN push length does not match the script bytes; '
            + 'refusing to emit a truncated or padded payload',
        );
    }
    return hex.slice(dataStart);
}

/**
 * Build the `signTransaction` argument payload for Trezor Connect.
 *
 * @param {Object} opts
 * @param {import('../../core/src/signers/types.js').DecomposedPsbt} opts.decomposed   from sdk.wallet.decomposePsbt
 * @param {string} opts.coin                                    Trezor coin short name from CHAIN_ID_TO_TREZOR_COIN ('btc' | 'test' | 'regtest' | 'ltc' | 'tltc' | 'doge').
 * @param {Array<{inputIndex: number, path: string, sighashType?: number}>} opts.signingPaths
 * @param {Array<{outputIndex: number, address: string, path: string}>} [opts.changeOutputs]
 * @returns {{ coin: string, inputs: object[], outputs: object[], refTxs: object[] }}
 */
export function toTrezorSignTransaction({ decomposed, coin, signingPaths, changeOutputs }) {
    if (!decomposed || !Array.isArray(decomposed.inputs)) {
        throw new Error('toTrezorSignTransaction: decomposed PSBT is required');
    }
    if (typeof coin !== 'string' || coin.length === 0) {
        throw new Error('toTrezorSignTransaction: coin is required');
    }
    if (!Array.isArray(signingPaths) || signingPaths.length === 0) {
        throw new Error('toTrezorSignTransaction: signingPaths must be a non-empty array');
    }

    // REFUSE a nonzero locktime; never drop one silently. The payload built
    // below is `{ coin, inputs, outputs }` and carries no locktime, so a PSBT
    // asking for a timelock comes back from the device spendable immediately
    // while the signer reports success under the requested timelock. Forwarding
    // it instead is not verifiable from this repo: @trezor/connect is T-RSL and
    // is not installed here, so neither the signTransaction envelope's locktime
    // key nor the firmware's input-sequence requirement when one is set can be
    // checked. Refusing mirrors the sighash and scriptType posture this same
    // function already takes: carry a field faithfully or refuse it. No wallet
    // send flow sets a nonzero locktime, so only a pasted or cosigner PSBT can
    // reach this.
    if (typeof decomposed.locktime === 'number' && decomposed.locktime !== 0) {
        throw new Error(
            `toTrezorSignTransaction: PSBT requests locktime ${decomposed.locktime}; `
            + 'this signer supports only locktime 0. '
            + 'Re-request the signature without a timelock.',
        );
    }

    // REFUSE a version outside 1 and 2. The payload carries no version key
    // either, for the same reason as the locktime, so the firmware picks one;
    // verifySignedTx.js accepts a 1-for-2 swap after signing and nothing else.
    if (!isDeviceTxVersion(decomposed.txVersion)) {
        throw new Error(
            `toTrezorSignTransaction: PSBT asks for transaction version ${String(decomposed.txVersion)}; `
            + 'this signer can sign only version 1 or 2. '
            + 'Re-request the signature at version 2.',
        );
    }

    /** @type {Map<number, { path: string, sighashType?: number }>} */
    const pathByIndex = new Map();
    for (const sp of signingPaths) {
        if (typeof sp.inputIndex !== 'number' || !sp.path) {
            throw new Error(
                'toTrezorSignTransaction: every signingPaths entry needs { inputIndex, path }',
            );
        }
        // REFUSE a sighash override; never forward one. Trezor Connect's
        // signTransaction input type has no per-input sighash key, so a value
        // copied onto the envelope is not consumed: the device signs under its
        // default SIGHASH_ALL while the signer reports success under the
        // requested sighash, and TrezorSigner.signPsbt accepts any returned
        // serializedTx without checking the flag. A wrong-sighash signature is
        // worse than a refused one; this mirrors toLedgerCreatePayment so both
        // vendor seams take the same posture. No wallet flow sets the field on
        // a hardware path today, so this side refuses nothing being asked for -
        // which is also why it is only half the contract: the flag a PASTED
        // PSBT declares per input is refused in the input loop below.
        if (sp.sighashType !== undefined && sp.sighashType !== null
            && sp.sighashType !== SIGHASH_ALL) {
            throw new Error(
                `toTrezorSignTransaction: Trezor cannot sign under sighashType ${sp.sighashType} `
                + `(input ${sp.inputIndex}); this signer supports only the default SIGHASH_ALL `
                + `(${SIGHASH_ALL}). Re-request the signature without a sighash override.`,
            );
        }
        pathByIndex.set(sp.inputIndex, sp);
    }

    const inputs = decomposed.inputs.map((inp, idx) => {
        const sp = pathByIndex.get(idx);
        if (!sp) {
            throw new Error(
                `toTrezorSignTransaction: no signingPath for input index ${idx}`,
            );
        }
        const scriptType = INPUT_SCRIPT_TYPE[inp.scriptType];
        if (!scriptType) {
            throw new Error(
                `toTrezorSignTransaction: unsupported input scriptType "${inp.scriptType}" at index ${idx}`,
            );
        }
        // The PSBT carries its OWN per-input sighash (sdk.wallet.decomposePsbt
        // emits it; types.js DecomposedPsbtInput.sighashType), and the
        // signingPaths refusal above never reads it. Connect's input type has no
        // per-input sighash key either way, so a PSBT asking for SIGHASH_SINGLE /
        // ANYONECANPAY would be signed under the device default and reported as
        // success. auth.signPsbt.hw builds signingPaths as { inputIndex, path }
        // only, so on a pasted PSBT this is the only side that can fire.
        if (inp.sighashType !== undefined && inp.sighashType !== null
            && inp.sighashType !== SIGHASH_ALL) {
            throw new Error(
                `toTrezorSignTransaction: PSBT input ${idx} requests sighashType ${inp.sighashType}; `
                + `this signer supports only the default SIGHASH_ALL (${SIGHASH_ALL}). `
                + 'Re-request the signature without a sighash override.',
            );
        }
        // The firmware picks the version, and the version decides whether a
        // sequence with the BIP68 disable bit clear is a relative timelock,
        // so such an input is refused rather than signed with its lock in doubt.
        if (!isValidSequence(inp.sequence)) {
            throw new Error(
                `toTrezorSignTransaction: PSBT input ${idx} has no valid sequence (${String(inp.sequence)})`,
            );
        }
        if (enablesRelativeLock(inp.sequence)) {
            throw new Error(
                `toTrezorSignTransaction: PSBT input ${idx} sets a relative timelock `
                + `(sequence 0x${inp.sequence.toString(16)}); this signer cannot promise the `
                + 'transaction version that lock depends on. Re-request the signature without one.',
            );
        }
        return {
            address_n: pathToAddressN(sp.path),
            prev_hash: inp.prevTxHash,
            prev_index: inp.prevTxIndex,
            amount: String(inp.value),
            script_type: scriptType,
            sequence: inp.sequence,
        };
    });

    const changeByIndex = new Map();
    if (changeOutputs !== undefined) {
        if (!Array.isArray(changeOutputs)) {
            throw new Error('toTrezorSignTransaction: changeOutputs must be an array');
        }
        const inputAccounts = new Set(signingPaths
            .map((entry) => accountPrefix(entry.path))
            .filter(Boolean));
        const seenChangeIndexes = new Set();
        for (const entry of changeOutputs) {
            if (!Number.isInteger(entry?.outputIndex)
                || entry.outputIndex < 0
                || entry.outputIndex >= decomposed.outputs.length) {
                throw new Error('toTrezorSignTransaction: change output index is out of range');
            }
            if (seenChangeIndexes.has(entry.outputIndex)) {
                throw new Error(`toTrezorSignTransaction: duplicate change output index ${entry.outputIndex}`);
            }
            seenChangeIndexes.add(entry.outputIndex);
            const output = decomposed.outputs[entry.outputIndex];
            if (!output?.address || output.address !== entry.address) {
                throw new Error(`toTrezorSignTransaction: change output ${entry.outputIndex} address does not match`);
            }
            const addressN = pathToAddressN(entry.path);
            if (!inputAccounts.has(accountPrefix(entry.path))) continue;
            changeByIndex.set(entry.outputIndex, { addressN });
        }
    }

    const outputs = decomposed.outputs.map((out, idx) => {
        // OP_RETURN first: the default small-action lane and every native-coin
        // send carry the action as an address-less nulldata output, which
        // Connect takes as PAYTOOPRETURN + op_return_data (hex payload, no
        // opcode). Ledger serializes the raw script and never needed this.
        const payloadHex = opReturnPayloadHex(out.scriptPubKeyHex);
        if (payloadHex !== null) {
            // Connect requires amount 0 on this script type; a funded nulldata
            // output is a burn, so it is refused rather than coerced.
            if (Number(out.value) !== 0) {
                throw new Error(
                    `toTrezorSignTransaction: OP_RETURN output ${idx} carries value ${out.value}; `
                    + 'a funded data output would burn coin, refusing to sign it',
                );
            }
            return { amount: '0', op_return_data: payloadHex, script_type: 'PAYTOOPRETURN' };
        }
        if (!out.address) {
            throw new Error(
                `toTrezorSignTransaction: output ${idx} has no address (raw script outputs other than OP_RETURN not yet supported)`,
            );
        }
        const change = changeByIndex.get(idx);
        const changeScriptType = OUTPUT_SCRIPT_TYPE[out.scriptType];
        if (change && changeScriptType
            && !(coin === TREZOR_LTC_TESTNET_COIN && out.scriptType === 'p2sh-p2wpkh')) {
            return {
                address_n: change.addressN,
                amount: String(out.value),
                script_type: changeScriptType,
            };
        }
        // Trezor's Litecoin Testnet coin decodes P2SH at version 58 ("Q..."),
        // while the wallet and the SDK encode it at 0xc4 ("2..."). The device
        // would refuse the address as invalid; say why here instead. A 25-byte
        // base58check payload at version 0xc4 always starts with "2".
        if (coin === TREZOR_LTC_TESTNET_COIN && /^2/.test(String(out.address))) {
            throw hardwareNetworkError(
                `This Trezor can't pay Litecoin testnet address ${out.address}: its firmware reads `
                + 'Litecoin testnet script addresses in a different format. Pay a tltc1 or m/n '
                + 'address instead, or use a software wallet for this payment.',
                'HW_ADDRESS_FORMAT_UNSUPPORTED',
            );
        }
        return {
            address: out.address,
            amount: String(out.value),
            script_type: 'PAYTOADDRESS',
        };
    });

    // Previous transactions are sent only when the PSBT carries one for every
    // input (the hardware send path asks the encoder for them with attachPrevTx).
    // Connect 9 (the hosted /9/ the shells
    // load; read at connect-9.7.4 signTransaction.ts) uses a given refTxs list
    // as is and fetches from Trezor's own backend only when it is absent, and
    // that backend cannot see the team regtest rail and has no Litecoin
    // testnet; Connect 10 throws when any is missing. A partial set is not
    // sent: under either version it leaves an input unanswered, while omitting
    // it keeps the earlier backend fetch on mainnet. toTrezorRefTx maps each.
    const allCarryPrevTx = decomposed.inputs.every((inp) => Boolean(inp.prevTxInfo));
    const refTxs = [];
    const seenRefs = new Set();
    for (const [inputIndex, inp] of decomposed.inputs.entries()) {
        if (allCarryPrevTx && inp.prevTxInfo) {
            if (seenRefs.has(inp.prevTxInfo.hash)) continue;
            seenRefs.add(inp.prevTxInfo.hash);
            refTxs.push(toTrezorRefTx(inp.prevTxInfo, inputIndex));
        }
    }

    const payload = { coin, inputs, outputs };
    if (refTxs.length > 0) payload.refTxs = refTxs;
    return payload;
}

// Trezor firmware coin set (operator ruling 2026-11-15: mainnet and the test
// networks wherever the device can sign them). Sources, read 2026-11-15 from
// trezor-firmware common/defs/bitcoin/*.json and common/defs/support.json:
//   - "Testnet" (bitcoin_testnet.json): tb, p2pkh 111, p2sh 196, slip44 1.
//   - "Regtest" (bitcoin_regtest.json): bcrt, p2pkh 111, p2sh 196, slip44 1.
//   - "Litecoin Testnet" (litecoin_testnet.json): tltc, p2pkh 111, p2sh 58,
//     slip44 1. Universal firmware only; the Bitcoin-only build lacks it.
//   - No Dogecoin testnet, Dogecoin regtest or Litecoin regtest coin exists,
//     so those networks stay refused. Do not alias them onto Bitcoin's coins:
//     that yields Bitcoin-format addresses, not Litecoin or Dogecoin ones.
//
// NATIVE TEST DERIVATION (operator ruling 2026-11-15). A test network derives
// at the device's own test coin type, slip44 1' (BIP44/49/84 m/<purpose>'/1'/...),
// exactly as the firmware expects for these coins. Connect's path check and
// the firmware's Strict safety checks both pass, so no unsafe-path flag is
// sent and no device setting has to be relaxed, and the test key is never the
// mainnet key. Mainnet keeps the wallet's mainnet slots (0', 2', 3'), so its
// addresses still equal the software signer's. The accepted cost: a software
// wallet restored from the same seed derives test networks at the mainnet
// slot, so its testnet addresses differ from this device's.
//
// Litecoin Testnet decodes P2SH at version 58 while the SDK encodes 0xc4, so
// TrezorSigner refuses p2sh-p2wpkh derivation there and toTrezorSignTransaction
// refuses an output to a 0xc4 address.
//
// Exported so TrezorSigner.coinTypeFor can resolve a coin short name back to
// its chain family, and so the cross-signer parity suite can derive its
// coverage set from the chains this seam actually supports instead of a
// hand-listed copy that a new family would silently miss.
/** @type {Record<string, string>} */
export const CHAIN_ID_TO_TREZOR_COIN = {
    'bitcoin-mainnet': 'btc',
    'bitcoin-testnet': 'test',
    'bitcoin-regtest': 'regtest',
    'litecoin-mainnet': 'ltc',
    'litecoin-testnet': 'tltc',
    'dogecoin-mainnet': 'doge',
};

/** The Connect coin short name for Litecoin Testnet. */
export const TREZOR_LTC_TESTNET_COIN = 'tltc';

/**
 * The Connect coins that are test networks. Each carries slip44 1 in its
 * firmware definition, so TrezorSigner derives them at TREZOR_TEST_COIN_TYPE.
 * @type {ReadonlySet<string>}
 */
export const TREZOR_TEST_COINS = Object.freeze(new Set(['test', 'regtest', 'tltc']));

/** The SLIP-44 coin type of every Trezor test coin, hardened. */
export const TREZOR_TEST_COIN_TYPE = "1'";

// Network labels as the UI writes them ("Bitcoin testnet"), never chainIds.
// ledgerFormat.js keeps the same labels so both vendors word refusals alike.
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

/**
 * Per-network support for Trezor, one row per XChain network: whether the
 * device can derive and sign it (mainnet at the wallet's mainnet paths, test
 * networks at the device's own 1' paths) and the one-line reason when it
 * cannot. core/src/flows/hardwareWallet.js builds HARDWARE_NETWORK_SUPPORT,
 * the connect flow's red-X / green-check table, from this.
 *
 * @type {Readonly<Record<string, { supported: boolean, reason: string|null }>>}
 */
export const TREZOR_NETWORK_SUPPORT = Object.freeze({
    'bitcoin-mainnet': Object.freeze({ supported: true, reason: null }),
    'bitcoin-testnet': Object.freeze({ supported: true, reason: null }),
    'bitcoin-regtest': Object.freeze({ supported: true, reason: null }),
    'litecoin-mainnet': Object.freeze({ supported: true, reason: null }),
    'litecoin-testnet': Object.freeze({ supported: true, reason: null }),
    'litecoin-regtest': Object.freeze({ supported: false, reason: 'Trezor firmware has no Litecoin regtest coin.' }),
    'dogecoin-mainnet': Object.freeze({ supported: true, reason: null }),
    'dogecoin-testnet': Object.freeze({ supported: false, reason: 'Trezor firmware has no Dogecoin testnet coin.' }),
    'dogecoin-regtest': Object.freeze({ supported: false, reason: 'Trezor firmware has no Dogecoin regtest coin.' }),
});

/**
 * A plain-language refusal carrying a stable code, so callers branch on
 * `err.code` and the sign screen can render `err.message` as it is.
 *
 * @param {string} message
 * @param {string} [code]
 * @returns {Error}
 */
export function hardwareNetworkError(message, code = 'HW_NETWORK_UNSUPPORTED') {
    const err = new Error(message);
    err.code = code;
    return err;
}

/**
 * Map an XChain chainId to Trezor's coin short name. Shared between
 * the signer class (for `signMessage`) and format converter (for
 * `signTransaction`). Unsupported chains throw because there is no safe
 * default for a signer.
 *
 * @param {string} chainId
 * @returns {string}
 */
export function chainIdToTrezorCoin(chainId) {
    const coin = Object.prototype.hasOwnProperty.call(CHAIN_ID_TO_TREZOR_COIN, chainId)
        ? CHAIN_ID_TO_TREZOR_COIN[chainId]
        : undefined;
    if (!coin) {
        const row = Object.prototype.hasOwnProperty.call(TREZOR_NETWORK_SUPPORT, chainId)
            ? TREZOR_NETWORK_SUPPORT[chainId]
            : null;
        if (row) {
            throw hardwareNetworkError(
                `This hardware device can't be used on ${NETWORK_LABELS[chainId]} - use a software wallet `
                + `for this network. (${row.reason})`,
            );
        }
        throw hardwareNetworkError(
            `trezorFormat: unsupported chainId "${chainId}"; use a software wallet for this network.`,
        );
    }
    return coin;
}
