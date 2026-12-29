import '../../i18n/locales/en/screens/g16Boot.js';
import '../../i18n/locales/en/screens/pinned20b.js';
import { t } from '../../i18n/index.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Client-side recipient-address validation. The dev-SDK builds stub
// `validateAddress` (any non-empty string passes), so to actually catch
// random text in a form we validate the address ourselves against the
// target network: a base58check checksum + version byte for legacy
// (P2PKH / P2SH) addresses, or a bech32/bech32m decode + human-readable
// prefix for segwit. Mirrors the indexer's `isCryptoAddress` table and its
// segwit witness rules so the wallet and the chain agree on what a valid
// address looks like.

import { base58check, bech32, bech32m } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { isDevMockAddress } from '../../sdk/devMockAddresses.js';

const bsc = base58check(sha256);
// The BIP173 cap, and the longest string any supported address encoding can take
// (base58check addresses are at most 35 characters). Base58 decoding is quadratic
// in its input, so a pasted blob well past this length would otherwise freeze the
// page for minutes before being refused.
const MAX_ADDRESS_LENGTH = 90;

function devMockAddressesAllowed() {
    return import.meta.env?.DEV === true;
}
const COIN_DISPLAY = {
    bitcoin: () => t('screen.addressValidation.bitcoin', {}, 'Bitcoin'),
    litecoin: () => t('screen.addressValidation.litecoin', {}, 'Litecoin'),
    dogecoin: () => t('screen.addressValidation.dogecoin', {}, 'Dogecoin'),
};

// Address version bytes (P2PKH / P2SH) + segwit prefix (HRP) per coin and
// network. DOGE has no segwit HRP. Same constants the indexer validates with.
// Hand-maintained copy of the xchain-sdk registry's byte params; exported ONLY
// so wallet-sdk-derivation-parity.test.js can pin every entry against the
// SDK's NETWORKS table (the same guard the wif leg already has) - runtime
// callers use the validation functions below, never this table directly.
export const ADDRESS_PARAMS = {
    bitcoin: {
        mainnet: { p2pkh: 0x00, p2sh: 0x05, hrp: 'bc' },
        testnet: { p2pkh: 0x6f, p2sh: 0xc4, hrp: 'tb' },
        regtest: { p2pkh: 0x6f, p2sh: 0xc4, hrp: 'bcrt' },
    },
    litecoin: {
        mainnet: { p2pkh: 0x30, p2sh: 0x32, hrp: 'ltc' },
        testnet: { p2pkh: 0x6f, p2sh: 0xc4, hrp: 'tltc' },
        regtest: { p2pkh: 0x6f, p2sh: 0xc4, hrp: 'rltc' },
    },
    dogecoin: {
        mainnet: { p2pkh: 0x1e, p2sh: 0x16, hrp: null },
        testnet: { p2pkh: 0x71, p2sh: 0xc4, hrp: null },
        regtest: { p2pkh: 0x6f, p2sh: 0xc4, hrp: null },
    },
};

// Dev-SDK builds derive placeholder addresses like "1devmock<hex>" or
// "bc1qdevmock<hex>" (see sdk/devMockAddresses.js). Accept them so the
// validator doesn't reject every address while running on the stub.
//
// This used to be a bare /devmock/i substring test, which ships in the
// core (non-dev-gated) bundle and so let a production user paste any string
// containing "devmock" past the recipient check. `isDevMockAddress` matches the
// full generated shape (known prefix + up to 24 lowercase hex chars, anchored),
// which no pasted text reaches by accident and no real address can match.

