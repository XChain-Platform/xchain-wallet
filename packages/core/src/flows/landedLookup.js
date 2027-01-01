// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// "Does the network already have this transaction?", asked by its own txid.
//
// A broadcast that ends without an answer may have been delivered, and a node
// that says a coin is spent may be describing this very transaction. Only a
// positive answer counts there: the tracker refreshes about once a minute, so
// "not found" proves nothing and no caller may read it as "not sent".
//
// A coin that an older payment spends is asked about with `mayBeOnNetwork`, where
// only the encoder's clear "not here" ends the hold and a failed lookup keeps it.

import {
    classifyBroadcastFailure, isAlreadyOnNetworkRejection, isBroadcastUnanswered,
} from './broadcastPermanence.js';
import { legChainStatus } from './deployLegWait.js';
import { probeTxInclusion } from './txInclusionProbe.js';

/** Longest one lookup may hold up a send, across every read it makes. */
export const LANDED_LOOKUP_MS = 10_000;

/** What a kept send stores when its coins read as spent, possibly by itself. */
export const MAYBE_LANDED_MESSAGE = 'The coins this transaction spends appear spent, but the network could not confirm whether this transaction landed. Check your history before discarding it.';

/** Statuses the encoder gives a transaction it can see. */
const SEEN_STATUS = new Set(['mempool', 'chain']);
/** The status it gives when its node and its tracker both answered and neither has it. */
const ABSENT_STATUS = 'unknown';

// True when a read finds the transaction, false when the encoder says it is not
// there, null when nothing could be said.
async function lookUp({ sdk, txid, address }) {
    const encoder = sdk?.encoder;
    let absent = false;
    // Ask the encoder by txid first: its node's mempool holds a send whose change moved address.
    if (typeof encoder?.rpc === 'function') {
        try {
            const res = await encoder.rpc('get_tx_status', { txid });
            if (SEEN_STATUS.has(res?.status)) return true;
            absent = res?.status === ABSENT_STATUS;
        } catch { /* fall through to the older reads */ }
    }
    const status = await legChainStatus({ sdk, txid, address });
    if (status === 'confirmed' || status === 'mempool') return true;
    const notFound = absent ? false : null;
    if (typeof sdk?.getTransaction !== 'function') return notFound;
    const recorded = await probeTxInclusion({
        sdk: { getTransaction: (query, type) => sdk.getTransaction(query, type) },
        txids: [txid],
    });
    return recorded.has(txid) ? true : notFound;
}

async function lookUpInTime({ sdk, txid, address = null, limitMs = LANDED_LOOKUP_MS }) {
    const wanted = String(txid ?? '').trim().toLowerCase();
    if (!sdk || !/^[0-9a-f]{64}$/.test(wanted)) return null;
    let timer;
    const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(null), limitMs); });
    try {
        return await Promise.race([lookUp({ sdk, txid: wanted, address }).catch(() => null), limit]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Report whether a block or the mempool holds this transaction. A failed, slow
 * or empty lookup answers false, which means "not known", and it never throws.
 *
 * @param {{ sdk: any, txid: unknown, address?: string | null, limitMs?: number }} args
 * @returns {Promise<boolean>}
 */
export async function isOnNetwork(args) {
    return (await lookUpInTime(args)) === true;
}

/**
 * Report whether this transaction may still be on the network: true unless the
 * encoder answers that neither its node nor its tracker has it. It never throws.
 *
 * @param {{ sdk: any, txid: unknown, address?: string | null, limitMs?: number }} args
 * @returns {Promise<boolean>}
 */
export async function mayBeOnNetwork(args) {
    return (await lookUpInTime(args)) !== false;
}

/**
 * Tell whether the bytes a refused or unanswered send carried are on the network.
 * A clear refusal that can pass later is not looked up.
 *
 * @param {unknown} err
 * @param {() => Promise<boolean>} isLanded  looks those bytes up by their own txid
 * @returns {Promise<boolean>}
 */
export async function landedDespite(err, isLanded) {
    if (isAlreadyOnNetworkRejection(err)) return true;
    if (!isBroadcastUnanswered(err) && classifyBroadcastFailure(err) !== 'permanent') return false;
    return isLanded();
}
