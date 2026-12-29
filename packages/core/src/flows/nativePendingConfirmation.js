// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A plain native-coin payment never becomes an XChain action, so none of the
// feeds that retire our own PendingTx records can ever see it: the explorer's
// address history, its decoded mempool and the NEW_ACTION events are all
// action-only. Left alone, every native send the wallet makes sits at
// "pending" until the 180s window expires and then reads "not seen by
// network" for good, while the coins moved days ago.
//
// The confirmation source for a plain transfer is the coin's own UTXO set,
// which the wallet already reads through the encoder for input liveness. The
// tracker serves each output with the transaction that created it and its
// confirmation count, and it withholds an output the mempool is spending. So
// a transaction we sent is on the network once one of its outputs shows up
// against the recipient or ourselves with zero confirmations, and it is in a
// block once that count reaches one. That is a positive fact about the
// transaction itself, where "our inputs are gone" would also be true of a
// replacement or a double-spend and could retire the wrong record.
//
// An output only exists while it is unspent, and both outputs of a send are
// spent in the ordinary course of using the wallet. Past that point the UTXO
// set has nothing to say, so a record the outputs cannot settle and that is
// older than the pending window gets three further, equally positive, checks:
//
//   - The encoder's tracker index, looked up by the exact transaction hash.
//     This reaches every confirmed transaction, including a plain transfer
//     whose outputs have since been spent.
//   - The explorer's transaction record. The service writes that row for a
//     transaction it decoded before it judges the action, so a rejected
//     action still answers with its block.
//   - A confirmed transaction of ours that SPENDS one of its outputs. The
//     spend is in a block, so the parent it names is in a block at or before
//     it. Read off the records already in the vault, at no network cost, and
//     it covers the common shape of the problem: the change (and, for a send
//     between our own addresses, the payment) is spent by a later send.
//
// A two-part send is confirmed by its reveal, so a record still named by its
// commit is asked about under both hashes: the commit's block only marks the
// commit as mined, and the record stays pending until the reveal has a block.
//
// Nothing here retires a record on a silence. A tracker that refuses, an
// explorer that errors or answers with no block, and a hash no sibling spends
// all leave the record exactly as it was.

import { markPendingTxIndexed, markPendingTxMempoolSeen } from '../notifications/pendingTxBridge.js';
import { isLivePendingStatus, NETWORK_SEEN_WINDOW_MS } from '../shared/utils/pendingHistory.js';
import { tickerForCoin } from '../registry/coinTicker.js';
import { parseRawTx } from '../signers/verifySignedTx.js';
import { awaitedRevealOf } from './twoPartConfirmation.js';
import { probeTxInclusion, utxoListOf } from './txInclusionProbe.js';

/**
 * @typedef {{ txid?: string, confirmations?: number | string, height?: number | string }} TrackerUtxo
 * @typedef {'confirmed' | 'seen' | 'unknown'} NativeVerdict
 */

/**
 * How long a record may sit unresolved before the hash lookups run. The
 * same window after which History stops calling the record healthy: a
 * lookup before that would fire on every young send for nothing, and one
 * after it is what keeps a settled transaction from being called lost.
 */
export const INCLUSION_PROBE_AFTER_MS = NETWORK_SEEN_WINDOW_MS;

/**
 * How long one negative lookup stands before the same hash is asked again.
 * History reads every 20s while open, so an unknown hash is asked about
 * once per interval, not once per read.
 */
export const INCLUSION_PROBE_INTERVAL_MS = 5 * 60 * 1000;

/** When each hash was last probed, ms; shared across reads in one host. */
const lastProbedAt = new Map();

/** @param {unknown} v */
const lower = (v) => String(v || '').trim().toLowerCase();

/**
 * Is this record a native-coin send the action feeds cannot retire?
 *
 * The record's `tick` is the ticker the SEND moved; when it is the chain's
 * own coin the transaction carried no OP_RETURN and no feed will ever name
 * it. The descriptor names the coin (`litecoin`) while the record carries
 * the ticker (`LTC`), so the comparison goes through the same map
 * `isBareNativePayment` consults to call the send plain in the first
 * place. Pre-broadcast and terminal statuses are excluded the same way
 * History excludes them.
 *
 * @param {{ status?: string, txid?: string | null, tick?: string | null } | null | undefined} record
 * @param {{ coin?: string } | null | undefined} descriptor
 */
