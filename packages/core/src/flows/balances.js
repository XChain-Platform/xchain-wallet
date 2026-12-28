// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Balance / history read helpers (§10.3 wallet consumers). Thin
// wrappers over `sdk.getBalances` / `sdk.getHistory`, plus a wallet-
// scoped aggregator that groups the caller's persisted addresses by
// chain and fetches in parallel.
//
// The aggregator returns partial results: a fetch error on one address
// does NOT fail the whole operation. The per-address entry surfaces
// `error` instead of `balances`, so UIs can render retry affordances
// for the failing rows.
//
// The entry carries the failure TYPED as well as prose: `errorCode` and
// `retryAfterSeconds` are copied off the SDK error next to `error`. Without
// them a UI has to re-parse the sentence the SDK already structured (Home
// read "; retry after N seconds" back out of the message with a regex), and
// the entries cross the messaging boundary, where an Error's own fields do
// not survive. Both are plain JSON values, so they do.

import { explorerCoinCode, tickerForCoin } from '../registry/coinTicker.js';
import { decimalToBaseUnitsRounded } from '../shared/utils/amountFormat.js';
import { importedAddressIdsFor } from './_importedAddressIds.js';
import { completeBalancePages } from './balancePages.js';
import { synthesizeDemoBalances } from './demoFixtures.js';
import { UNCONFIRMED_COMMITTED_STATUSES } from './pendingDeltas.js';
import {
    explorerFreshScope,
    explorerReadFresh,
    explorerReadOnce,
} from '../sdk/explorerRateLimit.js';
import { REPLACEMENT_LOST_ERROR } from './broadcastPermanence.js';
import { updatePendingTx } from './pendingTxFeed.js';
import { inclusionOf, probeTxInclusion } from './txInclusionProbe.js';
import { confirmingTxidOf, rivalsOfReveal } from './twoPartConfirmation.js';
import { markPendingTxIndexed } from '../notifications/pendingTxBridge.js';
import { BALANCE_MAX_AGE_MS, BALANCE_CHECK_INTERVAL_MS } from '../shared/utils/walletDataFreshness.js';

const LIVE_PENDING_STATUSES = new Set(UNCONFIRMED_COMMITTED_STATUSES);

/**
 * Most addresses one batch request may carry.
 *
 * The explorer refuses a longer list with `TOO_MANY_ADDRESSES`, so the ceiling
 * is the route's, not a local taste; a wallet with more addresses on one chain
 * sends several requests rather than one that comes back 400.
 */
export const BALANCES_BATCH_MAX_ADDRESSES = 20;

/** Feature names the unsupported memo records, one per batch route. */
export const BATCH_FEATURE_BALANCES = 'balances';
export const BATCH_FEATURE_COINPAY = 'coinpay';

/**
 * Batch routes an SDK instance has already answered 404 for.
 *
 * An explorer older than the batch endpoints answers the POST with a 404, and
 * re-probing it on every 20s poll would spend one wasted request per chain for
 * as long as the wallet stays open. The memo is keyed by the SDK INSTANCE (a
 * WeakMap) rather than by chain id, so a network switch, which builds a fresh
 * registry, starts probing again: a wallet moved onto an upgraded explorer must
 * not stay pinned to the fallback by a memo the old endpoint earned.
 *
 * It lives beside the balances flow because coinpayQueries.js shares it. One
 * implementation is what keeps the two flows agreeing on which SDK instance is
 * answering, instead of each holding its own idea of "unsupported".
 */
let batchUnsupported = new WeakMap();

/** Record that `sdk` has no `feature` batch route. */
export function rememberBatchUnsupported(sdk, feature) {
    if (!sdk || typeof sdk !== 'object') return;
    const features = batchUnsupported.get(sdk);
    if (features) features.add(feature);
    else batchUnsupported.set(sdk, new Set([feature]));
}

/** Has `sdk` already told us it has no `feature` batch route? */
/**
 * The SDK's two ways of saying "this explorer has no batch route": the typed
 * EXPLORER_BATCH_UNSUPPORTED (an older explorer hands every unknown POST to
 * its JSON-RPC router, which answers an error object at HTTP 200, and the
 * SDK names that shape) and a plain 404 from a deployment that refuses
 * unknown POSTs outright. Anything else is a real failure of a real route.
 */
export function isBatchUnsupportedError(e) {
    return !!e && (e.code === 'EXPLORER_BATCH_UNSUPPORTED' || e.code === 'EXPLORER_HTTP_404');
}

export function isBatchUnsupported(sdk, feature) {
    if (!sdk || typeof sdk !== 'object') return false;
    const features = batchUnsupported.get(sdk);
    return Boolean(features && features.has(feature));
}

/**
 * Is `resp` a batch route's answer at all: an object keyed by address that
 * carries the first address the request named?
 *
 * The SDK applies this same rule at the transport (`EXPLORER_BATCH_UNSUPPORTED`
 * for a 200 without it), but the flows do not only run over the real SDK. The
 * web shell's dev-mock SDK is a Proxy that answers every `get*` name with a
 * function resolving to an empty list, so `typeof sdk.getBalancesBatch` is a
 * function there while the reply is `[]`; without this check every address in
 * the dev shell read "no batch result" and Home rendered no balances at all
 * (the command-palette e2e spec is what caught it). A reply of this shape is
 * "no batch route", remembered and served per address, exactly like the 404.
 * A real batch body that carries the first address but skips a later one is
 * still a per-entry failure, which is what the SDK's rule leaves alone too.
 */
export function isBatchShape(resp, firstAddress) {
    return !!resp && typeof resp === 'object' && !Array.isArray(resp)
        && Object.prototype.hasOwnProperty.call(resp, firstAddress);
}

/**
 * Test hook. A WeakMap cannot be emptied, so the memo is replaced wholesale;
 * without this a test that drives a 404 would leak its verdict into every
 * later test sharing the same SDK stub.
 */
export function _resetBatchSupportMemo() {
    batchUnsupported = new WeakMap();
}

/**
 * Home's balance cadence. Nothing pushes balance changes to the wallet, so
 * an open Home checks every BALANCE_CHECK_INTERVAL_MS and reads again only
 * once its data is BALANCE_MAX_AGE_MS old; a broadcast, an explicit refresh
 * or a switch to a scope with no fresh saved copy reads at once.
 *
 * Exported here, beside the aggregator they gate, because they are the
 * wallet's SUSTAINED request rate against the public endpoints and
 * tools/release/cold-open-profile.mjs reads the same numbers the app uses.
 */
export { BALANCE_MAX_AGE_MS, BALANCE_CHECK_INTERVAL_MS };

/**
 * How often a screen watching this wallet's own unconfirmed transactions
 * (History's pending rows, a pending action's detail) reads again. Only
 * pending watching runs at this rate; settled data follows the age rule above.
 */
// 60 s: BTC blocks are 10 min apart, so pending state changes at most once per block.
export const PENDING_POLL_INTERVAL_MS = 60_000;

// D-6: the explorer `/balances/` endpoint is the XChain TOKEN ledger only; it
// never carries the chain's NATIVE coin (BTC/LTC/DOGE) balance, which lives at
// `/address/` (sourced from the utxo-tracker). The wallet UI (BalanceList /
// HomeTabs) reads `balances.native` and `balances.tokens`, so the aggregator
// below builds BOTH: `native` from `/address/` (getAddress) and `tokens` from
// `/balances/` (getBalances). Without this a funded wallet shows "No coins yet".