// True when the lower-cased `lower` is a segwit address for `hrp` under the same rules the
// indexer's bech32Decode applies, so the wallet never calls valid what the chain drops.
function isSegwitAddress(lower, hrp) {
    for (const codec of [bech32, bech32m]) {
        let decoded;
        // Decode under the BIP173 90-character cap; a checksum for the other constant throws.
        try { decoded = codec.decode(lower, 90); } catch { continue; }
        if (decoded.prefix !== hrp || decoded.words.length < 1) return false;
        const version = decoded.words[0];
        // Witness version is at most 16 (BIP141).
        if (version > 16) return false;
        // Version 0 must use the bech32 checksum and versions 1-16 bech32m (BIP350).
        if ((version === 0) !== (codec === bech32)) return false;
        let program;
        // Convert the program to bytes; fromWords throws on excess or non-zero padding.
        try { program = codec.fromWords(decoded.words.slice(1)); } catch { return false; }
        // Program is 2-40 bytes, and exactly 20 or 32 bytes for version 0 (BIP141).
        if (program.length < 2 || program.length > 40) return false;
        if (version === 0 && program.length !== 20 && program.length !== 32) return false;
        return true;
    }
    return false;
}

// True when `address` is well-formed for one specific coin+network's params.
function matchesParams(address, params) {
    if (!params) return false;
    if (address.length > MAX_ADDRESS_LENGTH) return false;
    // Segwit (bech32 / bech32m) when the coin has an HRP and the address looks
    // like a bech32 string for this network.
    if (params.hrp && address.toLowerCase().startsWith(`${params.hrp}1`)) {
        // BIP173 permits either case but rejects a mixture of both. Decode the
        // normalized form only after enforcing that rule so case folding does
        // not turn a malformed address into a valid destination.
        if (address !== address.toLowerCase() && address !== address.toUpperCase()) return false;
        return isSegwitAddress(address.toLowerCase(), params.hrp);
    }
    // Legacy base58check (P2PKH / P2SH): 1 version byte + 20-byte hash160.
    try {
        const payload = bsc.decode(address);
        return payload.length === 21 && (payload[0] === params.p2pkh || payload[0] === params.p2sh);
    } catch {
        return false;
    }
}

/**
 * True when `address` is well formed for any supported coin on one network,
 * the widest rule an address LIST item is ever held to on chain.
 *
 * @param {string} address
 * @param {string} network    'mainnet' | 'testnet' | 'regtest'
 * @returns {boolean}
 */
export function isValidAddressForAnyCoin(address, network) {
    return Object.keys(ADDRESS_PARAMS).some((coin) => isValidAddressForChain(address, coin, network));
}

/**
 * Best-effort detection of which coin a recipient address belongs to, so a
 * message's COIN field (the destination's network) can be set from the address
 * rather than the chain it's broadcast on. Returns 'bitcoin' | 'litecoin' |
 * 'dogecoin' only when the leading characters are coin-exclusive (covers
 * mainnet legacy leaders, all segwit HRPs, and the dev-mock prefixes); returns
 * null for the shared '3' P2SH and the shared 'm'/'n'/'2' testnet/regtest
 * leaders, where the coin can't be told from the string alone.
 *
 * @param {string} address
 * @returns {'bitcoin' | 'litecoin' | 'dogecoin' | null}
 */
export function detectAddressCoin(address) {
    const a = String(address || '').trim();
    if (!a) return null;
    const lower = a.toLowerCase();
    // Segwit HRPs are coin + network specific, so always unambiguous.
    if (lower.startsWith('bc1') || lower.startsWith('tb1') || lower.startsWith('bcrt1')) return 'bitcoin';
    if (lower.startsWith('ltc1') || lower.startsWith('tltc1') || lower.startsWith('rltc1')) return 'litecoin';
    // Legacy base58 leaders. Coin-exclusive on mainnet; also the dev-mock
    // prefixes. '3' / 'm' / 'n' / '2' are shared BY LEADING CHARACTER, but
    // the version byte underneath still tells some of them apart: Dogecoin
    // testnet P2PKH is 0x71 while Bitcoin/Litecoin testnet is 0x6f, and both
    // print as 'n'. Reading the leader alone filed every Dogecoin testnet
    // contact as an unknown network. Decode before giving up.
    const c = a[0];
    if (c === '1') return 'bitcoin';
    if (c === 'L' || c === 'M') return 'litecoin';
    if (c === 'D' || c === 'A' || c === '9') return 'dogecoin';
    return detectAddressChain(a)?.coin ?? null;
}

