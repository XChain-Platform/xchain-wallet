// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §49.5 / G154 / Cluster G FOLLOWUP 2: broadcast-queue
// persistence across reload. The queue lives in-memory inside
// createBackgroundHost; v0.293.0 adds a pluggable storage adapter that
// rehydrates the in-memory map at host construction and writes back on
// every mutation, so a service-worker restart (extension) or a tab refresh
// (web) doesn't lose the user's signed-but-unbroadcast txs. The desktop
// host runs in Electron main, where the picker finds no storage, so its
// queue survives a lock (one shared store) but not a relaunch.
//
// Verifies:
//   1. broadcastQueueStorage.js exports createBroadcastQueueStorage;
//      the picker prefers chrome.storage.local when available, falls
//      back to localStorage, and returns null when neither is present.
//   2. createBackgroundHost imports the picker, accepts a
//      `broadcastQueueStorage` dep (default = picker output), and
//      tracks `queueLoaded`/`queueLoadPromise` so concurrent callers
//      share one rehydrate.
//   3. ensureQueueLoaded fires before every broadcast.queue.* route.
//   4. persistQueue runs after every mutating route AND after
//      pushQueueEntry (the auto-enqueue path).
//   5. Auto-enqueue callbacks await ensureQueueLoaded so a fast Send
//      after a worker restart can't race the rehydrate and orphan
//      prior items.
//   6. Eager `void ensureQueueLoaded()` fires at host construction so
//      the queue is typically warm by the time the renderer mounts.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const ext = join(wsRoot, 'packages', 'extension');

// --- 1. broadcastQueueStorage adapter picker ----------------------------

const storagePath = join(ext, 'src', 'background', 'broadcastQueueStorage.js');
assert.ok(existsSync(storagePath), 'broadcastQueueStorage.js exists');
const storage = readFileSync(storagePath, 'utf8');
assert.ok(
    /export function createBroadcastQueueStorage\(\)/.test(storage),
    'createBroadcastQueueStorage is a named export',
);
assert.ok(
    /typeof chrome !== 'undefined' && chrome\?\.storage\?\.local/.test(storage),
    'picker checks for chrome.storage.local first',
);
assert.ok(
    /typeof localStorage !== 'undefined'/.test(storage),
    'picker falls back to localStorage when chrome.storage is unavailable',
);
assert.ok(
    /return null/.test(storage),
    'picker returns null when neither API is reachable (in-memory only)',
);
assert.ok(
    /function coerceSnapshot\(v\)/.test(storage),
    'broadcastQueueStorage ships a defensive coerceSnapshot helper',
);
assert.ok(
    /typeof e\.id === 'string'[\s\S]+?typeof e\.chainId === 'string'[\s\S]+?typeof e\.signedTxHex === 'string'/.test(storage),
    'coerceSnapshot filters entries by id/chainId/signedTxHex shape',
);

// --- 2. createBackgroundHost wires the storage --------------------------