// `/address/` returns confirmed and pending as separate decimal strings.
// Preserve that distinction while converting both to base-unit integer strings
// at 8-decimal native scale, BigInt-exact. `quantity` is confirmed minus immature
// coinbase and remains the only amount spendability and fiat calculations consume.
function nativeFromAddress(addrResp, nativeTicker) {
    const balances = addrResp && addrResp.balances;
    const confirmed = atomicFromHumanAmount(balances?.confirmed, 8);
    if (confirmed == null || !nativeTicker) return null;
    const pending = balances?.pending == null || !isExactNonnegativeDecimal(balances.pending)
        ? null
        : atomicFromHumanAmount(balances.pending, 8);
    const parsedImmature = balances?.immature == null || !isExactNonnegativeDecimal(balances.immature)
        ? null
        : atomicFromHumanAmount(balances.immature, 8);
    const immature = parsedImmature == null ? 0n : BigInt(parsedImmature);
    const spendable = BigInt(confirmed) > immature ? BigInt(confirmed) - immature : 0n;
    const outgoing = pendingOutgoingAtomic(balances?.pending);
    return {
        tick: nativeTicker,
        quantity: spendable.toString(),
        divisibility: 8,
        ...(pending == null ? {} : { pendingQuantity: pending }),
        ...(immature === 0n ? {} : { immatureQuantity: immature.toString() }),
        ...(outgoing == null ? {} : { pendingOutgoingQuantity: outgoing }),
    };
}

// The tracker's `pending` is a signed net: a confirmed coin the mempool is
// spending leaves `confirmed` untouched and takes its value off `pending`.
// A negative figure is therefore coins already on their way out, in atomic
// units, or null when the net is not negative or not an exact decimal string.
// It is a net, so incoming coins in the same mempool make it understate the
// outgoing side; it is never an incoming amount.
function pendingOutgoingAtomic(pending) {
    if (typeof pending !== 'string') return null;
    const match = /^-(\d+(?:\.\d+)?)$/.exec(pending.trim());
    if (!match) return null;
    const atomic = atomicFromHumanAmount(match[1], 8, 'up');
    return atomic == null || BigInt(atomic) === 0n ? null : atomic;
}

// `/balances/` returns { data: [...token rows], total }. Map the rows to the
// { tick, quantity, divisibility, displayName, imageUrl } shape the UI expects,
// tolerant of column-name variants. A native-only address yields [].
// D-14 / issue #4: the explorer row carries the token's scale as `decimals`
// and its `amount` at HUMAN scale (the indexer stores AMOUNT literally, so
// "3000" means 3000 whole tokens whatever the decimals). The wallet-side
// contract is the opposite: every `quantity` is raw atomic units at
// `divisibility` scale (see walletBalanceShape.js), and every reader divides
// back down. So an explorer `amount` must be scaled UP to atomic units here,
// exactly as nativeFromAddress does for the coin balance; passing it through
// unscaled made every decimals>0 token read 10^decimals too small (3000
// XCHAIN shown as 0.00003000). Rows that already carry `quantity` (demo
// fixtures, dev mocks) are atomic already and pass through untouched. Every
// token row must carry an explicit scale, including indivisible tokens whose
// scale is zero; otherwise an atomic quantity cannot be interpreted safely.
export function tokensFromBalances(balResp, scope) {
    return tokenRowsFromBalances(balResp, scope).rows;
}

// A row that is not an object (null, a number) carries no tick; it is skipped
// so the rest of the ledger stays readable, and the read is marked partial. So
// is a page that holds fewer rows than the ledger's own `total`: the ticks
// past it were never read, which is not the same as the address not holding them.
function tokenRowsFromBalances(balResp, scope) {
    if (!balResp || !Array.isArray(balResp.data)) return { rows: [], invalid: true };
    if (!balanceScopeMatches(balResp, scope)) return { rows: [], invalid: true, truncated: false };
    const total = Number(balResp.total);
    const truncated = Number.isSafeInteger(total) && total > balResp.data.length;
    const rows = [];
    let invalid = false;
    let unscaled = 0;
    for (const row of balResp.data) {
        // A row that names no scale cannot be read safely, so it alone is left
        // out. `unscaled` makes the caller report the token read as partial
        // while preserving every readable row.
        if (rowNamesNoScale(row, scope)) {
            unscaled += 1;
            continue;
        }
        const normalized = normalizeTokenBalanceRow(row, scope);
        if (!normalized) {
            invalid = true;
            continue;
        }
        rows.push(normalized);
    }
    return { rows, invalid, truncated, unscaled };
}

function rowNamesNoScale(row, scope) {
    if (!row || typeof row !== 'object' || !balanceScopeMatches(row, scope)) return false;
    return (row.divisibility ?? row.decimals) == null;
}

function normalizeTokenBalanceRow(row, scope) {
    if (!row || typeof row !== 'object') return null;
    if (!balanceScopeMatches(row, scope)) return null;
    const tick = typeof row.tick === 'string' ? row.tick.trim() : '';
    const rawDivisibility = row.divisibility ?? row.decimals;
    if (rawDivisibility === undefined || rawDivisibility === null) return null;
    const divisibility = Number(rawDivisibility);
    if (!tick || !Number.isInteger(divisibility) || divisibility < 0 || divisibility > 18) return null;

    let quantity;
    if (row.quantity != null) {
        if (!isExactNonnegativeInteger(row.quantity)) return null;
        quantity = String(row.quantity).trim();
    } else {
        if (row.amount == null || !isExactNonnegativeDecimal(row.amount)) return null;
        quantity = atomicFromHumanAmount(row.amount, divisibility);
        if (quantity === null) return null;
    }
    return {
        tick,
        quantity,
        divisibility,
        displayName: row.displayName || row.display_name || tick,
        imageUrl: row.imageUrl || row.image || null,
    };
}

function declaredStringMatches(subject, field, expected) {
    if (!Object.prototype.hasOwnProperty.call(subject, field)) return true;
    const value = subject[field];
    if (typeof value !== 'string' || !value.trim()) return false;
    return expected.some((candidate) => (
        typeof candidate === 'string'
        && candidate.trim()
        && value.trim().toLowerCase() === candidate.trim().toLowerCase()
    ));
}

// Older explorer rows carry no scope fields. When a response or row does name
// its scope, it must agree with the address and chain that were queried before
// the amount can be credited to that wallet entry.
function balanceScopeMatches(subject, scope) {
    if (!scope || !subject || typeof subject !== 'object') return true;
    if (scope.address && Object.prototype.hasOwnProperty.call(subject, 'address')
        && !answersForAddress(subject.address, scope.address)) return false;
    if (scope.coin && !declaredStringMatches(
        subject, 'coin', [scope.coin, ...(scope.coinAliases || [])],
    )) return false;
    if (scope.network && !declaredStringMatches(
        subject, 'network', [scope.network, ...(scope.networkAliases || [])],
    )) return false;
    return true;
}

function tokenScopeFor({ address, descriptor, nativeTicker }) {
    return {
        address,
        coin: descriptor?.coin,
        coinAliases: [nativeTicker, explorerCoinCode(descriptor)],
        network: descriptor?.networkKind,
        networkAliases: [descriptor?.id],
    };
}

function isExactNonnegativeInteger(value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0;
    if (typeof value === 'bigint') return value >= 0n;
    return /^\d+$/.test(String(value).trim());
}

function isExactNonnegativeDecimal(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value) && value >= 0
            && (!Number.isInteger(value) || Number.isSafeInteger(value));
    }
    return /^\+?\d+(?:\.\d+)?$/.test(String(value).trim());
}

