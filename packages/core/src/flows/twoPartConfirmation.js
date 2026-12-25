// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A two-part send pays through its reveal. Its record can name the commit
// while the reveal waits, so these helpers say which hash proves the send.

import { parseRawTx, rawTxid } from '../signers/verifySignedTx.js';
import { spendsOnlyCommit } from './broadcastPermanence.js';

const lower = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

/**
 * Find the reveal a record named by its commit still waits on. Null for every
 * record whose own txid is what proves it, an old commit-only record included.
 *
 * @param {object | null | undefined} record
 * @returns {{ txid: string, txHex: string | null } | null}
 */
export function awaitedRevealOf(record) {
    const own = lower(record?.txid);
    if (!own) return null;
    const stored = typeof record.revealTxHex === 'string' && record.revealTxHex ? record.revealTxHex : null;
    let txid = lower(record.revealTxid);
    let txHex = stored;
    try {
        if (!txid && stored) txid = rawTxid(stored);
        // Read the reveal from the bytes an older release kept under the commit's txid.
        if (!txid && spendsOnlyCommit(record.txHex, own)) {
            txHex = record.txHex;
            txid = rawTxid(txHex);
        }
    } catch {
        return null;
    }
    return txid && txid !== own ? { txid, txHex } : null;
}

/** List the other transactions in these records that spend a commit coin this record's reveal needs. */
export function rivalsOfReveal(record, records) {
    // Read the reveal from `txHex` when the queue stored it there and named only its txid.
    const own = awaitedRevealOf(record)?.txHex ?? record.txHex;
    const coinsOf = (txHex) => {
        try {
            return parseRawTx(txHex).inputs.map((i) => `${lower(i.prevTxHash)}:${i.prevTxIndex}`);
        } catch {
            return [];
        }
    };
    const needed = coinsOf(own).filter((coin) => coin.startsWith(`${lower(record.txid)}:`));
    if (needed.length === 0) return [];
    return records.flatMap((r) => [r?.txHex, r?.revealTxHex])
        .filter((txHex) => coinsOf(txHex).some((coin) => needed.includes(coin)))
        .map(rawTxid).filter((txid) => txid !== rawTxid(own));
}

/**
 * Name the transaction whose block confirms this record.
 *
 * @param {object | null | undefined} record
 * @returns {string | null}
 */
export function confirmingTxidOf(record) {
    return awaitedRevealOf(record)?.txid ?? record?.txid ?? null;
}

/**
 * Tell whether a block holds this record's commit while its reveal is still awaited.
 *
 * @param {object | null | undefined} record
 * @returns {boolean}
 */
export function awaitsRevealOfMinedCommit(record) {
    return record?.commitConfirmed === true && awaitedRevealOf(record) !== null;
}
