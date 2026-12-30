// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Taproot envelope commit-recovery records (§3.5).
//
// §3.5, verbatim on the requirement: "Before broadcasting a commit, the wallet
// durably persists {commit outpoint, internal key derivation path, tapleaf
// hash}. Cancel must be reconstructible from persisted state alone", surviving a
// crash between commit and reveal. The reason is unforgiving: the key-path
// cancel needs the internal key plus the tapleaf hash to reconstruct the tweak,
// and without them the funds sit in an address the wallet cannot re-derive.
//
// THIS MODULE DELIBERATELY BREAKS THE HOUSE PATTERN IN ONE WAY. Its siblings
// (activeAccountMemory, lastViewMemory, ...) swallow every storage error,
// because losing a UI preference is harmless and a throw would be worse. Here
// the opposite is true: a silently dropped write means the caller believes the
// record is safe, broadcasts the commit, and strands the coin. So writes FAIL
// LOUDLY and the caller must not broadcast unless the write returned.
//
// A shell whose signing code has no localStorage configures its own store; the
// functions below then answer with promises, so a caller always awaits them.
//
// NO SECRETS ARE STORED. The derivation PATH is not the key; the tapleaf hash,
// outpoint, address and value are all public the moment the reveal is on chain.
// Anyone holding this record and not the seed can do nothing with it.

const KEY = 'xc:envelopeCommits';

/** @typedef {{
 *   commitTxid: string, commitVout: number, commitValue: number,
 *   commitAddress: string, internalKeyPath: string, tapleafHash: string,
 *   coin?: string, accountId?: string, createdAt?: number
 * }} EnvelopeRecoveryRecord */

const REQUIRED = ['commitTxid', 'commitVout', 'commitValue', 'commitAddress',
                  'internalKeyPath', 'tapleafHash'];

/** @typedef {{ load: () => Promise<unknown>, save: (records: EnvelopeRecoveryRecord[]) => Promise<void> }} EnvelopeRecoveryStorage
 *   both reject when the shell's store refuses the call */

/** @type {EnvelopeRecoveryStorage | null} */
let shellStorage = null;
let shellTurn = Promise.resolve();

/**
 * Keep the records in a store the shell provides; null keeps them in localStorage.
 * @param {EnvelopeRecoveryStorage | null} storage
 */
export function configureEnvelopeRecoveryStorage(storage) {
    shellStorage = storage ?? null;
}

/**
 * Run one read or read-and-write of the shell's store after every earlier one
 * settles, so two sends at once cannot overwrite each other's record.
 *
 * @template T
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
function inShellTurn(work) {
    const turn = shellTurn.then(work);
    shellTurn = turn.then(() => {}, () => {});
    return turn;
}

function store() {
    if (typeof localStorage === 'undefined') {
        throw new Error('envelopeRecoveryMemory: no localStorage; refusing to report a commit as recoverable'); // i18n-ignore: developer-only storage error
    }
    return localStorage;
}

function readAll() {
    // Reads are tolerant: a corrupt blob must not make the recovery UI unusable,
    // and returning [] here is honest ("nothing recoverable is on record").
    try {
        const raw = store().getItem(KEY);
        if (!raw) return [];
        return recordsIn(JSON.parse(raw));
    } catch {
        return [];
    }
}

/** @param {unknown} value @returns {EnvelopeRecoveryRecord[]} */
function recordsIn(value) {
    return Array.isArray(value) ? value.filter((r) => r && typeof r === 'object') : [];
}

function isOutpoint(record, commitTxid, commitVout) {
    return record.commitTxid === commitTxid
        && (commitVout === undefined || Number(record.commitVout) === Number(commitVout));
}

function oldestFirst(records) {
    return records.slice().sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
}

/** Compare field by field: a shell's store may return a record's keys in another order. */
function isStored(records, entry) {
    return records.some((r) => Object.keys(entry).every((key) => entry[key] === undefined || r[key] === entry[key]));
}

