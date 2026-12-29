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

import {
    useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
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
import { actionRowIdentity, explorerPage, uniqueRows } from '../utils/pagedRows.js';
import {
    DISPENSER_PRICE_STALE_MESSAGE,
    isDispenserPriceStale,
} from '../utils/dispenserPricing.js';

function normalizePayments(payments) {
    return (Array.isArray(payments) ? payments : []).map((payment) => ({
        dest: String(payment?.dest ?? payment?.to ?? '').trim(),
        sentTick: String(payment?.sentTick ?? payment?.paymentTick ?? '').trim().toUpperCase(),
        isNativePayment: Boolean(payment?.isNativePayment),
    }));
}

function completeRead(rows) {
    return Array.isArray(rows) && rows.readComplete !== false;
}

function entryKey(entry) {
    return String(entry?.row?.action_index ?? '');
}

function entryKnowledge(entry) {
    return entry?.knowledge || {};
}

function markEntryKnowledge(entry, knowledge) {
    Object.defineProperty(entry, 'knowledge', {
        value: knowledge,
        enumerable: false,
    });
    return entry;
}

function mergeKnownRow(previous, next) {
    const prior = previous || {};
    const current = next || {};
    const merged = { ...prior, ...current };
    Object.entries(prior).forEach(([field, value]) => {
        if ((current[field] === null || current[field] === undefined || current[field] === '')
            && value !== null && value !== undefined && value !== '') {
            merged[field] = value;
        }
    });
    if (prior.state || current.state) {
        const priorState = { ...(prior.state || {}) };
        if (!current.state) {
            if (current.escrow_remaining != null) delete priorState.give_remaining;
            if (current.current_status) delete priorState.status;
        }
        merged.state = { ...priorState, ...(current.state || {}) };
    }
    return merged;
}

function mergePartialEntry(previous, next) {
    if (!previous) return next;
    if (next?.terminal) return next;
    if (previous?.terminal) return next;
    const known = entryKnowledge(next);
    const priorKnown = entryKnowledge(previous);
    const merged = {
        row: mergeKnownRow(previous.row, next.row),
        allowMembers: known.allow ? next.allowMembers : previous.allowMembers,
        blockMembers: known.block ? next.blockMembers : previous.blockMembers,
        oracle: known.oracle ? next.oracle : previous.oracle,
        oraclePrice: known.oracle ? next.oraclePrice : previous.oraclePrice,
    };
    return markEntryKnowledge(merged, {
        detail: Boolean(priorKnown.detail || known.detail),
        allow: Boolean(priorKnown.allow || known.allow),
        block: Boolean(priorKnown.block || known.block),
        oracle: Boolean(priorKnown.oracle || known.oracle),
    });
}

function mergePartialRows(previous, next) {
    if (!Array.isArray(next)) return previous;
    const merged = new Map((Array.isArray(previous) ? previous : [])
        .map((entry) => [entryKey(entry), entry]));
    next.forEach((entry) => {
        const key = entryKey(entry);
        merged.set(key, mergePartialEntry(merged.get(key), entry));
    });
    const rows = [...merged.values()].sort((a, b) => (
        Number(a?.row?.action_index || 0) - Number(b?.row?.action_index || 0)
    ));
    return markAddressRead(
        rows,
        Boolean(previous?.addressHadRows || next.addressHadRows),
        false,
        Boolean(previous?.addressReadComplete || next.addressReadComplete),
    );
}

function applyFactAnswer(groups, succeeded, index, rows) {
    if (!Array.isArray(rows)) return;
    if (completeRead(rows)) {
        groups[index] = rows;
        succeeded[index] = true;
    } else {
        groups[index] = mergePartialRows(groups[index], rows);
    }
}

function noticeFromFacts({ groups, payments, payer, fiatRateFor, ownAddresses }) {
    const own = ownAddresses instanceof Set ? ownAddresses : new Set(ownAddresses || []);
    if (payments.length <= 1) {
        return dispenserDestinationNotice({
            dispensers: groups[0] || [],
            payer,
            amount: String(payments[0]?.amount || '').trim(),
            fiatRateFor,
            ownDestination: own.has(payments[0]?.dest),
        });
    }
    return multiDispenserDestinationNotice({
        dispensersByRecipient: groups,
        payer,
        amounts: payments.map((payment) => String(payment.amount || '').trim()),
        fiatRateFor,
        ownDestinations: payments.map((payment) => own.has(payment.dest)),
    });
}

export function useDispenserDestination({
    messaging, chainId, to, paymentTick, isNativePayment, enabled, refreshKey = 0,
}) {
    const [found, setFound] = useState([]);
    const seqRef = useRef(0);
    useEffect(() => {
        const seq = seqRef.current + 1;
        seqRef.current = seq;
        setFound([]);
        const dest = typeof to === 'string' ? to.trim() : '';
        const sentTick = String(paymentTick || '').trim().toUpperCase();
        if (!enabled || !chainId || !dest || !sentTick
            || typeof messaging?.getDispensersForAddress !== 'function') return undefined;
        let active = true;
        const timer = setTimeout(() => {
            Promise.resolve().then(() => messaging.getDispensersForAddress({
                chainId, address: dest,
            })).then((response) => {
                if (!active || seqRef.current !== seq) return [];
                const rows = openDispensersPaidBy(response, {
                    dest, sentTick, isNativePayment,
                }).filter((row) => dispenserLiveState(row).status === 'open');
                return Promise.all(rows.map((row) => assessDispenser(
                    messaging, chainId, row,
                )));
            }).then((answers) => {
                if (!active || seqRef.current !== seq || !Array.isArray(answers)) return;
                setFound(answers.map((answer) => answer.entry));
            }).catch(() => {});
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
 * Keeps the latest complete dispenser facts and merges rows observed by an
 * incomplete read for each destination and payment asset. `noticeFor` derives
 * the current notice from those facts and live render values. `recheck`
 * snapshots those same values when it is called, refreshes every non-empty
 * destination within the approval limit, and reports whether the notice
 * meaning changed.
 */
export function useDispenserDestinationReview({
    messaging, chainId, payments, enabled, debounceMs = 400, refreshKey = 0,
}) {
    const wantedKey = JSON.stringify({
        chainId: String(chainId || ''),
        payments: normalizePayments(payments),
    });
    const wanted = useMemo(() => JSON.parse(wantedKey).payments, [wantedKey]);
    const emptyFacts = useMemo(() => ({
        key: wantedKey,
        groups: wanted.map(() => []),
        succeeded: wanted.map(() => false),
    }), [wantedKey, wanted]);
    const [storedFacts, setStoredFacts] = useState(emptyFacts);
    const facts = storedFacts.key === wantedKey ? storedFacts : emptyFacts;
    const factsRef = useRef(facts);
    factsRef.current = facts;
    const wantedKeyRef = useRef(wantedKey);
    wantedKeyRef.current = wantedKey;
    const seqRef = useRef(0);

    useEffect(() => {
        const seq = seqRef.current + 1;
        seqRef.current = seq;
        if (!enabled || !chainId || wanted.length === 0
            || typeof messaging?.getDispensersForAddress !== 'function') return undefined;
        let active = true;
        const timer = setTimeout(() => {
            const reads = new Map();
            const readFor = (payment) => {
                if (!payment.dest || !payment.sentTick) return Promise.resolve(null);
                const key = `${payment.dest}\u0000${payment.sentTick}\u0000${payment.isNativePayment}`;
                if (!reads.has(key)) {
                    reads.set(key, readDispenserDestination({
                        messaging,
                        chainId,
                        ...payment,
                        isActive: () => active && seqRef.current === seq,
                    }));
                }
                return reads.get(key);
            };
            Promise.all(wanted.map(readFor)).then((answers) => {
                if (!active || seqRef.current !== seq) return;
                setStoredFacts((current) => {
                    const base = current.key === wantedKey ? current : emptyFacts;
                    const groups = [...base.groups];
                    const succeeded = [...base.succeeded];
                    answers.forEach((rows, index) => {
                        applyFactAnswer(groups, succeeded, index, rows);
                    });
                    return { key: wantedKey, groups, succeeded };
                });
            }).catch(() => { /* a failed opening read leaves the known facts unchanged */ });
        }, Math.max(0, Number(debounceMs) || 0));
        return () => {
            active = false;
            clearTimeout(timer);
            if (seqRef.current === seq) seqRef.current += 1;
        };
    }, [messaging, chainId, wantedKey, wanted, enabled, debounceMs, emptyFacts, refreshKey]);

    const noticeFor = useCallback((values) => noticeFromFacts({
        ...values,
        groups: facts.groups,
    }), [facts.groups]);

    const recheck = useCallback(async (values) => {
        const atTap = factsRef.current.key === wantedKey ? factsRef.current : emptyFacts;
        const seq = seqRef.current + 1;
        seqRef.current = seq;
        const tapPayments = wanted.map((payment, index) => ({
            ...payment,
            amount: String(values?.amounts?.[index] ?? values?.payments?.[index]?.amount ?? '').trim(),
        }));
        const noticeValues = {
            payments: tapPayments,
            payer: values?.payer,
            fiatRateFor: values?.fiatRateFor,
            ownAddresses: values?.ownAddresses,
        };
        const shown = noticeFromFacts({
            ...noticeValues,
            ...(Object.hasOwn(values || {}, 'shownPayer') ? { payer: values.shownPayer } : {}),
            groups: atTap.groups,
        });
        const targets = wanted.map((payment, index) => (
            !atTap.succeeded[index] || dispenserDestinationNeedsRecheck(atTap.groups[index])
                ? { payment, index }
                : null
        )).filter(Boolean);
        if (targets.length === 0) return false;

        const reads = new Map();
        const answers = await Promise.all(targets.map(({ payment, index }) => {
            const key = `${payment.dest}\u0000${payment.sentTick}\u0000${payment.isNativePayment}`;
            if (!reads.has(key)) {
                reads.set(key, readDispenserDestination({
                    messaging,
                    chainId,
                    ...payment,
                    fresh: true,
                    timeoutMs: Math.max(1, Number(values?.timeoutMs) || 3000),
                    previous: atTap.groups[index],
                }));
            }
            return reads.get(key);
        }));
        const groups = [...atTap.groups];
        const succeeded = [...atTap.succeeded];
        answers.forEach((rows, answerIndex) => {
            const index = targets[answerIndex].index;
            applyFactAnswer(groups, succeeded, index, rows);
        });
        if (seqRef.current !== seq || wantedKeyRef.current !== wantedKey) return false;
        setStoredFacts({ key: wantedKey, groups, succeeded });
        const refreshed = noticeFromFacts({ ...noticeValues, groups });
        return dispenserNoticeSignature(refreshed) !== dispenserNoticeSignature(shown);
    }, [chainId, emptyFacts, messaging, wanted, wantedKey]);

    const needsRecheck = Boolean(enabled) && wanted.some((_, index) => (
        !facts.succeeded[index] || dispenserDestinationNeedsRecheck(facts.groups[index])
    ));
    return {
        dispensersByPayment: facts.groups,
        needsRecheck,
        noticeFor,
        recheck,
    };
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
            && isSellingStatus(dispenserLiveState(r).status);
    });
    return open.sort((a, b) => Number(a.action_index || 0) - Number(b.action_index || 0));
}

function responseRows(resp) {
    return Array.isArray(resp) ? resp : (Array.isArray(resp?.data) ? resp.data : []);
}

function hasRowsResponse(resp) {
    return Array.isArray(resp) || Array.isArray(resp?.data);
}

function markAddressRead(rows, addressHadRows, readComplete = true, addressReadComplete = readComplete) {
    const result = Array.isArray(rows) ? rows : [];
    Object.defineProperty(result, 'addressHadRows', {
        value: Boolean(addressHadRows),
        enumerable: false,
    });
    Object.defineProperty(result, 'readComplete', {
        value: Boolean(readComplete),
        enumerable: false,
    });
    Object.defineProperty(result, 'addressReadComplete', {
        value: Boolean(addressReadComplete),
        enumerable: false,
    });
    return result;
}

// A completed empty address read cannot change an approval notice, so callers
// can approve without adding another host round trip. An unmarked array is an
// older stand-in or a read that has not settled, and is conservatively checked.
export function dispenserDestinationNeedsRecheck(rows) {
    return !Array.isArray(rows) || rows.addressHadRows !== false;
}

function paymentAssetMatches(row, sentTick, isNativePayment, requireKnown = false) {
    const tick = String(sentTick || '').trim().toUpperCase();
    const priceTick = String(row?.get_tick || '').trim().toUpperCase();
    if (!isNativePayment) return Boolean(priceTick) && priceTick === tick;
    const coin = String(row?.get_coin || '').trim().toUpperCase();
    return !priceTick && (!requireKnown || (Boolean(coin) && coin === tick));
}

function isSellingStatus(status) {
    return status === 'open' || status === 'cancelling';
}

const CLOSED_DISPENSER_STATUSES = new Set([
    'cancelled',
    'expired',
    'max_dispenses_reached',
]);

function hasLessThanOneFill(row) {
    const state = dispenserLiveState(row);
    if (state.status === 'empty') return true;
    if (!isSellingStatus(state.status) || row?.give_ownership) return false;
    if (state.giveRemaining == null || !(Number(row?.give_amount) > 0)) return false;
    return compareAmounts(String(state.giveRemaining), String(row.give_amount)) === -1;
}

function terminalEntries(rows, payment, previouslyKnown = new Set()) {
    const matching = rows.filter((row) => row
        && String(row.address || row.source || '').trim() === payment.dest
        && paymentAssetMatches(row, payment.sentTick, payment.isNativePayment, true));
    return matching.flatMap((row) => {
        if (hasLessThanOneFill(row)) return [{ row, terminal: 'empty' }];
        const status = dispenserLiveState(row).status;
        if (CLOSED_DISPENSER_STATUSES.has(status)
            || (previouslyKnown.has(String(row.action_index)) && !isSellingStatus(status))) {
            return [{ row, terminal: 'closed' }];
        }
        return [];
    });
}

function timeoutResult(promise, timeoutMs) {
    if (!(timeoutMs > 0)) return promise;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(null), timeoutMs);
        Promise.resolve(promise).then((value) => {
            clearTimeout(timer);
            resolve(value);
        }, (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });
}

/**
 * Read every dispenser needed for one payment destination. The explorer's
 * address lane returns terminal rows as well as open rows, newest first, with a
 * maximum page of 100. Read up to 10 pages so older live dispensers are not
 * hidden behind a busy address's terminal history. If more than 1,000 rows
 * remain, the incomplete read cannot support an empty or closed conclusion.
 *
 * Null means the read failed or exceeded `timeoutMs`; callers must proceed.
 */
const DISPENSER_ADDRESS_PAGE_SIZE = 100;
const MAX_DISPENSER_ADDRESS_PAGES = 10;

export async function readDispenserDestination({
    messaging, chainId, dest, sentTick, isNativePayment, fresh = false,
    timeoutMs = 0, isActive = () => true, previous = [],
}) {
    if (typeof messaging?.getDispensersForAddress !== 'function') return null;
    const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : 0;
    const readAddress = (req) => {
        try {
            const remaining = deadline ? Math.max(1, deadline - Date.now()) : 0;
            return timeoutResult(messaging.getDispensersForAddress(req), remaining);
        } catch {
            return Promise.resolve(null);
        }
    };
    const read = async () => {
        const base = { chainId, address: dest, ...(fresh ? { fresh: true } : {}) };
        const first = await readAddress(base);
        if (!hasRowsResponse(first)) return null;
        if (!isActive()) return null;
        let rows = responseRows(first);
        let hasMore = explorerPage(
            first, rows, 1, DISPENSER_ADDRESS_PAGE_SIZE,
        ).hasMore;
        for (let page = 2; hasMore && page <= MAX_DISPENSER_ADDRESS_PAGES; page += 1) {
            let next;
            try {
                next = await readAddress({
                    ...base, opts: { page, limit: DISPENSER_ADDRESS_PAGE_SIZE },
                });
            } catch {
                break;
            }
            if (!hasRowsResponse(next)) break;
            if (!isActive()) return null;
            const pageRows = responseRows(next);
            rows = uniqueRows([...rows, ...pageRows], actionRowIdentity);
            hasMore = explorerPage(
                next, pageRows, page, DISPENSER_ADDRESS_PAGE_SIZE,
            ).hasMore;
        }
        const payment = { dest, sentTick, isNativePayment };
        const addressHadRows = rows.length > 0;
        const open = openDispensersPaidBy(rows, payment).filter((row) => !hasLessThanOneFill(row));
        const previousByAction = new Map((Array.isArray(previous) ? previous : [])
            .filter((entry) => entry?.row?.action_index != null)
            .map((entry) => [String(entry.row.action_index), entry]));
        const assessed = await Promise.all(open.map((row) => assessDispenser(
            messaging,
            chainId,
            row,
            { fresh, previous: previousByAction.get(String(row.action_index)), deadline },
        )));
        if (!isActive()) return null;
        const entries = assessed.map((answer) => answer.entry);
        const live = entries.filter((entry) => (
            isSellingStatus(dispenserLiveState(entry.row).status)
            && !hasLessThanOneFill(entry.row)
        ));
        const addressReadComplete = !hasMore;
        const readComplete = addressReadComplete && assessed.every((answer) => answer.complete);
        const terminals = terminalEntries(
            [...rows, ...entries.map((entry) => entry.row)],
            payment,
            new Set(previousByAction.keys()),
        );
        const terminal = addressReadComplete
            ? terminals
            : terminals
                .filter((entry) => {
                    const prior = previousByAction.get(String(entry.row.action_index));
                    return prior && (!prior.terminal || prior.partialTerminal);
                })
                .map((entry) => ({ ...entry, partialTerminal: true }));
        return markAddressRead(
            [...live, ...terminal], addressHadRows, readComplete, addressReadComplete,
        );
    };
    try {
        return await read();
    } catch {
        return null;
    }
}

// A complete fact read distinguishes a valid empty answer from a failed part.
// Failed parts make the snapshot partial while known fields remain usable.
function readPart(messaging, name, req, deadline = 0) {
    if (typeof messaging?.[name] !== 'function') return Promise.resolve({ ok: false, value: null });
    const remaining = deadline ? Math.max(1, deadline - Date.now()) : 0;
    return timeoutResult(Promise.resolve().then(() => messaging[name](req)), remaining)
        .then((value) => ({ ok: value !== null && value !== undefined, value }))
        .catch(() => ({ ok: false, value: null }));
}

async function assessDispenser(messaging, chainId, row, {
    fresh = false, previous = null, deadline = 0,
} = {}) {
    // The list lane carries no allow/block lists and no FIAT_CODE; the
    // by-index read does, with the post-edit lists in its `state` block.
    const detailRead = readPart(messaging, 'getDispenserByActionIndex', {
        chainId, actionIndex: String(row.action_index), ...(fresh ? { fresh: true } : {}),
    }, deadline);
    const hint = previous?.row || row;
    const hintLive = dispenserLiveState(hint);
    const readList = (idx) => (idx
        ? readPart(messaging, 'getListByActionIndex', {
            chainId, actionIndex: String(idx), ...(fresh ? { fresh: true } : {}),
        }, deadline).then((answer) => {
            const members = answer.ok ? listMembers(answer.value) : null;
            return { ok: answer.ok && members !== null, members, known: answer.ok && members !== null };
        })
        : Promise.resolve({ ok: true, members: null, known: false }));
    // On an approval read the prior detail names the current list actions.
    // Start those fresh reads beside the fresh detail read. If the detail says
    // an edit selected a different list, the changed list is read afterwards.
    const hintedAllow = readList(hintLive.allowList);
    const hintedBlock = readList(hintLive.blockList);
    const detailAnswer = await detailRead;
    const resp = detailAnswer.value;
    const detail = resp?.dispenser || resp?.data?.dispenser || (resp?.give_tick ? resp : null);
    const detailKnown = Boolean(detailAnswer.ok && detail);
    const merged = { ...(detail || {}), ...row, state: detail?.state ?? row.state };
    merged.fiat_code = merged.fiat_code || merged.fiat || '';
    const live = dispenserLiveState(merged);
    // Only Mode B (oracle, no fixed FIAT_AMOUNT) reads a quote at settlement.
    const oracleAddress = merged.oracle_address;
    const readsOracle = Boolean(oracleAddress) && merged.fiat_amount == null;
    const [allowAnswer, blockAnswer, feedAnswer] = await Promise.all([
        String(live.allowList ?? '') === String(hintLive.allowList ?? '')
            ? hintedAllow : readList(live.allowList),
        String(live.blockList ?? '') === String(hintLive.blockList ?? '')
            ? hintedBlock : readList(live.blockList),
        readsOracle ? readPart(messaging, 'oracleFeeds', {
            chainId,
            address: oracleAddress,
            ...(fresh ? { fresh: true } : {}),
        }, deadline) : { ok: true, value: null },
    ]);
    const oracle = oracleReading(merged, feedAnswer.value, readsOracle);
    const allowKnown = allowAnswer.known || (detailKnown && !live.allowList);
    const blockKnown = blockAnswer.known || (detailKnown && !live.blockList);
    const oracleKnown = readsOracle
        ? Boolean(feedAnswer.ok && Array.isArray(feedAnswer.value))
        : Boolean(detailKnown || entryKnowledge(previous).oracle);
    const entry = markEntryKnowledge({
        row: merged,
        allowMembers: allowAnswer.members,
        blockMembers: blockAnswer.members,
        oracle: oracle.state,
        oraclePrice: oracle.price,
    }, {
        detail: detailKnown,
        allow: allowKnown,
        block: blockKnown,
        oracle: oracleKnown,
    });
    return {
        entry,
        complete: Boolean(detailKnown && allowAnswer.ok && blockAnswer.ok
            && feedAnswer.ok && (!readsOracle || Array.isArray(feedAnswer.value))),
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
        const pricing = t('screen.pinned08.dispenser.fiatPriced', { fiat },
            "it's priced in {fiat}, so what you would receive is fixed only when the payment lands");
        const remaining = dispenserLiveState(row).giveRemaining;
        if (remaining == null || row.give_ownership) return pricing;
        return t('send.dispenser.fiatStock', {
            pricing,
            qty: safeText(remaining),
            tick,
        }, '{pricing}; it can dispense at most {qty} {tick}');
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

function refusalFindings(d, payer, amount, fiatRateFor) {
    const out = [];
    const payTo = String(d.row.address || d.row.source || '').trim();
    // The network checks the dispenser's own pay-to address against its
    // allow list as well as the buyer, so an owner-barred one sells to nobody.
    if (ownerOffAllowList({ members: d.allowMembers, getAddress: payTo })) {
        out.push({ kind: 'owner_refused', text: dispenserRefusesEveryoneMessage() });
    } else if (payer && buyerListVerdict({
        addresses: [payer], allowMembers: d.allowMembers, blockMembers: d.blockMembers,
    }).verdict === 'refused') {
        out.push({
            kind: 'buyer_refused',
            text: t('screen.pinned08.dispenser.buyerRefused', undefined,
                "The address you are sending from isn't allowed to buy from this dispenser by its allow or block list. This payment would be refused and the coin isn't returned."),
        });
    }
    const stale = isDispenserPriceStale(d.row);
    const oracleDark = d.row.price_stale !== false && d.oracle === 'dark';
    if (stale) {
        out.push({
            kind: 'stale_price',
            text: t('screen.useDispenserDestination.stalePrice', {
                message: DISPENSER_PRICE_STALE_MESSAGE,
            }, '{message}. A payment made now would be refused and kept.'),
        });
    } else if (oracleDark) {
        out.push({
            kind: 'oracle_unavailable',
            text: t('screen.pinned08.dispenser.oracleUnavailable', undefined,
                "This dispenser's oracle has no current price. A payment made now is refused and the coin isn't returned."),
        });
    }
    if (!stale && !oracleDark) {
        const belowFill = fiatUnderpaymentWarning(d, amount, fiatRateFor);
        if (belowFill) out.push({ kind: 'below_fiat_fill', text: belowFill });
    }
    return out;
}

function noticeWithMeaning(notice, meaning) {
    Object.defineProperty(notice, 'meaning', {
        value: meaning,
        enumerable: false,
    });
    return notice;
}

function dispenserMeaning(d, payer, amount, fiatRateFor) {
    const row = d.row;
    const findings = refusalFindings(d, payer, amount, fiatRateFor);
    const warningKinds = findings.map((finding) => finding.kind);
    let fills = null;
    let priceKnown = true;
    if (Number(row.get_amount) > 0) {
        fills = floorDivide(amount, row.get_amount);
    } else {
        const fiat = String(row.fiat_code || '').trim().toUpperCase();
        const coinRate = typeof fiatRateFor === 'function' && fiat ? fiatRateFor(fiat) : null;
        const paymentValue = multiplyAmounts(String(amount || '').trim(), String(coinRate ?? ''));
        const fillPrice = fiatFillPrice(d);
        priceKnown = Boolean(paymentValue && fillPrice);
        if (priceKnown) fills = floorDivide(paymentValue, fillPrice);
    }
    if (fills !== null && fills > 0n) {
        if (row.give_ownership) {
            fills = 1n;
        } else {
            const remaining = dispenserLiveState(row).giveRemaining;
            const byEscrow = remaining != null ? floorDivide(remaining, row.give_amount) : null;
            if (byEscrow !== null && byEscrow < fills) fills = byEscrow;
        }
    }
    const receivesSomething = warningKinds.length === 0 && fills !== null && fills > 0n;
    const outcome = warningKinds.length > 0 || fills === 0n
        ? 'nothing'
        : (receivesSomething ? 'something' : 'unknown');
    const reason = warningKinds.length > 0
        ? warningKinds
        : (fills === 0n ? ['below_price'] : (fills === null ? ['price_unknown'] : []));
    return {
        dispenser: String(row.action_index ?? ''),
        state: 'open',
        received: outcome,
        reason,
        token: receivesSomething ? String(row.give_tick || '').trim().toUpperCase() : null,
        amount: receivesSomething
            ? (row.give_ownership
                ? 'ownership'
                : multiplyAmounts(String(row.give_amount || ''), fills.toString()))
            : null,
        fills: receivesSomething ? fills.toString() : null,
        allowed: warningKinds.length === 0,
        priceKnown: warningKinds.length === 0 ? priceKnown : null,
    };
}

/**
 * The review-screen copy for a Send whose destination runs open dispensers,
 * or null when it runs none.
 *
 * @param {{ dispensers: DispenserAtDestination[], payer?: string | null, amount: string,
 *   fiatRateFor?: (fiatCode: string) => string | number | null }} params
 * @returns {{ summary: string, warnings: string[] } | null}
 */
export function dispenserDestinationNotice({
    dispensers, payer, amount, fiatRateFor, ownDestination = false,
}) {
    if (!Array.isArray(dispensers) || dispensers.length === 0) return null;
    const open = dispensers.filter((d) => !d?.terminal);
    const partialTerminal = dispensers.filter((d) => d?.terminal && d.partialTerminal);
    const empty = dispensers.filter((d) => d?.terminal === 'empty' && !d.partialTerminal);
    const closed = dispensers.filter((d) => d?.terminal === 'closed' && !d.partialTerminal);
    const partialChanges = partialTerminal.map((d) => ({
        dispenser: String(d.row?.action_index ?? ''),
        state: d.terminal,
    }));
    const partialChangeText = partialTerminal.slice(0, 3).map((d) => {
        const id = `#${safeText(d.row?.action_index)}`;
        return d.terminal === 'empty'
            ? t('send.dispenser.namedLowStock', { id }, 'Dispenser {id} has less than one fill left.')
            : t('send.dispenser.namedClosed', { id }, 'Dispenser {id} is closed.');
    });
    if (partialTerminal.length > 3) {
        partialChangeText.push(t('send.dispenser.changedMore', {
            count: partialTerminal.length - 3,
        }, '{count, plural, zero{and # more} one{and # more} two{and # more} few{and # more} many{and # more} other{and # more}}'));
    }
    const emptyText = empty.length > 0
        ? t('send.dispenser.empty', {}, 'This dispenser is empty, so this payment would buy nothing.')
        : null;
    if (open.length === 0 && emptyText) {
        return noticeWithMeaning(
            { summary: emptyText, warnings: [], kind: 'empty' },
            { kind: 'empty' },
        );
    }
    if (open.length === 0 && closed.length > 0 && !ownDestination) {
        return noticeWithMeaning({
            summary: t('send.dispenser.closed', {}, 'The dispenser at this address is closed, so this payment would buy nothing.'),
            warnings: [],
            kind: 'closed',
        }, { kind: 'closed' });
    }
    if (open.length === 0 && partialChangeText.length > 0) {
        const kind = partialTerminal.some((d) => d.terminal === 'empty') ? 'empty' : 'closed';
        return noticeWithMeaning({
            summary: partialChangeText.join(' '),
            warnings: [],
            kind,
        }, { kind: 'changed', dispensers: partialChanges });
    }
    if (open.length === 0) return null;
    const ids = open.map((d) => `#${safeText(d.row.action_index)}`);
    if (open.length === 1) {
        const summary = t('screen.useDispenserDestination.singleSummary', {
                id: ids[0],
                detail: receiveText(open[0], amount),
            }, 'This pays dispenser {id}: {detail}.');
        const findings = refusalFindings(open[0], payer, amount, fiatRateFor);
        return noticeWithMeaning({
            summary,
            warnings: [...findings.map((finding) => finding.text), ...partialChangeText],
            kind: 'open',
        }, {
            kind: 'open',
            dispensers: [dispenserMeaning(open[0], payer, amount, fiatRateFor)],
            changes: partialChanges,
        });
    }
    // One payment can fill several dispensers behind the same address, and
    // how it splits is settled by the indexer, so no estimate is given.
    const summary = t('screen.useDispenserDestination.multipleSummary', {
            count: open.length,
            ids: ids.join(', '),
        }, "This pays the {count} open dispensers at this address ({ids}). One payment can fill more than one of them, so the wallet doesn't estimate what you would receive.");
    const findings = open.map((d) => refusalFindings(d, payer, amount, fiatRateFor));
    return noticeWithMeaning({
        summary,
        warnings: [
            ...open.flatMap((d, i) => findings[i]
                .map((finding) => t('screen.useDispenserDestination.namedWarning', {
                    id: ids[i], warning: finding.text,
                }, 'Dispenser {id}: {warning}'))),
            ...partialChangeText,
        ],
        kind: 'open',
    }, {
        kind: 'open',
        dispensers: open.map((d) => dispenserMeaning(d, payer, amount, fiatRateFor)),
        changes: partialChanges,
    });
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
export function multiDispenserDestinationNotice({
    dispensersByRecipient, payer, amounts, fiatRateFor, ownDestinations = [],
}) {
    const summaries = [];
    const warnings = [];
    const meanings = [];
    const kinds = [];
    (Array.isArray(dispensersByRecipient) ? dispensersByRecipient : []).forEach((dispensers, i) => {
        const notice = dispenserDestinationNotice({
            dispensers, payer, amount: String(amounts?.[i] ?? ''), fiatRateFor,
            ownDestination: Boolean(ownDestinations[i]),
        });
        if (!notice) return;
        const label = t('screen.useDispenserDestination.recipient', { number: i + 1 }, 'Recipient {number}');
        summaries.push(t('screen.useDispenserDestination.recipientSummary', {
            label, summary: notice.summary,
        }, '{label}: {summary}'));
        warnings.push(...notice.warnings.map((warning) => t('screen.useDispenserDestination.recipientWarning', {
            label, warning,
        }, '{label}: {warning}')));
        meanings.push({ label, meaning: notice.meaning });
        kinds.push(notice.kind);
    });
    if (summaries.length === 0) return null;
    const kind = kinds.includes('empty')
        ? 'empty'
        : (kinds.includes('open') ? 'open' : 'closed');
    return noticeWithMeaning(
        { summary: summaries.join(' '), summaries, warnings, kind },
        { kind, recipients: meanings },
    );
}

export function dispenserNoticeSignature(notice) {
    if (!notice) return '';
    if (notice.meaning) return JSON.stringify(notice.meaning);
    return JSON.stringify({
        summary: notice.summary || '',
        summaries: notice.summaries || [],
        warnings: notice.warnings || [],
        kind: notice.kind || '',
    });
}
