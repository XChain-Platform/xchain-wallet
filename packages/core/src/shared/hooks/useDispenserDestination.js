// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// useDispenserDestination: a dispenser sells on a coin or token payment to
// its address, so a Send there is a purchase that no separate action names.
// A refused payment keeps the sent asset and dispenses nothing.
// Send exposes the fill estimate and refusal checks before signing.

import { useEffect, useRef, useState } from 'react';
import { dispenserLiveState } from '../../flows/dispenserQueries.js';
import {
    buyerListVerdict,
    dispenserRefusesEveryoneMessage,
    listMembers,
    ownerOffAllowList,
} from '../../flows/allowListSelfCheck.js';
import { compareAmounts, multiplyAmounts, subtractAmounts } from '../../market/orderMath.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/screens/g16.js';
import '../../i18n/locales/en/screens/pinned08.js';
import { neutralizeControlText } from '../utils/textHardening.js';
import {
    DISPENSER_PRICE_STALE_MESSAGE,
    isDispenserPriceStale,
} from '../utils/dispenserPricing.js';

/**
 * The open dispensers a payment to `to` would trigger, each with what its
 * refusal checks need. Empty while unknown or when none match; a failed lookup
 * is silent so it never blocks or clutters an ordinary send.
 *
 * @param {{ messaging: any, chainId: string | null | undefined, to: string, paymentTick: string,
 *   isNativePayment: boolean, enabled: boolean, refreshKey?: number }} params
 *   `refreshKey` reads the destination again whenever it changes.
 * @returns {DispenserAtDestination[]}
 */
export function useDispenserDestination({
    messaging, chainId, to, paymentTick, isNativePayment, enabled, refreshKey = 0,
}) {
    const [found, setFound] = useState(/** @type {DispenserAtDestination[]} */ ([]));
    const seqRef = useRef(0);
    useEffect(() => {
        // Bumped before any early return so a read still in flight for an
        // earlier destination can never land on this one.
        const seq = seqRef.current + 1;
        seqRef.current = seq;
        setFound([]);
        const dest = typeof to === 'string' ? to.trim() : '';
        const sentTick = String(paymentTick || '').trim().toUpperCase();
        if (!enabled || !chainId || !dest || !sentTick) return undefined;
        if (typeof messaging?.getDispensersForAddress !== 'function') return undefined;
        let active = true;
        // Debounced: the destination changes per keystroke when typed by hand.
        const timer = setTimeout(() => {
            loadDispensersAt(messaging, chainId, dest, sentTick, isNativePayment, () => active)
                .then((rows) => { if (seqRef.current === seq) setFound(rows); })
                .catch(() => { /* best-effort, see above */ });
        }, 400);
        return () => {
            active = false;
            clearTimeout(timer);
            if (seqRef.current === seq) seqRef.current += 1;
        };
    }, [messaging, chainId, to, paymentTick, isNativePayment, enabled, refreshKey]);
    return found;
}

/**
 * useDispenserDestination for every recipient of a multi-recipient Send. Each
 * send in the action triggers the open dispensers at its own destination, so
 * every recipient gets the same lookup. Answers by recipient position; a
 * recipient with no open dispenser, or a failed lookup, answers an empty list.
 *
 * @param {{ messaging: any, chainId: string | null | undefined,
 *   payments: Array<{ to: string, paymentTick: string, isNativePayment: boolean }>,
 *   enabled: boolean }} params
 * @returns {DispenserAtDestination[][]}
 */
