// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { isAlreadyOnNetworkRejection, writeAfterSend } from './broadcastPermanence.js';

function recoveryFields(bundle) {
    return {
        carrier: bundle.carrier,
        commitPsbtHex: bundle.commitPsbtHex,
        commitTxid: bundle.commitTxid,
        revealPsbtHex: bundle.revealPsbtHex,
        carrierScripts: Array.isArray(bundle.carrierScripts) ? bundle.carrierScripts : [],
        recovery: bundle.recovery && typeof bundle.recovery === 'object' ? bundle.recovery : {},
    };
}

async function bookAccepted(onLegAccepted, phase, txid) {
    try { await onLegAccepted?.({ phase, txid }); } catch { /* accounting does not change broadcast outcome */ }
}

// Count "already known" as delivery: the node holds these exact bytes.
async function sendOrAlreadySent(broadcastTx, leg) {
    try {
        return await broadcastTx(leg.txHex);
    } catch (error) {
        if (isAlreadyOnNetworkRejection(error)) return { txid: leg.txid };
        throw error;
    }
}

async function broadcastCommit({ bundle, signed, broadcastTx, patchPending, recovery }) {
    let commitResult;
    try {
        commitResult = await sendOrAlreadySent(broadcastTx, signed.commit);
    } catch (error) {
        await patchPending({ ...recovery, phase: 'commit-failed', status: 'failed', error: error?.message || String(error) });
        throw error;
    }
    const acceptedCommitTxid = commitResult?.txid || signed.commit.txid;
    if (acceptedCommitTxid !== bundle.commitTxid) {
        const error = new Error('The network accepted a commit id that does not match the watcher bundle.');
        await writeAfterSend(() => patchPending({ ...recovery, phase: 'commit-mismatch', status: 'failed', error: error.message }));
        throw error;
    }
    await writeAfterSend(() => patchPending({ ...recovery, phase: 'commit-accepted', status: 'broadcast', txid: acceptedCommitTxid, commitLanded: true }));
    return acceptedCommitTxid;
}

async function broadcastReveal({ signed, broadcastTx, patchPending, recovery, commitTxid }) {
    let revealResult;
    try {
        revealResult = await sendOrAlreadySent(broadcastTx, signed.reveal);
    } catch (error) {
        await patchPending({
            ...recovery,
            phase: 'reveal-failed',
            status: 'broadcast',
            txid: commitTxid,
            commitLanded: true,
            error: error?.message || String(error),
        });
        return writeAfterSend(() => { throw error; });
    }
    const acceptedRevealTxid = revealResult?.txid || signed.reveal.txid;
    if (acceptedRevealTxid !== signed.reveal.txid) {
        const error = new Error('The network accepted a reveal id that does not match the signed transaction.');
        await patchPending({
            ...recovery,
            phase: 'reveal-mismatch',
            status: 'broadcast',
            txid: commitTxid,
            commitLanded: true,
            error: error.message,
        });
        throw error;
    }
    await patchPending({
        ...recovery,
        phase: 'reveal-accepted',
        status: 'broadcast',
        txid: signed.reveal.txid,
        commitLanded: true,
        revealTxid: signed.reveal.txid,
    });
    return signed.reveal.txid;
}

export async function broadcastWatcherBundle({
    bundle, signed, broadcastTx, waitForCommit, persistPending, patchPending, onLegAccepted,
}) {
    if (!bundle || !signed?.commit?.txHex || !signed?.reveal?.txHex) {
        throw new Error('Watcher bundle broadcast is incomplete.');
    }
    if (signed.commit.txid !== bundle.commitTxid) {
        throw new Error('The signed commit does not match the exported watcher bundle.');
    }
    const recovery = recoveryFields(bundle);
    await persistPending({
        ...recovery, phase: 'ready', status: 'broadcasting', txHex: signed.commit.txHex,
        revealTxHex: signed.reveal.txHex, revealTxid: signed.reveal.txid || null,
    });
    const commitTxid = await broadcastCommit({ bundle, signed, broadcastTx, patchPending, recovery });
    await bookAccepted(onLegAccepted, 'commit', commitTxid);
    await waitForCommit(commitTxid);
    const revealTxid = await broadcastReveal({ signed, broadcastTx, patchPending: (patch) => writeAfterSend(() => patchPending(patch)), recovery, commitTxid });
    await bookAccepted(onLegAccepted, 'reveal', revealTxid);
    return { txid: revealTxid, commitTxid };
}
