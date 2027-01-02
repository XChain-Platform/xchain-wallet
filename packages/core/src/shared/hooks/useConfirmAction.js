import '../../i18n/locales/en/screens/g16.js';
import { t } from '../../i18n/index.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// useConfirmAction (§5.1, §5.3.5).
//
// Drives the single-encode confirm pipeline. All SDK work is HOST-side
// (the React tree only reaches the host over `messaging`): the injected
// `compose` runs composeForConfirm + the tamper check in the background
// and resolves with an already-verified HostComposeWireEnvelope (see
// ../../flows/composeActionForConfirm.js); `preflight` runs
// sdk.preflight in the background. The hook itself is a pure UI state
// machine: compose PRE-OPEN, open the modal, stream pre-flight, and on
// Approve re-check staleness (and,, the native-coin protocol fee this
// PSBT already pays) before signing the byte-identical PSBT. One
// modal per window, enforced by a module-level singleton (React context
// would miss independently-mounted trees). Each invocation owns one
// AbortController; Reject/close aborts everything and a superseded report
// never renders.
//
// The hook exposes reactive state for <ConfirmActionModal> plus approve()/
// reject() the modal buttons call. confirm() resolves with onApprove's own
// return value verbatim, or rejects with a documented reason (`busy`,
// `user-rejected`) so forms can skip error toasts on Reject.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    broadcastFailureKindFromError,
    BROADCAST_FAILED_TRANSIENT_UNSAVED_NAME,
    isAlreadyOnNetworkRejection,
} from '../../flows/broadcastPermanence.js';
import { reserveFromSimulation } from '../../flows/reserveFromSimulation.js';
import {
    CHANGE_READY_TIMEOUT_MS, isChangeNotReadyError, waitForTrackerReady,
} from '../../flows/waitForTrackerReady.js';
import { openChangeWait } from '../components/ChangeWaitDialog.jsx';
import { livenessMessage } from '../../flows/inputLiveness.js';
import { compareNativeFeeQuote, isNativeFeeRefusal, nativeFeeChangedError } from '../../flows/nativeFeeRequote.js';
import { nativeFeeSafetyLimitForChain } from '../../sdk/feeSafety/limits.js';
import { isHardPreflightFinding, preflightFindingKey } from '../utils/preflightFindingKey.js';
import { APPROVE_REFUSAL_NAME } from '../utils/approveRefusal.js';
import {
    clearQueuedResultHandoff,
    setQueuedResultHandoff,
} from '../utils/submitFailureMessage.js';
import { holdAutoLock } from './autoLockGuard.js';
import { isHwSignBack } from '../../signers/hardwareSession.js';
import { clearArmedChoices, disarmAdvanced, pinArmedChoices } from '../components/formStandard/advancedOptions.js';
import { randomUUID } from '../../util/uuid.js';
import { watchRequestFrom } from '../../watch/buildWatchRequest.js';
import { clearPendingRequest, setPendingRequest } from '../../watch/watchHost.js';

// Module-level singleton: only ONE confirm modal may be live per window.
let activeInstanceId = null;
// True until the live request is built and its confirmation opens.
let activePreparing = false;
const confirmEndListeners = new Set();

/**
 * Clear the live confirmation and tell the shells how it ended.
 *
 * @param {{ approved: boolean, left: boolean }} outcome
 */
function endActiveConfirm(outcome) {
    activeInstanceId = null;
    activePreparing = false;
    for (const listener of [...confirmEndListeners]) {
        try { listener(outcome); } catch { /* one shell's listener cannot stop the others */ }
    }
}

export class ConfirmActionBusyError extends Error {
    constructor({ preparing = false } = {}) { super(preparing ? t('screen.useConfirmAction.requestBeingPrepared', {}, 'Another request is still being prepared. Wait for it to finish, then try again.') : t('screen.useConfirmAction.confirmationAlreadyInProgress', {}, 'A confirmation is already in progress in this window.')); this.name = 'ConfirmActionBusyError'; this.reason = 'busy'; }
}
export class UserRejectedError extends Error {
    constructor() { super(t('screen.useConfirmAction.userRejectedAction', {}, 'User rejected the action.')); this.name = 'UserRejectedError'; this.reason = 'user-rejected'; }
}

/**
 * Mark an error an onApprove callback throws before it signs anything, such as
 * an Approve-time re-read that finds the reviewed terms changed. Approve then
 * hands the encoder's reserved inputs back, so the fresh review the refusal
 * asks for can compose instead of finding every input held for minutes.
 *
 * @template {Error} E
 * @param {E} err
 * @returns {E}
 */
export function refusedBeforeSigning(err) {
    return Object.assign(err, { refusedBeforeSigning: true });
}

/**
 * Ends a wait for the balance service when the review ends or when a field was
 * edited since the build was asked for: the wait would open a review that no
 * longer matches the form. A build that is never refused is not affected.
 * A wait for the change of the last transaction is shown, with Cancel.
 *
 * @param {AbortSignal} reviewSignal
 * @param {() => void} cancel  ends the review when the person presses Cancel
 */
function trackerWaitControl(reviewSignal, cancel) {
    const controller = new AbortController();
    let closeWait = null;
    const close = () => {
        closeWait?.();
        closeWait = null;
    };
    const end = () => {
        controller.abort();
        close();
    };
    const page = typeof document === 'undefined' ? null : document;
    let waiting = false;
    let edited = false;
    const onEdit = (event) => {
        if (event.target?.closest?.('[type="search"], [role="search"]')) return;
        edited = true;
        if (waiting) end();
    };
    reviewSignal.addEventListener('abort', end, { once: true });
    page?.addEventListener('input', onEdit, true);
    if (reviewSignal.aborted) end();
    return {
        signal: controller.signal,
        begin(_attempt, _retryInMs, error) {
            waiting = true;
            if (edited) end();
            else if (!closeWait && !controller.signal.aborted && isChangeNotReadyError(error)) closeWait = openChangeWait(cancel);
        },
        stop() {
            close();
            reviewSignal.removeEventListener('abort', end);
            page?.removeEventListener('input', onEdit, true);
        },
    };
}

