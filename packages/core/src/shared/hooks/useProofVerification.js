// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// useProofVerification (§7/§8). Given the per-address `balances` shape
// Home holds, fan out an SPV proof check for every (address, token) pair
// via `messaging.verifyBalance`, and reduce the per-address verdicts into
// a per-row (`chainId:tick`) verdict the balance list can badge.
//
// Progressive enhancement: the fast balance path renders first; this runs
// after, bounded by a small concurrency pool, and the returned map fills
// in as proofs resolve. Native coins are never verified (not in the state
// SMT). A row is `verified` only if EVERY contributing address verified;
// any `failed` makes the row `failed` (a server that cannot back its own
// number); otherwise `unavailable` (thin replica / pre-commitment), and
// `pending` while proofs are still in flight.
//
// The fan-out runs once per (chain, address, token) set while this hook is
// mounted. Home hands this hook a new `balances` object every refresh, but a
// quantity-only change does not re-run proofs. A changed messaging instance
// does re-run them, so a trust-root or replica change cannot reuse a verdict.
//
// Each verdict also carries the `trust` tier the proof was checked under
// (`pinned` = an out-of-band launch trust root, `explorer` = the explorer
// chose the validator set; see flows/verifyBalances.js). It rides along so a
// badge can say WHICH root a green check rests on without a second round
// trip; it is weakest-wins across the addresses on a row.
//
// The pure pieces (job collection, verdict reduction) are exported and
// unit-tested directly; the hook just wires them to React state + the
// concurrency pool.

import { useEffect, useRef, useState } from 'react';
import { proofReadRetryInfo } from '../../flows/verifyBalances.js';

const POOL = 6;
export const ACTION_PROOF_RETRY_DELAYS_MS = [30_000, 60_000, 120_000];

const waitForActionProofRetry = (delay) => new Promise((resolve) => {
    globalThis.setTimeout(resolve, delay);
});

export async function verifyActionWithRetry(
    verifyAction,
    request,
    wait = waitForActionProofRetry,
    shouldContinue = () => true,
) {
    let result;
    for (let attempt = 0; attempt <= ACTION_PROOF_RETRY_DELAYS_MS.length; attempt += 1) {
        try {
            result = await verifyAction(request);
        } catch (error) {
            const retryInfo = proofReadRetryInfo(error);
            result = {
                status: 'unavailable',
                reason: error?.message ? String(error.message) : String(error),
                ...(retryInfo.retryable ? { retryable: true } : {}),
                ...(retryInfo.retryAfterMs !== null ? { retryAfterMs: retryInfo.retryAfterMs } : {}),
            };
        }
        const retryInfo = proofReadRetryInfo(result);
        const quorumMiss = result?.reason === 'CHECKPOINT_QUORUM_FAILED';
        const transientRead = result?.status !== 'failed' && retryInfo.retryable;
        const retry = (quorumMiss || transientRead)
            && attempt < ACTION_PROOF_RETRY_DELAYS_MS.length;
        if (!retry) return result;
        const ladderDelay = ACTION_PROOF_RETRY_DELAYS_MS[attempt];
        const delay = retryInfo.retryAfterMs === null
            ? ladderDelay
            : Math.min(ladderDelay, retryInfo.retryAfterMs);
        await wait(delay);
        if (!shouldContinue()) return result;
    }
    return result;
}

/**
 * Collect one verification job per (chainId, address, token tick) from the
 * per-address balances shape. Only token rows are provable; the native coin
 * is intentionally skipped (it is not in the state SMT).
 *
 * @param {Record<string, Array<{ address: string, balances?: { tokens?: Array<{ tick?: string, quantity?: string | number }> } }>> | null} balances
 * @returns {Array<{ chainId: string, address: string, tick: string, key: string }>}
 */
export function collectBalanceJobs(balances) {
    const jobs = [];
    const seen = new Set();
    if (!balances || typeof balances !== 'object') return jobs;
    for (const [chainId, entries] of Object.entries(balances)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
            const toks = entry?.balances?.tokens;
            if (!Array.isArray(toks)) continue;
            for (const t of toks) {
                if (!t || typeof t.tick !== 'string' || !t.tick) continue;
                const identity = JSON.stringify([chainId, entry.address, t.tick]);
                if (seen.has(identity)) continue;
                seen.add(identity);
                jobs.push({
                    chainId,
                    address: entry.address,
                    tick: t.tick,
                    key: `${chainId}:${t.tick}`,
                });
            }
        }
    }
    return jobs;
}

/**
 * Collapse the per-address `balances` shape to a stable signature of the
 * proof jobs it produces: the sorted chain/address/tick keys, joined
 * by '|'. Two structurally equal `balances` objects (even under a new object
 * identity, as Home hands down every poll) yield the same string, so a
 * `useEffect` keyed on this instead of on `balances` itself does not re-fire
 * on a poll that changed nothing. Quantity is deliberately excluded per C29:
 * the badge proves checkpoint backing for the pair, not the displayed amount.
 *
 * @param {Record<string, Array<{ address: string, balances?: { tokens?: Array<{ tick?: string, quantity?: string | number }> } }>> | null} balances
 * @returns {string}
 */
