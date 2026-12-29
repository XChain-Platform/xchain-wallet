// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pending (unconfirmed) history entries: the merge that lets History show a
// transaction between "broadcast" and "indexed" instead of going silent for
// the length of a block.
//
// Three sources describe the same in-flight transaction and this module
// reconciles them onto one entry per (chain, tx hash):
//
//   1. Confirmed entries, from the explorer's history feed. Richest: they
//      carry an action index, a block and a timestamp.
//   2. Mempool rows, from `sdk.getUnconfirmed`. The network has seen the
//      transaction; they carry `first_seen` and the matched `destinations`.
//   3. Local PendingTx records, from this wallet's own vault. The only
//      source that exists in the ~85s between our broadcast and the first
//      mempool poll, and the only one that knows about an RBF replacement.
//
// Precedence is that same order: confirmed beats network-seen beats local.
// A confirmed entry does not merely win, it REMOVES the pending entry, so
// the row upgrades in place rather than appearing twice.
//
// Everything here is pure. History owns the fetching, the cadence and the
// observed-at memory; this module owns the shape, and that shape is the
// contract the pending detail branch, the timeline demotion and the pending
// amount annotation all read.

/**
 * @typedef {Object} PendingMeta
 * @property {'mempool' | 'local' | 'both' | 'remembered'} origin  which sources described this tx
 * @property {number | null} firstSeenMs   when the NETWORK first saw it, ms; null
 *                                          while the transaction is broadcast but
 *                                          not yet observed in any mempool
 * @property {number} observedAtMs         when THIS wallet first saw the entry, ms;
 *                                          the timestamp floor that keeps the entry
 *                                          inside the default date filter
 * @property {number | null} broadcastAtMs when we broadcast it, ms (local records only)
 * @property {number | null} lastMempoolSeenMs  the last time a mempool read
 *                                          actually listed this transaction, ms.
 *                                          Only meaningful once no mempool
 *                                          lists it any more, which is what
 *                                          separates "dropped" from "never
 *                                          seen at all"
 * @property {'in' | 'out' | null} direction
 * @property {string[]} destinations       matched recipient addresses, refs resolved
 * @property {string[]} ownAddresses       this wallet's addresses the transaction was
 *                                          read for, spelled as the wallet holds them
 * @property {string | null} data          raw pipe-joined action string
 * @property {string | null} localStatus   PendingTx.status, when we have one
 * @property {string | null} pendingTxId
 * @property {boolean} replaced            superseded by an RBF replacement
 * @property {string | null} replacementTxHash
 * @property {boolean | null} rbf          the send signalled replaceability; null when
 *                                          the record does not say
 * @property {boolean} chainConfirmed      this wallet proved a block carries the
 *                                          transaction and no explorer row exists
 *                                          to take the entry's place (a plain
 *                                          transfer, or an action the service
 *                                          rejected). Outranks every other state
 * @property {number | null} confirmedBlockIndex  that block, when the proof named it
 * @property {number | null} confirmedAtMs  when the wallet learned of the block, ms
 * @property {boolean} failed              the wallet gave up on this send before
 *                                          the network took it: a compose, sign
 *                                          or broadcast error. Local records only;
 *                                          the entry may have no txHash at all
 * @property {string | null} error         why, verbatim from the record, when failed
 */

/**
 * A pending entry is shaped exactly like a confirmed HistoryEntry so every
 * existing consumer (the status/date/action filters, grouping, search, the
 * RBF eligibility check) works on it unchanged. `blockIndex: 0` is what
 * `classifyEntryStatus` already routes to the `pending` bucket, and what
 * `isEntryReplaceable` already requires.
 *
 * @typedef {Object} PendingEntry
 * @property {string} key
 * @property {string} chainId
 * @property {string} address
 * @property {''} actionIndex     absent by definition: nothing has indexed it
 * @property {string} action
 * @property {0} blockIndex
 * @property {number} timestamp   ms; never 0, or the date filter drops the row
 * @property {string} txHash
 * @property {string} source
 * @property {object} raw
 * @property {null} link
 * @property {PendingMeta} pending
 */