/**
 * Persist a pending commit BEFORE it is broadcast.
 *
 * Throws when the record is incomplete or the write fails, and the caller must
 * treat a throw as "do not broadcast": an unrecorded commit is unrecoverable.
 * With a shell store a failed write rejects instead, under the same rule.
 *
 * @param {EnvelopeRecoveryRecord} record
 * @returns {EnvelopeRecoveryRecord[] | Promise<EnvelopeRecoveryRecord[]>} the full pending list, post-write
 */
export function recordPendingCommit(record) {
    if (!record || typeof record !== 'object') {
        throw new Error('envelopeRecoveryMemory: a recovery record is required before broadcasting a commit'); // i18n-ignore: developer-only invariant error
    }
    for (const field of REQUIRED) {
        const v = record[field];
        const missing = (field === 'commitVout' || field === 'commitValue')
            ? !Number.isFinite(Number(v))
            : (typeof v !== 'string' || v === '');
        if (missing) {
            throw new Error(`envelopeRecoveryMemory: "${field}" is required; without it the §3.5 cancel cannot be rebuilt`);
        }
    }
    const entry = { ...record, createdAt: Number(record.createdAt) || Date.now() };
    // Same outpoint twice (an RBF-replaced commit) replaces rather than duplicates,
    // because §3.5 requires the record to track the CURRENT commit: a stale record
    // against a replaced commit is itself the stranded-funds bug it warns about.
    const withEntry = (records) => [
        ...records.filter((r) => !isOutpoint(r, entry.commitTxid, entry.commitVout)), entry];
    if (shellStorage) {
        const storage = shellStorage;
        return inShellTurn(async () => {
            const next = withEntry(recordsIn(await storage.load()));
            await storage.save(next);
            if (!isStored(recordsIn(await storage.load()), entry)) {
                throw new Error('envelopeRecoveryMemory: the recovery record did not survive the write; do not broadcast the commit'); // i18n-ignore: developer-only storage error
            }
            return next;
        });
    }
    const next = withEntry(readAll());

    const serialized = JSON.stringify(next);
    store().setItem(KEY, serialized);
    // Read back rather than trust the write: quota rejections and private-mode
    // stubs can both accept setItem and keep nothing.
    if (store().getItem(KEY) !== serialized) {
        throw new Error('envelopeRecoveryMemory: the recovery record did not survive the write; do not broadcast the commit'); // i18n-ignore: developer-only storage error
    }
    return next;
}

/**
 * Every commit still awaiting a reveal, oldest first.
 * @returns {EnvelopeRecoveryRecord[] | Promise<EnvelopeRecoveryRecord[]>}
 */
export function listPendingCommits() {
    if (shellStorage) {
        const storage = shellStorage;
        return inShellTurn(async () => oldestFirst(recordsIn(await storage.load())));
    }
    return oldestFirst(readAll());
}

/**
 * Drop a record once its reveal is confirmed, or once the commit has been
 * cancelled. Tolerant by design: failing to clear leaves a spent commit listed,
 * which is noise, while failing to WRITE loses money. The asymmetry is the point.
 *
 * @param {string} commitTxid
 * @param {number} [commitVout]
 * @returns {EnvelopeRecoveryRecord[] | Promise<EnvelopeRecoveryRecord[]>} the remaining pending list
 */
export function clearPendingCommit(commitTxid, commitVout) {
    const others = (records) => records.filter((r) => !isOutpoint(r, commitTxid, commitVout));
    if (shellStorage) {
        const storage = shellStorage;
        return inShellTurn(async () => {
            const remaining = others(recordsIn(await storage.load()));
            await storage.save(remaining);
            return remaining;
        }).catch(() => []);
    }
    const remaining = others(readAll());
    try {
        store().setItem(KEY, JSON.stringify(remaining));
    } catch { /* see the note above: a failed clear is noise, not loss */ }
    return remaining;
}