export function useDispenserDestinations({ messaging, chainId, payments, enabled }) {
    const [found, setFound] = useState(/** @type {DispenserAtDestination[][]} */ ([]));
    const seqRef = useRef(0);
    const wanted = (Array.isArray(payments) ? payments : []).map((p) => ({
        dest: typeof p?.to === 'string' ? p.to.trim() : '',
        sentTick: String(p?.paymentTick || '').trim().toUpperCase(),
        isNativePayment: Boolean(p?.isNativePayment),
    }));
    const signature = JSON.stringify(wanted);
    useEffect(() => {
        const seq = seqRef.current + 1;
        seqRef.current = seq;
        setFound([]);
        const list = /** @type {typeof wanted} */ (JSON.parse(signature));
        if (!enabled || !chainId || list.length === 0) return undefined;
        if (typeof messaging?.getDispensersForAddress !== 'function') return undefined;
        let active = true;
        const timer = setTimeout(() => {
            // Recipients that share a destination and payment asset share one read.
            const reads = new Map();
            const readFor = ({ dest, sentTick, isNativePayment }) => {
                if (!dest || !sentTick) return Promise.resolve([]);
                const key = `${dest}\u0000${sentTick}\u0000${isNativePayment}`;
                if (!reads.has(key)) {
                    reads.set(key, loadDispensersAt(messaging, chainId, dest, sentTick, isNativePayment, () => active)
                        .catch(() => []));
                }
                return reads.get(key);
            };
            Promise.all(list.map(readFor))
                .then((rows) => { if (seqRef.current === seq) setFound(rows); })
                .catch(() => { /* best-effort, as for one destination */ });
        }, 400);
        return () => {
            active = false;
            clearTimeout(timer);
            if (seqRef.current === seq) seqRef.current += 1;
        };
    }, [messaging, chainId, signature, enabled]);
    return found;
}

/**
 * @typedef {object} DispenserAtDestination
 * @property {any} row                    list row merged over the by-index detail
 * @property {string[] | null} allowMembers
 * @property {string[] | null} blockMembers
 * @property {'live' | 'dark' | null} oracle  null when not oracle-priced or unreadable
 * @property {string | null} oraclePrice      live fiat price of one dispensed token
 */

/**
 * The open dispensers in a getDispensersForAddress answer that a payment of
 * `sentTick` (or of the native coin) to `dest` triggers, in action order.
 *
 * @param {any} resp
 * @param {{ dest: string, sentTick: string, isNativePayment: boolean }} payment
 * @returns {any[]}
 */
export function openDispensersPaidBy(resp, { dest, sentTick, isNativePayment }) {
    const rows = Array.isArray(resp) ? resp : (Array.isArray(resp?.data) ? resp.data : []);
    const tick = String(sentTick || '').trim().toUpperCase();
    // Pay-to is GET_ADDRESS when set, otherwise SOURCE (the rule the detail
    // page uses). GET_TICK selects one payment token; an empty GET_TICK selects
    // the chain's native coin.
    const open = rows.filter((r) => {
        const priceTick = String(r?.get_tick || '').trim().toUpperCase();
        const assetMatches = isNativePayment ? !priceTick : priceTick === tick;
        return r && assetMatches && String(r.address || r.source || '').trim() === dest
            && dispenserLiveState(r).status === 'open';
    });
    return open.sort((a, b) => Number(a.action_index || 0) - Number(b.action_index || 0));
}

async function loadDispensersAt(messaging, chainId, dest, sentTick, isNativePayment, isActive) {
    const resp = await messaging.getDispensersForAddress({ chainId, address: dest });
    if (!isActive()) return [];
    const open = openDispensersPaidBy(resp, { dest, sentTick, isNativePayment });
    return Promise.all(open.map((r) => assessDispenser(messaging, chainId, r)));
}

// Calls a messaging method when the host has it, resolving null on absence
// or failure, so each check degrades to "unknown" instead of throwing.
function tryCall(messaging, name, req) {
    if (typeof messaging?.[name] !== 'function') return Promise.resolve(null);
    return Promise.resolve()
        .then(() => messaging[name](req))
        .catch(() => null);
}

