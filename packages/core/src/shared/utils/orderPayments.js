// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// What the payments of one order for coin allow. An order with a payment
// still owed keeps its state until that payment is settled, so Cancel waits
// for it once nothing more can match. The order page, the cancel form and the
// check before a cancel is signed all answer from here.
//
// The answer joins two lists. The payment rows of the order's own coin
// address say which matches are owed, paid or missed; the match rows of its
// receiving address say which matches are this order's. Each answer is true,
// false or null, and null, not known, never counts as false.

import { classifyObligation, extractObligationRows, paymentStatesOf } from '../../market/obligationStatus.js';
import { compareDecimalStrings } from './amountFormat.js';
import { extractRows, isNativeGive, settlesByPayment } from './orderView.js';

/** @typedef {{ missed: boolean | null, owed: boolean | null }} OrderPayments */

/**
 * An address's payments on one side, by match. Every payment of a match below
 * `settledBelow` is settled and not listed; it is 0 for a list read whole.
 *
 * @typedef {{ states: Record<string, string>, settledBelow: number }} SidePayments
 */

export const NO_PAYMENTS = Object.freeze({ missed: false, owed: false });
const NOT_KNOWN = Object.freeze({ missed: null, owed: null });

const receivingAddress = (item) => item.row.get_address || item.owner?.address;

// Whether a match can have left the order with a payment. A name's sale has no
// amount to give, so either side still whole says that nothing was taken.
const canHavePayments = (item) => settlesByPayment(item.row)
    && compareDecimalStrings(item.fill?.giveRemaining, item.row.give_amount) !== 0
    && compareDecimalStrings(item.fill?.getRemaining, item.row.get_amount) !== 0;

// Both amounts are still on offer, so the order goes on matching.
const stillMatches = (fill) => compareDecimalStrings(fill?.giveRemaining, '0') === 1
    && compareDecimalStrings(fill?.getRemaining, '0') === 1;

// One of the two amounts reads as used up.
const isUsedUp = (fill) => [fill?.giveRemaining, fill?.getRemaining]
    .some((left) => [0, -1].includes(compareDecimalStrings(left, '0')));

/** Whether the order may have nothing left to match and payments still open. */
export const mayAwaitPayments = (item) => canHavePayments(item) && !stillMatches(item.fill);

/** The address whose payment rows cover the order: the one that pays, or the one that is paid. */
export const orderPaymentAddress = (item) => (canHavePayments(item)
    ? (isNativeGive(item.row) ? item.row.source : receivingAddress(item)) || null
    : null);

/**
 * The payments of that address the order can hold; null while they are not known.
 *
 * @returns {SidePayments | null}
 */
export const orderSidePayments = (item, known) => (known
    ? { states: known[isNativeGive(item.row) ? 'payer' : 'payee'], settledBelow: known.settledBelow ?? 0 }
    : null);

/** The read that lists the order's matches: the explorer keys them by receiving address. */
export const orderMatchesQuery = (item) => ({
    chainId: item.chainId, kind: 'matches', query: receivingAddress(item), type: 'address',
});

const indexesIn = (payments, wanted) => Object.keys(payments?.states || {}).filter((index) => wanted(payments.states[index]));
const isMissed = (state) => state === 'missed';
const isOpen = (state) => state !== 'missed' && state !== 'paid';

/**
 * Whether the order's matches have to be read to tell its payments apart from
 * the address's others. While the order can still match, only a buyer's missed
 * payment changes what its page says.
 */
export const needsOrderMatches = (item, payments) => (mayAwaitPayments(item)
    ? indexesIn(payments, (state) => state !== 'paid').length > 0
    : !isNativeGive(item.row) && indexesIn(payments, isMissed).length > 0);

/**
 * @param {any} item
 * @param {SidePayments | null} payments   what orderSidePayments gives
 * @param {any} [response]   the reply to orderMatchesQuery, left out until it is read
 * @returns {OrderPayments}
 */