/** @typedef {'idle'|'composing'|'preflighting'|'ready'|'signing'|'rechecking'|'done'|'error'|'signed-not-broadcast'} ConfirmPhase */

export const STALENESS_MS = 30000;

// Phases during which the confirm PAGE is on screen in place of the form.
// `composing` runs PRE-OPEN (the form's own button spins) and the terminal
// phases are settled by the confirm() promise, so neither belongs here.
const OPEN_PHASES = Object.freeze(['preflighting', 'ready', 'signing', 'rechecking']);

/**
 * Is the confirm page currently rendered in place of the invoking form?
 * Single source of the phase list for every surface that swaps itself out.
 *
 * @param {ConfirmPhase | string | null | undefined} phase
 */
export function isConfirmOpenPhase(phase) {
    return OPEN_PHASES.includes(/** @type {string} */ (phase));
}

/**
 * Describe the watch request update caused by a confirm phase transition.
 *
 * @param {ConfirmPhase | string | null | undefined} previousPhase
 * @param {ConfirmPhase | string | null | undefined} nextPhase
 * @returns {'publish' | 'withdraw' | null}
 */
export function watchRequestTransition(previousPhase, nextPhase) {
    if (nextPhase === 'ready' && previousPhase !== 'ready') return 'publish';
    if (isConfirmOpenPhase(previousPhase) && !isConfirmOpenPhase(nextPhase)) return 'withdraw';
    return null;
}

function requestFromComposed(composed) {
    const details = Array.isArray(composed?.decoded?.details) ? composed.decoded.details : [];
    const detail = (label) => String(details.find((row) => label.test(String(row?.label || '')))?.value ?? '').trim();
    const amount = detail(/^(amount|quantity)$/i);
    const token = detail(/^token$/i);
    const amountText = amount && token && !amount.toUpperCase().endsWith(` ${token.toUpperCase()}`)
        ? `${amount} ${token}`
        : amount;
    const decodedVerb = String(composed?.decoded?.summary || '').trim().split(/\s+/)[0];
    const action = String(decodedVerb || composed?.action || 'transaction')
        .toLowerCase()
        .replaceAll('_', ' ')
        .replace(/^./, (letter) => letter.toUpperCase());
    return watchRequestFrom({
        kind: 'request',
        sentence: t('screen.useConfirmAction.confirmOnPhone', { action }, 'Confirm this {action} request on your phone.'),
        amountText,
    });
}

/**
 * Is a confirmation running in this window, from its compose through its
 * terminal state? A shell that would remount the open screen for an
 * unrelated reason asks first, since a remount ends the review.
 */
export function isConfirmActive() {
    return activeInstanceId !== null;
}

/**
 * Hear each confirmation in this window end. `approved` is true once Approve
 * was pressed, so a signing or broadcast result (or its failure) is on screen;
 * false for a review the user cancelled or that never reached Approve.
 * `left` is true when the form unmounted, which a navigation does.
 *
 * @param {(outcome: { approved: boolean, left: boolean }) => void} listener
 * @returns {() => void}
 */
export function subscribeConfirmEnd(listener) {
    confirmEndListeners.add(listener);
    return () => { confirmEndListeners.delete(listener); };
}

// The confirmation in this window whose Approve is signing or broadcasting.
let approvingInstanceId = null;

/**
 * Is an approved confirmation in this window still signing or broadcasting?
 * Its result is the person's only word on what left the wallet, so a shell
 * that would leave the screen for another surface's change waits for it.
 */
export function isConfirmApproving() {
    return approvingInstanceId !== null;
}