/**
 * How long a broadcast transaction may go unseen by any mempool before the UI
 * stops calling it healthy (I-17). Twice the measured worst case: the decoder
 * polls its node every 60s, its getmempool response is cached 5s, the
 * explorer caches its snapshot 15s and the change detector polls every 5s, so
 * ~85s can pass with nothing wrong at all. A window that trips on a healthy
 * send teaches the user to ignore it.
 */
export const NETWORK_SEEN_WINDOW_MS = 180000;

/**
 * How long a transaction that HAS been seen may be absent from the mempool
 * before the UI says so (I-18). Covers the indexer's write lag behind the
 * shared 5s detector poll, so a transaction that is merely mid-confirmation
 * is not announced as dropped.
 */
export const DROPPED_GRACE_MS = 90000;

/** PendingTx statuses that describe a transaction which is ON the network. */
const LIVE_PENDING_STATUSES = new Set(['broadcasting', 'broadcast', 'rbf-replaced']);

/**
 * Statuses that describe a send in flight. Deliberately excludes the
 * pre-broadcast ones (composing / awaiting-signature / signed / queued:
 * nothing has been sent, and `queued` has its own banner) and `indexed` (the
 * confirmed entry is the truth by then). `failed` is not live either, but
 * History shows it through `isFailedPendingStatus`: a send the wallet gave up
 * on is the one outcome no explorer will ever report.
 *
 * @param {string} status
 */
export function isLivePendingStatus(status) {
    return LIVE_PENDING_STATUSES.has(String(status || ''));
}

/**
 * A record the wallet gave up on: compose, sign or broadcast threw and no
 * queued retry exists. Shown in History as a failed row, txid or not, because
 * a failure that never reached the network leaves no other trace anywhere.
 *
 * @param {string} status
 */
export function isFailedPendingStatus(status) {
    return String(status || '') === 'failed';
}

/**
 * An `indexed` record the wallet itself proved into a block. There is no
 * confirmed entry to be the truth for it (nothing indexes a plain transfer or
 * a rejected action), so it is the one `indexed` record History still shows.
 *
 * @param {{ status?: string, chainConfirmed?: boolean } | null | undefined} pendingTx
 */
export function isChainConfirmedRecord(pendingTx) {
    return Boolean(pendingTx) && String(pendingTx.status || '') === 'indexed' && pendingTx.chainConfirmed === true;
}

/** @param {unknown} hash */
function normalizeHash(hash) {
    // An object or array would stringify to a shared bogus identity and fold
    // every such malformed row into one entry.
    if (typeof hash !== 'string' && typeof hash !== 'number') return '';
    return String(hash || '').trim().toLowerCase();
}

/** @param {string} chainId @param {string} txHash */
function pendingKeyFor(chainId, txHash) {
    return `pending:${chainId}:${normalizeHash(txHash)}`;
}

const MAX_DATE_MS = 8.64e15;

/**
 * `first_seen` is unix SECONDS on the wire (the decoder column) but History
 * works in milliseconds throughout. Tolerate a value already in ms so a
 * future explorer change can't silently push every pending row 50,000 years
 * into the future.
 *
 * @param {unknown} firstSeen
 * @returns {number | null}
 */
export function firstSeenToMs(firstSeen) {
    const n = Number(firstSeen);
    if (!Number.isFinite(n) || n <= 0) return null;
    const ms = n < 1e12 ? Math.round(n * 1000) : Math.round(n);
    // Past the largest instant a Date holds, the stamp cannot be shown or
    // sorted meaningfully; the entry falls back to its own first sighting.
    return ms > MAX_DATE_MS ? null : ms;
}