// Human-scale decimal string -> atomic-unit integer string, BigInt-exact.
// Explorer aggregates can carry more fractional places than the asset allows
// (gas leaves a 0-decimal XCHAIN balance at 40.949). A held amount rounds
// down and a pending debit rounds up, so Home never shows more than can be
// spent: 40.949 reads 40, not 41.
function atomicFromHumanAmount(amount, decimals, direction = 'down') {
    const atomic = decimalToBaseUnitsRounded(amount, decimals, direction);
    return atomic === null ? null : atomic.toString();
}

function subtractAtomic(quantity, debit) {
    try {
        const remaining = BigInt(String(quantity)) - BigInt(String(debit));
        return (remaining > 0n ? remaining : 0n).toString();
    } catch {
        return String(quantity);
    }
}

function pendingBalanceTxKey(chainId, txid) {
    return `${chainId}/${String(txid || '').trim().toLowerCase()}`;
}

function hasPendingBalanceDebit(pending) {
    return /^\d+$/.test(String(pending?.nativeDebitSats ?? ''))
        || (Array.isArray(pending?.balanceDebits) && pending.balanceDebits.length > 0)
        || Boolean(pending?.tick && pending.amount != null);
}

// Home re-reads balances every 20 seconds, and an unconfirmed send can stay
// unconfirmed for many minutes. A hash with no block answer is not asked
// again for a minute, so a waiting send does not spend the explorer's shared
// per-IP budget on every poll. Kept in memory per SDK, so a reload probes at once.
const NEGATIVE_INCLUSION_TTL_MS = 60_000;
const negativeInclusionBySdk = new WeakMap();

function negativeInclusionCache(sdk) {
    if (!sdk || (typeof sdk !== 'object' && typeof sdk !== 'function')) return null;
    let cache = negativeInclusionBySdk.get(sdk);
    if (!cache) {
        cache = new Map();
        negativeInclusionBySdk.set(sdk, cache);
    }
    return cache;
}

/** Fail a pair whose commit coin a block says another transaction took, and bring it back if that spend drops out. */
async function settleLostReveals({ vault, pendingTxs, byChain, chainRegistry, sdkRegistry }) {
    for (const record of Array.isArray(pendingTxs) ? pendingTxs : []) {
        const lost = record?.revealLost === true;
        if (record?.status !== (lost ? 'failed' : 'broadcast')) continue;
        const rivals = rivalsOfReveal(record, pendingTxs);
        const chainId = rivals.length > 0 && chainRegistry.chainIdFor(record.chain, record.network);
        if (!chainId || !byChain[chainId]) continue;
        try {
            const { encoder } = sdkRegistry.get(chainId);
            const blocks = await Promise.all(rivals.map((txid) => (
                encoder.getTxBlock(txid).then((res) => inclusionOf(res) !== null, () => null))));
            const mined = blocks.includes(true);
            // Change nothing on a failed lookup, which answers null.
            if (mined === lost || (!mined && blocks.includes(null))) continue;
            await updatePendingTx(vault, record.id, (current) => (current.status !== record.status ? null : {
                ...current, revealLost: mined, revealKept: false,
                ...(mined ? { status: 'failed', error: REPLACEMENT_LOST_ERROR } : { status: 'broadcast', error: null }),
            }));
        } catch { /* keep the record as it is; a later read asks again */ }
    }
}

/**
 * Prove which live balance debits have reached a block before reading balances.
 *
 * The WebSocket confirmation is opportunistic and can be missed while the page
 * is reloading. A positive hash lookup closes that gap. Silence, malformed
 * hashes and request failures leave the record live, so an unconfirmed send
 * keeps netting. The returned keys also protect this read when the durable
 * status write fails after the inclusion proof succeeds.
 *
 * A two-part send named by its commit is asked about under both hashes, since
 * only the reveal's block confirms it.
 */
async function reconcileIndexedPendingBalanceTxs({
    vault, pendingTxs, byChain, chainRegistry, sdkRegistry,
}) {
    await settleLostReveals({ vault, pendingTxs, byChain, chainRegistry, sdkRegistry });
    const indexed = new Set();
    const txidsByChain = new Map();
    const originalsByKey = new Map();
    for (const pending of Array.isArray(pendingTxs) ? pendingTxs : []) {
        if (!pending || !LIVE_PENDING_STATUSES.has(pending.status) || !hasPendingBalanceDebit(pending)) continue;
        const own = String(pending.txid || '').trim();
        const confirming = String(confirmingTxidOf(pending) || '').trim();
        const txids = (confirming === own || pending.commitConfirmed === true ? [confirming] : [own, confirming])
            .filter((txid) => /^[0-9a-f]{64}$/i.test(txid));
        if (txids.length === 0) continue;
        const chainId = chainRegistry.chainIdFor(pending.chain, pending.network);
        const entries = chainId && Array.isArray(byChain[chainId]) ? byChain[chainId] : [];
        if (!entries.some((entry) => entry?.address === pending.fromAddress)) continue;
        if (!txidsByChain.has(chainId)) txidsByChain.set(chainId, new Set());
        for (const txid of txids) {
            txidsByChain.get(chainId).add(txid);
            const key = pendingBalanceTxKey(chainId, txid);
            if (!originalsByKey.has(key)) originalsByKey.set(key, txid);
        }
    }

    await Promise.all([...txidsByChain].map(async ([chainId, txids]) => {
        const sdk = sdkRegistry.get(chainId);
        const negatives = negativeInclusionCache(sdk);
        const now = Date.now();
        const toProbe = [...txids].filter((txid) => {
            const until = negatives?.get(txid.toLowerCase());
            return until === undefined || until <= now;
        });
        if (toProbe.length === 0) return;
        let found;
        try {
            found = await probeTxInclusion({ sdk, txids: toProbe });
        } catch {
            return;
        }
        for (const txid of toProbe) {
            const lowered = txid.toLowerCase();
            if (found.has(lowered)) negatives?.delete(lowered);
            else negatives?.set(lowered, now + NEGATIVE_INCLUSION_TTL_MS);
        }
        for (const txid of found.keys()) {
            const key = pendingBalanceTxKey(chainId, txid);
            indexed.add(key);
            try {
                await markPendingTxIndexed(vault, originalsByKey.get(key) || txid);
            } catch {
                // The positive inclusion still settles this read; a later read retries persistence.
            }
        }
    }));
    return indexed;
}

function withIndexedPendingStatuses(pendingTxs, indexed, chainRegistry) {
    if (!(indexed instanceof Set) || indexed.size === 0) return pendingTxs;
    return pendingTxs.map((pending) => {
        const chainId = pending && chainRegistry.chainIdFor(pending.chain, pending.network);
        if (!chainId) return pending;
        if (indexed.has(pendingBalanceTxKey(chainId, confirmingTxidOf(pending)))) return { ...pending, status: 'indexed' };
        return indexed.has(pendingBalanceTxKey(chainId, pending.txid)) ? { ...pending, commitConfirmed: true } : pending;
    });
}

/**
 * Project locally committed sends onto explorer balances that still describe
 * the pre-send chain state. Terminal and indexed records contribute nothing,
 * so a failed or dropped send restores the fetched balance and confirmation
 * cannot subtract the same spend twice. A mined commit has already left the coin
 * balance, so a pair still waiting on its reveal subtracts only its tokens.
 *
 * @param {Record<string, AddressBalancesEntry[]>} byChain
 * @param {Array<import('../schemas/pendingTx.js').PendingTx>} pendingTxs
 * @param {import('../registry/index.js').ChainRegistry} chainRegistry
 * @returns {Record<string, AddressBalancesEntry[]>}
 */