export function orderPaymentsOf(item, payments, response) {
    if (!canHavePayments(item)) return NO_PAYMENTS;
    if (!payments) return NOT_KNOWN;
    const missedIndexes = indexesIn(payments, isMissed);
    const openIndexes = indexesIn(payments, isOpen);
    const listedWhole = payments.settledBelow === 0;
    if (!needsOrderMatches(item, payments)) {
        // A used up order has a payment that is not paid, so a whole list without one is out of date.
        if (isUsedUp(item.fill) && listedWhole) return NOT_KNOWN;
        return { missed: missedIndexes.length > 0 || !listedWhole ? null : false, owed: openIndexes.length > 0 ? null : false };
    }
    if (!response) return NOT_KNOWN;

    const rows = extractRows(response);
    const whole = response.total != null && Number(response.total) <= rows.length;
    const listed = new Set(rows.map((match) => String(match.action_index)));
    // The list runs newest first, so a match newer than its last row and not in it is another address's.
    const oldest = rows.reduce((least, match) => Math.min(least, Number(match.action_index)), Infinity);
    const isPlaced = (index) => whole || listed.has(index) || Number(index) > oldest;
    const orderIndex = String(item.row.action_index);
    const own = rows.filter((match) => String(match.give_action_index) === orderIndex
        || String(match.get_action_index) === orderIndex);
    // A match reads valid once paid, and keeps its pending status after a missed payment.
    const states = own.map((match) => (match.status === 'valid'
        ? 'paid'
        : payments.states[String(match.action_index)]
            || (Number(match.action_index) < payments.settledBelow ? 'missed' : 'unknown')));

    if (states.includes('owed')) return { missed: states.includes('missed'), owed: true };
    const allPlaced = whole || (listedWhole && missedIndexes.every(isPlaced));
    const missed = states.includes('missed') || (allPlaced ? false : null);
    const settled = !states.some(isOpen) && openIndexes.every(isPlaced);
    if (!settled || (isUsedUp(item.fill) && missed === false)) return { missed, owed: null };
    return { missed, owed: false };
}

/**
 * Whether Cancel waits for the order's payments: with nothing left to match,
 * it does until none is owed. Whether one was missed does not matter here.
 *
 * @param {any} item
 * @param {OrderPayments} payments
 */
export function cancelWaitsForPayments(item, { owed }) {
    if (!mayAwaitPayments(item)) return false;
    // Without a readable figure for what is left, only a payment known to be owed counts.
    if (compareDecimalStrings(item.fill?.giveRemaining, '0') === null) return owed === true;
    return owed !== false;
}

/**
 * The same answer from fresh reads, for the check before a cancel is signed.
 *
 * @param {any} messaging
 * @param {any} item   the order with its fresh amounts
 */
export async function readCancelWaitsForPayments(messaging, item) {
    const address = mayAwaitPayments(item) ? orderPaymentAddress(item) : null;
    if (!address || typeof messaging?.getCoinpayObligationsForAddress !== 'function') return false;
    const reply = await messaging.getCoinpayObligationsForAddress({ chainId: item.chainId, address, fresh: true });
    const payments = orderSidePayments(item, knownPaymentStates(reply, address));
    const response = needsOrderMatches(item, payments) && typeof messaging.getOrderLifecycle === 'function'
        ? await messaging.getOrderLifecycle({ ...orderMatchesQuery(item), opts: { fresh: true } })
        : null;
    return cancelWaitsForPayments(item, orderPaymentsOf(item, payments, response));
}

// Block times can run out of order by up to about three hours, and deadlines with them; an hour more covers a device clock that is a little fast.
const DEADLINE_SPREAD_SECONDS = 4 * 60 * 60;

/**
 * An address's payments by match, or null when the reply can't say what became
 * of all of them. The rows are the newest ones, and an older payment has an
 * earlier deadline, so a list cut short still answers once its oldest row is
 * settled and that deadline is well past.
 *
 * @param {any} reply
 * @param {string} address
 * @returns {(ReturnType<typeof paymentStatesOf> & { settledBelow: number }) | null}
 */
export function knownPaymentStates(reply, address) {
    if (!reply) return null;
    const rows = extractObligationRows(reply);
    const states = paymentStatesOf(rows, address);
    if (reply.truncated !== true) return { ...states, settledBelow: 0 };
    const indexOf = (row) => Number(row?.action_index ?? row?.actionIndex);
    const oldest = rows.reduce((least, row) => (least && !(indexOf(row) < indexOf(least)) ? least : row), null);
    const state = states.payee[String(indexOf(oldest))] ?? states.payer[String(indexOf(oldest))];
    const settled = (state === 'paid' || state === 'missed')
        && classifyObligation(oldest.expiration, Math.floor(Date.now() / 1000) - DEADLINE_SPREAD_SECONDS).state === 'expired';
    return settled ? { ...states, settledBelow: indexOf(oldest) } : null;
}
