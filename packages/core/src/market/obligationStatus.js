// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// COINPAY obligation status classification (§41.4 / PC-15).
//
// An obligation's `expiration` is a UNIX timestamp in seconds (block
// time + COINPAY_EXPIRATION, default 7200s; see coinpayExpiry.js).
// The protocol warns that a COINPAY confirming after that deadline
// loses the buyer's native coin with no settlement, so the queue UI
// needs a hard "expired: do not pay" state, plus an "at risk" band
// where the user should act immediately. The 30-minute at-risk
// threshold matches the PC-16 auto-pay retry cutoff (T-30min): past
// it, even a broadcast-now payment is racing block cadence.

/** Seconds before expiry at which an obligation is flagged at-risk. */
export const AT_RISK_SECONDS = 30 * 60;

/**
 * Classify a COINPAY obligation by its expiration.
 *
 * States:
 *   - 'open'    payable; `secondsLeft` > AT_RISK_SECONDS (or null when
 *               the row carries no usable expiration: no countdown is
 *               shown, but payment stays allowed, matching the
 *               earlier CoinpayForm behavior for such rows).
 *   - 'at-risk' payable, but the deadline is close; act now.
 *   - 'expired' wall-clock deadline passed. Paying now risks a
 *               confirm-after-expiry, which burns the coin with no
 *               token settlement; the UI must not offer "Pay now".
 *
 * @param {unknown} expiration  UNIX timestamp in seconds
 * @param {number} [nowSeconds]  current time, UNIX seconds
 * @returns {{ state: 'open' | 'at-risk' | 'expired', secondsLeft: number | null }}
 */
export function classifyObligation(expiration, nowSeconds = Math.floor(Date.now() / 1000)) {
    const n = Number(expiration);
    // Same sanity window as coinpayExpiryText: reject non-finite,
    // non-positive, and millisecond-scale (or garbage) values.
    if (!Number.isFinite(n) || n <= 0 || n >= 10_000_000_000) {
        return { state: 'open', secondsLeft: null };
    }
    const secondsLeft = Math.floor(n - nowSeconds);
    if (secondsLeft <= 0) return { state: 'expired', secondsLeft };
    if (secondsLeft <= AT_RISK_SECONDS) return { state: 'at-risk', secondsLeft };
    return { state: 'open', secondsLeft };
}

/**
 * Compact countdown label for a queue row: "2h 05m", "23m 45s",
 * "48s". Null when there is nothing sensible to count down to
 * (missing expiration, or already expired: the row shows its state
 * label instead of a negative timer).
 *
 * @param {number | null | undefined} secondsLeft
 * @returns {string | null}
 */
export function countdownText(secondsLeft) {
    if (!Number.isFinite(secondsLeft) || secondsLeft == null || secondsLeft <= 0) return null;
    const s = Math.floor(secondsLeft);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
    return `${sec}s`;
}

/**
 * The base-unit value of a CoinPay obligation's `coin_amount`.
 *
 * The indexer stores an obligation's COIN_AMOUNT as the match's own decimal
 * coin figure (`order_match.js`: `COIN_AMOUNT: nativeCoinAmount`) and the
 * explorer serves that column verbatim: a 0.5 LTC debt arrives as `"0.5"`
 * and a 10 DOGE debt as `"10"`, never `"10.00000000"`. The value is coin
 * units in EVERY shape, so the 1e8 scale is unconditional. Reading a bare
 * integer as base units pays a whole-coin debt at one hundred-millionth of
 * its size: the transaction confirms, the indexer finds the payee output
 * short and settles nothing, and the match expires.
 *
 * Accepts a plain non-negative decimal with at most 8 fractional digits and
 * NOTHING else - no hex, no octal, no exponent, no sign - because this feeds
 * a signing-path equality check where a lenient parse is a wrong payment.
 * Every caller in the wallet passes an obligation row's coin_amount; a real
 * base-unit figure must not be routed through here.
 *
 * @param {unknown} raw  obligation coin_amount (decimal coin string or number)
 * @returns {bigint | null}
 */
export function obligationBaseUnits(raw) {
    // An absent or empty coin_amount is an unreadable row, not a zero debt.
    if (raw == null || raw === '') return null;
    const s = String(raw).trim();
    // Plain non-negative decimal only: no hex, octal, exponent or sign. A
    // lenient parse here is a wrong payment, not a display glitch.
    const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return null;
    const frac = m[2] ?? '';
    // More than 8 fractional digits has no representation at coin scale.
    if (frac.length > 8) return null;
    // The 1e8 scale is unconditional: coin_amount is coin units in every shape
    // the explorer serves, so a bare "10" is ten coins, never ten base units.
    return BigInt(m[1]) * 100000000n + BigInt(frac.padEnd(8, '0'));
}