export function proofJobsSignature(balances) {
    const jobs = collectBalanceJobs(balances);
    if (jobs.length === 0) return '';
    return jobs
        .map((j) => JSON.stringify([j.chainId, j.address, j.tick]))
        .sort()
        .join('|');
}

/**
 * Reduce a per-row trust tier. A row spans several addresses, so it may only
 * claim the pinned trust root if EVERY settled address verified against one;
 * one address that fell through to the explorer's validator set decides the
 * whole row. Addresses on a row share a chain and therefore a coin, so in
 * practice they agree; the weakest-wins rule is what makes that an assumption
 * the badge does not depend on.
 *
 * @param {{ done: number, pinned: number }} a
 * @returns {'pinned' | 'explorer'}
 */
export function reduceBalanceTrust(a) {
    return a.done > 0 && a.pinned === a.done ? 'pinned' : 'explorer';
}

/**
 * Reduce a per-row tally into a single verdict. Any failed address fails the
 * row; while proofs are still outstanding it is pending; otherwise it is
 * verified only when every address verified, else unavailable.
 *
 * @param {{ total: number, done: number, failed: number, verified: number }} a
 * @returns {'verified' | 'failed' | 'unavailable' | 'pending'}
 */
export function reduceBalanceVerdict(a) {
    if (a.failed > 0) return 'failed';
    if (a.done < a.total) return 'pending';
    return a.verified === a.total ? 'verified' : 'unavailable';
}

/**
 * @param {object} params
 * @param {{ verifyBalance?: (req: { chainId: string, address: string, tick: string }) => Promise<{ status: string, reason: string | null, trust?: string }> }} params.messaging
 * @param {Record<string, Array<{ address: string, balances?: { tokens?: Array<{ tick?: string, quantity?: string | number }> } }>> | null} params.balances
 * @param {boolean} params.enabled
 * @returns {Record<string, { status: 'verified' | 'failed' | 'unavailable' | 'pending', reason: string | null, trust: 'pinned' | 'explorer' }>}
 */