export function useConfirmAction() {
    const instanceId = useRef(Symbol('confirm-action')).current;
    // Names this window in reservation ids. A Symbol's description is the same text in
    // every window, so it cannot tell two windows apart.
    const windowTag = useRef(randomUUID()).current;
    const abortRef = useRef(null);
    const resolveRef = useRef(null);
    const rejectRef = useRef(null);
    const optsRef = useRef(null);
    const composedRef = useRef(null);
    const reportStampRef = useRef(0);
    // When the PSBT on screen was BUILT. Distinct from the report stamp
    // because §4.6's two re-checks have different clocks: the pre-flight
    // verdict ages against its own fetch, while the held PSBT's inputs age
    // from the moment the encoder selected them - and a confirm that never
    // got a report at all (pre-flight off, offline, timed out) still holds a
    // PSBT whose coins someone else can spend.
    const composedStampRef = useRef(0);
    const releasedEncoderInputsRef = useRef(new Set());
    const rejectingRef = useRef(false);
    const mountedRef = useRef(true);
    const previousPhaseRef = useRef(/** @type {ConfirmPhase} */ ('idle'));
    const watchRequestRef = useRef(null);
    // Once Approve is pressed the PSBT may be signed or broadcast, so the
    // encoder reservation must stay held whatever happens to this component.
    const approvalBeganRef = useRef(false);
    const approveInFlightRef = useRef(false);
    const releaseUnlessApproving = useCallback((built) => {
        if (approvalBeganRef.current) return;
        const sendRelease = optsRef.current?.releaseEncoderInputs;
        releaseEncoderInputs(built, releasedEncoderInputsRef.current, sendRelease).catch((err) => {
            console.error('Encoder input release failed:', err);
        });
    }, []);

    const [phase, setPhase] = useState(/** @type {ConfirmPhase} */('idle'));
    const [composing, setComposing] = useState(false);
    const [composed, setComposed] = useState(null);
    const [report, setReport] = useState(null);
    const [error, setError] = useState(null);
    const [acknowledged, setAcknowledged] = useState(() => new Set());
    // Surface the spender as state so the confirm page can NAME it. It always
    // arrived on confirm() and lived only in optsRef, which that page cannot
    // read, so the page shipped without the legacy stage's From row.
    const [source, setSource] = useState(null);

    const withdrawWatchRequest = useCallback(() => {
        if (watchRequestRef.current) clearPendingRequest(watchRequestRef.current.id);
    }, []);

    useEffect(() => {
        const transition = watchRequestTransition(previousPhaseRef.current, phase);
        previousPhaseRef.current = phase;
        if (transition === 'publish') {
            // Publish nothing for a call refused before compose: the phone has nothing to confirm.
            if (!composedRef.current) return;
            const request = watchRequestRef.current || requestFromComposed(composedRef.current);
            watchRequestRef.current = request;
            if (request) setPendingRequest(request);
        } else if (transition === 'withdraw') {
            withdrawWatchRequest();
        }
    }, [phase, withdrawWatchRequest]);

    const teardown = useCallback(() => {
        // The submit that armed a form's Advanced choices has ended, so no
        // later action on the page composes with them.
        disarmAdvanced();
        withdrawWatchRequest();
        endActiveConfirm({ approved: approvalBeganRef.current, left: !mountedRef.current });
        if (abortRef.current) { try { abortRef.current.abort(); } catch { /* noop */ } }
        // Release any reservation this instance registered.
        const o = optsRef.current;
        if (o && o.reservationLedger && o.reservationId) {
            Promise.resolve(o.reservationLedger.release(o.reservationId)).catch(() => {});
        }
    }, [withdrawWatchRequest]);

    const settleResolve = useCallback((value) => {
        const r = resolveRef.current;
        resolveRef.current = null; rejectRef.current = null;
        // Approved: the form's Advanced choices were spent on this transaction.
        clearArmedChoices(optsRef.current?.advancedFormKey);
        teardown();
        if (r) r(value);
    }, [teardown]);

    const settleReject = useCallback((err) => {
        const r = rejectRef.current;
        resolveRef.current = null; rejectRef.current = null;
        teardown();
        if (r) r(err);
    }, [teardown]);

    const updateMounted = useCallback((update) => {
        if (mountedRef.current) update();
    }, []);

    // Release every resource and settle the caller when navigation removes an
    // active confirmation. Async continuations use mountedRef before writing UI
    // state, while an approval already handed to the host is allowed to finish.
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (activeInstanceId !== instanceId) return;
            releaseUnlessApproving(composedRef.current);
            if (approvalBeganRef.current) {
                endActiveConfirm({ approved: true, left: true });
                return;
            }
            settleReject(new UserRejectedError());
        };
    }, [instanceId, releaseUnlessApproving, settleReject]);

    /**
     * All SDK access is HOST-side (the React tree only talks to the host over
     * `messaging`): `compose` runs composeForConfirm AND the tamper check in
     * the background and resolves with an already-verified HostComposeEnvelope
     * (a tamper failure rejects here, so it lands in the compose-failure path
     * and the modal never opens); `preflight` runs sdk.preflight in the
     * background.
     *
     * The hook receives the ENVELOPE, not composeForConfirm's internal
     * `ComposedAction`: `encoderOpts` and `carrierScripts` are host-side build
     * material and never cross the boundary, while the fee lane, the deferred
     * reveal set, the exact fees, the projection and the decoded intent only
     * exist on this side of it.
     *
     * @param {Object} args
     * @param {() => Promise<import('../../flows/composeActionForConfirm.js').HostComposeWireEnvelope>} args.compose   host compose + tamper (messaging.composeForConfirm)
     * @param {(credentials: object, composed: object, approval: { acknowledgedRefusals: Array<{ code: string, message: string }> }) => Promise<any>} args.onApprove
     * @param {string} args.chainId
     * @param {(reqOpts: { source?: string, localDeltas?: Array<{tick:string,amount:string}>, mode?: string }) => Promise<object>} [args.preflightBeforeCompose]
     * host preflight run before compose; an error in its report stops the flow with nothing built
     * @param {(reqOpts: { actionString: string, source?: string, localDeltas?: Array<{tick:string,amount:string}>, bypassCache?: boolean, mode?: string }) => Promise<object>} [args.preflight]   host preflight (messaging.preflight); omit to skip pre-flight
     * @param {string} [args.source]
     * @param {object} [args.preflightOpts]         { mode?, localDeltas? } forwarded to preflight
     * @param {object} [args.reservationLedger]     §4.7 ledger (reserve/release/localDeltas)
     * @param {{ tick?: string, amount?: string }} [args.reserve]  the amount to reserve at Approve
     * @param {(psbtHex: string) => Promise<{verdict: string, spent: Array<object>}>} [args.checkInputs]  §4.6 input-liveness probe (messaging.checkInputLiveness)
     * @param {(req: { actionString: string, source?: string }) => Promise<object>} [args.requoteNativeFee]
     * Approve-time native-fee re-quote (messaging.requoteNativeFee).
     *   Called only when the composed action actually attaches a native-coin
     *   fee output; a composed amount outside the fresh band interrupts
     *   instead of signing.
     * @param {() => Promise<Error | string | null>} [args.recheckBeforeSign]
     * The form's last re-check, run after every other one and before
     *   signing. Null lets Approve sign; an Error or a sentence (or a throw)
     *   interrupts with that message and leaves the PSBT unsigned.
     * @param {(token: string) => Promise<any>} [args.releaseEncoderInputs]
     * Redeems the host's `releaseEncoderInputsToken` (messaging.releaseEncoderInputs)
     *   on Reject, an aborted compose or unmount, so the encoder frees the inputs it held.
     * @param {boolean} [args.alwaysCheckInputs]    force the liveness probe regardless of PSBT age
     * @returns {Promise<any>}   resolves with onApprove's own return value; EXCEPT on a
     *   TRANSIENT post-sign broadcast failure (§5.3.4), where it resolves with
     *   `{ queued: true, broadcast: 'queued', unsaved, error }` - the tx is signed and handed
     *   to the broadcast queue, so callers must render "Signed. Not broadcast yet." (the
     *   queue is drained by the user from QueuedBroadcastBanner, never automatically), not
     *   an error. `unsaved` is true when neither durable store accepted the signed bytes, so
     *   the queued result must also warn that closing the current window loses them. A
     *   PERMANENT broadcast failure rejects (re-compose required).
     */
    const confirm = useCallback((args) => {
        if (!mountedRef.current) return Promise.reject(new UserRejectedError());
        if (activeInstanceId !== null) return Promise.reject(new ConfirmActionBusyError({ preparing: activePreparing }));
        activeInstanceId = instanceId;
        activePreparing = true;
        // The tap's Advanced choices: every try below builds with these.
        const choices = pinArmedChoices();
        clearQueuedResultHandoff();

        const controller = new AbortController();
        abortRef.current = controller;
        optsRef.current = { ...args, reservationId: null, advancedFormKey: choices.formKey };
        composedRef.current = null;
        watchRequestRef.current = null;
        approvalBeganRef.current = false;
        setSource(args.source ?? null);
        setError(null);
        setReport(null);
        setComposed(null);
        setAcknowledged(new Set());

        const pending = new Promise((resolve, reject) => {
            resolveRef.current = resolve;
            rejectRef.current = reject;

            (async () => {
                let earlyErrorReport = null;
                let earlyReportStamp = 0;
                // PRE-OPEN compose (may take seconds; the form disables submit
                // on `composing`). Failures reject unwrapped, modal never opens.
                setComposing(true);
                setPhase(/* i18n-ignore: workflow state token */ 'composing');
                // Stop on an early error, so a refused call is never built or signed.
                if (typeof args.preflightBeforeCompose === 'function') {
                    try {
                        const earlyReport = await args.preflightBeforeCompose({
                            source: args.source,
                            localDeltas: await gatherLocalDeltas(args),
                            mode: args.preflightOpts?.mode || 'report',
                        });
                        if (controller.signal.aborted) return;
                        if ((earlyReport?.findings || []).some((finding) => finding?.severity === 'error')) {
                            // Keep the finding for the completed transaction. The
                            // compose path still owns hard refusals such as the
                            // native batch gas guard; network findings retain the
                            // same Sign anyway choice as other preflight results.
                            earlyErrorReport = earlyReport;
                            earlyReportStamp = Date.now();
                        }
                    } catch {
                        if (controller.signal.aborted) return;
                        // Keep preflight best-effort when the early check is unavailable.
                    }
                }
                const endCompose = (err) => {
                    // A review that already ended has settled, and a newer one may be open.
                    const settled = controller.signal.aborted;
                    if (abortRef.current === controller) {
                        updateMounted(() => {
                            setComposing(false);
                            setPhase(/* i18n-ignore: workflow state token */ 'idle');
                        });
                    }
                    if (!settled) settleReject(err);
                };
                // A build only opens the review; nothing is signed before Approve,
                // so this is the one place that waits for the balance service.
                const trackerWait = trackerWaitControl(controller.signal, () => cancelCompose());
                let built;
                try {
                    built = await waitForTrackerReady(() => choices.read(() => args.compose()), {
                        signal: trackerWait.signal,
                        changeTimeoutMs: CHANGE_READY_TIMEOUT_MS,
                        onRetry: trackerWait.begin,
                    });
                } catch (err) {
                    endCompose(trackerWait.signal.aborted ? new UserRejectedError() : err);
                    return;
                } finally {
                    trackerWait.stop();
                }
                if (trackerWait.signal.aborted) {
                    // Release with this review's own sender: another confirmation may be running.
                    releaseEncoderInputs(built, releasedEncoderInputsRef.current, args.releaseEncoderInputs).catch((err) => {
                        console.error('Encoder input release failed:', err);
                    });
                    endCompose(new UserRejectedError());
                    return;
                }

                // compose() already ran the tamper check HOST-side; reaching
                // here means the built PSBT is verified. A tamper (or any
                // compose failure) rejected above, before this point.
                activePreparing = false;
                composedRef.current = built;
                composedStampRef.current = Date.now();
                setComposed(built);
                setComposing(false);
                setPhase(/* i18n-ignore: workflow state token */ 'preflighting'); // MODAL OPENS HERE

                if (earlyErrorReport) {
                    reportStampRef.current = earlyReportStamp;
                    setReport(earlyErrorReport);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                    return;
                }

                // Pre-flight streams in HOST-side; Approve stays disabled until
                // it lands. Best-effort: any failure (or no preflight backend)
                // goes ready with a null report so the user can still proceed.
                if (typeof args.preflight !== 'function') { setPhase(/* i18n-ignore: workflow state token */ 'ready'); return; }
                // A bare native-coin payment has no XChain action, so
                // there is nothing to pre-flight. Asking anyway is not merely
                // wasteful - the indexer would be handed a SEND for a tick it
                // has no ledger for and would rightly call it invalid, which is
                // how a perfectly good payment came to be reported as one that
                // "Will likely fail".
                if (built.bareNativePayment) { setPhase(/* i18n-ignore: workflow state token */ 'ready'); return; }
                try {
                    const localDeltas = await gatherLocalDeltas(args);
                    const rpt = await args.preflight({
                        actionString: built.actionString,
                        source: args.source,
                        localDeltas,
                        // The dry run must be asked about the transaction that
                        // was actually built. Without this it answers for the
                        // chain's DEFAULT lane, so an opt-in native fee on
                        // Bitcoin is judged against an XCHAIN balance the payer
                        // deliberately is not using.
                        feeMode: statedFeeMode(built),
                        mode: args.preflightOpts?.mode || 'report',
                    });
                    if (controller.signal.aborted) return; // superseded; never render
                    reportStampRef.current = Date.now();
                    setReport(rpt);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                } catch {
                    if (controller.signal.aborted) return;
                    setReport(null);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                }
            })().catch((err) => {
                // Defensive: every real rejection already routes through
                // settleReject; this only prevents a stray escape from
                // surfacing as an unhandled rejection.
                if (rejectRef.current) settleReject(err);
            });
        });
        // Cleanup may reject after the owning component and its await chain
        // have both unmounted. Mark that expected rejection as observed while
        // preserving the returned promise's rejection for active callers.
        pending.catch(() => {});
        return pending;
    }, [instanceId, settleReject, updateMounted]);

    // End a compose whose form has changed. Nothing opens for the old content,
    // and a late answer only hands its inputs back.
    const cancelCompose = useCallback(() => {
        if (activeInstanceId !== instanceId || composedRef.current) return;
        updateMounted(() => {
            setComposing(false);
            setPhase(/* i18n-ignore: workflow state token */ 'idle');
        });
        settleReject(new UserRejectedError());
    }, [instanceId, settleReject, updateMounted]);

    // Approve handler the modal wires to the primary button. Disables
    // synchronously (the caller sets a local disabled flag in the same tick).
    // A second call while one is still running is dropped here as well, so a
    // surface whose button guard misses a double tap still signs once.
    const approve = useCallback(async (credentials) => {
        const args = optsRef.current;
        const built = composedRef.current;
        if (!args || !built) return;
        if (approveInFlightRef.current) return;
        approveInFlightRef.current = true;
        approvingInstanceId = instanceId;
        const settleUnmountedInterruption = (err = new UserRejectedError()) => {
            // Every interruption returns before anything was signed or sent, so the
            // reservation is the user's again: Reject and leaving the page must
            // release it, whether the page is still mounted or not.
            approvalBeganRef.current = false;
            if (mountedRef.current) return;
            releaseUnlessApproving(built);
            settleReject(err);
        };

        approvalBeganRef.current = true;
        updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'signing'));
        const releaseAutoLock = holdAutoLock();
        try {

        // §4.6 input liveness. Runs off the PSBT's OWN age, not the report's,
        // so a confirm that never got a report (pre-flight off, offline, timed
        // out) is still checked. `alwaysCheckInputs` lets callers require the
        // same check for a newer PSBT. Spent inputs interrupt: §5.3.4 forbids
        // re-signing this PSBT, so the only way forward is a re-compose.
        const psbtAged = Date.now() - composedStampRef.current > STALENESS_MS;
        if (typeof args.checkInputs === 'function' && (psbtAged || args.alwaysCheckInputs)) {
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'rechecking'));
            let liveness = null;
            try {
                liveness = await args.checkInputs(built.psbt);
            } catch { /* unreachable explorer must not block a good tx (§4.2) */ }
            if (liveness && liveness.verdict === 'spent') {
                const err = new Error(livenessMessage(liveness));
                err.code = 'INPUTS_SPENT';
                updateMounted(() => {
                    setError(err);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                });
                settleUnmountedInterruption(err);
                return { interrupted: true, reason: 'inputs-spent', liveness };
            }
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'signing'));
        }

        // §4.6 staleness re-check: if the report is stale, re-check (bypassing
        // the cache) before signing.
        try {
            const stale = report && (Date.now() - reportStampRef.current > STALENESS_MS);
            if (stale && typeof args.preflight === 'function') {
                updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'rechecking'));
                const fresh = await args.preflight({
                    actionString: built.actionString,
                    source: args.source,
                    localDeltas: await gatherLocalDeltas(args),
                    bypassCache: true,
                    // Same mode as the first check, for the same reason: a
                    // re-check that asked a different question could only
                    // produce a verdict change nobody could explain.
                    feeMode: statedFeeMode(built),
                    mode: args.preflightOpts?.mode || 'report',
                });
                updateMounted(() => setReport(fresh));
                reportStampRef.current = Date.now();
                // Verdict DEGRADED -> interrupt instead of signing.
                if (verdictRank(fresh?.verdict) > verdictRank(report?.verdict)
                    || !canApproveWithReport(fresh, acknowledged)) {
                    updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'ready'));
                    settleUnmountedInterruption();
                    return { interrupted: true, reason: 'findings-changed' };
                }
                updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'signing'));
            }
        } catch { /* re-check best-effort: proceed under the old report */ }

        // §4.6, the third Approve-time re-check: is the native-coin
        // protocol fee this PSBT already pays still the amount the chain will
        // accept? The output was sized at COMPOSE, and the amount consensus
        // requires moves INVERSELY with the coin's USD price, so an adverse
        // move of a little over 5 % (FEE_TOLERANCE_MIN) is enough to make it
        // short - and a short native fee is not a retry, it is a real on-chain
        // payment kept by FEE_DESTINATION while the action indexes invalid.
        //
        // Ungated by staleness, unlike the two re-checks above: those protect
        // against something that becomes MORE likely with age (a spent coin, a
        // changed verdict), while an oracle round can land one block after the
        // compose, and the thing at stake here is money already committed to
        // the transaction rather than an attempt that can simply be repeated.
        //
        // Refuses rather than re-composing: the user approved specific bytes,
        // and swapping in a differently-priced transaction under a screen they
        // have already read is the one thing an authorization surface must not
        // do. The message tells them to start the action again.
        // A zero quote still needs this check. A free action can become charged
        // while the review is open, and the composed transaction has no fee
        // output with which to satisfy the new requirement.
        if (typeof args.requoteNativeFee === 'function' && built.quote != null) {
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'rechecking'));
            let fresh = null;
            try {
                fresh = await args.requoteNativeFee({
                    actionString: built.actionString,
                    source: args.source,
                });
            } catch {
                // Unreachable explorer / missing route: judged `unavailable`
                // below, which proceeds. A dead network must not hard-block a
                // transaction that is probably still correctly priced (§4.2).
                fresh = null;
            }
            const safetyLimitSats = nativeFeeSafetyLimitForChain(args.chainId, built.actionString, fresh);
            const requote = compareNativeFeeQuote({ composed: built.quote, fresh, safetyLimitSats });
            if (isNativeFeeRefusal(requote)) {
                const err = nativeFeeChangedError(requote);
                updateMounted(() => {
                    setError(err);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                });
                settleUnmountedInterruption(err);
                return { interrupted: true, reason: 'fee-changed', requote };
            }
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'signing'));
        }

        // The form's own last word before signing. An action whose validity
        // rests on chain state the wallet does not control (who owns a token
        // name) re-reads that state here, after the user has read the review,
        // and an answer other than null stops the signature. A re-check that
        // throws refuses too: the form chose to ask, so an unanswered question
        // never signs. Ungated by staleness for the same reason as the
        // re-quote above: what it protects can change one block after compose.
        if (typeof args.recheckBeforeSign === 'function') {
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'rechecking'));
            let refusal = null;
            try {
                refusal = await args.recheckBeforeSign();
            } catch (err) {
                refusal = err;
            }
            if (refusal) {
                const err = refusal instanceof Error ? refusal : new Error(String(refusal));
                updateMounted(() => {
                    setError(err);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                });
                settleUnmountedInterruption(err);
                return { interrupted: true, reason: 'recheck-refused' };
            }
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'signing'));
        }

        // §4.7 reservation at Approve (post sync-disable, before async signing).
        // Guarded on reservationId: a credential re-prompt (§5.3.4) calls
        // approve() again for the SAME composed PSBT, and re-reserving would
        // both double-count the amount and orphan the first id (teardown only
        // releases the last one).
        // When the caller did not name what it spends, derive it from
        // the projected balances the compose envelope already carries. That
        // gives every form migrated via useActionConfirmFlow the same
        // two-window protection Send has, without 24 forms each declaring a
        // reserve descriptor by hand.
        const reserve = args.reserve && args.reserve.tick
            ? args.reserve
            : reserveFromSimulation(built.simulation);
        if (args.reservationLedger && reserve && reserve.tick && !optsRef.current.reservationId) {
            const rid = built.actionString + ':' + windowTag + ':' + Date.now();
            optsRef.current.reservationId = rid;
            try {
                await args.reservationLedger.reserve({
                    id: rid, chainId: args.chainId, tick: reserve.tick, amount: String(reserve.amount),
                });
            } catch { /* best-effort */ }
        }

        try {
            updateMounted(() => setError(null));   // clear a previous attempt's retryable signing error
            const acknowledgedRefusals = (report?.findings || [])
                .filter((finding) => finding.severity === 'error'
                    && acknowledged.has(preflightFindingKey(finding)))
                .map((finding) => ({
                    code: finding.code,
                    message: finding.message || finding.code,
                }));
            const value = await args.onApprove(credentials, built, { acknowledgedRefusals });
            updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'done'));
            settleResolve(value);
            return value;
        } catch (err) {
            // Back on the hardware sign page: nothing was signed, so the same
            // Confirm page opens again with no error, ready for another Approve.
            if (isHwSignBack(err)) {
                updateMounted(() => {
                    setError(null);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                });
                approvalBeganRef.current = false;
                return { interrupted: true, reason: 'hardware-back' };
            }
            const hardwareRetryError = retryableHardwareSigningError(err);
            if (hardwareRetryError) {
                updateMounted(() => {
                    setError(hardwareRetryError);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                });
                approvalBeganRef.current = false;
                return { interrupted: true, reason: 'hardware-retry' };
            }

            // §5.3.4 signing-phase credential failure: re-prompt on the SAME
            // PSBT instead of tearing the modal down. The confirm() promise
            // stays PENDING so the caller's flow is uninterrupted and the user
            // can just retype and Approve again (no re-compose, no re-sign of
            // a different PSBT).
            if (isCredentialFailure(err)) {
                updateMounted(() => {
                    setError(err);
                    setPhase(/* i18n-ignore: workflow state token */ 'ready');
                });
                settleUnmountedInterruption(err);
                return { interrupted: true, reason: 'bad-credentials' };
            }

            // §5.3.4 post-sign broadcast failure, split on PERMANENCE.
            // submitAction has already done the durable half host-side
            // (PendingTx queued vs failed, queue handoff); the modal only has
            // to end in the right terminal state.
            const kind = broadcastFailureKindFromError(err);
            if (kind === 'transient') {
                // The tx IS signed and sitting in the broadcast queue - not a
                // failure from the user's point of view. Terminal "Signed - not
                // broadcast yet", and RESOLVE so callers don't render an error.
                updateMounted(() => {
                    setPhase(/* i18n-ignore: workflow state token */ 'signed-not-broadcast');
                    setError(null);
                });
                const queuedResult = {
                    queued: true,
                    broadcast: 'queued',
                    unsaved: err?.name === BROADCAST_FAILED_TRANSIENT_UNSAVED_NAME,
                    error: { name: err?.name, message: err?.message },
                };
                setQueuedResultHandoff(queuedResult);
                settleResolve(queuedResult);
                return queuedResult;
            }
            if (kind === 'permanent') {
                // Can never confirm as-is (inputs spent / confirmed conflict).
                // PendingTx is already `failed` (or `broadcast` when the commit had
                // landed); re-signing is forbidden, so the caller must re-compose.
                // The dead build cannot spend its held inputs, so a fresh compose
                // gets them back immediately. A release failure does not replace
                // the refusal because the encoder also expires the hold itself.
                if (!isAlreadyOnNetworkRejection(err)) {
                    try {
                        await releaseEncoderInputs(
                            built,
                            releasedEncoderInputsRef.current,
                            args.releaseEncoderInputs,
                        );
                    } catch { /* the reservation lapses on its own */ }
                }
                updateMounted(() => {
                    setPhase(/* i18n-ignore: workflow state token */ 'error');
                    setError(err);
                });
                settleReject(err);
                return undefined;
            }

            // The caller refused before signing, or the form's own Approve-time
            // check refused before anything was signed, so nothing can spend the
            // reserved inputs: hand them back like a Reject would. Kept, the hold
            // refuses every compose over the same coins for minutes.
            if (err?.refusedBeforeSigning === true || err?.name === APPROVE_REFUSAL_NAME) {
                approvalBeganRef.current = false;
                releaseUnlessApproving(built);
            }

            // Everything else is terminal.
            updateMounted(() => {
                setPhase(/* i18n-ignore: workflow state token */ 'error');
                setError(err);
            });
            settleReject(err);
            return undefined;
        }
        } finally {
            approveInFlightRef.current = false;
            if (approvingInstanceId === instanceId) approvingInstanceId = null;
            releaseAutoLock();
        }
    }, [
        report, acknowledged, instanceId, windowTag, settleResolve, settleReject,
        updateMounted, releaseUnlessApproving,
    ]);

    const reject = useCallback(async () => {
        if (rejectingRef.current) return;
        rejectingRef.current = true;
        updateMounted(() => setError(null));
        try {
            if (!approvalBeganRef.current) {
                await releaseEncoderInputs(
                    composedRef.current,
                    releasedEncoderInputsRef.current,
                    optsRef.current?.releaseEncoderInputs,
                );
            }
        } catch (err) {
            const detail = err?.message ? ` ${err.message}` : '';
            updateMounted(() => {
                setError(new Error(t('screen.useConfirmAction.releaseReservedInputsError', { detail }, "Couldn't release reserved inputs. Try Reject again.{detail}")));
                setPhase(/* i18n-ignore: workflow state token */ 'ready');
            });
            return;
        } finally {
            rejectingRef.current = false;
        }
        settleReject(new UserRejectedError());
        updateMounted(() => setPhase(/* i18n-ignore: workflow state token */ 'idle'));
    }, [settleReject, updateMounted]);

    const acknowledge = useCallback((code) => {
        setAcknowledged((prev) => toggleAcknowledged(prev, code));
    }, []);

    return {
        confirm, cancelCompose, approve, reject, acknowledge,
        phase, composing, composed, report, error, acknowledged, source,
        // Approve is allowed when every hard error is absent and every
        // overridable error has been acknowledged.
        canApprove: canApproveWithReport(report, acknowledged),
    };
}

