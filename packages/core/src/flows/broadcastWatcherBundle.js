// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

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

export async function broadcastWatcherBundle({
    bundle,
    signed,
    broadcastTx,
    waitForCommit,
    persistPending,
    patchPending,
}) {
    if (!bundle || !signed?.commit?.txHex || !signed?.reveal?.txHex) {
        throw new Error('Watcher bundle broadcast is incomplete.');
    }
    if (signed.commit.txid !== bundle.commitTxid) {
        throw new Error('The signed commit does not match the exported watcher bundle.');
    }
    const recovery = recoveryFields(bundle);
    await persistPending({
        ...recovery,
        phase: 'ready',
        status: 'broadcasting',
        txHex: signed.commit.txHex,
        revealTxHex: signed.reveal.txHex,
        revealTxid: signed.reveal.txid || null,
    });

    let commitResult;
    try {
        commitResult = await broadcastTx(signed.commit.txHex);
    } catch (error) {
        await patchPending({ ...recovery, phase: 'commit-failed', status: 'failed', error: error?.message || String(error) });
        throw error;
    }
    const acceptedCommitTxid = commitResult?.txid || signed.commit.txid;
    if (acceptedCommitTxid !== bundle.commitTxid) {
        const error = new Error('The network accepted a commit id that does not match the watcher bundle.');
        await patchPending({ ...recovery, phase: 'commit-mismatch', status: 'failed', error: error.message });
        throw error;
    }
    await patchPending({ ...recovery, phase: 'commit-accepted', status: 'broadcast', txid: acceptedCommitTxid, commitLanded: true });
    await waitForCommit(acceptedCommitTxid);

    try {
        const revealResult = await broadcastTx(signed.reveal.txHex);
        const revealTxid = revealResult?.txid || signed.reveal.txid;
        await patchPending({
            ...recovery,
            phase: 'reveal-accepted',
            status: 'broadcast',
            txid: revealTxid,
            commitLanded: true,
            revealTxid,
        });
        return { txid: revealTxid, commitTxid: acceptedCommitTxid };
    } catch (error) {
        await patchPending({
            ...recovery,
            phase: 'reveal-failed',
            status: 'broadcast',
            txid: acceptedCommitTxid,
            commitLanded: true,
            error: error?.message || String(error),
        });
        throw error;
    }
}