export function isNativePendingTx(record, descriptor) {
    if (!record || !record.txid) return false;
    if (!isLivePendingStatus(record.status)) return false;
    if (!descriptor?.coin) return false;
    const nativeTicker = tickerForCoin(descriptor.coin);
    return Boolean(nativeTicker) && String(record.tick || '').trim().toUpperCase() === nativeTicker;
}

/**
 * What the UTXO sets say about one transaction.
 *
 * `utxosByAddress` carries only the addresses that ANSWERED, exactly as the
 * input-liveness check requires: an address that threw or timed out is absent
 * rather than present-and-empty, so a tracker outage reads as `unknown` and
 * never as evidence. The deepest confirmation count wins because one address
 * can hold the transaction in both stores during the tracker's post-mine
 * cleanup window. `blockIndex` is the height the tracker serves beside a
 * confirmed output, null when it served none.
 *
 * @param {object} args
 * @param {string} args.txid
 * @param {Record<string, TrackerUtxo[]>} args.utxosByAddress
 * @returns {{ verdict: NativeVerdict, confirmations: number | null, blockIndex: number | null }}
 */
export function nativeSendVerdict({ txid, utxosByAddress }) {
    const wanted = lower(txid);
    if (!wanted) return { verdict: 'unknown', confirmations: null, blockIndex: null };
    let deepest = null;
    let blockIndex = null;
    for (const list of Object.values(utxosByAddress || {})) {
        for (const u of Array.isArray(list) ? list : []) {
            if (!u || lower(u.txid) !== wanted) continue;
            const c = Number(u.confirmations);
            if (!Number.isFinite(c) || c < 0) continue;
            if (deepest == null || c > deepest) {
                deepest = c;
                const h = Number(u.height);
                blockIndex = c >= 1 && Number.isInteger(h) && h > 0 ? h : null;
            }
        }
    }
    if (deepest == null) return { verdict: 'unknown', confirmations: null, blockIndex: null };
    return { verdict: deepest >= 1 ? 'confirmed' : 'seen', confirmations: deepest, blockIndex };
}

export { utxoListOf };

/**
 * The transactions among `txids` that a confirmed record in `siblings`
 * spends an output of. A record is confirmed evidence once its status is
 * `indexed`: every path that writes that status has a block behind it.
 * Only the signed hex is read, and a record without one, or with one that
 * does not parse, contributes nothing.
 *
 * @param {object} args
 * @param {Iterable<string>} args.txids
 * @param {Array<{ status?: string, txHex?: string | null, txid?: string | null }>} args.siblings
 * @returns {Set<string>}  lowercased txids proven by a confirmed spend
 */
export function spentByConfirmedSibling({ txids, siblings }) {
    const wanted = new Set([...txids].map(lower).filter(Boolean));
    const proven = new Set();
    if (wanted.size === 0) return proven;
    for (const s of Array.isArray(siblings) ? siblings : []) {
        if (!s || s.status !== 'indexed' || typeof s.txHex !== 'string' || !s.txHex) continue;
        // A record cannot vouch for itself, whatever its hex says.
        const own = lower(s.txid);
        let inputs;
        try {
            ({ inputs } = parseRawTx(s.txHex));
        } catch {
            continue;
        }
        for (const i of inputs) {
            const parent = lower(i.prevTxHash);
            if (parent !== own && wanted.has(parent)) proven.add(parent);
        }
    }
    return proven;
}

/** @param {{ broadcastAt?: string | null, createdAt?: string | null }} r */
function sentAtMs(r) {
    for (const iso of [r.broadcastAt, r.createdAt]) {
        const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
        if (Number.isFinite(ms)) return ms;
    }
    return null;
}