async function assessDispenser(messaging, chainId, row) {
    // The list lane carries no allow/block lists and no FIAT_CODE; the
    // by-index read does, with the post-edit lists in its `state` block.
    const resp = await tryCall(messaging, 'getDispenserByActionIndex', {
        chainId, actionIndex: String(row.action_index),
    });
    const detail = resp?.dispenser || resp?.data?.dispenser || (resp?.give_tick ? resp : null);
    const merged = { ...(detail || {}), ...row, state: detail?.state ?? row.state };
    merged.fiat_code = merged.fiat_code || merged.fiat || '';
    const live = dispenserLiveState(merged);
    const readList = (idx) => (idx
        ? tryCall(messaging, 'getListByActionIndex', { chainId, actionIndex: String(idx) })
            .then((d) => (d ? listMembers(d) : null))
        : Promise.resolve(null));
    // Only Mode B (oracle, no fixed FIAT_AMOUNT) reads a quote at settlement.
    const oracleAddress = merged.oracle_address;
    const readsOracle = Boolean(oracleAddress) && merged.fiat_amount == null;
    const [allowMembers, blockMembers, feeds] = await Promise.all([
        readList(live.allowList),
        readList(live.blockList),
        readsOracle ? tryCall(messaging, 'oracleFeeds', { chainId, address: oracleAddress }) : null,
    ]);
    const oracle = oracleReading(merged, feeds, readsOracle);
    return {
        row: merged,
        allowMembers,
        blockMembers,
        oracle: oracle.state,
        oraclePrice: oracle.price,
    };
}

// Settlement prices a Mode B fill from the live feed matching its own tick
// and fiat; with no such feed the dispense is refused ("no matching oracle
// price"). A maturing (pending) quote prices nothing yet, so only `live` counts.
function oracleReading(row, feeds, readsOracle) {
    if (!readsOracle || !Array.isArray(feeds)) return { state: null, price: null };
    const tick = String(row.give_tick || '').toUpperCase();
    const coin = String(row.get_coin || '').toUpperCase();
    const fiat = String(row.fiat_code || '').toUpperCase();
    const match = feeds.find((f) => f
        && String(f.tick || '').toUpperCase() === tick
        && (!coin || !f.coin || String(f.coin).toUpperCase() === coin)
        && (!fiat || String(f.fiat || '').toUpperCase() === fiat));
    return match?.live?.value
        ? { state: 'live', price: String(match.live.value) }
        : { state: 'dark', price: null };
}

// floor(a / b) for plain decimal strings, exact at any scale (float division
// misfloors ordinary amounts). Null when either side is not a plain decimal
// or b is zero.
function floorDivide(a, b) {
    const pa = /^(\d*)(?:\.(\d*))?$/.exec(String(a ?? '').trim());
    const pb = /^(\d*)(?:\.(\d*))?$/.exec(String(b ?? '').trim());
    if (!pa || !pb || !/\d/.test(pa[0]) || !/\d/.test(pb[0])) return null;
    const scale = Math.max((pa[2] || '').length, (pb[2] || '').length);
    const ia = BigInt((pa[1] || '0') + (pa[2] || '').padEnd(scale, '0'));
    const ib = BigInt((pb[1] || '0') + (pb[2] || '').padEnd(scale, '0'));
    return ib > 0n ? ia / ib : null;
}

function safeText(v) {
    return neutralizeControlText(String(v ?? ''), { maxLength: 32 });
}