/**
 * Coin and network read from the address itself, by decoding rather than by
 * first character. A bech32 HRP names both. A base58check version byte names
 * both on mainnet and for Dogecoin testnet (0x71); 0x6f and 0xc4 are shared
 * across several testnet and regtest chains, so for those `coin` and
 * `network` come back null and `candidates` lists the coin families the byte
 * could belong to (the set a picker should offer).
 *
 * Returns null for a string that is not a well-formed address at all
 * (bad checksum, wrong length), which is what distinguishes "ambiguous" from
 * "garbage" for the callers that must not save the latter.
 *
 * @param {string} address
 * @returns {{ coin: 'bitcoin' | 'litecoin' | 'dogecoin' | null,
 *             network: 'mainnet' | 'testnet' | 'regtest' | null,
 *             candidates: Array<'bitcoin' | 'litecoin' | 'dogecoin'> } | null}
 */
export function detectAddressChain(address) {
    const a = String(address || '').trim();
    if (!a || a.length > MAX_ADDRESS_LENGTH) return null;
    const lower = a.toLowerCase();
    for (const coin of Object.keys(ADDRESS_PARAMS)) {
        for (const network of Object.keys(ADDRESS_PARAMS[coin])) {
            const params = ADDRESS_PARAMS[coin][network];
            if (params.hrp && lower.startsWith(`${params.hrp}1`)) {
                return matchesParams(a, params)
                    ? { coin: /** @type {any} */ (coin), network: /** @type {any} */ (network), candidates: [/** @type {any} */ (coin)] }
                    : null;
            }
        }
    }
    let payload;
    try {
        payload = bsc.decode(a);
    } catch {
        return null;
    }
    if (payload.length !== 21) return null;
    const version = payload[0];
    const hits = [];
    for (const coin of Object.keys(ADDRESS_PARAMS)) {
        for (const network of Object.keys(ADDRESS_PARAMS[coin])) {
            const params = ADDRESS_PARAMS[coin][network];
            if (version === params.p2pkh || version === params.p2sh) hits.push({ coin, network });
        }
    }
    if (hits.length === 0) return null;
    const coins = [...new Set(hits.map((h) => h.coin))];
    const networks = [...new Set(hits.map((h) => h.network))];
    return {
        coin: coins.length === 1 ? /** @type {any} */ (coins[0]) : null,
        network: networks.length === 1 ? /** @type {any} */ (networks[0]) : null,
        candidates: /** @type {any} */ (coins),
    };
}

/**
 * True when `address` is a structurally valid address for ONE specific coin and
 * network. This is the check a value-bearing action (SEND, SWEEP, DISPENSER,
 * COINPAY) needs: those pay an on-chain output on the chain they're broadcast
 * on, so a destination for a different coin, or for the right coin on the wrong
 * network, is unspendable. Distinct from `isValidAddressAnyNetwork`, which is
 * correct only for MESSAGE (whose recipient is deliberately chain-independent).
 *
 * Checks the base58check checksum / bech32 decode, so it also catches a typo'd
 * or truncated address that happens to keep a plausible leading character.
 *
 * @param {string} address
 * @param {string} coin       'bitcoin' | 'litecoin' | 'dogecoin'
 * @param {string} network    'mainnet' | 'testnet' | 'regtest'
 * @returns {boolean}
 */
export function isValidAddressForChain(address, coin, network) {
    const a = String(address || '').trim();
    if (!a) return false;
    if (devMockAddressesAllowed() && isDevMockAddress(a)) return true;
    const params = ADDRESS_PARAMS[coin]?.[network];
    if (!params) return false;
    return matchesParams(a, params);
}

