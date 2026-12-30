// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// What the ordinary sends stored in a vault paid, for a job that must not pay the
// same people again.
//
// A fee bump stores a new record that replaces the first, so a send and all its
// replacements count as one payment. It is paid only when the network shows one of
// them. A send that failed, dropped out or cannot be read is unclear.

import { confirmingTxidOf } from '../twoPartConfirmation.js';
import { LARGE_MULTI_SEND_JOB_KIND } from './jobStore.js';
import { sendLegsOf } from './planBatches.js';

const AMOUNT = /^\d+(?:\.\d+)?$/;
// A send stays in review for a while before it is signed or given up.
const REVIEW_MS = 10 * 60 * 1000;
const CACHED_TXIDS = 2_000;

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const time = (value) => (Number.isFinite(value) ? value : Date.parse(value));

// Finding the paying transaction reads the signed bytes, so it is kept.
function payingTxid(record, txids) {
    if (!record.txid) return null;
    if (!record.txHex && !record.revealTxHex && !record.revealTxid) return record.txid;
    const key = [record.id, record.txid, record.revealTxid, record.txHex, record.revealTxHex].join(' ');
    if (!txids.has(key)) {
        if (txids.size >= CACHED_TXIDS) txids.clear();
        txids.set(key, confirmingTxidOf(record));
    }
    return txids.get(key);
}

function sendsTokens(record) {
    if (record.params?.[LARGE_MULTI_SEND_JOB_KIND] || record.parentTxid) return false;
    const action = text(record.decodedAction?.action) || record.action;
    return action === 'SEND' || action === 'BATCH';
}

function legsOfParams(params) {
    const legs = (Array.isArray(params?.LEGS) && params.LEGS.length > 0 ? params.LEGS : [params ?? {}])
        .map((leg) => ({
            address: text(leg?.DESTINATION ?? params?.DESTINATION),
            tick: text(leg?.TICK ?? params?.TICK),
            amount: text(String(leg?.AMOUNT ?? params?.AMOUNT ?? '')),
        }));
    // A token named by number cannot be matched to one named in a list.
    return legs.every(({ address, tick, amount }) => address && tick && !tick.startsWith('^') && AMOUNT.test(amount))
        ? legs : null;
}

// The payments a send makes, null when they cannot be read, or none when it is a
// batch without a SEND in it.
function legsOf(record) {
    const params = record.params ?? record.decodedAction?.params;
    const action = text(record.decodedAction?.actionString);
    const command = text(params?.COMMAND) || (action.startsWith('BATCH|') ? action.split('|').slice(2).join('|') : '');
    if (command) {
        const sends = command.split(';').filter((part) => /^\s*SEND\|/i.test(part)).map((part) => sendLegsOf(part.trim()));
        if (sends.length === 0) return [];
        return sends.includes(null) ? null : sends.flat();
    }
    return legsOfParams(params) ?? (action ? sendLegsOf(action) : null);
}

function isCancel(record, root) {
    return record !== root && record.toAddress === record.fromAddress && root.toAddress !== root.fromAddress;
}

function wasSigned(record) {
    return Boolean(record.txid || record.txHex || record.commitTxid)
        || ['signed', 'queued', 'broadcasting', 'broadcast', 'indexed', 'rbf-replaced'].includes(record.status);
}

function inReview(record) {
    return ['composing', 'awaiting-signature'].includes(record.status)
        && !(Date.now() - time(record.createdAt) >= REVIEW_MS);
}

// 'paid', 'unclear', or null when none of these records paid or can pay.
function answerOf(root, members, proofOf, txids) {
    const proofs = members.map((record) => ({
        cancel: isCancel(record, root), proof: proofOf(payingTxid(record, txids)),
    }));
    if (proofs.some(({ cancel, proof }) => !cancel && (proof === 'paid' || proof === 'sending'))) return 'paid';
    if (proofs.some(({ cancel, proof }) => proof === 'refused' || (cancel && proof === 'mined'))) return null;
    return members.some((record) => wasSigned(record) || inReview(record)) ? 'unclear' : null;
}

/**
 * List what the ordinary sends from a job's address paid.
 *
 * @param {object[]} records  every pending record in the vault
 * @param {{ chainId: string, source: string, descriptor: object }} self  where the job pays from
 * @param {object} tools
 * @param {(txid: string|null) => string|null} tools.proofOf  what the network last said about a transaction
 * @param {(leg: object, descriptor: object) => object} tools.matchedBy  the names a payment is matched by
 * @param {(values: string[]) => string} tools.amountOf
 * @param {Map<string, string>} tools.txids  the paying transactions found so far
 * @returns {object[]}  one entry per payment; `at` is when it was sent, and `person` is null
 *   when the record names only the address
 */
export function ordinaryPayments(records, self, {
    proofOf, matchedBy, amountOf, txids,
}) {
    const sends = records.filter((record) => record && sendsTokens(record)
        && `${text(record.chain)}-${text(record.network) || 'mainnet'}` === self.chainId);
    if (sends.length === 0) return [];
    const byId = new Map(sends.map((record) => [record.id, record]));
    const families = new Map();
    for (const record of sends) {
        let root = record;
        const seen = new Set([root.id]);
        while (byId.has(root.rbfReplacesPendingTxId) && !seen.has(root.rbfReplacesPendingTxId)) {
            root = byId.get(root.rbfReplacesPendingTxId);
            seen.add(root.id);
        }
        if (!families.has(root.id)) families.set(root.id, { root, members: [] });
        families.get(root.id).members.push(record);
    }
    return [...families.values()].flatMap(({ root, members }) => {
        const from = text(root.fromAddress);
        const known = from !== '' && from !== 'unknown' && Boolean(self.source);
        if (known && matchedBy({ address: from, tick: '' }, self.descriptor).address !== self.source) return [];
        const answer = answerOf(root, members, proofOf, txids);
        if (!answer) return [];
        const legs = members.map(legsOf).find(Boolean);
        const at = Math.max(...[root.broadcastAt, root.createdAt].map(time).filter(Number.isFinite));
        const reads = members.map((record) => ({ txid: payingTxid(record, txids), legs: null })).filter(({ txid }) => txid);
        const sent = { id: root.id, reads, at };
        if (!legs) {
            const to = text(root.toAddress);
            return to && to !== 'unknown' && to !== from
                ? [{ ...sent, ...matchedBy({ address: to, tick: '' }, self.descriptor), person: null, amount: '', sure: false }]
                : [];
        }
        return legs.map((leg) => ({
            ...sent,
            ...matchedBy(leg, self.descriptor),
            amount: amountOf([leg.amount]),
            sure: known && answer === 'paid',
        }));
    });
}
