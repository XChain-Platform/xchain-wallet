// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// "Is this transaction in a block?", asked by hash.
//
// The encoder's tracker index answers that question for every transaction,
// including a plain coin transfer. Older encoders and an index that has not
// caught up may answer nothing, so the explorer transaction record remains a
// fallback for decoded actions.
//
// Only a positive fact is ever returned. A transport error, a 404, a stale
// or misconfigured coin and an empty record all collapse to "no answer",
// because a caller that retires a record on this must never do so on a
// silence.

/**
 * @typedef {object} TxInclusion
 * @property {number} blockIndex
 * @property {boolean} actionRecorded  the service holds a valid action for
 *           it, so its own feed lists the transaction and a caller need not
 *           keep a record of its own to stand in for one
 */

/** How many hash lookups run at once; History reads batch a handful of records. */
const PROBE_CONCURRENCY = 4;

/** @param {unknown} v */
const lower = (v) => String(v || '').trim().toLowerCase();

/**
 * The inclusion fact out of an encoder block reply or explorer transaction
 * reply, in either shape the clients surface (the bare record or
 * `{ data: record }`).
 *
 * @param {unknown} res
 * @returns {TxInclusion | null}  null when no block is named
 */
export function inclusionOf(res) {
    const raw = /** @type {any} */ (res);
    if (!raw || typeof raw !== 'object') return null;
    const data = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
    const block = Number(data.block_height ?? data.block_index ?? data.blockIndex);
    if (!Number.isInteger(block) || block <= 0) return null;
    const actions = Array.isArray(data.actions) ? data.actions : [];
    const actionRecorded = actions.some((a) => a && String(a.status || '').toLowerCase() === 'valid');
    return { blockIndex: block, actionRecorded };
}

/** @param {unknown} res  the bare record or `{ data: record }` */
function recordOf(res) {
    const raw = /** @type {any} */ (res);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
}

const REFUSED_STATUS = /^(invalid|refused)\b/i;

/**
 * The action indexes an explorer transaction reply lists once the indexer
 * has parsed the block. The status on each listed action is only a summary
 * (a SEND reports its first leg's), so a caller reads each action by index
 * for the per-leg verdict.
 *
 * @param {unknown} res  the bare record or `{ data: record }`
 * @returns {number[] | null}  null until at least one action is listed and
 *          every listed action carries its index
 */
export function indexedActionsOf(res) {
    const data = recordOf(res);
    if (!data || data.pending === true) return null;
    const actions = Array.isArray(data.actions) ? data.actions : [];
    if (actions.length === 0) return null;
    // A decoded but unindexed action is listed with a null index.
    const raw = actions.map((action) => action?.action_index);
    if (raw.some((value) => value === null || value === undefined || String(value).trim() === '')) {
        return null;
    }
    const indexes = raw.map(Number);
    return indexes.every((index) => Number.isSafeInteger(index) && index >= 0) ? indexes : null;
}

/**
 * The indexer's verdict on a SEND batch, from the explorer action record of
 * each action its carrier holds. The indexer settles every SEND leg on its
 * own and records a refused leg as `invalid: ...`, so one refused leg fails
 * the batch whatever the first leg says; a SEND refused whole (over the leg
 * cap) is recorded as a single refused leg. The batch is valid only when
 * every recorded leg is valid. The indexer merges legs that share a
 * destination and tick before recording them, so a batch can record fewer
 * legs than it planned, never more.
 *
 * @param {unknown[]} records  one action reply per action in the carrier
 * @param {number} plannedLegs  the legs the batch planned
 * @returns {{ valid: true, legs: number }
 *   | { valid: false, status: string, legs: number, refusedLegs: number[], credited: number }
 *   | null}  null while a leg has no status or more legs are recorded than
 *          the batch planned
 */
export function sendLegVerdictOf(records, plannedLegs) {
    if (!Array.isArray(records) || records.length === 0) return null;
    const statuses = [];
    for (const record of records) {
        const data = recordOf(record);
        if (!data) return null;
        const legs = Array.isArray(data.sends) && data.sends.length > 0 ? data.sends : [data];
        for (const leg of legs) statuses.push(String(leg?.status ?? '').trim());
    }
    const refusedLegs = [];
    statuses.forEach((status, position) => {
        if (REFUSED_STATUS.test(status)) refusedLegs.push(position);
    });
    if (refusedLegs.length > 0) {
        return {
            valid: false,
            status: statuses[refusedLegs[0]],
            legs: statuses.length,
            refusedLegs,
            credited: statuses.filter((status) => lower(status) === 'valid').length,
        };
    }
    if (!statuses.every((status) => lower(status) === 'valid')) return null;
    if (Number.isSafeInteger(plannedLegs) && plannedLegs > 0 && statuses.length > plannedLegs) {
        return null;
    }
    return { valid: true, legs: statuses.length };
}

/**
 * The UTXO list out of an encoder `get_utxos` reply, in either shape the
 * SDK client documents (`{ utxos: [...] }` today, a bare array on older
 * encoders). Anything else is "did not answer".
 *
 * @param {unknown} res
 * @returns {any[] | null}
 */
export function utxoListOf(res) {
    if (Array.isArray(res)) return res;
    const list = /** @type {any} */ (res)?.utxos;
    return Array.isArray(list) ? list : null;
}

/**
 * Look up each hash once and return the ones a block carries.
 *
 * @param {object} args
 * @param {{ encoder?: { getTxBlock?: (txid: string) => Promise<unknown> }, getTransaction?: (query: string, type: string) => Promise<unknown> } | null | undefined} args.sdk
 * @param {Iterable<string>} args.txids
 * @returns {Promise<Map<string, TxInclusion>>}  keyed by lowercased txid; a
 *          hash with no positive answer is simply absent
 */
export async function probeTxInclusion({ sdk, txids } = {}) {
    /** @type {Map<string, TxInclusion>} */
    const found = new Map();
    // Require a concrete hash collection so caller mistakes do not become network lookups.
    if (txids == null || typeof txids[Symbol.iterator] !== 'function') {
        throw new TypeError('probeTxInclusion: txids must be an iterable of transaction hashes');
    }
    const normalized = [...txids].map(lower);
    // Reject malformed hashes before either service receives a lookup.
    if (normalized.some((txid) => !/^[0-9a-f]{64}$/.test(txid))) {
        throw new TypeError('probeTxInclusion: txids must contain 32-byte hexadecimal transaction hashes');
    }
    const getTxBlock = sdk?.encoder?.getTxBlock;
    const getTransaction = sdk?.getTransaction;
    if (typeof getTxBlock !== 'function' && typeof getTransaction !== 'function') return found;
    const queue = [...new Set(normalized)];
    const worker = async () => {
        for (let txid = queue.shift(); txid !== undefined; txid = queue.shift()) {
            let hit = null;
            if (typeof getTxBlock === 'function') {
                try {
                    hit = inclusionOf(await getTxBlock.call(sdk.encoder, txid));
                } catch { /* fall through */ }
            }
            if (!hit && typeof getTransaction === 'function') {
                try {
                    hit = inclusionOf(await getTransaction.call(sdk, txid, 'tx_hash'));
                } catch { /* no answer is not an answer */ }
            }
            if (hit) found.set(txid, hit);
        }
    };
    await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, queue.length) }, worker));
    return found;
}