// What `amount` of the payment asset buys from one fixed-price dispenser: whole fills at
// GET_AMOUNT each, capped at what its escrow still holds. The indexer keeps
// any overpayment, so a capped purchase says the rest is not refunded.
function receiveText(d, amount) {
    const row = d.row;
    const tick = safeText(row.give_tick || '?');
    if (!(Number(row.get_amount) > 0)) {
        const fiat = safeText(row.fiat_code || t('screen.useDispenserDestination.fiat', {}, 'fiat'));
        return t('screen.pinned08.dispenser.fiatPriced', { fiat },
            "it's priced in {fiat}, so what you would receive is fixed only when the payment lands");
    }
    const byPayment = floorDivide(amount, row.get_amount);
    const priceTick = safeText(row.get_tick || row.get_coin);
    if (byPayment == null) return t('screen.useDispenserDestination.enterAmount', {}, 'enter an amount to see what it would buy');
    if (byPayment <= 0n) {
        return t('screen.useDispenserDestination.belowPrice', {
            amount: safeText(row.get_amount),
            priceTick,
        }, 'this amount is below its price of {amount} {priceTick} a fill and would buy nothing');
    }
    // The indexer fills floor(payment / GET_AMOUNT) times and keeps the rest.
    const keptPast = (fills) => subtractAmounts(
        String(amount).trim(),
        multiplyAmounts(String(row.get_amount), fills.toString()) ?? String(amount).trim(),
    );
    if (row.give_ownership) {
        // An ownership dispenser fills once, whatever the payment covers.
        const kept = keptPast(1n);
        return kept
            ? t('screen.pinned08.dispenser.ownershipRemainder', {
                tick, kept: safeText(kept), priceTick,
            }, "you would receive ownership of {tick}; the other {kept} {priceTick} buys nothing and isn't refunded")
            : t('screen.useDispenserDestination.ownership', { tick }, 'you would receive ownership of {tick}');
    }
    const remaining = dispenserLiveState(row).giveRemaining;
    const byEscrow = remaining != null ? floorDivide(remaining, row.give_amount) : null;
    const fills = byEscrow != null && byEscrow < byPayment ? byEscrow : byPayment;
    const qty = multiplyAmounts(String(row.give_amount || ''), fills.toString()) ?? '?';
    if (fills < byPayment) {
        return t('screen.pinned08.dispenser.escrowCapped', { qty, tick },
            "you would receive {qty} {tick}, all it has left; the rest of this payment isn't refunded");
    }
    const kept = keptPast(fills);
    return kept
        ? t('screen.pinned08.dispenser.wholeFillRemainder', {
            qty, tick, kept: safeText(kept), priceTick,
        }, "you would receive {qty} {tick}; the other {kept} {priceTick} buys no whole fill and isn't refunded")
        : t('screen.useDispenserDestination.receive', { qty, tick }, 'you would receive {qty} {tick}');
}

function fiatFillPrice(d) {
    const row = d.row;
    if (Number(row.get_amount) > 0) return null;
    if (row.fiat_amount != null && String(row.fiat_amount).trim() !== '') {
        return String(row.fiat_amount).trim();
    }
    if (!d.oraclePrice) return null;
    return row.give_amount
        ? multiplyAmounts(d.oraclePrice, String(row.give_amount))
        : String(d.oraclePrice);
}

function fiatUnderpaymentWarning(d, amount, fiatRateFor) {
    if (typeof fiatRateFor !== 'function') return null;
    const fiat = String(d.row.fiat_code || '').trim().toUpperCase();
    const fillPrice = fiatFillPrice(d);
    const coinRate = fiat ? fiatRateFor(fiat) : null;
    const paymentValue = multiplyAmounts(String(amount || '').trim(), String(coinRate ?? ''));
    if (!fillPrice || !paymentValue || compareAmounts(paymentValue, fillPrice) !== -1) return null;
    return t('send.dispenser.belowFiatFill', {
        payment: safeText(paymentValue),
        price: safeText(fillPrice),
        fiat: safeText(fiat),
    });
}