export function applyPendingBalanceDeltas(byChain, pendingTxs, chainRegistry) {
    if (!byChain || !Array.isArray(pendingTxs)) return byChain;
    // One transaction is one spend: signing an identical payment again leaves a
    // second record with the same txid, and netting both would debit it twice.
    const nettedTxids = new Set();
    const locallyNetted = new Set();
    for (const pending of pendingTxs) {
        if (!pending || !LIVE_PENDING_STATUSES.has(pending.status)) continue;
        if (typeof pending.txid === 'string' && pending.txid) {
            const key = `${pending.chain}/${pending.network}/${pending.fromAddress}/${pending.txid.toLowerCase()}`;
            if (nettedTxids.has(key)) continue;
            nettedTxids.add(key);
        }
        const chainId = chainRegistry.chainIdFor(pending.chain, pending.network);
        const entries = chainId && Array.isArray(byChain[chainId]) ? byChain[chainId] : [];
        for (const entry of entries) {
            if (entry?.address !== pending.fromAddress || !entry.balances) continue;
            const native = entry.balances.native;
            const nativeTick = String(native?.tick || '').toUpperCase();
            let appliedExactNativeDebit = pending.commitConfirmed === true;
            if (native && !appliedExactNativeDebit && /^\d+$/.test(String(pending.nativeDebitSats ?? ''))) {
                native.quantity = subtractAtomic(native.quantity, pending.nativeDebitSats);
                appliedExactNativeDebit = true;
                locallyNetted.add(native);
            }
            const debits = Array.isArray(pending.balanceDebits) && pending.balanceDebits.length > 0
                ? pending.balanceDebits
                : (pending.tick && pending.amount != null
                    ? [{ tick: pending.tick, amount: pending.amount }]
                    : []);
            for (const debit of debits) {
                const tick = String(debit?.tick || '').toUpperCase();
                if (!tick) continue;
                if (native && tick === nativeTick) {
                    if (!appliedExactNativeDebit) {
                        const atomic = atomicFromHumanAmount(debit.amount, native.divisibility ?? 8, 'up');
                        if (atomic !== null) {
                            native.quantity = subtractAtomic(native.quantity, atomic);
                            locallyNetted.add(native);
                        }
                    }
                    continue;
                }
                for (const token of Array.isArray(entry.balances.tokens) ? entry.balances.tokens : []) {
                    if (String(token?.tick || '').toUpperCase() !== tick) continue;
                    const atomic = atomicFromHumanAmount(debit.amount, token.divisibility ?? 0, 'up');
                    if (atomic !== null) token.quantity = subtractAtomic(token.quantity, atomic);
                }
            }
        }
    }
    netTrackerOutgoing(byChain, locallyNetted);
    return byChain;
}

// A coin the tracker already books as leaving, with no live send of this wallet
// netted against it (another device, a restored vault, a lost record), comes
// off the spendable figure here. Where a local debit was netted the tracker's
// figure describes the same spend, so it is dropped and never taken twice.
// The marker never outlives the read: it is not part of the balance shape.
function netTrackerOutgoing(byChain, locallyNetted) {
    for (const entries of Object.values(byChain)) {
        for (const entry of Array.isArray(entries) ? entries : []) {
            const native = entry?.balances?.native;
            if (!native || !Object.prototype.hasOwnProperty.call(native, 'pendingOutgoingQuantity')) continue;
            if (!locallyNetted.has(native)) {
                native.quantity = subtractAtomic(native.quantity, native.pendingOutgoingQuantity);
            }
            delete native.pendingOutgoingQuantity;
        }
    }
}

// D-6: fetch the { native, tokens } shape for ONE address: the TOKEN ledger
// (/balances/) and the NATIVE coin (/address/) together. Both reads run in
// parallel and degrade independently (native survives a token-endpoint hiccup
// and vice versa). Throws only when BOTH reads fail, so the caller can surface
// a single error. Shared by addressBalances (single-address, Send preview +
// Max) and walletBalances (Home aggregator) so the two never diverge.
async function fetchAddressShape({ sdk, address, nativeTicker, descriptor, opts }) {
    const [balResp, addrResp] = await Promise.all([
        sdk.getBalances(address, opts).catch((e) => (e instanceof Error ? e : new Error(String(e)))),
        sdk.getAddress(address).catch((e) => (e instanceof Error ? e : new Error(String(e)))),
    ]);
    const scope = tokenScopeFor({ address, descriptor, nativeTicker });
    const fullBalResp = balResp instanceof Error
        ? balResp
        : await completeBalancePages({
            sdk, address, first: balResp, opts,
            acceptsPage: (body) => balanceScopeMatches(body, scope),
        });
    return shapeFromReads({ balResp: fullBalResp, addrResp, nativeTicker, descriptor, address });
}

/**
 * Build the `{ native, tokens }` shape from the two reads, each of which is
 * either the endpoint's body or an Error standing for its failure. Throws when
 * BOTH failed, so a caller can surface one error.
 *
 * Pure, and shared by the per-address reads above and the batch reads below,
 * because those two paths are the same answer fetched two ways: a wallet on a
 * new explorer and one on an old explorer must render identically, and a second
 * copy of this logic is exactly how that would stop being true.
 *
 * @param {{ balResp: unknown, addrResp: unknown, nativeTicker: string | null,
 *   descriptor?: { id?: string, coin?: string, networkKind?: string }, address?: string }} reads
 */
export function shapeFromReads({ balResp, addrResp, nativeTicker, descriptor, address }) {
    const balOk = !(balResp instanceof Error);
    const addrOk = !(addrResp instanceof Error);
    if (!balOk && !addrOk) {
        throw balResp instanceof Error ? balResp : new Error(String(balResp));
    }
    // D-152: degrading independently is right; degrading SILENTLY is not. A
    // failed token read must not return `tokens: []`, which is byte-identical to
    // "this address holds no tokens" - so a hiccup on one endpoint presented as
    // a confident empty wallet: no rows on Home, and an asset picker that says
    // "Nothing matches" for a token the address is holding. `unavailable` names
    // which half is missing so a surface can say "could not read" instead of
    // "you have none". Nothing reads the field yet except the surfaces that
    // choose to; every existing consumer of `.native` / `.tokens` is unchanged.
    //
    // Issue #74: an `/address/` read can also SUCCEED and still not know the
    // balance. The explorer answers 200 with `tracker_available: false` and
    // null amounts when its UTXO tracker is not answering, and that body is
    // "could not read", not "holds nothing". It is marked the same way a
    // thrown read is, so Home says Unavailable and the Confirm preview stops
    // projecting the coin from zero. A confirmed amount that is not a
    // non-negative decimal (text, a negative, an object) is the same
    // "could not read": the number is unknown, not zero.
    const tokenScope = tokenScopeFor({ address, descriptor, nativeTicker });
    const tokenResult = balOk
        ? tokenRowsFromBalances(balResp, tokenScope)
        : { rows: [], invalid: false, truncated: false };
    const balUnreadable = balOk && (
        tokenResult.invalid || tokenResult.truncated || (tokenResult.unscaled ?? 0) > 0
    );
    const addrUnreadable = addrOk && nativeAnswerUnreadable(addrResp, address);
    const unavailable = [
        ...(balOk && !balUnreadable ? [] : ['tokens']),
        ...(addrOk && !addrUnreadable ? [] : ['native']),
    ];
    const reason = !balOk
        ? balResp?.message
        : (balUnreadable
            ? (tokenResult.invalid
                ? 'balance service returned invalid token data'
                : ((tokenResult.unscaled ?? 0) > 0
                    ? 'balance service returned a token without a scale'
                    : 'balance service returned only part of the token list'))
            : (addrUnreadable ? NATIVE_BALANCE_UNREADABLE_REASON : addrResp?.message));
    return {
        native: addrOk && !addrUnreadable ? nativeFromAddress(addrResp, nativeTicker) : null,
        tokens: tokenResult.rows,
        ...(unavailable.length > 0 ? {
            unavailable,
            unavailableReason: String(reason || 'balance read failed'),
        } : {}),
    };
}