/**
 * Free the inputs the encoder reserved for an abandoned compose, at most once.
 *
 * @param {object|null} composed
 * @param {Set<unknown>} released  what this instance already released (a function or a token)
 * @param {((token: string) => Promise<any>)|undefined} sendRelease  redeems a host token
 */
async function releaseEncoderInputs(composed, released, sendRelease) {
    const release = composed?.releaseEncoderInputs;
    // In-process compose: the envelope still holds the release function itself.
    if (typeof release === 'function') {
        if (released.has(release)) return;
        released.add(release);
        try {
            await release();
        } catch (err) {
            released.delete(release);
            throw err;
        }
        return;
    }
    // Across the messaging boundary the host swapped that function for a single-use token.
    const token = composed?.releaseEncoderInputsToken;
    if (typeof token !== 'string' || !token || released.has(token)) return;
    released.add(token);
    // Say so once when the caller wired no sender: the inputs then stay held until the encoder times out.
    if (typeof sendRelease !== 'function') {
        // i18n-ignore: developer-only diagnostic
        console.error('useConfirmAction: confirm() got no releaseEncoderInputs sender, so the encoder keeps this compose\'s inputs reserved');
        return;
    }
    try {
        await sendRelease(token);
    } catch (err) {
        released.delete(token);
        throw err;
    }
}