function refusalWarnings(d, payer, amount, fiatRateFor) {
    const out = [];
    const payTo = String(d.row.address || d.row.source || '').trim();
    // The network checks the dispenser's own pay-to address against its
    // allow list as well as the buyer, so an owner-barred one sells to nobody.
    if (ownerOffAllowList({ members: d.allowMembers, getAddress: payTo })) {
        out.push(dispenserRefusesEveryoneMessage());
    } else if (payer && buyerListVerdict({
        addresses: [payer], allowMembers: d.allowMembers, blockMembers: d.blockMembers,
    }).verdict === 'refused') {
        out.push(t('screen.pinned08.dispenser.buyerRefused', undefined,
            "The address you are sending from isn't allowed to buy from this dispenser by its allow or block list. This payment would be refused and the coin isn't returned."));
    }
    const stale = isDispenserPriceStale(d.row);
    const oracleDark = d.row.price_stale !== false && d.oracle === 'dark';
    if (stale) {
        out.push(t('screen.useDispenserDestination.stalePrice', {
            message: DISPENSER_PRICE_STALE_MESSAGE,
        }, '{message}. A payment made now would be refused and kept.'));
    } else if (oracleDark) {
        out.push(t('screen.pinned08.dispenser.oracleUnavailable', undefined,
            "This dispenser's oracle has no current price. A payment made now is refused and the coin isn't returned."));
    }
    if (!stale && !oracleDark) {
        const belowFill = fiatUnderpaymentWarning(d, amount, fiatRateFor);
        if (belowFill) out.push(belowFill);
    }
    return out;
}

/**
 * The review-screen copy for a Send whose destination runs open dispensers,
 * or null when it runs none.
 *
 * @param {{ dispensers: DispenserAtDestination[], payer?: string | null, amount: string,
 *   fiatRateFor?: (fiatCode: string) => string | number | null }} params
 * @returns {{ summary: string, warnings: string[] } | null}
 */
export function dispenserDestinationNotice({ dispensers, payer, amount, fiatRateFor }) {
    if (!Array.isArray(dispensers) || dispensers.length === 0) return null;
    const ids = dispensers.map((d) => `#${safeText(d.row.action_index)}`);
    if (dispensers.length === 1) {
        return {
            summary: t('screen.useDispenserDestination.singleSummary', {
                id: ids[0],
                detail: receiveText(dispensers[0], amount),
            }, 'This pays dispenser {id}: {detail}.'),
            warnings: refusalWarnings(dispensers[0], payer, amount, fiatRateFor),
        };
    }
    // One payment can fill several dispensers behind the same address, and
    // how it splits is settled by the indexer, so no estimate is given.
    return {
        summary: t('screen.useDispenserDestination.multipleSummary', {
            count: dispensers.length,
            ids: ids.join(', '),
        }, "This pays the {count} open dispensers at this address ({ids}). One payment can fill more than one of them, so the wallet doesn't estimate what you would receive."),
        warnings: dispensers.flatMap((d, i) => refusalWarnings(d, payer, amount, fiatRateFor)
            .map((warning) => t('screen.useDispenserDestination.namedWarning', {
                id: ids[i], warning,
            }, 'Dispenser {id}: {warning}'))),
    };
}

/**
 * The review-screen copy for a multi-recipient Send, one summary line per
 * recipient whose destination runs open dispensers, each named by its row
 * number; null when none does.
 *
 * @param {{ dispensersByRecipient: DispenserAtDestination[][], payer?: string | null,
 *   amounts: string[], fiatRateFor?: (fiatCode: string) => string | number | null }} params
 * @returns {{ summary: string, summaries: string[], warnings: string[] } | null}
 */
export function multiDispenserDestinationNotice({ dispensersByRecipient, payer, amounts, fiatRateFor }) {
    const summaries = [];
    const warnings = [];
    (Array.isArray(dispensersByRecipient) ? dispensersByRecipient : []).forEach((dispensers, i) => {
        const notice = dispenserDestinationNotice({
            dispensers, payer, amount: String(amounts?.[i] ?? ''), fiatRateFor,
        });
        if (!notice) return;
        const label = t('screen.useDispenserDestination.recipient', { number: i + 1 }, 'Recipient {number}');
        summaries.push(t('screen.useDispenserDestination.recipientSummary', {
            label, summary: notice.summary,
        }, '{label}: {summary}'));
        warnings.push(...notice.warnings.map((warning) => t('screen.useDispenserDestination.recipientWarning', {
            label, warning,
        }, '{label}: {warning}')));
    });
    if (summaries.length === 0) return null;
    return { summary: summaries.join(' '), summaries, warnings };
}