// Bech32 is case-insensitive, so an echo that differs from the query only in
// case is the same address; base58 is not, so anything else must match exactly.
function answersForAddress(echoed, queried) {
    if (echoed == null || typeof queried !== 'string' || !queried) return true;
    if (typeof echoed !== 'string') return false;
    if (echoed === queried) return true;
    return /^[a-z0-9]+1[a-z0-9]+$/i.test(queried) && echoed.toLowerCase() === queried.toLowerCase();
}

/** Reason shown when `/address/` answered but carried no coin balance. */
export const NATIVE_BALANCE_UNREADABLE_REASON = 'balance service unavailable';

// An `/address/` body that answered without a coin balance: the explorer's own
// "tracker not answering" flag, or a confirmed amount that is missing. A body
// whose confirmed amount is present (including "0") is a real reading.
//
// The explorer echoes the address it answered for. A body that names a
// different address (another chain's, or another network's, from a replica
// or cache keyed wrong) is a reading of someone else's coins, so it is "could
// not read" too: crediting it would show, and let Max offer, coins this
// address does not hold. A body without the field is judged on its amounts.
function nativeAnswerUnreadable(addrResp, address) {
    if (!addrResp || typeof addrResp !== 'object') return true;
    if (addrResp.tracker_available === false) return true;
    if (!answersForAddress(addrResp.address, address)) return true;
    const confirmed = addrResp.balances?.confirmed;
    return confirmed == null || !isExactNonnegativeDecimal(confirmed)
        || atomicFromHumanAmount(confirmed, 8) === null;
}

// Demo wallets (issue #82). A demo wallet lands on mainnet, so every balance
// read for it would hand its addresses to the public mainnet explorer. It is
// recognised here by its vault record's `origin`, not by `isDemoWallet()`:
// that helper reads `localStorage`, which the extension's background worker
// does not have, and these flows run in the host. receiveAddress.js and
// getActiveAddresses.js key on the same field for the same reason.
async function isDemoOriginWallet(vault, walletId) {
    try {
        return (await vault.wallets.get(walletId))?.origin === 'demo';
    } catch {
        return false;
    }
}

// The demo wallet that owns `address` on `chainId`, or null. Reads the wallet
// list first and stops there when no demo wallet exists, so a real wallet's
// read pays one in-memory list and nothing else. Any vault that cannot answer
// (a stand-in without the collections) counts as "not a demo".
async function demoWalletOwning({ vault, chainRegistry, chainId, address }) {
    if (!chainRegistry) return null;
    try {
        const wallets = await vault.wallets.list();
        const demoWallets = wallets.filter((w) => w && w.origin === 'demo');
        if (demoWallets.length === 0) return null;
        const [records, accounts] = await Promise.all([
            vault.addresses.list(),
            vault.accounts.list(),
        ]);
        const walletIdByAccount = new Map(accounts.map((a) => [a.id, a.walletId]));
        for (const rec of records) {
            if (!rec || rec.address !== address) continue;
            if (chainRegistry.chainIdFor(rec.chain, rec.network) !== chainId) continue;
            const owner = demoWallets.find((w) => (rec.accountId
                ? walletIdByAccount.get(rec.accountId) === w.id
                : Array.isArray(w.importedKeys)
                    && w.importedKeys.some((k) => k && k.addressId === rec.id)));
            if (owner) return owner.id;
        }
    } catch {
        return null;
    }
    return null;
}

/**
 * @typedef {Object} AddressBalancesEntry
 * @property {string} address
 * @property {string} addressType
 * @property {string | null} derivationPath
 * @property {string} label
 * @property {unknown | null} balances        raw SDK response, or null on failure
 * @property {string | null} error            human-readable failure reason, or null on success
 * @property {string | null} errorCode        the failing SDK error's `code` (e.g. 'RATE_LIMITED',
 *                                            'EXPLORER_HTTP_429'), or null when it named none
 * @property {number | null} retryAfterSeconds  whole seconds the origin asked the wallet to wait,
 *                                            when the error named a number; null otherwise
 */

/**
 * @typedef {Object} AddressBalancesOpts
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {import('../registry/index.js').ChainRegistry} [chainRegistry]  resolves the chain's native ticker; when absent the native side degrades to null
 * @property {string} chainId
 * @property {string} address
 * @property {import('../storage/Vault.js').Vault} [vault]  lets the read recognise a demo wallet's address and answer from its fixture instead of the explorer; callers without a vault read the explorer as before
 * @property {object} [opts]                  passed through to `sdk.getBalances`
 * @property {boolean} [netPending]           subtract live pending sends from quantity; defaults true
 */

/**
 * Single-address balance read. Returns the `{ native, tokens }` shape the
 * simulator / Send preview / Max button expect (via `balancesFromSdk`), NOT
 * the raw explorer `/balances/` token-ledger list. D-6: the token ledger omits
 * the chain's native coin, which lives at `/address/`; a raw pass-through left
 * the Send form showing "0 BTC available" and disabled Max on a funded wallet.
 *
 * @param {AddressBalancesOpts} params
 * @returns {Promise<unknown>}
 */
export async function addressBalances({
    sdkRegistry, chainRegistry, chainId, address, vault, opts, netPending = true,
}) {
    if (!sdkRegistry) throw new Error('addressBalances: sdkRegistry is required');
    if (!chainId) throw new Error('addressBalances: chainId is required');
    if (!address) throw new Error('addressBalances: address is required');
    if (vault) {
        const demoWalletId = await demoWalletOwning({ vault, chainRegistry, chainId, address });
        if (demoWalletId) {
            // Answered by the wallet aggregator, which short-circuits a demo
            // wallet to its fixture, so this address reads exactly the row
            // Home shows for it (the first address on a chain holds the
            // fixture, the rest hold zero) and no request leaves the wallet.
            const byChain = await walletBalances({
                vault, walletId: demoWalletId, chainRegistry, sdkRegistry, chainId,
            });
            const entry = (byChain[chainId] || []).find((e) => e.address === address);
            if (entry && entry.balances) return entry.balances;
            return { native: null, tokens: [] };
        }
    }
    const sdk = sdkRegistry.get(chainId);
    const descriptor = chainRegistry ? chainRegistry.descriptorFor(chainId) : null;
    const nativeTicker = tickerForCoin(descriptor && descriptor.coin);
    let pendingBeforeRead = [];
    try {
        pendingBeforeRead = vault ? await vault.pendingTxs.list() : [];
    } catch {
        pendingBeforeRead = [];
    }
    const indexed = vault && chainRegistry
        ? await reconcileIndexedPendingBalanceTxs({
            vault,
            pendingTxs: pendingBeforeRead,
            byChain: { [chainId]: [{ address }] },
            chainRegistry,
            sdkRegistry,
        })
        : new Set();
    const readOpts = indexed.size > 0 ? { ...(opts || {}), fresh: true } : opts;
    const readShape = () => fetchAddressShape({
        sdk, address, nativeTicker, descriptor, opts: readOpts,
    });
    const shape = indexed.size > 0
        ? await explorerFreshScope(sdk, readShape)
        : await readShape();
    if (!vault || !chainRegistry || !shape || typeof shape !== 'object' || !netPending) return shape;
    // Net this address's unconfirmed sends the way Home does, so the Send form's
    // available amount and Max never offer coins an earlier send already spent.
    let pendingTxs = [];
    try {
        pendingTxs = await vault.pendingTxs.list();
    } catch {
        pendingTxs = pendingBeforeRead;
    }
    pendingTxs = withIndexedPendingStatuses(pendingTxs, indexed, chainRegistry);
    const netted = applyPendingBalanceDeltas(
        { [chainId]: [{ address, balances: shape }] }, pendingTxs, chainRegistry,
    );
    return netted[chainId][0].balances;
}

