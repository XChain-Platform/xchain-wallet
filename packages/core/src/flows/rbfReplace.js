// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// RBF replacement flow (§29.9): Speed-up / Cancel from History.
//
// The §29 cluster ships the UI surfaces (pending-tx rows in
// History.jsx surface Speed up + Cancel buttons). This flow is the
// contract those buttons call into. Real broadcast wiring depends on
// SDK / encoder support that lands as part of the §44.4 / §44.5
// cluster: building a replacement transaction that respends the
// original tx's UTXOs at a higher fee (Speed up) or routes them to a
// self-controlled output (Cancel).
//
// Until that engine wiring lands, the UI probes for a host-side
// `replaceTx` call through the shell's messaging layer and withholds the
// controls when it is absent. Direct callers still receive a typed error
// instead of pretending success.
//
// Output shape: `{ replacementTxHash, broadcastedAt, originalFee,
// replacementFee, feeIncrease }`.
// matches what the eventual handler will return; UI written against
// this contract today won't change when the engine ships.

import { t } from '../i18n/index.js';
import '../i18n/locales/en/flows.js';
import '../i18n/locales/en/send.js';
import { nativeTickKey, tickerForCoin } from '../registry/coinTicker.js';
import {
    CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS,
    resolveWalletSignedPolicyActive,
} from './protocolActivations.js';

const activeBroadcasts = new WeakMap();

function normalizedHash(value) {
    return String(value || '').trim().toLowerCase();
}

export class RbfNotSupportedError extends Error {
    constructor(reason) {
        super(reason || t('flows.rbf.unsupportedBuild'));
        this.name = 'RbfNotSupportedError';
    }
}

export class RbfInvalidEntryError extends Error {
    constructor(reason) {
        super(reason);
        this.name = 'RbfInvalidEntryError';
    }
}

/**
 * Whether the active shell exposes the replacement call used by this flow.
 *
 * @param {{ replaceTx?: unknown } | null | undefined} messaging
 * @returns {boolean}
 */
export function isReplaceCallAvailable(messaging) {
    return typeof messaging?.replaceTx === 'function';
}

export function isCpfpCallAvailable(messaging) {
    return typeof messaging?.cpfpTx === 'function';
}

/**
 * @typedef {object} RbfRequest
 * @property {string} chainId
 * @property {string} originalTxHash          the tx being replaced (for 'restore' this is the CANCEL tx)
 * @property {'speedup' | 'cancel' | 'restore'} strategy
 * @property {string} [restoreTxHash]         'restore' only: the spend being re-issued
 * @property {string} [feeRate]                explicit fee rate; when omitted, host picks a sensible bump
 * @property {string} [walletId]
 * @property {boolean} [preview]                return the fee quote without signing or broadcasting
 * @property {boolean} [acknowledgeActionLoss]  confirm an action-carrying cancel may discard the action
 */

/**
 * @typedef {object} RbfResult
 * @property {string} [replacementTxHash]
 * @property {string} [broadcastedAt]         ISO timestamp
 * @property {string} [originalFee]            original fee in native coin
 * @property {string} [replacementFee]         replacement fee in native coin
 * @property {string} [feeIncrease]           coin-denominated decimal string
 */

/**
 * Decide which fee-bump actions a History entry permits.
 *
 * Common requirements:
 *   - blockIndex === 0 (still in mempool)
 *   - txHash is present
 *   - the local record is neither failed nor already replaced, by this wallet
 *     or by another transaction that spent its coins
 *
 * Speed up accepts an RBF transaction with a stored plan or a local pending
 * plan the host can preview for wallet-owned CPFP change. Cancel stays RBF-only.
 *
 * @param {{ action?: string, blockIndex?: number, txHash?: string, chainId?: string }} entry
 * @param {{ descriptor?: { displayName?: string, feeStrategy?: { rbfSupported?: boolean } } | null }} [opts]
 *   the registry descriptor of `entry.chainId`
 * @returns {{ ok: boolean, canSpeedUp: boolean, canCancel: boolean, reason?: string }}
 */