/**
 * An entry's own time in milliseconds, or null when it carries none.
 *
 * A merged list holds two time scales at once. A confirmed entry is stamped
 * in unix SECONDS (the explorer hands over `blocks.block_time`) and a pending
 * one in milliseconds, so anything that orders or windows the merged list has
 * to read through here. Comparing the two scales raw puts every pending row
 * fifty thousand years above every confirmed one.
 *
 * @param {{ timestamp?: unknown } | null | undefined} entry
 * @returns {number | null}
 */
export function entryTimeMs(entry) {
    return firstSeenToMs(entry?.timestamp);
}

/** @param {unknown} iso */
function isoToMs(iso) {
    if (typeof iso !== 'string' || iso === '') return null;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
}

/**
 * Direction badge source (I-9). `out` wins over `in` so a self-send reads as
 * what the user did rather than what they received. No badge at all when
 * neither side is ours: the segment scan that produced `destinations` has a
 * known false-positive class, and a wrong "received" badge is worse than none.
 *
 * @param {{ source?: string, destinations?: string[] }} row
 * @param {Set<string>} ownAddresses  lowercased
 * @returns {'in' | 'out' | null}
 */
export function directionFor(row, ownAddresses) {
    const own = ownAddresses instanceof Set ? ownAddresses : new Set();
    const source = String(row?.source || '').toLowerCase();
    if (source && own.has(source)) return 'out';
    const dests = Array.isArray(row?.destinations) ? row.destinations : [];
    for (const d of dests) {
        if (own.has(String(d || '').toLowerCase())) return 'in';
    }
    return null;
}

/**
 * Build a pending entry from a mempool row (`sdk.getUnconfirmed`).
 *
 * @param {object} params
 * @param {string} params.chainId
 * @param {string} params.address        the wallet address this row was fetched for
 * @param {object} params.row            `{tx_hash, source, action, data, first_seen, destinations}`
 * @param {Set<string>} params.ownAddresses
 * @param {number} params.observedAtMs   local first-observed fallback, ms
 * @returns {PendingEntry | null}
 */
export function mempoolRowToEntry({ chainId, address, row, ownAddresses, observedAtMs }) {
    const txHash = normalizeHash(row?.tx_hash ?? row?.txHash);
    if (!txHash) return null;
    const destinations = Array.isArray(row?.destinations)
        ? row.destinations.map((d) => String(d || '')).filter(Boolean)
        : [];
    const source = String(row?.source || '');
    const firstSeenMs = firstSeenToMs(row?.first_seen ?? row?.firstSeen);
    return {
        key: pendingKeyFor(chainId, txHash),
        chainId,
        address,
        actionIndex: '',
        action: String(row?.action || 'ACTION').toUpperCase(),
        blockIndex: 0,
        // The date filter drops null-timestamp rows outright and History
        // defaults a 30-day window on, so a pending entry without a real
        // timestamp is an invisible entry. Network time when we have it,
        // our own first sighting when we don't.
        timestamp: firstSeenMs ?? observedAtMs,
        txHash,
        source,
        raw: {
            source,
            destination: destinations[0] || '',
            data: String(row?.data || ''),
        },
        link: null,
        pending: {
            origin: 'mempool',
            firstSeenMs,
            observedAtMs,
            broadcastAtMs: null,
            lastMempoolSeenMs: observedAtMs,
            direction: directionFor({ source, destinations }, ownAddresses),
            destinations,
            ownAddresses: [address],
            data: row?.data == null ? null : String(row.data),
            localStatus: null,
            pendingTxId: null,
            replaced: false,
            replacementTxHash: null,
            chainConfirmed: false,
            confirmedBlockIndex: null,
            confirmedAtMs: null,
            failed: false,
            error: null,
        },
    };
}