function chainLabel(coin, network) {
    const name = COIN_DISPLAY[coin]?.() || coin;
    return t('screen.addressValidation.networkName', { name, network }, '{name} {network}');
}

// The shape of an address a person could have mistyped: a base58 string of
// address length, or a string under one of the supported bech32 prefixes.
// Anything else is not an address attempt at all.
const BASE58_SHAPE_RE = /^[1-9A-HJ-NP-Za-km-z]{25,36}$/;
const BECH32_SHAPE_RE = /^(?:bc|tb|bcrt|ltc|tltc|rltc)1[a-z0-9]{6,87}$/i;

function looksLikeAddress(address) {
    return BASE58_SHAPE_RE.test(address) || BECH32_SHAPE_RE.test(address);
}

const PAYMENT_LINK_RE = /^(?:bitcoin|litecoin|dogecoin|xchain|web\+xchain):/i;

/**
 * Plain-language validation copy for an address field tied to one chain.
 * A checksum failure on an address-shaped string is presented as a typo; any
 * other text is called not a valid address. A well-formed address for a
 * different chain names the network encoded in that address instead.
 *
 * Shared legacy version bytes cannot distinguish Bitcoin, Litecoin, and
 * Dogecoin regtest from Bitcoin/Litecoin testnet. Those cases name both
 * possible network kinds rather than claiming a precision the bytes lack.
 *
 * @param {string} address
 * @param {{ coin?: string, networkKind?: string } | null | undefined} descriptor
 * @returns {string | null}
 */
export function addressValidationError(address, descriptor) {
    const a = String(address || '').trim();
    const coin = descriptor?.coin;
    const network = descriptor?.networkKind;
    if (!a || !coin || !network) return null;
    if (isValidAddressForChain(a, coin, network)) return null;

    // A payment link in an address field is not a typo; say what it is.
    if (PAYMENT_LINK_RE.test(a)) {
        return t('screen.addressValidation.paymentLink', {}, 'This is a payment link, not an address. Paste the whole link into this field to fill in the payment.');
    }
    const target = chainLabel(coin, network);
    const detected = detectAddressChain(a);
    if (detected?.coin && detected.network) {
        return t('screen.addressValidation.wrongChain', {
            actual: chainLabel(detected.coin, detected.network), target,
        }, 'This is a {actual} address, not a {target} address.');
    }
    if (detected && detected.network === null) {
        return t('screen.addressValidation.wrongNetwork', { target }, 'This address belongs to testnet or regtest, not {target}.');
    }
    // A near-miss (address-shaped, bad checksum) is a typo; anything else is
    // not an address.
    if (looksLikeAddress(a)) return t('screen.addressValidation.typo', {}, 'This address has a typo. Check it and try again.');
    return t('screen.pinned20b.invalidAddress', undefined, "This isn't a valid address.");
}

/**
 * True when `address` is a structurally valid address on ANY supported coin and
 * network (or, in a development build, a dev-mock placeholder). A MESSAGE can be broadcast on any chain
 * regardless of the recipient's chain (a Bitcoin address can be messaged over
 * Dogecoin; see protocol/actions/MESSAGE.md), so the recipient address must NOT
 * be tied to the delivery network: it only needs to be a real address. Does not
 * check whether the address has ever been used on-chain, only that it is
 * well-formed.
 *
 * @param {string} address
 * @returns {boolean}
 */
export function isValidAddressAnyNetwork(address) {
    const a = String(address || '').trim();
    if (!a) return false;
    if (devMockAddressesAllowed() && isDevMockAddress(a)) return true;
    for (const coin of Object.keys(ADDRESS_PARAMS)) {
        for (const network of Object.keys(ADDRESS_PARAMS[coin])) {
            if (matchesParams(a, ADDRESS_PARAMS[coin][network])) return true;
        }
    }
    return false;
}