export function isEntryReplaceable(entry, { descriptor } = {}) {
    const refused = (reason) => ({ ok: false, canSpeedUp: false, canCancel: false, reason });
    if (!entry || typeof entry !== 'object') {
        return refused(t('flows.rbf.noEntry'));
    }
    if (typeof entry.txHash !== 'string' || entry.txHash.length === 0) {
        return refused(t('flows.rbf.noHash'));
    }
    if (Number(entry.blockIndex) !== 0) {
        return refused(t('flows.rbf.alreadyConfirmed'));
    }
    // A blockless entry in shape only: the wallet proved the block itself
    // and keeps the entry so History can show it. Replacing it would bump
    // the fee on a transaction that is already mined.
    if (entry.pending?.chainConfirmed === true) {
        return refused(t('flows.rbf.alreadyConfirmed'));
    }
    if (!descriptor) {
        const chain = descriptor?.displayName || entry.chainId || 'this chain';
        return refused(t('send.rbf.unsupported', { chain }));
    }
    if (entry.pending?.failed === true || entry.pending?.replaced === true
        || entry.pending?.replacedElsewhere === true) {
        return refused(t('flows.rbf.notAllowed'));
    }
    const rbfSignalled = (entry.pending?.rbf ?? entry.rbf) === true;
    const hasStoredPlan = entry.pending?.hasStoredPlan === true;
    const hasWalletChange = entry.pending?.hasWalletChange === true
        || entry.pending?.walletOwnedChange === true
        || entry.pending?.canCpfp === true;
    const rbfAvailable = descriptor.feeStrategy?.rbfSupported === true
        && rbfSignalled && hasStoredPlan;
    const canSpeedUp = rbfAvailable || hasWalletChange;
    const canCancel = rbfAvailable;
    if (!canSpeedUp && !canCancel) {
        return refused(t('flows.rbf.notAllowed'));
    }
    return { ok: true, canSpeedUp, canCancel };
}

/**
 * Detect whether cancelling this entry would discard an XChain action carrier.
 *
 * @param {any} entry
 * @param {{ descriptor?: { coin?: string, nativeTicker?: string } | null }} [opts]
 * @returns {boolean}
 */
export function entryCarriesXChainAction(entry, { descriptor } = {}) {
    const pendingData = entry?.pending?.data;
    const rawData = entry?.raw?.data;
    if ((typeof pendingData === 'string' && pendingData.trim() !== '')
        || (typeof rawData === 'string' && rawData.trim() !== '')) return true;

    const action = String(entry?.action || '').trim().toUpperCase();
    if (action && action !== 'SEND' && action !== 'RECEIVE') return true;

    const tick = String(entry?.raw?.tick ?? entry?.tick ?? '').trim().toUpperCase();
    const chainCoin = String(entry?.chainId || '').split('-', 1)[0];
    const nativeTicker = nativeTickKey(descriptor) || tickerForCoin(chainCoin).toUpperCase();
    return Boolean(tick && nativeTicker && tick !== nativeTicker);
}

/**
 * Send the replacement request through the shell's messaging layer.
 *
 * @param {object} opts
 * @param {{ replaceTx?: (req: RbfRequest) => Promise<RbfResult> }} opts.messaging
 * @param {RbfRequest} opts.request
 * @returns {Promise<RbfResult>}
 */
export async function sendRbfRequest({ messaging, request } = {}) {
    if (!isReplaceCallAvailable(messaging)) {
        throw new RbfNotSupportedError(
            'Replacement engine pending; track §44.4 / §44.5 for the SDK + encoder work.',
        );
    }
    if (!request || typeof request !== 'object') {
        throw new RbfInvalidEntryError('replaceTx: request is required');
    }
    if (typeof request.chainId !== 'string' || request.chainId.length === 0) {
        throw new RbfInvalidEntryError('replaceTx: chainId is required');
    }
    if (typeof request.originalTxHash !== 'string' || request.originalTxHash.length === 0) {
        throw new RbfInvalidEntryError('replaceTx: originalTxHash is required');
    }
    if (request.strategy !== 'speedup'
        && request.strategy !== 'cancel'
        && request.strategy !== 'restore') {
        throw new RbfInvalidEntryError(`replaceTx: unknown strategy "${request.strategy}"`);
    }
    if (request.strategy === 'restore') {
        if (typeof request.restoreTxHash !== 'string' || request.restoreTxHash.length === 0) {
            throw new RbfInvalidEntryError('replaceTx: restoreTxHash is required for the restore strategy');
        }
        // A restore whose two hashes agree asks the engine to replace a
        // transaction with itself: it burns a fee bump and moves nothing.
        // The shape that produces it is a caller passing the ORIGINAL
        // hash as originalTxHash, which is the natural mistake here
        // (every other strategy takes the original), so it is rejected
        // rather than forwarded.
        if (normalizedHash(request.restoreTxHash) === normalizedHash(request.originalTxHash)) {
            throw new RbfInvalidEntryError(
                'replaceTx: restoreTxHash must differ from originalTxHash; '
                + 'originalTxHash is the cancel transaction being replaced.',
            );
        }
    }
    if (request.preview === true) return messaging.replaceTx(request);

    const lane = JSON.stringify([
        request.walletId || '', request.chainId, normalizedHash(request.originalTxHash),
    ]);
    const fingerprint = JSON.stringify([
        request.strategy, normalizedHash(request.restoreTxHash), request.feeRate ?? null,
    ]);
    let lanes = activeBroadcasts.get(messaging);
    if (!lanes) {
        lanes = new Map();
        activeBroadcasts.set(messaging, lanes);
    }
    const active = lanes.get(lane);
    // Share an identical request, but refuse a competing replacement for the same transaction.
    if (active?.fingerprint === fingerprint) return active.promise;
    if (active) throw new RbfInvalidEntryError('replaceTx: a replacement is already in progress');

    const promise = Promise.resolve().then(() => messaging.replaceTx(request));
    lanes.set(lane, { fingerprint, promise });
    try {
        return await promise;
    } finally {
        if (lanes.get(lane)?.promise === promise) lanes.delete(lane);
        if (lanes.size === 0) activeBroadcasts.delete(messaging);
    }
}