/**
 * Build a pending entry from a local PendingTx record. This is the entry the
 * user sees the instant a broadcast returns, before any mempool poll has run.
 *
 * A record the wallet itself proved into a block (`chainConfirmed`) builds an
 * entry too, still blockless in shape so the pending detail branch renders
 * it, but carrying the proof in its meta: that entry reads as confirmed
 * everywhere, and is dropped by the merge below the moment the explorer
 * lists the hash after all.
 *
 * @param {object} params
 * @param {string} params.chainId
 * @param {string} params.address
 * @param {object} params.pendingTx
 * @param {Set<string>} params.ownAddresses
 * @param {number} params.observedAtMs
 * @param {number | null} [params.lastMempoolSeenMs]  when a mempool read last
 *        listed this transaction, if it ever did
 * @returns {PendingEntry | null}
 */
export function pendingTxToEntry({
    chainId, address, pendingTx, ownAddresses, observedAtMs, lastMempoolSeenMs = null,
}) {
    const txHash = normalizeHash(pendingTx?.txid);
    const failed = isFailedPendingStatus(pendingTx?.status);
    const pendingTxId = pendingTx?.id ? String(pendingTx.id) : null;
    // A failed record may carry no txid at all (it died in compose or
    // signing); its own id is then the only identity the row has.
    if (!txHash && !(failed && pendingTxId)) return null;
    const chainConfirmed = isChainConfirmedRecord(pendingTx);
    if (!failed && !isLivePendingStatus(pendingTx?.status) && !chainConfirmed) return null;
    // A raw broadcast records "unknown" for the parties it can't name; that is
    // a placeholder, not an address, so the entry carries none.
    const addressOf = (value) => (value && value !== 'unknown' ? String(value) : '');
    const source = addressOf(pendingTx?.fromAddress);
    const destinations = addressOf(pendingTx?.toAddress) ? [addressOf(pendingTx.toAddress)] : [];
    const broadcastAtMs = isoToMs(pendingTx?.broadcastAt);
    // M2.2 records the network sighting on the record itself; until that row
    // lands the field is simply absent and the entry stays "awaiting network".
    const firstSeenMs = isoToMs(pendingTx?.mempoolSeenAt);
    const confirmedBlock = Number(pendingTx?.confirmedBlockIndex);
    // A failure is dated by its last write (the failure stamp), else by
    // when the send was started; never by the mempool, which never saw it.
    const failedAtMs = failed
        ? (isoToMs(pendingTx?.updatedAt) ?? broadcastAtMs ?? isoToMs(pendingTx?.createdAt))
        : null;
    // A proved send is dated like an indexed row, by its block: the moment
    // the wallet learned of that block is the nearest time it has to one, so
    // the row shows, sorts and files under the same time.
    const confirmedAtMs = chainConfirmed ? isoToMs(pendingTx?.confirmedAt) : null;
    return {
        key: pendingKeyFor(chainId, txHash || `ptx-${pendingTxId}`),
        chainId,
        address,
        actionIndex: '',
        action: String(pendingTx?.action || 'ACTION').toUpperCase(),
        blockIndex: 0,
        timestamp: failed
            ? (failedAtMs ?? observedAtMs)
            : (confirmedAtMs ?? firstSeenMs ?? broadcastAtMs ?? observedAtMs),
        txHash,
        source,
        raw: {
            source,
            destination: destinations[0] || '',
            tick: pendingTx?.tick || '',
            amount: pendingTx?.amount == null ? '' : String(pendingTx.amount),
            // `classifyEntryStatus` reads this field, so a failed local
            // record lands in the same Failed bucket as an indexer-rejected
            // action without every consumer learning a second rule.
            ...(failed && { status: 'failed' }),
        },
        link: null,
        pending: {
            failed,
            error: failed && pendingTx?.error != null ? String(pendingTx.error) : null,
            origin: 'local',
            firstSeenMs,
            observedAtMs,
            broadcastAtMs,
            lastMempoolSeenMs,
            direction: directionFor({ source, destinations }, ownAddresses),
            destinations,
            ownAddresses: [address],
            data: null,
            localStatus: String(pendingTx?.status || ''),
            pendingTxId: pendingTx?.id ? String(pendingTx.id) : null,
            replaced: String(pendingTx?.status || '') === 'rbf-replaced',
            replacedElsewhere: pendingTx?.replacedElsewhere === true,
            rbf: typeof pendingTx?.rbf === 'boolean' ? pendingTx.rbf : null,
            hasStoredPlan: pendingTx?.hasStoredPlan === true,
            hasWalletChange: pendingTx?.hasWalletChange === true,
            replacementTxHash: pendingTx?.rbfReplacement
                ? normalizeHash(pendingTx.rbfReplacement)
                : null,
            chainConfirmed,
            confirmedBlockIndex: chainConfirmed && Number.isInteger(confirmedBlock) && confirmedBlock > 0
                ? confirmedBlock
                : null,
            confirmedAtMs,
        },
    };
}

