// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { minPlausibleNativeRate } from '../../flows/price/ratePlausibility.js';

const CHAIN_BY_ROUTE = Object.freeze({
    BTC: 'bitcoin-mainnet', TBTC: 'bitcoin-testnet', RBTC: 'bitcoin-regtest',
    LTC: 'litecoin-mainnet', TLTC: 'litecoin-testnet', RLTC: 'litecoin-regtest',
    DOGE: 'dogecoin-mainnet', TDOGE: 'dogecoin-testnet', RDOGE: 'dogecoin-regtest',
});

// EXECUTE and DEPLOY cannot use more than 1,000,000 gas. At 0.00001 XCHAIN
// per gas that is 10 XCHAIN. The wallet's catastrophe stop is 10 times that
// charge, converted with the stated examples of $1 XCHAIN, $100,000 BTC,
// $85.50 LTC, and $0.15 DOGE. One satoshi of upward rounding keeps the stop
// from falling below 100 XCHAIN at the stated price.
const NATIVE_BY_COIN = Object.freeze({
    bitcoin: 100_000,
    litecoin: 116_959_065,
    dogecoin: 66_666_666_667,
});

// The same stop in XCHAIN: 10 times the 10 XCHAIN VM ceiling. The fee is set in
// XCHAIN and paid at the oracle's XCHAIN to coin rate, so a fixed satoshi figure
// refuses every legitimate fee once XCHAIN trades above the stated example. When
// the quote states its rate, the stop is this many XCHAIN at that rate, with the
// coin price held at or above the wallet's own plausibility floor, and never
// below the fixed figure above.
const STOP_XCHAIN = 100;

// These action families have one fixed gas charge (or no charge) for every
// wallet-authored format. Their maximum is below the VM ceiling above.
const FIXED_ACTIONS = new Set(['ISSUE', 'XBRIDGE']);

// BET v0 is duration-priced. LIST edit formats can charge per changed item.
// The listed formats are the fixed-fee or fee-free members of those families.
const FIXED_BET_FORMATS = new Set(['1', '2', '3']);
const FIXED_LIST_FORMATS = new Set(['2', '5']);

// Every other native-fee action keeps the confirm-screen disclosure and gets no
// hard stop, because the protocol sets no maximum a local limit could sit above.
// DIVIDEND and AIRDROP charge gas per recipient, and the current rules put no
// cap on how many holders or listed addresses one payout reaches (the per-action
// recipient cap is not active on any live network), so a large legitimate payout
// can cost any amount. Mode B oracle fees scale with the escrowed amount and the
// oracle's own price, and are paid to the oracle the user named, so they are not
// limited here either. A fixed stop on any of these would refuse real payments.

export const NATIVE_FEE_SAFETY_REFUSAL =
    "The network quoted a protocol fee above this wallet's safety limit. Nothing was signed or sent.";

function present(value) {
    return value !== undefined && value !== null && value !== '';
}

// The format an action will be sent as, read the way the SDK reads it: a
// params-level VERSION in either spelling wins over a top-level version.
function explicitVersion(subject) {
    const params = subject?.params || subject?.fields || {};
    const version = [params.VERSION, params.version, subject?.version].find(present);
    return present(version) ? String(version).trim() : '';
}

function actionAndFormat(subject) {
    if (typeof subject === 'string') {
        const [action, version] = subject.split('|');
        return { action: String(action || '').trim().toUpperCase(), version: String(version || '').trim() };
    }
    return {
        action: String(subject?.action || '').trim().toUpperCase(),
        version: explicitVersion(subject),
    };
}

// Resolve the format with the local SDK composer when it is available, so an
// auto-selected format is judged as the version that would be serialized. The
// composer never sees the remote quote, so the quote cannot choose its own limit.
function composedSubject(sdk, subject) {
    if (!subject || typeof subject !== 'object') return subject;
    const compose = sdk?.actions?.composeActionString;
    if (typeof compose !== 'function') return subject;
    try {
        const composed = compose.call(sdk.actions, subject, { validate: false });
        if (composed && present(composed.action) && present(composed.version)) {
            return `${composed.action}|${composed.version}`;
        }
    } catch {
        // An action the composer cannot build is refused later on the same path.
    }
    return subject;
}

/** True only when protocol rules put this action's native fee below the VM ceiling. */
export function hasBoundedNativeProtocolFee(subject) {
    const { action, version } = actionAndFormat(subject);
    if (action === 'DEPLOY' || action === 'EXECUTE') return true;
    if (FIXED_ACTIONS.has(action)) return true;
    if (action === 'BET') return FIXED_BET_FORMATS.has(version);
    if (action === 'LIST') return FIXED_LIST_FORMATS.has(version);
    return false;
}

function chainIdOf(sdk) {
    const configured = [sdk?.options?.network, sdk?.config?.network]
        .find((value) => typeof value === 'string' && value.trim());
    if (configured) {
        return /^(bitcoin|litecoin|dogecoin)-(mainnet|testnet|regtest)$/.test(configured)
            ? configured : null;
    }
    const route = sdk?.explorer?.coin;
    if (typeof route === 'string' && route.trim()) return CHAIN_BY_ROUTE[route] || null;
    return null;
}

function positivePrice(value) {
    const price = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(price) && price > 0 ? price : null;
}

// 100 XCHAIN at the quote's stated rate. The coin price is floored locally, so a
// quote cannot raise the stop by understating the coin. A quote without both
// prices keeps the fixed figure.
function rateScaledStop(coin, fixed, quote) {
    const xchainUsd = positivePrice(quote?.xchainUsdPrice);
    const statedCoinUsd = positivePrice(quote?.coinUsdPrice);
    const floorUsd = minPlausibleNativeRate(coin, 'USD');
    if (xchainUsd === null || statedCoinUsd === null || floorUsd === null) return fixed;
    const coinUsd = Math.max(statedCoinUsd, floorUsd);
    const scaled = Math.ceil((STOP_XCHAIN * xchainUsd * 1e8) / coinUsd);
    if (!Number.isFinite(scaled)) return fixed;
    return Math.min(Math.max(fixed, scaled), Number.MAX_SAFE_INTEGER);
}

/** Resolve the local catastrophe stop for a bounded action. */
export function nativeFeeSafetyLimitFor(sdk, subject, quote) {
    const resolved = composedSubject(sdk, subject);
    if (!hasBoundedNativeProtocolFee(resolved)) return null;
    return nativeFeeSafetyLimitForChain(chainIdOf(sdk), resolved, quote);
}

/** Resolve the stop from a trusted local chain id and the quote's stated rate. */
export function nativeFeeSafetyLimitForChain(chainId, subject, quote) {
    if (!hasBoundedNativeProtocolFee(subject)) return null;
    const coin = chainId && chainId.split('-')[0];
    const fixed = (coin && NATIVE_BY_COIN[coin]) || null;
    if (fixed === null) return null;
    return rateScaledStop(coin, fixed, quote);
}

/** Stable detail carried through the extension error boundary. */
export function nativeFeeSafetyError(quotedSats, limitSats) {
    return `native protocol fee quote ${quotedSats} sats exceeds wallet safety limit ${limitSats} sats`;
}

export const FEE_SAFETY_LIMITS_BY_COIN = Object.freeze({
    bitcoin: NATIVE_BY_COIN.bitcoin,
    litecoin: NATIVE_BY_COIN.litecoin,
    dogecoin: NATIVE_BY_COIN.dogecoin,
});