export async function sendCpfpRequest({ messaging, request } = {}) {
    if (!isCpfpCallAvailable(messaging)) {
        throw new RbfNotSupportedError(t('flows.rbf.unsupportedBuild'));
    }
    if (!request || typeof request !== 'object') {
        throw new RbfInvalidEntryError('cpfpTx: request is required');
    }
    if (typeof request.chainId !== 'string' || request.chainId.length === 0) {
        throw new RbfInvalidEntryError('cpfpTx: chainId is required');
    }
    if (typeof request.txid !== 'string' || request.txid.length === 0) {
        throw new RbfInvalidEntryError('cpfpTx: txid is required');
    }
    return messaging.cpfpTx(request);
}

/**
 * Convenience wrapper: validate the entry, build the request, send it.
 *
 * @param {{ messaging: any, entry: any, strategy: 'speedup' | 'cancel', walletId?: string, feeRate?: string, descriptor?: object | null, preview?: boolean, actionCancelAcknowledged?: boolean, forceCpfp?: boolean }} opts
 *   `descriptor` is the registry descriptor of `entry.chainId`, as `isEntryReplaceable` takes it
 * @returns {Promise<RbfResult>}
 */
export async function replaceFromHistoryEntry({
    messaging,
    entry,
    strategy,
    walletId,
    feeRate,
    descriptor,
    preview,
    actionCancelAcknowledged,
    forceCpfp = false,
} = {}) {
    const request = {
        chainId: entry?.chainId,
        originalTxHash: entry?.txHash,
        strategy,
        walletId,
        feeRate,
        ...(preview === true && { preview: true }),
    };
    if ((strategy === 'cancel' && !isReplaceCallAvailable(messaging))
        || (strategy === 'speedup'
            && !isReplaceCallAvailable(messaging)
            && !isCpfpCallAvailable(messaging))) {
        return sendRbfRequest({ messaging, request });
    }
    const check = isEntryReplaceable(entry, { descriptor });
    const allowed = strategy === 'cancel' ? check.canCancel : check.canSpeedUp;
    if (!allowed) throw new RbfInvalidEntryError(check.reason || t('flows.rbf.notAllowed'));
    const isActionCancel = strategy === 'cancel' && preview !== true
        && entryCarriesXChainAction(entry, { descriptor });
    if (isActionCancel && actionCancelAcknowledged !== true) {
        throw new RbfInvalidEntryError(
            'replaceTx: cancelling an XChain action requires explicit acknowledgement',
        );
    }
    if (isActionCancel) request.acknowledgeActionLoss = true;
    if (strategy === 'speedup') {
        const descriptorParityActive = await resolveWalletSignedPolicyActive({
            chainId: entry?.chainId,
            heights: CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS,
            getBlockHeight: async () => {
                if (typeof messaging?.getIndexerWatermark !== 'function') return null;
                const status = await messaging.getIndexerWatermark({
                    chainId: entry?.chainId,
                    fresh: true,
                });
                return status?.watermark;
            },
        });
        const cpfpRequest = {
            chainId: entry?.chainId,
            txid: entry?.txHash,
            walletId,
            feeRate,
            ...(preview === true && { preview: true }),
        };
        const descriptorAllowsRbf = descriptor?.feeStrategy?.rbfSupported === true;
        const rbfSignalled = (!descriptorParityActive || descriptorAllowsRbf)
            && (entry?.pending?.rbf ?? entry?.rbf) === true;
        if (!forceCpfp && rbfSignalled && isReplaceCallAvailable(messaging)) {
            const result = await sendRbfRequest({ messaging, request });
            if (result?.ok !== false || result?.code !== 'RBF_UNAVAILABLE') return result;
        }
        return sendCpfpRequest({ messaging, request: cpfpRequest });
    }
    if (!isReplaceCallAvailable(messaging)) return sendRbfRequest({ messaging, request });
    return sendRbfRequest({ messaging, request });
}