/**
 * Every own address either entry was read for. One transaction that pays two
 * of our addresses arrives once for each, and both amounts are ours.
 *
 * @param {PendingEntry} entry
 * @param {PendingEntry | null | undefined} other
 * @returns {string[]}
 */
export function mergedOwnAddresses(entry, other) {
    return [...new Set([entry, other].flatMap((e) => e?.pending?.ownAddresses ?? [e?.address]).filter(Boolean))];
}

/**
 * Fold a local entry into the mempool entry for the same transaction. The
 * mempool row wins on everything the network can tell us; the local record
 * contributes only what the network does not know: that it was OUR send, when
 * we broadcast it, and whether we have since replaced it.
 *
 * @param {PendingEntry} networkEntry
 * @param {PendingEntry} localEntry
 * @returns {PendingEntry}
 */
function foldLocalIntoNetwork(networkEntry, localEntry) {
    return {
        ...networkEntry,
        raw: { ...localEntry.raw, ...networkEntry.raw },
        pending: {
            ...networkEntry.pending,
            origin: 'both',
            ownAddresses: mergedOwnAddresses(networkEntry, localEntry),
            observedAtMs: Math.min(networkEntry.pending.observedAtMs, localEntry.pending.observedAtMs),
            broadcastAtMs: localEntry.pending.broadcastAtMs,
            lastMempoolSeenMs: networkEntry.pending.lastMempoolSeenMs,
            // Our own record is authoritative about direction: we know we sent
            // it, where the segment scan only guesses who the parties are.
            direction: localEntry.pending.direction || networkEntry.pending.direction,
            localStatus: localEntry.pending.localStatus,
            pendingTxId: localEntry.pending.pendingTxId,
            replaced: localEntry.pending.replaced,
            replacedElsewhere: localEntry.pending.replacedElsewhere === true,
            rbf: localEntry.pending.rbf,
            hasStoredPlan: localEntry.pending.hasStoredPlan === true,
            hasWalletChange: localEntry.pending.hasWalletChange === true,
            replacementTxHash: localEntry.pending.replacementTxHash,
            // A block is the one thing a mempool row cannot know about; only
            // our record can carry the proof, and it carries it across.
            chainConfirmed: localEntry.pending.chainConfirmed === true,
            confirmedBlockIndex: localEntry.pending.confirmedBlockIndex ?? null,
            confirmedAtMs: localEntry.pending.confirmedAtMs ?? null,
        },
    };
}

/**
 * Reconcile pending entries against each other and against the confirmed
 * feed, and return the merged list History should render.
 *
 * A pending entry whose hash is present in the confirmed feed is DROPPED,
 * not appended: that is the "upgrades in place" behavior, and it is also what
 * keeps a phantom (an action the indexer rejected at confirmation) from
 * outliving its mempool row.
 *
 * @param {object} params
 * @param {Array<object>} params.confirmed   entries from the explorer history feed
 * @param {Array<PendingEntry | null>} params.pending
 * @returns {{ entries: object[], pending: PendingEntry[] }}
 */