const bgPath = join(ext, 'src', 'background', 'createBackgroundHost.js');
const bg = readFileSync(bgPath, 'utf8');
assert.ok(
    /import \{ createBroadcastQueueStorage \} from '\.\/broadcastQueueStorage\.js'/.test(bg),
    'createBackgroundHost imports the storage picker',
);
assert.ok(
    /broadcastQueueStorage = createBroadcastQueueStorage\(\)/.test(bg),
    'createBackgroundHost destructures broadcastQueueStorage with the picker as default',
);
// The load latch lives on the queue store every host of a shell shares, so a
// host built after a lock sees the load (and the map) its predecessor made.
const storePath = join(ext, 'src', 'background', 'broadcastQueueStore.js');
assert.ok(existsSync(storePath), 'broadcastQueueStore.js exists');
const queueStoreSrc = readFileSync(storePath, 'utf8');
const enginePath = join(ext, 'src', 'background', 'broadcastQueueEngine.js');
assert.ok(existsSync(enginePath), 'broadcastQueueEngine.js exists');
const engineSrc = readFileSync(enginePath, 'utf8');
assert.ok(
    /loaded: false,/.test(queueStoreSrc) && /loadPromise: null,/.test(queueStoreSrc),
    'the queue store starts unloaded with no rehydrate in flight',
);
assert.ok(
    /const queueStore = broadcastQueueStore \?\? createBroadcastQueueStore\(\{ storage: broadcastQueueStorage \}\)/.test(bg),
    'createBackgroundHost serves a shared queue store, or a private one over its storage dep',
);
assert.ok(
    /async function ensureQueueLoaded\(\)/.test(engineSrc),
    'the queue engine defines ensureQueueLoaded',
);
assert.ok(
    /async function persistQueue\(\)/.test(engineSrc),
    'the queue engine defines persistQueue',
);
assert.ok(
    /if \(!queueStore\.loadPromise\)/.test(engineSrc) && /queueStore\.loadPromise = \(async \(\) => \{/.test(engineSrc),
    'ensureQueueLoaded uses a single-flight queueLoadPromise so concurrent callers share one rehydrate',
);

// --- 3. Every broadcast.queue.* route awaits ensureQueueLoaded ---------

for (const route of ['broadcast.queue.list', 'broadcast.queue.enqueue', 'broadcast.queue.broadcast', 'broadcast.queue.discard']) {
    const block = sliceRouteBody(bg, route);
    assert.ok(
        block && /await ensureQueueLoaded\(\)/.test(block),
        `${route} awaits ensureQueueLoaded`,
    );
}

// --- 4. Mutating routes persist after the change -----------------------

const broadcastBlock = sliceRouteBody(bg, 'broadcast.queue.broadcast');
// Removal re-resolves the entry by id AFTER the network await: `q` is the
// live shared array, and a discard or a second broadcast can shift it while
// this handler waits, so the index captured before the await may point at a
// different signed tx by the time the splice runs.
const REMOVE_BY_ID = /const cur = q\.findIndex\(\(e\) => e\.id === id\);\s*\n\s*if \(cur >= 0\) q\.splice\(cur, 1\);\s*\n\s*await persistQueue\(\);/;
assert.ok(
    broadcastBlock && REMOVE_BY_ID.test(broadcastBlock),
    'broadcast.queue.broadcast removes by re-resolved id, then persists',
);
assert.ok(
    broadcastBlock && !/q\.splice\(idx, 1\)/.test(broadcastBlock),
    'broadcast.queue.broadcast never splices by the pre-await index',
);
// The in-flight claim is taken synchronously, before the first await, so a
// second call for the same entry fails before broadcastTx runs.
{
    const firstAwait = broadcastBlock.indexOf('await ');
    const claim = broadcastBlock.indexOf('inFlightQueueBroadcasts.add(');
    assert.ok(claim > 0 && claim < firstAwait, 'the entry is claimed in-flight before the first await');
    assert.ok(
        /finally \{\s*\n\s*inFlightQueueBroadcasts\.delete\(claim\);/.test(broadcastBlock),
        'the in-flight claim is released in a finally',
    );
}
// This queue retries on demand, so it needs the same permanence
// verdict the core drain applies. A signed transaction whose inputs are gone
// can never confirm; leaving it listed invites the user to press "Broadcast
// now" forever on dead bytes, and the recovery is a fresh compose. Transient
// failures must still stay queued, which is the whole point of the surface. So
// must a reveal whose only inputs are its own commit's outputs, not yet seen.
assert.ok(
    broadcastBlock && /flows\.classifyBroadcastFailure\(err, \{/.test(broadcastBlock),
    'broadcast.queue.broadcast classifies a failed retry',
);
assert.ok(
    broadcastBlock
        && /const permanent = !broadcastUnanswered && flows\.classifyBroadcastFailure\(err, \{\s*\n\s*spendsOwnCommit: await spendsOwnCommit\(vault, entry, rawTxOutpoints\(entry\.signedTxHex\)\),\s*\n\s*\}\) === 'permanent';/.test(broadcastBlock)
        && /if \(permanent\)\s*\{\s*\n\s*const cur = q\.findIndex\(\(e\) => e\.id === id\);\s*\n\s*if \(cur >= 0\) q\.splice\(cur, 1\);\s*\n\s*await persistQueue\(\);/.test(broadcastBlock),
    'a PERMANENT failure drops the entry from the queue and persists that',
);assert.ok(
    broadcastBlock && /\}\s*\n\s*throw err;/.test(broadcastBlock),
    'the failure still propagates to the caller, permanent or not',
);
{
    // The transient path must NOT splice: a still-valid signed tx that hit a
    // dead node has to remain retryable, and losing it loses its fee.
    //
    // Exactly two branches of the catch remove an entry, and each removes it
    // because the bytes are settled rather than retryable: a PERMANENT
    // rejection of bytes whose every attempt was refused; and an entry the
    // node answers as already known, or the network shows by txid, which goes
    // through the one delivered settlement. Everything else stays queued.
    const catchBlock = broadcastBlock.slice(
        broadcastBlock.indexOf('} catch (err)'),
        // The catch can rethrow early (a freeze refusal), so the block ends at
        // its final rethrow, after every removal branch.
        broadcastBlock.lastIndexOf('throw err;'),
    );
    const splices = (catchBlock.match(/q\.splice/g) || []).length;
    assert.equal(splices, 1, 'only the permanent branch removes the entry itself');
    assert.equal((catchBlock.match(/await settleDeliveredEntry\(/g) || []).length, 1,
        'only the already-on-network branch settles the entry as delivered');
    const settleBody = /async function settleDeliveredEntry\(\{([\s\S]+?)\n {4}\}\n/.exec(bg)?.[1] ?? '';
    assert.equal((settleBody.match(/q\.splice/g) || []).length, 1, 'the delivered settlement removes the entry once');
    assert.ok(
        /if \(saysAlreadyOnNetwork\(err\) \|\| \(attempted[^{]+await isLanded\(entry\.signedTxHex\)\)\) \{/.test(catchBlock),
        'the second removal is guarded on the node already holding these bytes, for every entry',
    );
    assert.ok(
        catchBlock.indexOf('saysAlreadyOnNetwork(err)') < catchBlock.indexOf('classifyBroadcastFailure(err, {'),
        'the already-on-network check runs before the permanence verdict can retire the entry',
    );
    // A delivered entry settles as broadcast, never as failed: recording a landed
    // transaction as failed is what invites the re-compose that can spend twice.
    assert.ok(
        /alreadyOnNetwork: true/.test(catchBlock) && /status: 'broadcast'/.test(settleBody),
        'the already-on-network branch settles the record as broadcast and says so to the caller',
    );
}

const discardBlock = sliceRouteBody(bg, 'broadcast.queue.discard');
assert.ok(
    discardBlock && /const cur = q\.findIndex\(\(e\) => e\.id === req\?\.id\);\s*\n\s*if \(cur >= 0\) q\.splice\(cur, 1\);\s*\n\s*await persistQueue\(\);/.test(discardBlock),
    'broadcast.queue.discard persists after the splice',
);
assert.ok(
    discardBlock.indexOf('flows.discardQueuedBroadcast(') < discardBlock.indexOf('q.splice('),
    'broadcast.queue.discard retires or journals the record before the entry leaves the queue',
);
// pushQueueEntry starts a background save too, for the vault rebuild that
// pushes in a loop; lanes needing the entry on disk await their own save.
const pushBodyMatch = /function pushQueueEntry\([^)]*\)\s*\{([\s\S]+?)\n\s{4}\}\s*\n\s{4}return \{/.exec(engineSrc);
assert.ok(pushBodyMatch, 'pushQueueEntry body parses');
assert.ok(
    /getQueue\(walletId\)\.push\(stored\);/.test(pushBodyMatch[1])
        && /void persistQueue\(\)/.test(pushBodyMatch[1]),
    'pushQueueEntry fires void persistQueue() after the in-memory push',
);

// --- 5. Auto-enqueue callbacks await ensureQueueLoaded -----------------

assert.ok(
    /function enqueueOnBroadcastFailure\(walletId\) \{[\s\S]+?return async \(entry\) => \(await enqueueSignedBroadcast\(walletId, entry\)\)\.persisted;/.test(engineSrc),
    'the shared onBroadcastFailure hook returns the queue save verdict',
);
assert.ok(
    /async function enqueueSignedBroadcast\(walletId, entry\) \{[\s\S]*?await ensureQueueLoaded\(\);[\s\S]*?const twin = liveTwinOf\(walletId, entry\);\s*if \(twin\) adoptSnapshotVerdict\(twin, entry\);\s*const stored = twin \?\? pushQueueEntry\(walletId, entry\);\s*return \{ entry: stored, persisted: await persistQueue\(\) \};/.test(engineSrc),
    'the shared enqueue path loads, deduplicates, and persists signed broadcasts',
);
assert.ok(
    !/async \(entry\) => \{ pushQueueEntry\(/.test(bg) && !/async \(entry\) => \{ pushQueueEntry\(/.test(engineSrc),
    'no route builds its own hook that skips the rehydrate',
);

// --- 6. Eager load at construction -------------------------------------

assert.ok(
    /void ensureQueueLoaded\(\)/.test(bg),
    'createBackgroundHost kicks off ensureQueueLoaded eagerly',
);

console.log('broadcast-queue-persistence smoke OK');

/**
 * Pull out the body of a host.register('<route>', ...) call so we can
 * assert against the route-specific code without false positives from
 * unrelated awaits / persists elsewhere in the file. Walks past the
 * `=>` token before counting braces so destructured params don't
 * confuse the brace-depth tracker.
 */
function sliceRouteBody(src, route) {
    // Escapes every regex metacharacter (not just '.') so a literal string
    // can be embedded in `new RegExp()` without a stray backslash in the
    // input changing how the following character is interpreted.
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`host\\.register\\(\\s*['"]${escaped}['"]`, 'g').exec(src);
    if (!m) return null;
    const arrowIdx = src.indexOf('=>', m.index);
    if (arrowIdx < 0) return null;
    const bodyOpen = src.indexOf('{', arrowIdx);
    if (bodyOpen < 0) return null;
    let i = bodyOpen;
    let depth = 0;
    for (; i < src.length; i++) {
        const c = src[i];
        if (c === '{') depth++;
        else if (c === '}') {
            depth--;
            if (depth === 0) break;
        }
    }
    return src.slice(m.index, i + 1);
}