/**
 * Reconcile this address's live sends against what the chain can prove
 * about them, writing what it proves onto the records: a sighting stamps
 * `mempoolSeenAt` (first one wins, as the WS path does) and a block retires
 * the record to `indexed`, marked as chain-confirmed so History keeps
 * showing it. Runs on History's own beat, from the host handler that lists
 * the records, so the row that was stuck is the row that gets corrected
 * while the user is looking at it.
 *
 * Native sends go to the tracker first: it asks about the recipient and
 * about ourselves, since the recipient's output is the one that exists for
 * every send and our own address covers a self-send and an un-rotated change
 * output. A rotated change output lands on an internal address this record
 * does not name, which is why the recipient comes first. Each address is
 * fetched once per call however many records name it.
 *
 * What the outputs leave unresolved, and every action-carrying record, is
 * then checked past the pending window: first by exact hash against the
 * encoder's tracker index, then against the explorer, and finally against
 * the vault's own confirmed records for a spend of one of its outputs. Each
 * network lookup runs at most once per `INCLUSION_PROBE_INTERVAL_MS`.
 *
 * Best-effort throughout: a tracker that is lagging, halted or unreachable
 * makes the encoder refuse the fetch, an explorer that errors answers
 * nothing, and either leaves every verdict `unknown` and every record
 * untouched.
 *
 * @param {object} args
 * @param {import('../storage/Vault.js').Vault} args.vault
 * @param {{ get: (chainId: string) => any }} args.sdkRegistry
 * @param {{ get?: (chainId: string) => any } | null | undefined} args.chainRegistry
 * @param {string} args.chainId
 * @param {string} [args.address]   only records sent FROM this address; all of the chain's when absent
 * @param {{ now?: () => string, probeAfterMs?: number, probeIntervalMs?: number, probeMemo?: Map<string, number> }} [args.opts]
 *        `now` is the ISO-timestamp source the stamps and the age gate share
 * @returns {Promise<{ seenNow: Set<string>, confirmed: Set<string>, replaced: Set<string> }>}  lowercased txids;
 *          `replaced` names native sends another transaction spent the coins of
 */