export function mergePendingEntries({ confirmed, pending }) {
    const confirmedSource = Array.isArray(confirmed) ? confirmed : [];
    const confirmedList = [];
    const confirmedIdentities = new Set();
    for (const entry of confirmedSource) {
        const actionIndex = String(entry?.actionIndex ?? '').trim();
        const identity = actionIndex ? `${entry?.chainId || ''}:${actionIndex}` : null;
        // One action can be returned by the history query for several wallet
        // addresses. It remains one confirmed action in the combined feed.
        if (identity && confirmedIdentities.has(identity)) continue;
        if (identity) confirmedIdentities.add(identity);
        confirmedList.push(entry);
    }
    const confirmedHashes = new Set();
    for (const e of confirmedSource) {
        const h = normalizeHash(e?.txHash);
        if (h) confirmedHashes.add(`${e.chainId}:${h}`);
    }

    /** @type {Map<string, PendingEntry>} */
    const byHash = new Map();
    for (const entry of Array.isArray(pending) ? pending : []) {
        if (!entry) continue;
        // A failed record with no txid has only its own key for identity;
        // keyed by an empty hash, every such failure would collapse into one.
        const id = entry.txHash ? `${entry.chainId}:${entry.txHash}` : entry.key;
        if (confirmedHashes.has(id)) continue;
        const existing = byHash.get(id);
        if (!existing) {
            byHash.set(id, entry);
            continue;
        }
        // Same transaction seen twice. Either from two of our addresses (both
        // parties are ours) or from two sources. Network-seen beats local.
        if (existing.pending.origin === 'local' && entry.pending.origin === 'mempool') {
            byHash.set(id, foldLocalIntoNetwork(entry, existing));
        } else if (existing.pending.origin === 'mempool' && entry.pending.origin === 'local') {
            byHash.set(id, foldLocalIntoNetwork(existing, entry));
        } else {
            // Two rows of the same rank: keep the one we saw first so the
            // entry's identity and its position do not flicker between polls.
            const first = existing.pending.observedAtMs <= entry.pending.observedAtMs ? existing : entry;
            byHash.set(id, {
                ...first,
                pending: {
                    ...first.pending,
                    ownAddresses: mergedOwnAddresses(existing, entry),
                    hasStoredPlan: existing.pending.hasStoredPlan === true || entry.pending.hasStoredPlan === true,
                    hasWalletChange: existing.pending.hasWalletChange === true || entry.pending.hasWalletChange === true,
                },
            });
        }
    }

    const pendingEntries = [...byHash.values()];
    return { entries: [...pendingEntries, ...confirmedList], pending: pendingEntries };
}

/**
 * The one answer to "what is going on with this pending transaction". The
 * timeline, the History row badge and the pending detail branch all read it,
 * because three components each deriving their own reading of the same fields
 * is how a row comes to say "waiting to confirm" beside a warning that the
 * network has never seen it.
 *
 * States, and each one is a claim the wallet can defend:
 *   `confirmed`         this wallet proved a block carries it, and no
 *                       explorer row exists to take the entry's place
 *   `awaiting-network`  we broadcast it; no mempool has reported it YET, and
 *                       not enough time has passed for that to be worrying
 *   `seen`              a mempool reported it; this is healthy pending
 *   `not-seen`          broadcast, and still unreported past the window
 *   `dropped`           a mempool DID report it and no longer does, with no
 *                       confirmation, past the grace window
 *   `replaced`          we replaced it ourselves via RBF
 *   `replaced-elsewhere` another transaction spent its coins, so it cannot
 *                       confirm (no mempool lists it and no block holds it)
 *
 * `confirmed` is the one state that speaks of a block, and it is a fact
 * about the transaction, not about any action: the service recorded none
 * for it, or it never carried one. Nothing else here says "accepted" or
 * implies the indexer validated anything. A mempool row is pre-validation
 * and the indexer can still reject it at confirmation (§7 honesty rule).
 *
 * `confirmed` outranks `replaced` deliberately: if the transaction we tried
 * to replace is the one a block took, the replacement is the dead one.
 *
 * @param {{ pending?: PendingMeta }} entry
 * @param {number} nowMs
 * @param {{ seenWindowMs?: number, droppedGraceMs?: number }} [windows]
 * `failed` is the wallet's own verdict, not the network's: it gave up before
 * the network took the send. Only a proven block outranks it, since a
 * "permanent" broadcast failure can still turn out to have landed.
 *
 * @returns {'confirmed' | 'awaiting-network' | 'seen' | 'not-seen' | 'dropped' | 'replaced' | 'replaced-elsewhere' | 'failed'}
 */