/**
 * @typedef {Object} AddressHistoryOpts
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {string} address
 * @property {object} [opts]                  passed through to `sdk.getHistory`
 */

/**
 * Single-address history read. Defaults `type: 'address'`; the SDK's
 * `/history/{query}/{type}` endpoint also supports other `type`s
 * (`'recent'`, etc.); callers who want those drop to the SDK directly.
 *
 * @param {AddressHistoryOpts} params
 * @returns {Promise<unknown>}
 */
export async function addressHistory({ sdkRegistry, chainId, address, opts }) {
    if (!sdkRegistry) throw new Error('addressHistory: sdkRegistry is required');
    if (!chainId) throw new Error('addressHistory: chainId is required');
    if (!address) throw new Error('addressHistory: address is required');
    const sdk = sdkRegistry.get(chainId);
    return sdk.getHistory(address, 'address', opts);
}

/**
 * @typedef {Object} AddressMempoolOpts
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {string} address
 * @property {object} [opts]                  passed through to `sdk.getUnconfirmed`
 */

/**
 * Unconfirmed (mempool) actions touching one address, as either party. Rows
 * come back in the explorer's own vocabulary:
 * `{tx_hash, source, action, data, first_seen, destinations[]}`.
 *
 * Degrades to `[]` against an SDK or an explorer that predates the
 * unconfirmed surface, rather than throwing: History merges these rows on
 * top of the confirmed feed, so a wallet pointed at an older explorer must
 * lose the pending rows and nothing else.
 *
 * @param {AddressMempoolOpts} params
 * @returns {Promise<unknown>}
 */
export async function addressMempool({ sdkRegistry, chainId, address, opts }) {
    if (!sdkRegistry) throw new Error('addressMempool: sdkRegistry is required');
    if (!chainId) throw new Error('addressMempool: chainId is required');
    if (!address) throw new Error('addressMempool: address is required');
    const sdk = sdkRegistry.get(chainId);
    if (!sdk || typeof sdk.getUnconfirmed !== 'function') return [];
    return sdk.getUnconfirmed(address, opts);
}

/**
 * @typedef {Object} IndexerWatermarkResult
 * @property {string} chainId
 * @property {number | null} watermark   latest block index the indexer has
 *                                        processed for this chain, or null when
 *                                        the explorer can't report it
 * @property {false} [ownCoinHeight]      set when `watermark` is not this
 *                                        coin's own height but the fallback
 *                                        across the other coins
 */

/**
 * Latest indexed block for a chain (§28.3 "Indexed" timeline stage). Reads
 * the explorer's `/status` report and pulls `last_block` for this chain's
 * coin: the highest block index the indexer has processed. The History view
 * compares it against a row's `blockIndex` to decide whether the row's action
 * has been fully indexed vs still being ingested.
 *
 * Never throws for a reachable-but-unhelpful response: a missing field or a
 * status call the SDK doesn't support degrades to `watermark: null` so the
 * timeline falls back to its confirmed-implies-indexed heuristic rather than
 * showing a perpetually-pending row.
 *
 * A caller that refuses a signature on the height (a SLEEP whose wake block
 * has passed) passes `fresh`, so the status read goes past the explorer
 * wrapper's read reuse and the HTTP cache.
 *
 * @param {{ sdkRegistry: import('../sdk/SDKRegistry.js').SDKRegistry, chainId: string,
 *           fresh?: boolean, opts?: object }} params
 * @returns {Promise<IndexerWatermarkResult>}
 */
export async function indexerWatermark({ sdkRegistry, chainId, fresh = false, opts }) {
    if (!sdkRegistry) throw new Error('indexerWatermark: sdkRegistry is required');
    if (!chainId) throw new Error('indexerWatermark: chainId is required');
    let sdk;
    try {
        sdk = sdkRegistry.get(chainId);
    } catch {
        return { chainId, watermark: null };
    }
    if (!sdk || typeof sdk.getStatus !== 'function') {
        return { chainId, watermark: null };
    }
    let status;
    try {
        // getStatus() takes no options, so a fresh read names the same path.
        if (fresh) {
            status = await explorerReadFresh(sdk, '/status', () => sdk.getStatus());
        } else if (opts) {
            status = await explorerReadOnce(sdk, '/status', () => sdk.getStatus(), opts);
        } else {
            status = await sdk.getStatus();
        }
    } catch {
        return { chainId, watermark: null };
    }
    const lastBlock = status && typeof status === 'object' ? status.last_block : null;
    if (!lastBlock || typeof lastBlock !== 'object') {
        return { chainId, watermark: null };
    }
    // `/status` keys last_block by coin prefix (BTC / RBTC / TDOGE / …).
    // Prefer this chain's own prefix from the explorer client; if it isn't
    // reachable, fall back to the highest processed block across every coin
    // the explorer serves, which is a safe lower bound for our coin.
    const coinPrefix = sdk.explorer && typeof sdk.explorer.coin === 'string'
        ? sdk.explorer.coin
        : null;
    // Guard against null/undefined explicitly: Number(null) is 0, which is
    // finite, so a coin the explorer reports as `null` (status unavailable)
    // must not be mistaken for a watermark of block 0.
    const own = coinPrefix ? lastBlock[coinPrefix] : undefined;
    if (own != null && Number.isFinite(Number(own))) {
        return { chainId, watermark: Number(own) };
    }
    const values = Object.values(lastBlock)
        .filter((v) => v != null)
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n));
    return { chainId, watermark: values.length ? Math.max(...values) : null, ownCoinHeight: false };
}

/**
 * PC-42: the block time of a chain's latest indexed block.
 *
 * This is the quantity every timestamp-gated protocol change is measured
 * against (the indexer compares a flag-day against the timestamp of the block
 * an action lands in), so it - not the local clock - is what the wallet must
 * consult before offering a field that only activates at a flag day. A wallet
 * whose clock runs fast would otherwise emit just before activation, and the
 * indexer accepts such an action while silently dropping the field.
 *
 * Reads the same `/status` report as `indexerWatermark`, whose `last_block_time`
 * is keyed by coin prefix. Never throws: any gap returns `blockTime: null`,
 * which every caller must treat as "not active" (fail-closed).
 *
 * `withProtocolTime` adds `protocolTime`, the time the indexer will date the
 * NEXT block by on networks where that differs from the tip's own stamp (see
 * nextBlockProtocolTime); null elsewhere and on any read gap.
 *
 * @param {{ sdkRegistry: import('../sdk/SDKRegistry.js').SDKRegistry, chainId: string, withProtocolTime?: boolean }} params
 * @returns {Promise<{ chainId: string, blockTime: number | null, protocolTime?: number | null }>}
 */
export async function chainTipBlockTime({ sdkRegistry, chainId, withProtocolTime = false }) {
    if (!sdkRegistry) throw new Error('chainTipBlockTime: sdkRegistry is required');
    if (!chainId) throw new Error('chainTipBlockTime: chainId is required');
    let sdk = null;
    try { sdk = sdkRegistry.get(chainId); } catch { sdk = null; }
    if (!withProtocolTime) return { chainId, blockTime: await tipBlockTimeOf(sdk) };
    const [blockTime, protocolTime] = await Promise.all([
        tipBlockTimeOf(sdk),
        nextBlockProtocolTime(sdk, chainId),
    ]);
    return { chainId, blockTime, protocolTime };
}