export async function reconcileNativePendingTxs({ vault, sdkRegistry, chainRegistry, chainId, address, opts = {} }) {
    const seenNow = new Set();
    const confirmed = new Set();
    const replaced = new Set();
    if (!vault || !chainId) return { seenNow, confirmed, replaced };
    const descriptor = chainRegistry?.get?.(chainId) || null;
    if (!descriptor?.coin) return { seenNow, confirmed, replaced };

    const wanted = address ? lower(address) : null;
    const all = await vault.pendingTxs.list();
    /** Every record of this chain, whatever its address or status: the child check reads them all. */
    const chainRecords = [];
    const natives = [];
    const actions = [];
    for (const r of Array.isArray(all) ? all : []) {
        if (!r || r.chain !== descriptor.coin || r.network !== descriptor.networkKind) continue;
        chainRecords.push(r);
        if (!r.txid || !isLivePendingStatus(r.status)) continue;
        if (wanted && lower(r.fromAddress) !== wanted) continue;
        if (isNativePendingTx(r, descriptor) && !awaitedRevealOf(r)) natives.push(r);
        else actions.push(r);
    }
    if (natives.length === 0 && actions.length === 0) return { seenNow, confirmed, replaced };

    const sdk = sdkRegistry?.get?.(chainId) || null;
    const nowIso = typeof opts.now === 'function' ? opts.now() : new Date().toISOString();
    const parsedNow = Date.parse(nowIso);
    const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
    const stampOpts = { now: () => nowIso };

    /** @type {Array<{ txid: string, fromAddress?: string, toAddress?: string | null }>} */
    const unresolved = [];

    const encoder = sdk?.encoder;
    /** @type {Record<string, TrackerUtxo[]>} */
    const utxosByAddress = {};
    if (natives.length > 0 && encoder && typeof encoder.getUTXOs === 'function') {
        const addresses = new Set();
        for (const r of natives) {
            if (r.toAddress) addresses.add(String(r.toAddress));
            if (r.fromAddress) addresses.add(String(r.fromAddress));
        }
        await Promise.all([...addresses].map(async (addr) => {
            try {
                const list = utxoListOf(await encoder.getUTXOs(addr));
                if (list) utxosByAddress[addr] = list;
            } catch { /* absent => unknown, never a verdict */ }
        }));

        for (const r of natives) {
            const { verdict, blockIndex } = nativeSendVerdict({ txid: r.txid, utxosByAddress });
            const key = lower(r.txid);
            if (verdict === 'confirmed') {
                await markPendingTxIndexed(vault, r.txid, { ...stampOpts, inclusion: { blockIndex } });
                confirmed.add(key);
            } else if (verdict === 'seen') {
                await markPendingTxMempoolSeen(vault, r.txid, stampOpts);
                seenNow.add(key);
            } else {
                unresolved.push(r);
            }
        }
    } else {
        unresolved.push(...natives);
    }
    unresolved.push(...actions);

    // Past the window only: a young record is still the feeds' or the
    // outputs' to settle, and asking about it would cost a lookup per send.
    const probeAfterMs = Number(opts.probeAfterMs) >= 0 ? Number(opts.probeAfterMs) : INCLUSION_PROBE_AFTER_MS;
    const aged = unresolved.filter((r) => {
        const sent = sentAtMs(r);
        return sent != null && nowMs - sent >= probeAfterMs;
    });
    if (aged.length === 0) return { seenNow, confirmed, replaced };

    const memo = opts.probeMemo instanceof Map ? opts.probeMemo : lastProbedAt;
    const intervalMs = Number(opts.probeIntervalMs) >= 0 ? Number(opts.probeIntervalMs) : INCLUSION_PROBE_INTERVAL_MS;
    const agedByKey = new Map();
    const commitKeys = new Set();
    for (const r of aged) {
        const reveal = awaitedRevealOf(r);
        if (reveal) agedByKey.set(reveal.txid, r);
        if (reveal && r.commitConfirmed === true) continue;
        if (reveal) commitKeys.add(lower(r.txid));
        agedByKey.set(lower(r.txid), r);
    }
    const minedCommits = new Set();
    // Retire the record a hash proves; a commit's hash only stamps its record.
    const settle = async (key, inclusion) => {
        const own = agedByKey.get(key)?.txid;
        await markPendingTxIndexed(vault, lower(own) === key ? own : key, { ...stampOpts, inclusion });
        (commitKeys.has(key) ? minedCommits : confirmed).add(key);
        memo.delete(key);
    };
    const canProbe = typeof sdk?.encoder?.getTxBlock === 'function' || typeof sdk?.getTransaction === 'function';
    const due = canProbe ? [...agedByKey.keys()].filter((key) => {
        const last = memo.get(key);
        return last == null || nowMs - last >= intervalMs;
    }) : [];

    const inBlock = await probeTxInclusion({ sdk, txids: due });
    for (const [key, hit] of inBlock) {
        await settle(key, hit.actionRecorded ? undefined : { blockIndex: hit.blockIndex });
    }

    // The records the outputs settled a moment ago are in-memory copies
    // still reading `broadcast`; they count as the confirmed evidence they
    // now are, so a send whose change they spent retires in this same pass.
    const unincluded = [...agedByKey.keys()].filter((key) => !confirmed.has(key) && !minedCommits.has(key));
    const holdsMinedCommit = (s) => {
        if (s.commitConfirmed !== true && !minedCommits.has(lower(s.txid))) return false;
        const reveal = awaitedRevealOf(s);
        return reveal !== null && reveal.txHex !== s.txHex;
    };
    const siblings = chainRecords.map((s) => (
        confirmed.has(lower(s.txid)) || holdsMinedCommit(s) ? { ...s, status: 'indexed' } : s
    ));
    const byChild = spentByConfirmedSibling({ txids: unincluded, siblings });
    for (const key of unincluded) {
        if (!byChild.has(key)) continue;
        await settle(key, { blockIndex: null });
    }

    for (const key of due) {
        if (!confirmed.has(key) && !minedCommits.has(key)) memo.set(key, nowMs);
    }

    // A native send that no output, mempool or block shows, and whose own
    // coins are gone from the sender's unspent outputs, is spent around:
    // another transaction holds those coins, so this one can never confirm.
    // Every aged hash here misses an inclusion lookup, at this read or one
    // interval before it.
    if (canProbe) {
        for (const r of natives) {
            const key = lower(r.txid);
            if (!agedByKey.has(key) || confirmed.has(key)) continue;
            if (inputsSpentElsewhere(r, utxosByAddress)) replaced.add(key);
        }
    }
    return { seenNow, confirmed, replaced };
}

/**
 * Has a coin this record's signed transaction spends left the sender's
 * unspent outputs? Only a tracker list this read holds counts, and a record
 * without parseable signed bytes says nothing.
 *
 * @param {{ fromAddress?: string, txHex?: string | null }} record
 * @param {Record<string, TrackerUtxo[]>} utxosByAddress
 */
function inputsSpentElsewhere(record, utxosByAddress) {
    const own = utxosByAddress[String(record.fromAddress || '')];
    if (!Array.isArray(own) || typeof record.txHex !== 'string' || !record.txHex) return false;
    let inputs;
    try {
        ({ inputs } = parseRawTx(record.txHex));
    } catch {
        return false;
    }
    if (!Array.isArray(inputs) || inputs.length === 0) return false;
    const unspent = new Set(own.map((u) => `${lower(u.txid)}:${Number(/** @type {any} */ (u).vout)}`));
    return inputs.some((i) => !unspent.has(`${lower(i.prevTxHash)}:${Number(i.prevTxIndex)}`));
}