export function pendingDisplayState(entry, nowMs, windows) {
    const meta = entry?.pending;
    if (!meta) return 'awaiting-network';
    if (meta.chainConfirmed) return 'confirmed';
    if (meta.failed) return 'failed';
    if (meta.replaced) return 'replaced';

    const seenWindowMs = Number(windows?.seenWindowMs) > 0
        ? Number(windows.seenWindowMs)
        : NETWORK_SEEN_WINDOW_MS;
    const droppedGraceMs = Number(windows?.droppedGraceMs) > 0
        ? Number(windows.droppedGraceMs)
        : DROPPED_GRACE_MS;

    // Present in a mempool as of the latest read: unambiguously healthy.
    if (meta.origin === 'mempool' || meta.origin === 'both') return 'seen';

    // Nothing lists it and its coins are spent by another transaction.
    if (meta.replacedElsewhere) return 'replaced-elsewhere';

    // No mempool is reporting it right now. This includes a local record and
    // an incoming row remembered from the previous successful mempool read.
    if (meta.lastMempoolSeenMs != null) {
        // It WAS reported and is not any more. Confirmation is the usual
        // reason and it arrives on its own feed, so wait out the grace before
        // saying anything alarming.
        return nowMs - meta.lastMempoolSeenMs > droppedGraceMs ? 'dropped' : 'seen';
    }
    if (meta.firstSeenMs != null) {
        // A network sighting recorded on our own PendingTx (M2.2) without a
        // live row beside it: same situation, timed from that sighting.
        return nowMs - meta.firstSeenMs > droppedGraceMs ? 'dropped' : 'seen';
    }

    // Never reported by anything. The clock runs from our broadcast, not from
    // when this wallet session happened to start looking.
    const since = meta.broadcastAtMs ?? meta.observedAtMs;
    return nowMs - since > seenWindowMs ? 'not-seen' : 'awaiting-network';
}

/**
 * Whether an entry is still in flight: no block carries it as far as History
 * knows, and nothing has settled it either way. These are the rows of the
 * Pending section and of the merged sort's first rank. A blockless row whose
 * status pill already reads Confirmed (proved into a block by this wallet) or
 * Failed (given up on, dropped, or its coins spent elsewhere) is settled and
 * belongs with the other settled rows, so section and pill never disagree.
 *
 * Mirrors `classifyEntryStatus` (historyFilter.js, which imports this module)
 * for blockless entries: in flight exactly when that reads `pending`.
 *
 * @param {object} entry
 * @param {number} [nowMs]
 */
export function isInFlightEntry(entry, nowMs = Date.now()) {
    if (Number(entry?.blockIndex ?? 0) > 0) return false;
    const raw = entry?.raw || {};
    const statusField = String(raw.status || raw.STATUS || '').trim().toLowerCase();
    if (statusField === 'invalid' || statusField.startsWith('invalid:') || statusField === 'failed') return false;
    if (raw.valid === 0 || raw.valid === false) return false;
    if (!entry?.pending) return true;
    const state = pendingDisplayState(entry, nowMs);
    return state !== 'confirmed' && state !== 'failed'
        && state !== 'dropped' && state !== 'replaced-elsewhere';
}