// Only the caller's explicit pending deltas are gathered here. In-flight
// approval reservations are netted HOST-side (action.preflight reads the
// shared ledger), so netting them again here would double-count.
function gatherLocalDeltas(args) {
    return Array.isArray(args.preflightOpts?.localDeltas) ? args.preflightOpts.localDeltas.slice() : [];
}

// The fee lane the dry run is asked about. Undefined leaves the chain's
// default; an XCHAIN payer on a chain whose default is coin must say so.
function statedFeeMode(built) {
    if (built.payFeeInNativeCoin) return 'native';
    return built.xchainFeeChosen === true ? 'xchain' : undefined;
}

export function verdictRank(v) { return v === 'fail' ? 2 : v === 'warn' ? 1 : 0; }

/**
 * A signing-phase software credential failure (§5.3.4), as opposed to a
 * compose, pre-flight, or broadcast failure. These re-prompt
 * on the same PSBT; everything else is terminal.
 *
 * The error crosses the messaging boundary as a plain object, so match on the
 * fields that survive: `name` (what the software-unlock path throws) plus a
 * code/message fallback.
 */
function isCredentialFailure(err) {
    if (!err) return false;
    if (err.name === 'InvalidPasswordError') return true;
    const code = err.code || err.reason;
    if (code === 'INVALID_PASSWORD' || code === 'BAD_CREDENTIALS') return true;
    return /incorrect password|invalid password|bad password/i.test(String(err.message || ''));
}