// The tip's own block stamp from `/status`, or null on any gap.
async function tipBlockTimeOf(sdk) {
    if (!sdk || typeof sdk.getStatus !== 'function') return null;
    let status;
    try { status = await sdk.getStatus(); } catch { return null; }
    const times = status && typeof status === 'object' ? status.last_block_time : null;
    if (!times || typeof times !== 'object') return null;
    const coinPrefix = sdk.explorer && typeof sdk.explorer.coin === 'string'
        ? sdk.explorer.coin
        : null;
    // Only this chain's own coin will do. indexerWatermark can fall back to the
    // max across coins because a higher block index is a safe lower bound for
    // "has been indexed"; here a sibling chain's timestamp would be a claim
    // about a DIFFERENT chain's flag-day progress, so no fallback.
    const own = coinPrefix ? times[coinPrefix] : undefined;
    if (own == null || !Number.isFinite(Number(own))) return null;
    return Number(own);
}

// Networks where the indexer dates a block by the median time of the eleven
// blocks below it instead of the block's own stamp, mirroring the indexer's
// protocol-time table. On the others a block's own stamp, which tracks the
// wall clock, is its protocol time, so there is nothing to read here.
const MEDIAN_TIME_NETWORKS = new Set(['testnet']);
const MEDIAN_TIME_SPAN = 11;

/**
 * The protocol time the indexer will give the next block: the median of the
 * newest eleven indexed block stamps, which is what any time-keyed rule (such
 * as a dispenser's close window) is compared against. On testnet this can
 * trail the wall clock by half an hour or more.
 *
 * @param {any} sdk
 * @param {string} chainId  e.g. 'litecoin-testnet'
 * @returns {Promise<number|null>} UNIX seconds, or null when not applicable or unreadable
 */
async function nextBlockProtocolTime(sdk, chainId) {
    const network = String(chainId).split('-').pop();
    if (!MEDIAN_TIME_NETWORKS.has(network)) return null;
    const explorer = sdk && sdk.explorer;
    if (!explorer || typeof explorer.get !== 'function') return null;
    let res;
    try {
        res = await explorer.get('/blocks', { limit: MEDIAN_TIME_SPAN, noRetry: true });
    } catch {
        return null;
    }
    const rows = res && Array.isArray(res.data) ? res.data : [];
    const newest = rows
        .map((row) => ({ height: Number(row?.block_index), time: Number(row?.timestamp) }))
        .filter((b) => Number.isFinite(b.height) && Number.isFinite(b.time) && b.time > 0)
        .sort((a, b) => b.height - a.height)
        .slice(0, MEDIAN_TIME_SPAN);
    // Require eleven consecutive heights: a short or gapped page would median
    // a different set of blocks than the indexer does.
    if (newest.length < MEDIAN_TIME_SPAN) return null;
    if (newest[0].height - newest[MEDIAN_TIME_SPAN - 1].height !== MEDIAN_TIME_SPAN - 1) return null;
    const times = newest.map((b) => b.time).sort((a, b) => a - b);
    return times[Math.floor(times.length / 2)];
}

// The entry every read path returns, before any answer has landed. One builder
// so a field added for the batch path cannot go missing on the per-address one.
function baseEntryFor(addr) {
    /** @type {AddressBalancesEntry} */
    return {
        address: addr.address,
        addressType: addr.addressType,
        derivationPath: addr.derivationPath,
        label: addr.label,
        balances: null,
        error: null,
        errorCode: null,
        retryAfterSeconds: null,
    };
}

// Put the failure on the entry TYPED as well as prose: a rate limit's code and
// the seconds the origin named, which the entries carry across the messaging
// boundary where an Error's own fields do not survive. Guarded so a
// non-integer or a negative never reaches a countdown as a number.
function applyFailure(entry, e) {
    entry.error = e && e.message ? String(e.message) : String(e);
    if (e && typeof e.code === 'string') entry.errorCode = e.code;
    if (e && Number.isInteger(e.retryAfterSeconds) && e.retryAfterSeconds >= 0) {
        entry.retryAfterSeconds = e.retryAfterSeconds;
    }
}

// D-6: fetch the TOKEN ledger (/balances/) and the NATIVE coin balance
// (/address/) for one address and hand the UI the { native, tokens } shape it
// reads. Either call failing alone still yields a partial result; only a double
// failure (the helper throws) surfaces `error`.
async function perAddressEntry({ sdk, addr, nativeTicker, descriptor, opts }) {
    const base = baseEntryFor(addr);
    try {
        base.balances = await fetchAddressShape({
            sdk, address: addr.address, nativeTicker, descriptor, opts,
        });
    } catch (e) {
        applyFailure(base, e);
    }
    return base;
}

// One address's slot in a batch response, turned into the two values
// shapeFromReads reads. A null half is a read that did not answer, so it
// becomes an Error carrying the slot's own code and message: that is what makes
// the shared shaper mark it `unavailable` in the same words the per-address
// path would have used.
export function readsFromBatchEntry(entry, address) {
    const err = entry && entry.error ? entry.error : null;
    const failed = () => {
        const e = new Error(String((err && err.error) || `no batch result for ${address}`));
        if (err && typeof err.code === 'string') e.code = err.code;
        if (err && err.status != null) e.status = err.status;
        if (err && Number.isInteger(err.retryAfterSeconds)) {
            e.retryAfterSeconds = err.retryAfterSeconds;
        }
        return e;
    };
    return {
        balResp: entry && entry.balances != null ? entry.balances : failed(),
        addrResp: entry && entry.address != null ? entry.address : failed(),
    };
}

// One POST for up to BALANCES_BATCH_MAX_ADDRESSES addresses of one chain.
// Returns the same entries, in the same order, as the per-address path would.
async function batchChunkEntries({ sdk, chunk, nativeTicker, descriptor, opts }) {
    // An explorer (or a stand-in SDK) without the batch route. Remember the
    // instance so later polls skip the probe entirely, and serve this chunk
    // the old way so the user sees balances rather than an error.
    const fallBack = () => {
        rememberBatchUnsupported(sdk, BATCH_FEATURE_BALANCES);
        return Promise.all(
            chunk.map((addr) => perAddressEntry({ sdk, addr, nativeTicker, descriptor, opts })),
        );
    };
    let resp;
    try {
        resp = await sdk.getBalancesBatch(chunk.map((a) => a.address), opts);
    } catch (e) {
        if (e && isBatchUnsupportedError(e)) return fallBack();
        // Every other failure (a rate limit, a 5xx, a dead network) marks the
        // whole chunk and stops there. Falling back per address would fire the
        // twenty requests the batch call just replaced, so one 429 would
        // manufacture the burst that earns the next one.
        return chunk.map((addr) => {
            const base = baseEntryFor(addr);
            applyFailure(base, e);
            return base;
        });
    }
    if (!isBatchShape(resp, chunk[0].address)) return fallBack();
    return Promise.all(chunk.map(async (addr) => {
        const base = baseEntryFor(addr);
        const { balResp, addrResp } = readsFromBatchEntry(
            resp ? resp[addr.address] : null, addr.address,
        );
        try {
            // A batch slot holds one page of the ledger; only a slot whose total
            // outruns its page costs a per-address read for the rest.
            const scope = tokenScopeFor({ address: addr.address, descriptor, nativeTicker });
            const full = balResp instanceof Error
                ? balResp
                : await completeBalancePages({
                    sdk, address: addr.address, first: balResp, opts,
                    acceptsPage: (body) => balanceScopeMatches(body, scope),
                });
            base.balances = shapeFromReads({
                balResp: full, addrResp, nativeTicker, descriptor, address: addr.address,
            });
        } catch (e) {
            applyFailure(base, e);
        }
        return base;
    }));
}