// ── Cancel undo (§37.2 / Cluster D FOLLOWUP 3) ──────────────────────
//
// Undoing a cancel is NOT re-broadcasting the original bytes. Once the
// cancel replacement is in the mempool it owns those UTXOs, and the
// original spend is now the lower-fee conflicting transaction every
// node will refuse. The only move that puts the money back on its way
// is a THIRD transaction that replaces the CANCEL at a higher fee and
// re-issues the original spend's outputs.
//
// That is what `strategy: 'restore'` asks the engine for, and it is why
// `originalTxHash` on a restore request carries the cancel's hash while
// the spend being reproduced rides in `restoreTxHash`. Getting those
// two backwards is the bug this pair of helpers exists to make
// impossible from the UI: `buildCancelUndo` is the only supported way
// to assemble the request.
//
// The window is short and the flow says so rather than pretending
// otherwise: once the cancel confirms, nothing can be replaced and the
// undo is gone for good.

/**
 * Snapshot taken at the moment a cancel is broadcast, carrying exactly
 * what the undo needs. Held by the UI for the life of the toast.
 *
 * @typedef {object} CancelUndoSnapshot
 * @property {string} chainId
 * @property {string} originalTxHash    the spend the user cancelled
 * @property {string} cancelTxHash      the replacement that cancelled it
 * @property {string} [walletId]
 */

/**
 * Build the undo snapshot from the cancelled entry plus the RbfResult
 * the cancel returned. Returns null when the pair cannot support an
 * undo, which is the UI's signal to show no Undo affordance at all
 * rather than a button that fails when pressed.
 *
 * @param {{ entry?: any, result?: any, walletId?: string }} opts
 * @returns {CancelUndoSnapshot | null}
 */
export function cancelUndoSnapshot({ entry, result, walletId } = {}) {
    const originalTxHash = entry?.txHash;
    const cancelTxHash = result?.replacementTxHash;
    const chainId = entry?.chainId;
    if (typeof chainId !== 'string' || chainId.length === 0) return null;
    if (typeof originalTxHash !== 'string' || originalTxHash.length === 0) return null;
    if (typeof cancelTxHash !== 'string' || cancelTxHash.length === 0) return null;
    // A host that echoed the original hash back as the replacement did
    // not actually broadcast a replacement; there is nothing to undo and
    // a restore built from it would be a self-replacement.
    if (normalizedHash(cancelTxHash) === normalizedHash(originalTxHash)) return null;
    return { chainId, originalTxHash, cancelTxHash, walletId };
}

/**
 * Is this snapshot still undoable? Fails closed on a confirmed cancel:
 * a mined transaction cannot be replaced, so the affordance has to be
 * withdrawn rather than left to fail at the node.
 *
 * @param {{ snapshot?: CancelUndoSnapshot | null, cancelBlockIndex?: number | null }} opts
 * @returns {{ ok: boolean, reason?: string }}
 */
export function isCancelUndoable({ snapshot, cancelBlockIndex } = {}) {
    if (!snapshot) return { ok: false, reason: t('flows.rbf.nothingToUndo') };
    if (Number(cancelBlockIndex) > 0) {
        return { ok: false, reason: t('flows.rbf.cancelConfirmed') };
    }
    return { ok: true };
}

/**
 * Assemble the restore request for a cancel snapshot. Separated from
 * the send so the mapping (cancel hash replaces, original hash is
 * re-issued) has one testable home.
 *
 * @param {{ snapshot: CancelUndoSnapshot, feeRate?: string }} opts
 * @returns {RbfRequest}
 */
export function buildCancelUndo({ snapshot, feeRate } = {}) {
    if (!snapshot) throw new RbfInvalidEntryError('undoCancel: snapshot is required');
    return {
        chainId: snapshot.chainId,
        // The cancel is what sits in the mempool now, so it is what the
        // undo replaces.
        originalTxHash: snapshot.cancelTxHash,
        strategy: 'restore',
        // The spend being put back on the wire.
        restoreTxHash: snapshot.originalTxHash,
        walletId: snapshot.walletId,
        feeRate,
    };
}

/**
 * Undo a cancel: replace the cancel transaction with a re-issue of the
 * spend it killed. Throws RbfNotSupportedError on a host without the
 * engine, exactly as the cancel itself does.
 *
 * @param {{ messaging: any, snapshot: CancelUndoSnapshot, cancelBlockIndex?: number | null, feeRate?: string }} opts
 * @returns {Promise<RbfResult>}
 */
export async function undoCancel({ messaging, snapshot, cancelBlockIndex, feeRate } = {}) {
    const check = isCancelUndoable({ snapshot, cancelBlockIndex });
    if (!check.ok) throw new RbfInvalidEntryError(check.reason);
    return sendRbfRequest({ messaging, request: buildCancelUndo({ snapshot, feeRate }) });
}