function retryableHardwareSigningError(err) {
    if (!err) return null;
    const fingerprint = [
        err.name,
        err.status,
        err.code,
        err.reason,
        err.statusCode,
        err.message,
    ].filter((value) => value !== undefined && value !== null).join(' ');

    let message = null;
    if (/firmware.*(?:too old|outdated|unsupported)|(?:too old|unsupported).*firmware|HW_FIRMWARE/i.test(fingerprint)) {
        message = t('screen.useConfirmAction.firmwareTooOld', {}, 'Your hardware wallet firmware is too old. Update it with the vendor app, reconnect and unlock the device, then select Approve again.');
    } else if (/wrong[- ]app|status ["']wrong-app["']|0x6a82|0x6e00|cla_not_supported/i.test(fingerprint)) {
        message = t('screen.useConfirmAction.wrongHardwareApp', {}, 'The wrong app is open on your hardware wallet. Open the app for this network, then select Approve again.');
    } else if (/UserRejectedError|user[- ]rejected|Failure_ActionCancelled|action cancel(?:led|ed)|denied by user|device declined|0x6985|HW_CANCELLED/i.test(fingerprint)) {
        message = t('screen.useConfirmAction.signingCanceled', {}, 'Signing was canceled on your hardware wallet. Nothing was signed. Review the details and select Approve again when you are ready.');
    } else if (/SignerLockedError|status ["']locked["']|(?:device|ledger|trezor) (?:is )?locked|pin locked/i.test(fingerprint)) {
        message = t('screen.useConfirmAction.hardwareLocked', {}, 'Your hardware wallet is locked. Unlock it, then select Approve again.');
    } else if (/HW_DEVICE_NOT_FOUND|no device selected|no (?:compatible )?device|no (?:hardware wallet|ledger|trezor) was found|device.*not found|not found.*device/i.test(fingerprint)) {
        message = t('screen.useConfirmAction.hardwareNotFound', {}, 'No hardware wallet was found. Connect and unlock it, then select Approve again.');
    } else if (/status ["']disconnected["']|signer bridge disconnected|device disconnected|disconnected.*(?:device|sign)|transport.*(?:disconnected|unavailable|missing)/i.test(fingerprint)) {
        message = t('screen.useConfirmAction.hardwareDisconnected', {}, 'Your hardware wallet disconnected before signing finished. Reconnect and unlock it, then select Approve again.');
    }
    if (!message) return null;

    const recovery = new Error(message);
    recovery.name = /cancel(?:led|ed) on your hardware wallet/i.test(message)
        ? 'HardwareSigningCancellation'
        : 'HardwareSigningRetryError';
    recovery.presentation = recovery.name === 'HardwareSigningCancellation' ? 'status' : 'error';
    recovery.cause = err;
    return recovery;
}

/**
 * The §4.2 Approve gate, as a pure function: a locally-provable
 * (`overridable: false`) error or an unclassified whole-action `invalid:`
 * consensus verdict hard-blocks. A producer-marked overridable error blocks
 * until the user acknowledges it, and no report at all allows.
 *
 * Exported because the extension's approval window is a SEPARATE React root
 * that renders <PreflightPanel> without running this hook's state machine
 * (§5.6 slice 4). Two implementations of "may the user sign this" is
 * exactly the drift that would let one surface honour an override rule the
 * other ignores, so both read this one.
 *
 * The set is keyed by `preflightFindingKey`, not by bare code: a BATCH report
 * carries one error per rejected sub-command under a single shared code, and a
 * code-scoped set let one "Sign anyway" clear all of them at once.
 *
 * The type is the PANEL's accepted input rather than the SDK's return, for the
 * same reason this function is shared: both surfaces are handed whatever their
 * caller renders, including the funding-only reports DispenserDetail authors.
 * It also cannot name the SDK - @xchain-wallet/core declares no dependency on
 * xchain-sdk in any block, so `import('xchain-sdk').X` resolves to nothing from
 * here whatever the SDK exports. See the typedef in components/PreflightPanel.jsx.
 *
 * @param {import('../components/PreflightPanel.jsx').PreflightReport | null} report
 * @param {Set<string>} acknowledged
 * @returns {boolean}
 */
export function canApproveWithReport(report, acknowledged) {
    if (!report) return true; // no report (best-effort / timed out): allow
    const findings = report.findings || [];
    // A fail verdict with no findings entry has nothing to acknowledge, so
    // it blocks outright.
    if (report.verdict === 'fail' && findings.length === 0) return false;
    for (const f of findings) {
        if (f.severity !== 'error') continue;
        if (isHardPreflightFinding(f)) return false;         // hard block
        // Needs an explicit ack of THIS finding, per sub-command.
        if (!acknowledged.has(preflightFindingKey(f))) return false;
    }
    return true;
}

/**
 * Adds or REMOVES `code` from the acknowledged set (§4.2 override). The value
 * is an opaque `preflightFindingKey`, which is the bare code for every finding
 * outside a batch and code plus commandIndex inside one.
 *
 * It removes because <PreflightPanel> renders each override as a CHECKBOX, and
 * an add-only handler makes that checkbox a one-way latch: a stray click on
 * "Sign anyway" - next to a finding that says the network expects this
 * transaction to fail - could never be taken back for the life of the modal.
 * Irreversible accidental consent is the one thing a deliberate-authorization
 * screen must not have. Un-acknowledging only ever re-blocks Approve, so this
 * cannot loosen any gate.
 *
 * Shared with the extension's approval window for the same reason
 * `canApproveWithReport` is: that window keeps its own acknowledgment state in
 * a separate React root, and it carried an identical add-only copy of this.
 *
 * @param {Set<string>} prev
 * @param {string} code
 * @returns {Set<string>}
 */
export function toggleAcknowledged(prev, code) {
    const next = new Set(prev);
    if (!next.delete(code)) next.add(code);
    return next;
}