export function useProofVerification({ messaging, balances, enabled }) {
    const [verifyMap, setVerifyMap] = useState(/** @type {Record<string, any>} */ ({}));
    const sessionRef = useRef(/** @type {{ messaging: any, verified: Map<string, any> }} */ ({
        messaging: null,
        verified: new Map(),
    }));
    const sig = proofJobsSignature(balances);

    useEffect(() => {
        if (!enabled || !balances || typeof messaging?.verifyBalance !== 'function') {
            setVerifyMap({});
            return undefined;
        }
        const jobs = collectBalanceJobs(balances);
        if (jobs.length === 0) {
            setVerifyMap({});
            return undefined;
        }

        let cancelled = false;
        if (sessionRef.current.messaging !== messaging) {
            sessionRef.current = { messaging, verified: new Map() };
        }
        const settled = sessionRef.current.verified;
        const todo = [];
        // Seed every row, folding successful checks from this mount before new work starts.
        const agg = new Map(); // key -> { total, done, failed, verified, pinned, lastReason }
        for (const j of jobs) {
            const a = agg.get(j.key) || { total: 0, done: 0, failed: 0, verified: 0, pinned: 0, lastReason: null };
            a.total += 1;
            agg.set(j.key, a);
        }
        for (const j of jobs) {
            const identity = JSON.stringify([j.chainId, j.address, j.tick]);
            const kept = settled.get(identity);
            if (!kept) {
                todo.push({ ...j, identity });
                continue;
            }
            const a = agg.get(j.key);
            a.done += 1;
            a.verified += 1;
            if (kept.trust === 'pinned') a.pinned += 1;
        }
        const seed = {};
        for (const [key, a] of agg) {
            seed[key] = {
                status: reduceBalanceVerdict(a),
                reason: null,
                trust: reduceBalanceTrust(a),
            };
        }
        setVerifyMap(seed);

        let cursor = 0;
        const worker = async () => {
            while (!cancelled && cursor < todo.length) {
                const j = todo[cursor++];
                let res;
                try {
                    res = await messaging.verifyBalance({ chainId: j.chainId, address: j.address, tick: j.tick });
                } catch (e) {
                    res = { status: 'unavailable', reason: e && e.message ? String(e.message) : 'verify failed' };
                }
                if (res?.status === 'verified') {
                    settled.set(j.identity, {
                        status: 'verified',
                        reason: null,
                        trust: res.trust === 'pinned' ? 'pinned' : 'explorer',
                    });
                }
                if (cancelled) return;
                const a = agg.get(j.key);
                a.done += 1;
                if (res && res.trust === 'pinned') a.pinned += 1;
                if (res && res.status === 'failed') a.failed += 1;
                else if (res && res.status === 'verified') a.verified += 1;
                else if (res && res.reason) a.lastReason = res.reason;
                const status = reduceBalanceVerdict(a);
                setVerifyMap((prev) => ({
                    ...prev,
                    [j.key]: {
                        status,
                        reason: status === 'verified' || status === 'pending' ? null : a.lastReason,
                        trust: reduceBalanceTrust(a),
                    },
                }));
            }
        };

        // A task boundary keeps proof traffic behind the first committed balance
        // render. The worker pool bounds the explorer fan-out.
        const startTimer = todo.length > 0 ? globalThis.setTimeout(() => {
            const pool = Math.min(POOL, todo.length);
            Promise.all(Array.from({ length: pool }, () => worker()))
                .catch(() => { /* per-job errors already folded in */ });
        }, 0) : null;

        return () => {
            cancelled = true;
            if (startTimer !== null) globalThis.clearTimeout(startTimer);
        };
    // `sig` captures the set of (chain, address, tick) jobs; `balances`
    // identity changes on every poll (Home hands down a new object every
    // balance refresh) but its job set, and thus the work, does
    // not. Reading `balances` here still recomputes the jobs for the render
    // that produced this `sig`, so the two never disagree.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [messaging, enabled, sig]);

    return verifyMap;
}

/**
 * Verify a list of actions against quorum-signed checkpoints via
 * `messaging.verifyAction`, keyed by each item's `key`. Used by the
 * History timeline (one item per visible, checkpointable entry). Re-runs
 * only when the SET of keys changes (a stable signature dep), not on every
 * filter-driven array re-create. An action whose block is not yet
 * checkpointed resolves to `unavailable` (reason `NOT_YET_CHECKPOINTED`).
 *
 * @param {object} params
 * @param {{ verifyAction?: (req: { chainId: string, actionIndex: string | number }) => Promise<{ status: string, reason: string | null, trust?: string }> }} params.messaging
 * @param {Array<{ key: string, chainId: string, actionIndex: string | number }>} params.items
 * @param {boolean} params.enabled
 * @returns {Record<string, { status: 'verified' | 'failed' | 'unavailable' | 'pending', reason: string | null, trust: 'pinned' | 'explorer' }>}
 */
export function useActionProofVerification({ messaging, items, enabled }) {
    const [verifyMap, setVerifyMap] = useState(/** @type {Record<string, any>} */ ({}));
    // Verdicts that settled as verified or failed stay for the life of the
    // hook, so a list that grows by one page checks only the new rows rather
    // than every row again. An unavailable verdict is not kept: the block may
    // be checkpointed by the next pass.
    const settledRef = useRef(/** @type {Map<string, any>} */ (new Map()));
    const list = Array.isArray(items) ? items : [];
    const sig = list.map((i) => i.key).sort().join('|');

    useEffect(() => {
        if (!enabled || typeof messaging?.verifyAction !== 'function' || list.length === 0) {
            setVerifyMap({});
            return undefined;
        }
        let cancelled = false;
        const retryTimers = new Map();
        const waitForRetry = (delay) => new Promise((resolve) => {
            const timer = globalThis.setTimeout(() => {
                retryTimers.delete(timer);
                resolve();
            }, delay);
            retryTimers.set(timer, resolve);
        });
        const settled = settledRef.current;
        const seed = {};
        const todo = [];
        for (const it of list) {
            const kept = settled.get(it.key);
            if (kept) {
                seed[it.key] = kept;
            } else {
                seed[it.key] = { status: 'pending', reason: null, trust: 'explorer' };
                todo.push(it);
            }
        }
        setVerifyMap(seed);

        let cursor = 0;
        const worker = async () => {
            while (!cancelled && cursor < todo.length) {
                const it = todo[cursor++];
                let res;
                try {
                    res = await verifyActionWithRetry(
                        messaging.verifyAction.bind(messaging),
                        { chainId: it.chainId, actionIndex: it.actionIndex },
                        waitForRetry,
                        () => !cancelled,
                    );
                } catch (e) {
                    res = { status: 'unavailable', reason: e && e.message ? String(e.message) : 'verify failed' };
                }
                if (cancelled) return;
                const status = res && res.status ? res.status : 'unavailable';
                const verdict = {
                    status,
                    reason: status === 'verified' ? null : (res && res.reason) || null,
                    trust: res && res.trust === 'pinned' ? 'pinned' : 'explorer',
                };
                if (status === 'verified' || status === 'failed') settled.set(it.key, verdict);
                setVerifyMap((prev) => ({ ...prev, [it.key]: verdict }));
            }
        };

        const pool = Math.min(POOL, todo.length);
        Promise.all(Array.from({ length: pool }, () => worker())).catch(() => { /* per-job errors already folded in */ });

        return () => {
            cancelled = true;
            for (const [timer, resolve] of retryTimers) {
                globalThis.clearTimeout(timer);
                resolve();
            }
            retryTimers.clear();
        };
    // `sig` captures the set of keys; `list` identity changes on every
    // filter render but its contents (and thus the work) do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [messaging, enabled, sig]);

    return verifyMap;
}