/**
 * @typedef {Object} WalletBalancesOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {string} walletId
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} [chainId]               optional filter; only fetch for this chain
 * @property {'mainnet' | 'testnet' | 'regtest'} [activeNetwork]  optional filter; skips chains whose `networkKind` doesn't match. The host wrapper threads this from `settings.activeNetwork` so a user on mainnet generates zero requests against testnet / regtest chains
 * @property {object} [opts]                  passed through to each `sdk.getBalances`, or to `sdk.getBalancesBatch` on the batch path
 */

/**
 * Aggregate balances for every HD / imported address owned by a wallet,
 * grouped by chainId. Fetches are parallelized per chain.
 *
 * Reads a chain's addresses in chunks of BALANCES_BATCH_MAX_ADDRESSES through
 * `sdk.getBalancesBatch` when the SDK carries the method and the explorer
 * serves the route, and per address otherwise. The entries are identical either
 * way: both paths shape their answer with `shapeFromReads`.
 *
 * Partial results: a fetch failure on one address yields that entry
 * with `balances: null, error: <message>`; other entries are unaffected. A
 * batch request that fails outright marks every address in that chunk with the
 * same failure, since no per-address answer was obtained for any of them.
 *
 * @param {WalletBalancesOpts} params
 * @returns {Promise<Record<string, AddressBalancesEntry[]>>}
 */
export async function walletBalances({
    vault,
    walletId,
    accountId,
    chainRegistry,
    sdkRegistry,
    chainId,
    activeNetwork,
    opts,
}) {
    if (!vault) throw new Error('walletBalances: vault is required');
    if (typeof walletId !== 'string' || walletId.length === 0) {
        throw new Error('walletBalances: walletId is required');
    }
    if (!chainRegistry) throw new Error('walletBalances: chainRegistry is required');
    if (!sdkRegistry) throw new Error('walletBalances: sdkRegistry is required');

    // 1. Resolve which Account ids belong to this wallet. If `accountId`
    //    is supplied, restrict to that one (and validate that it really
    //    belongs to the wallet (silently dropping a mismatch would
    //    return wallet-wide totals when the caller asked for one
    //    account).
    const accounts = await vault.accounts.findBy('walletId', walletId);
    let scopedAccountIds;
    if (typeof accountId === 'string' && accountId.length > 0) {
        if (!accounts.some((a) => a.id === accountId)) {
            throw new Error(`walletBalances: account "${accountId}" does not belong to wallet "${walletId}"`);
        }
        scopedAccountIds = new Set([accountId]);
    } else {
        scopedAccountIds = new Set(accounts.map((a) => a.id));
    }
    const accountIds = scopedAccountIds;

    // Imported-WIF addresses hang off the WALLET, not an account, so the
    // account filter below cannot see them (D-66). They are included even
    // when the caller scoped to one account - AddressList always passes an
    // accountId, and it is the surface that must show them.
    const importedIds = await importedAddressIdsFor(vault, walletId);

    if (accountIds.size === 0 && importedIds.size === 0) {
        // No accounts and no imported keys for this walletId; nothing to fetch.
        return {};
    }

    // 2. Group this wallet's addresses by chainId (coin + networkKind
    //    → descriptor id). Unknown chains are skipped. When `activeNetwork`
    //    is supplied, chains on a different network are skipped at the
    //    grouping site so no SDK fan-out fires for them; this is the
    //    chokepoint that enforces "switch to mainnet, stop querying
    //    testnet entirely."
    /** @type {Record<string, import('../schemas/address.js').Address[]>} */
    const byChain = {};
    const allAddrs = await vault.addresses.list();
    for (const a of allAddrs) {
        const owned = a.accountId
            ? accountIds.has(a.accountId)
            : importedIds.has(a.id);
        if (!owned) continue;
        const cid = chainRegistry.chainIdFor(a.chain, a.network);
        if (!cid) continue;
        if (chainId && cid !== chainId) continue;
        if (activeNetwork) {
            const descriptor = chainRegistry.descriptorFor(cid);
            if (!descriptor || descriptor.networkKind !== activeNetwork) continue;
        }
        if (!byChain[cid]) byChain[cid] = [];
        byChain[cid].push(a);
    }

    // A demo wallet answers from its fixture: the same synthesized entries
    // Home shows, built from the same grouped addresses, and no explorer
    // request. Pending deltas are skipped because a demo wallet cannot
    // broadcast, so it has none, and skipping them keeps this byte-identical
    // to what Home renders.
    if (await isDemoOriginWallet(vault, walletId)) {
        return synthesizeDemoBalances(byChain);
    }

    let pendingBeforeRead = [];
    try {
        pendingBeforeRead = await vault.pendingTxs.list();
    } catch {
        pendingBeforeRead = [];
    }
    const indexed = await reconcileIndexedPendingBalanceTxs({
        vault,
        pendingTxs: pendingBeforeRead,
        byChain,
        chainRegistry,
        sdkRegistry,
    });

    // 3. Fetch balances per chain. Per-address failures are captured as entries
    //    with `error` set, whichever path served them.
    //
    //    One request per chain rather than two per address is the whole point:
    //    a five-address wallet on three chains asked the explorer for 30 reads
    //    on every balance refresh, which is the sustained rate the zone rate limits have
    //    to clear. When the SDK carries `getBalancesBatch` and the explorer
    //    answers it, the same poll is 3 requests. Both halves are conditions,
    //    not assumptions: an SDK older than the method, or an explorer older
    //    than the route, falls back to the per-address reads and is no worse
    //    off than before.
    /** @type {Record<string, AddressBalancesEntry[]>} */
    const result = {};
    await Promise.all(
        Object.entries(byChain).map(async ([cid, addrs]) => {
            const sdk = sdkRegistry.get(cid);
            const descriptor = chainRegistry.descriptorFor(cid);
            const nativeTicker = tickerForCoin(descriptor && descriptor.coin);
            const hasIndexed = [...indexed].some((key) => key.startsWith(`${cid}/`));
            const readOpts = hasIndexed ? { ...(opts || {}), fresh: true } : opts;
            const readChain = async () => {
                const canBatch = sdk && typeof sdk.getBalancesBatch === 'function'
                    && !isBatchUnsupported(sdk, BATCH_FEATURE_BALANCES);
                if (!canBatch) {
                    result[cid] = await Promise.all(
                        addrs.map((addr) => perAddressEntry({
                            sdk, addr, nativeTicker, descriptor, opts: readOpts,
                        })),
                    );
                    return;
                }
                const chunks = [];
                for (let i = 0; i < addrs.length; i += BALANCES_BATCH_MAX_ADDRESSES) {
                    chunks.push(addrs.slice(i, i + BALANCES_BATCH_MAX_ADDRESSES));
                }
                const perChunk = await Promise.all(
                    chunks.map((chunk) => batchChunkEntries({
                        sdk, chunk, nativeTicker, descriptor, opts: readOpts,
                    })),
                );
                // Flattened in chunk order, so the entries come back in the address
                // order the caller passed however many requests it took.
                result[cid] = perChunk.flat();
            };
            if (hasIndexed) await explorerFreshScope(sdk, readChain);
            else await readChain();
        }),
    );
    let pendingTxs = [];
    try {
        pendingTxs = await vault.pendingTxs.list();
    } catch {
        pendingTxs = pendingBeforeRead;
    }
    pendingTxs = withIndexedPendingStatuses(pendingTxs, indexed, chainRegistry);
    return applyPendingBalanceDeltas(result, pendingTxs, chainRegistry);
}