/**
 * The time a settled row is ordered and dated by, in ms. A row this wallet
 * proved into a block has no block time of its own (nothing indexed it), so
 * the moment the wallet learned of that block stands in for it; every other
 * row uses its own clock.
 *
 * @param {object} entry
 * @returns {number | null}
 */
export function entryOrderTimeMs(entry) {
    if (Number(entry?.blockIndex ?? 0) <= 0 && entry?.pending?.chainConfirmed === true) {
        const confirmedAt = firstSeenToMs(entry.pending.confirmedAtMs);
        if (confirmedAt != null) return confirmedAt;
    }
    return entryTimeMs(entry);
}

/**
 * Merge newly observed per-chain heights without lowering a height already
 * shown to the user. An indexer replica can briefly answer from an older
 * snapshot, but that lag is not evidence that confirmations disappeared.
 * Missing and invalid readings leave the last reliable height in place.
 *
 * @param {Record<string, number>} previous
 * @param {Record<string, number>} observed
 * @returns {Record<string, number>}
 */
export function mergeMonotonicChainHeights(previous, observed) {
    const next = { ...(previous || {}) };
    for (const [chainId, value] of Object.entries(observed || {})) {
        const height = Number(value);
        if (!Number.isFinite(height) || height <= 0) continue;
        const prior = Number(next[chainId]);
        next[chainId] = Number.isFinite(prior) && prior > height ? prior : height;
    }
    return next;
}

/**
 * Sort order for a merged list (I-22): in-flight rows first, then every entry
 * newest first by its own clock. A blockless row that is already settled
 * (Confirmed or Failed, see `isInFlightEntry`) sorts with the settled rows by
 * `entryOrderTimeMs`, not with the pending ones.
 *
 * The clock is the point. History fans out over every chain the wallet uses
 * and merges the results into ONE list, and a block height is a per-chain
 * counter, not a shared time. Dogecoin's heights run millions above
 * Bitcoin's, so ordering the confirmed side by height alone parked every
 * DOGE row above every BTC row permanently, whatever their dates: a send
 * from three days ago sat above sends made today.
 *
 * Height and action index still decide ties, but only BETWEEN ROWS OF ONE
 * CHAIN, where they are a real sequence and finer than the block time both
 * rows share. Across chains they are two unrelated counters and comparing
 * them is the defect above.
 *
 * Exported so History and its tests agree on one comparator rather than each
 * carrying a copy.
 *
 * @param {object} a
 * @param {object} b
 * @param {number} [nowMs]  the clock "dropped" is judged against; pass one
 *        value for a whole sort so no row changes rank mid-sort
 */
export function compareMergedEntries(a, b, nowMs = Date.now()) {
    const aPending = isInFlightEntry(a, nowMs);
    const bPending = isInFlightEntry(b, nowMs);
    if (aPending !== bPending) return aPending ? -1 : 1;

    // An entry with no usable stamp sinks below every dated one. A zero would
    // instead float it to the top of an ascending subtraction.
    const aMs = (aPending ? entryTimeMs(a) : entryOrderTimeMs(a)) ?? -Infinity;
    const bMs = (bPending ? entryTimeMs(b) : entryOrderTimeMs(b)) ?? -Infinity;
    if (aMs !== bMs) return bMs - aMs;

    // Height and action index are a sequence only between indexed rows of
    // one chain; a blockless row has neither.
    const aBlock = Number(a?.blockIndex ?? 0);
    const bBlock = Number(b?.blockIndex ?? 0);
    if (aPending || a?.chainId !== b?.chainId || aBlock <= 0 || bBlock <= 0) return 0;
    if (bBlock !== aBlock) return bBlock - aBlock;
    return Number(b.actionIndex) - Number(a.actionIndex);
}