/**
 * Render a base-unit native-coin amount (8 decimals: BTC/LTC/DOGE) as
 * a decimal string at coin scale. BigInt throughout: a DOGE
 * obligation can exceed Number.MAX_SAFE_INTEGER, where
 * float math would display a *different amount than gets paid*.
 * Returns null for anything that is not a plain non-negative integer
 * shape; callers show the raw value with a "base units" label
 * instead of a wrong coin-scale number.
 *
 * @param {unknown} raw  base-unit amount (number or digit string)
 * @returns {string | null}
 */
export function baseUnitsToCoinText(raw) {
    if (raw == null || raw === '') return null;
    // Digit-shape guard before BigInt: BigInt() also accepts hex/octal
    // ("0x10" -> 16n), which is never a legitimate explorer amount.
    // Mirrors CoinpayForm's safeBaseUnitAmount.
    const s = String(raw).trim();
    if (!/^\d+$/.test(s)) return null;
    let v;
    try {
        v = BigInt(s);
    } catch {
        return null;
    }
    const intPart = v / 100000000n;
    const fracPart = v % 100000000n;
    if (fracPart === 0n) return String(intPart);
    const frac = String(fracPart).padStart(8, '0').replace(/0+$/, '');
    return `${intPart}.${frac}`;
}

/** The status literal an obligation carries while its payment is still owed. */
export const PENDING_COINPAY_STATUS = 'pending_coinpay';

/**
 * One obligation row's status, read the same way by every consumer.
 *
 * The explorer serves `coinpay_status`; `coinpayStatus` and a bare `status` are
 * accepted spellings of the same field. The first spelling that is present wins
 * (an empty string is present, so a row that blanks the field is not rescued by
 * a later spelling), and the value is trimmed and lowercased so a recased
 * literal reads the same everywhere. A row with no status at all reads as ''.
 *
 * @param {unknown} row
 * @returns {string}
 */
export function obligationStatus(row) {
    if (!row || typeof row !== 'object') return '';
    for (const key of ['coinpay_status', 'coinpayStatus', 'status']) {
        const value = row[key];
        if (value !== undefined && value !== null) return String(value).trim().toLowerCase();
    }
    return '';
}

/** True only for a row whose status reads exactly as pending; a missing status is not payable. */
export function isPendingObligation(row) {
    return obligationStatus(row) === PENDING_COINPAY_STATUS;
}

/** A pending obligation this address owes as the payer. */
export function isPendingForPayer(row, address) {
    if (!isPendingObligation(row)) return false;
    const payer = row.payer_address || row.payerAddress;
    return typeof payer === 'string' && payer === address;
}

const PAYMENT_STATES = Object.freeze({ [PENDING_COINPAY_STATUS]: 'owed', expired: 'missed', fulfilled: 'paid' });

/**
 * What became of each payment in a list, by match, apart for the payments the
 * address makes and the ones it receives: owed, missed, paid or, for a status
 * this wallet can't read, unknown. Taken from the status alone: a row past its
 * deadline stays owed until the next block settles it one way or the other.
 *
 * @param {any[]} rows
 * @param {string} address
 * @returns {Record<'payer' | 'payee', Record<string, 'owed' | 'missed' | 'paid' | 'unknown'>>}
 */
export function paymentStatesOf(rows, address) {
    const states = { payer: {}, payee: {} };
    for (const row of rows || []) {
        if (!row || typeof row !== 'object') continue;
        const state = PAYMENT_STATES[obligationStatus(row)] || 'unknown';
        const index = String(row.action_index ?? row.actionIndex);
        if ((row.payer_address || row.payerAddress) === address) states.payer[index] = state;
        if ((row.payee_address || row.payeeAddress) === address) states.payee[index] = state;
    }
    return states;
}

/**
 * The obligation rows inside an explorer reply. The explorer has returned them
 * under several envelope shapes over time; every one is accepted so a reply is
 * never read as zero rows.
 *
 * @param {unknown} resp
 * @returns {any[]}
 */
export function extractObligationRows(resp) {
    if (!resp) return [];
    if (Array.isArray(resp)) return resp;
    for (const key of ['data', 'rows', 'obligations', 'coinpay_obligations']) {
        if (Array.isArray(resp[key])) return resp[key];
    }
    return [];
}
