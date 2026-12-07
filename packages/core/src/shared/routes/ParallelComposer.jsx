// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useMemo, useRef, useState } from 'react';
import { AddressField, AddressText, Button, ChainBadge, FieldNote, FormPage, Input, ListPage, NetworkField, PageHeader, Screen, Select, StatusMessage, Textarea, useFormErrors } from '@xchain-wallet/core/ui';
// The Wallet Form Standard frame. Its FormSection is the collapsible one,
// not the settings block of the same name in core/ui.
import { FeeSection, FormAction, FormFrame, FormSection, SummaryAddress, joinSummaryParts, useFormSections } from '../components/formStandard/index.js';
import { t } from '../../i18n/index.js';
import { registry as registryLib } from '@xchain-wallet/core';
import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/batch.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/parallelComposer.js';
import '../../i18n/locales/en/publishFile.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/g10d.js';
import '../../i18n/locales/en/screens/g12.js';
import '../../i18n/locales/en/screens/pinned01.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { useOwnerActionLane } from '../hooks/useOwnerActionLane.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useFormDraft } from '../hooks/useFormDraft.js';
import { useFormLeaveGuard } from '../hooks/useFormLeaveGuard.js';
import { actionDisplayLabel } from '../utils/actionDisplayLabel.js';
import { actionSelectOptions } from '../utils/actionOptionIcon.jsx';
import { titleCase } from '../utils/titleCase.js';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { BackIcon, CheckIcon, ForwardIcon, PlusIcon, RefreshIcon, SignIcon, TrashIcon, XIcon } from '../../ui/icons/index.jsx';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import styles from './IssueTokenForm.module.css';
import parallelStyles from './ParallelComposer.module.css';
// Row facts as label-left value-right rows, never stacked uppercase labels.
import facts from './FactRows.module.css';
import { preferredSourceId } from '../addressSelection.js';
import { isNativeFeeMandatory } from '../../registry/nativeFee.js';
import {
    AUTHORABLE_ACTIONS,
    isActionDataOfferedInBuild,
    isActionOfferedInBuild,
    isActionOfferedOnChain,
} from '../../registry/actions.js';

const chainRegistry = registryLib.defaultRegistry();

let nextRowId = 0;
const newRowId = () => `row-${++nextRowId}`;

/**
 * §42.8.2 Parallel cross-chain composer.
 *
 * Build a draft list of independent actions targeting any combination
 * of chains and submit them sequentially. Each row carries its own
 * `(chainId, fromAddressId, action, paramsJson)` and submits via the
 * existing §40.10 `advancedAction` core flow. Step 14 is mostly UX,
 * not a new submit primitive.
 *
 * The spec's key warning surfaces in Review: parallel actions are NOT
 * atomic. Each action signs and broadcasts independently; a failure
 * on row 2 does not roll back row 1. Review states this, and every
 * row's confirm screen repeats it as a notice.
 *
 * Sign loop. Every row opens the shared confirm page, runs its own
 * network dry-run, and signs the exact PSBT shown there. Hardware
 * rows use the same confirm page with a device prompt in place of
 * the software password field.
 *
 * Row status: `pending` → `submitting` → `success | failed`. Failed
 * rows can be retried in place; pending rows after a failure can be
 * skipped or re-attempted from the Review screen.
 *
 * Prefill. When `initialRows` is supplied the
 * composer seeds with those rows instead of one blank row. Each
 * prefill row carries a resolved `chainId` and a stringified
 * `paramsJson`; the composer treats them as ordinary rows from then
 * on (full edit / remove / re-order). The caller picks each row's
 * concrete chainId from the wallet's available chains.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 * @param {Array<{ chainId: string, action: string, params: Record<string, string>, note?: string }>} [props.initialRows]
 * @param {boolean} [props.hasDexSurface] false only in a build that compiled the DEX surface out; ORDER and SWAP are then absent from the picker and refused in a row
 */
export function ParallelComposer({ walletId, onBack, initialRows, hasDexSurface = true }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    // getActiveAddresses()[chainId]; `{}` when the host has none.
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, any>} */ ({}),
    );
    const [actionsList, setActionsList] = useState(/** @type {string[]} */ ([]));
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    const [, setValidationError] = useState(/** @type {string | null} */ (null));
    const [validating, setValidating] = useState(false);
    const composeFormErrors = useFormErrors();
    const signFormErrors = useFormErrors();
    const validationRunRef = useRef(0);
    const fileReadRunRef = useRef(new Map());
    // Rows the user has edited, or every row once Review was pressed. A row
    // still missing its chain, address or action only says so after one of those.
    const [touchedRows, setTouchedRows] = useState(/** @type {Record<string, boolean>} */ ({}));

    const [rows, setRows] = useState(/** @type {Row[]} */ ([]));
    const [sourcePickerRowId, setSourcePickerRowId] = useState(/** @type {string | null} */ (null));
    const [stage, setStage] = useState(
        /** @type {'compose' | 'review' | 'signing' | 'done'} */ ('compose'),
    );
    const [activeRowIndex, setActiveRowIndex] = useState(0);
    const [watcherResult, setWatcherResult] = useState(/** @type {any | null} */ (null));
    // Each row is one collapsible section. Every row is the queue's own
    // content (there is no single main section), so rows start open and the
    // user folds the ones they are done with.
    const [rowOpen, setRowOpen] = useState(/** @type {Record<string, boolean>} */ ({}));
    // The signing step's Network fee section, held here so it survives the
    // confirm page that replaces the step while a row signs.
    const signSections = useFormSections({ fee: false });

    // A run that stops part-way keeps its unsent rows as a draft, so leaving the
    // composer never loses them and a broadcast row is never offered again.
    const draft = useFormDraft({ view: 'parallel-composer', walletId });
    const [resumeNotice, setResumeNotice] = useState(
        /** @type {{ sent: number, unsent: number } | null} */ (null),
    );
    // Rows broadcast in earlier visits to this run, and whether this screen owns a
    // stored draft (it resumed one or wrote one); an owned draft stays current until
    // the run ends, then is cleared.
    const priorSentRef = useRef(0);
    const resumedRef = useRef(false);
    const sentCount = rows.filter((r) => r.status === 'success').length;
    const unsentRows = rows.filter((r) => r.status !== 'success' && r.status !== 'skipped');
    const runPartWay = sentCount > 0 && unsentRows.length > 0;
    const leaveGuard = useFormLeaveGuard({
        submitting: rows.some((r) => r.status === 'submitting'),
        unsentRows: runPartWay ? unsentRows.length : 0,
        onLeave: onBack,
    });
    useEffect(() => {
        if (!runPartWay && !resumedRef.current) return;
        // A row still submitting may already be broadcast, so it never enters the draft.
        const keep = rows.filter((r) => r.status === 'pending' || r.status === 'failed');
        if (stage === 'done' || keep.length === 0) {
            draft.clear();
            resumedRef.current = false;
            return;
        }
        resumedRef.current = true;
        draft.save({
            sentCount: priorSentRef.current + sentCount,
            rows: keep.map((r) => ({
                chainId: r.chainId,
                fromAddressId: r.fromAddressId,
                action: r.action,
                paramsJson: r.paramsJson,
            })),
        });
    }, [rows, stage, runPartWay, sentCount, draft]);
    useEffect(() => {
        let cancelled = false;
        Promise.all([
            messaging.getAddressesByChain(walletId),
            messaging.listActions({ chainId: getAnyChainId() }).catch(() => null),
            // Best-effort: a host without the call still yields a usable form.
            typeof messaging.getActiveAddresses === 'function'
                ? Promise.resolve(messaging.getActiveAddresses(walletId)).catch(() => ({}))
                : Promise.resolve({}),
        ])
            .then(([byChain, actions, active]) => {
                if (cancelled) return;
                setAddressesByChain(byChain || {});
                setActiveByChain(active || {});
                if (Array.isArray(actions) && actions.length > 0) {
                    setActionsList(actions.filter((a) => isActionOfferedInBuild(a, { hasDexSurface })));
                } else {
                    // Fallback when SDK introspection fails: the registry's
                    // authorable set, so it covers the §40.x and §42.x writes
                    // and never drifts behind it. The row picker still filters
                    // each entry per chain with isActionOfferedOnChain.
                    setActionsList(AUTHORABLE_ACTIONS.filter((a) => isActionOfferedInBuild(a, { hasDexSurface })));
                }
                const chains = Object.entries(byChain || {})
                    .filter(([, addrs]) => Array.isArray(addrs) && addrs.length > 0)
                    .map(([cid]) => cid);
                if (chains.length === 0) {
                    setLoadError(t(
                        'screen.ParallelComposer.noAddresses',
                        {},
                        'No addresses on any network yet. Use Receive to generate one before composing parallel actions.',
                    ));
                    return;
                }
                // Seed rows: prefer the caller-supplied prefill (template
                // launch), otherwise drop a single blank row anchored to
                // the wallet's first chain.
                if (Array.isArray(initialRows) && initialRows.length > 0) {
                    setRows(initialRows.map((r) => ({
                        id: newRowId(),
                        chainId: r.chainId,
                        fromAddressId: pickDefaultAddressId(byChain[r.chainId] || [], active?.[r.chainId]),
                        action: r.action,
                        paramsJson: JSON.stringify(r.params || {}, null, 2),
                        fileName: null,
                        fileBytes: null,
                        fileReading: false,
                        fileError: null,
                        status: 'pending',
                        txid: null,
                        error: null,
                    })));
                } else {
                    const saved = draft.load();
                    const resumed = (Array.isArray(saved?.rows) ? saved.rows : [])
                        .filter((r) => r && typeof r.chainId === 'string' && (byChain[r.chainId] || []).length > 0
                            && typeof r.action === 'string' && typeof r.paramsJson === 'string')
                        .map((r) => ({
                            id: newRowId(),
                            chainId: r.chainId,
                            fromAddressId: (byChain[r.chainId] || []).some((a) => a.id === r.fromAddressId)
                                ? r.fromAddressId
                                : pickDefaultAddressId(byChain[r.chainId] || [], active?.[r.chainId]),
                            action: r.action,
                            paramsJson: r.paramsJson,
                            fileName: null,
                            fileBytes: null,
                            fileReading: false,
                            fileError: null,
                            status: 'pending',
                            txid: null,
                            error: null,
                        }));
                    if (resumed.length > 0) {
                        const sent = Number.isFinite(saved.sentCount) ? saved.sentCount : 0;
                        priorSentRef.current = sent;
                        resumedRef.current = true;
                        setResumeNotice({ sent, unsent: resumed.length });
                        setRows(resumed);
                    } else {
                        draft.clear();
                        setRows([blankRow(chains[0], byChain, active)]);
                    }
                }
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(
                    err,
                    t('screen.CrossChainSwapForm.failedToLoadWallet', {}, 'Failed to load wallet.'),
                ));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging, hasDexSurface, draft]);

    const chainsWithAddresses = useMemo(() => {
        if (!addressesByChain) return [];
        return Object.entries(addressesByChain)
            .filter(([, addrs]) => Array.isArray(addrs) && addrs.length > 0)
            .map(([cid]) => cid);
    }, [addressesByChain]);

    const updateRow = (index, patch) => {
        const id = rows[index]?.id;
        if (id) {
            setTouchedRows((t) => (t[id] ? t : { ...t, [id]: true }));
            if (Object.prototype.hasOwnProperty.call(patch, 'chainId')) {
                composeFormErrors.clear(`parallel-network-${id}`);
                composeFormErrors.clear(`parallel-from-${id}`);
            }
            if (Object.prototype.hasOwnProperty.call(patch, 'fromAddressId')) composeFormErrors.clear(`parallel-from-${id}`);
            if (Object.prototype.hasOwnProperty.call(patch, 'action')) composeFormErrors.clear(`parallel-action-${id}`);
            if (Object.prototype.hasOwnProperty.call(patch, 'paramsJson')) composeFormErrors.clear(`parallel-params-${id}`);
            if (Object.prototype.hasOwnProperty.call(patch, 'fileBytes')) composeFormErrors.clear(`parallel-file-${id}`);
        }
        validationRunRef.current += 1;
        setValidating(false);
        setValidationError(null);
        setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    };

    const pickRowFile = async (index, file) => {
        const row = rows[index];
        if (!row || !file) return;
        const token = Symbol('file-read');
        fileReadRunRef.current.set(row.id, token);
        setTouchedRows((current) => ({ ...current, [row.id]: true }));
        composeFormErrors.clear(`parallel-file-${row.id}`);
        setRows((current) => current.map((entry) => (entry.id === row.id ? {
            ...entry,
            fileName: file.name || t('parallelComposer.fileFallbackName'),
            fileBytes: null,
            fileReading: file.size > 0,
            fileError: file.size === 0 ? t('parallelComposer.fileEmpty') : null,
        } : entry)));
        if (file.size === 0) return;
        try {
            const bytes = await readPickedFile(file);
            if (fileReadRunRef.current.get(row.id) !== token) return;
            composeFormErrors.clear(`parallel-file-${row.id}`);
            setRows((current) => current.map((entry) => (entry.id === row.id ? {
                ...entry,
                fileBytes: bytes,
                fileReading: false,
                fileError: bytes.length === 0 ? t('parallelComposer.fileEmpty') : null,
            } : entry)));
        } catch {
            if (fileReadRunRef.current.get(row.id) !== token) return;
            composeFormErrors.clear(`parallel-file-${row.id}`);
            setRows((current) => current.map((entry) => (entry.id === row.id ? {
                ...entry,
                fileBytes: null,
                fileReading: false,
                fileError: t('parallelComposer.fileUnreadable'),
            } : entry)));
        }
    };

    const updateRowNetwork = (index, nextChainId) => {
        const newAddrs = addressesByChain?.[nextChainId] || [];
        updateRow(index, {
            chainId: nextChainId,
            fromAddressId: pickDefaultAddressId(newAddrs, activeByChain?.[nextChainId]),
        });
    };

    const addRow = () => {
        if (chainsWithAddresses.length === 0) return;
        validationRunRef.current += 1;
        setValidating(false);
        setValidationError(null);
        setRows((rs) => [...rs, blankRow(chainsWithAddresses[0], addressesByChain, activeByChain)]);
    };

    const removeRow = (index) => {
        validationRunRef.current += 1;
        setValidating(false);
        setValidationError(null);
        setRows((rs) => rs.filter((_, i) => i !== index));
    };

    // One entry per row: null, or the row's first problem. `missing` marks a
    // field not filled in yet, which waits until the row is touched.
    const rowIssues = useMemo(() => rows.map((r, i) => {
        const missing = (message) => ({ message, missing: true });
        const problem = (message) => ({ message, missing: false });
        if (!r.chainId) return missing(t('screen.ParallelComposer.rowPickNetwork', {
            row: i + 1,
        }, 'Row {row}: pick a network.'));
        if (!r.fromAddressId) return missing(t('screen.ParallelComposer.rowPickFromAddress', {
            row: i + 1,
        }, 'Row {row}: pick a from-address.'));
        if (!(addressesByChain?.[r.chainId] || []).some((address) => address.id === r.fromAddressId)) {
            return problem(t('screen.ParallelComposer.rowFromAddressUnavailable', {
                row: i + 1,
            }, 'Row {row}: the from-address is no longer available. Pick another address.'));
        }
        if (!r.action) return missing(t('screen.ParallelComposer.rowPickAction', {
            row: i + 1,
        }, 'Row {row}: pick an action.'));
        if (!isActionOfferedOnChain(chainRegistry, r.chainId, r.action)) {
            const chainName = chainRegistry.get(r.chainId)?.displayName || r.chainId;
            return problem(t('screen.ParallelComposer.actionUnavailableOnChain', {
                row: i + 1,
                action: actionDisplayLabel(r.action),
                chain: chainName,
            }, "Row {row}: {action} isn't available on {chain}."));
        }
        // A prefilled row skips the picker, so the build check repeats here.
        if (!isActionOfferedInBuild(r.action, { hasDexSurface })) {
            return problem(t('screen.ParallelComposer.actionUnavailableInBuild', {
                row: i + 1,
                action: actionDisplayLabel(r.action),
            }, "Row {row}: {action} isn't available in this build."));
        }
        if (r.action === 'FILE') {
            if (r.fileError) return problem(t('screen.ParallelComposer.rowProblem', {
                row: i + 1,
                problem: r.fileError,
            }, 'Row {row}: {problem}'));
            if (r.fileReading) return problem(t('screen.ParallelComposer.rowProblem', {
                row: i + 1,
                problem: t('parallelComposer.fileReading'),
            }, 'Row {row}: {problem}'));
            if (!(r.fileBytes instanceof Uint8Array) || r.fileBytes.length === 0) {
                return missing(t('screen.ParallelComposer.rowProblem', {
                    row: i + 1,
                    problem: t('parallelComposer.fileRequired'),
                }, 'Row {row}: {problem}'));
            }
        }
        const parseErr = parseParamsJson(r.paramsJson);
        if (parseErr) return problem(t('screen.ParallelComposer.rowProblem', {
            row: i + 1,
            problem: parseErr,
        }, 'Row {row}: {problem}'));
        // A BATCH row carries its legs in params, which no picker filtered.
        if (!isActionDataOfferedInBuild({ action: r.action, params: JSON.parse(r.paramsJson) }, { hasDexSurface })) {
            return problem(t('screen.ParallelComposer.batchStepUnavailableInBuild', {
                row: i + 1,
            }, "Row {row}: a BATCH step isn't available in this build."));
        }
        return null;
    }), [rows, hasDexSurface, addressesByChain]);

    const composeError = rows.length === 0
        ? t('screen.ParallelComposer.addAtLeastOneAction', {}, 'Add at least one action.')
        : (rowIssues.find(Boolean)?.message || null);
    const shownComposeError = rows.length === 0
        ? composeError
        : (rowIssues.find((issue, i) => issue && (!issue.missing || touchedRows[rows[i].id]))?.message || null);

    const goReview = async () => {
        setTouchedRows(Object.fromEntries(rows.map((row) => [row.id, true])));
        if (validating) return;
        const problems = {};
        if (rows.length === 0) {
            problems['form:rows'] = t('screen.ParallelComposer.addAtLeastOneAction', {}, 'Add at least one action.');
        }
        rowIssues.forEach((issue, index) => {
            if (!issue) return;
            const row = rows[index];
            const field = !row.chainId ? 'network'
                : !row.fromAddressId || !(addressesByChain?.[row.chainId] || []).some((address) => address.id === row.fromAddressId) ? 'from'
                    : !row.action || !isActionOfferedOnChain(chainRegistry, row.chainId, row.action)
                        || !isActionOfferedInBuild(row.action, { hasDexSurface }) ? 'action' : 'params';
            const resolvedField = row.action === 'FILE'
                && (row.fileError || row.fileReading || !(row.fileBytes instanceof Uint8Array) || row.fileBytes.length === 0)
                ? 'file'
                : field;
            problems[`parallel-${resolvedField}-${row.id}`] = issue.message;
        });
        if (!composeFormErrors.validate(problems)) return;
        const runId = ++validationRunRef.current;
        const draftRows = rows.map((row) => ({ ...row }));
        setValidationError(null);
        setValidating(true);
        try {
            const validations = await Promise.all(draftRows.map(async (row) => {
                try {
                    const result = await messaging.validateAction({
                        chainId: row.chainId,
                        action: row.action,
                        params: JSON.parse(row.paramsJson),
                    });
                    return { result, error: null };
                } catch (error) {
                    return { result: null, error };
                }
            }));
            if (validationRunRef.current !== runId) return;
            for (let i = 0; i < validations.length; i += 1) {
                const { result, error } = validations[i];
                const message = error
                    ? userFacingMessage(error, t(
                        'screen.ParallelComposer.validationIncomplete',
                        {},
                        "Validation couldn't be completed. Try again.",
                    ))
                    : actionValidationMessage(result);
                if (!message) continue;
                const rowMessage = t('screen.ParallelComposer.rowProblem', {
                    row: i + 1,
                    problem: message,
                }, 'Row {row}: {problem}');
                setValidationError(rowMessage);
                composeFormErrors.validate({ [`parallel-params-${draftRows[i].id}`]: rowMessage });
                return;
            }
            setStage('review'); // i18n-ignore: stage id
        } catch (err) {
            if (validationRunRef.current === runId) {
                const message = t('screen.ParallelComposer.validateActionsFailed', {
                    reason: userFacingMessage(
                        err,
                        t('screen.ParallelComposer.tryAgain', {}, 'Try again.'),
                    ),
                }, "Couldn't validate the actions. {reason}");
                setValidationError(message);
                composeFormErrors.fail(message, 'form:validation');
            }
        } finally {
            if (validationRunRef.current === runId) setValidating(false);
        }
    };

    const startSigning = () => {
        setResumeNotice(null);
        setStage('signing'); // i18n-ignore: stage id
        setActiveRowIndex(rows.findIndex((r) => r.status !== 'success'));
    };

    const fromAddressFor = (row) => {
        if (!addressesByChain || !row?.fromAddressId || !row?.chainId) return null;
        return (addressesByChain[row.chainId] || []).find((a) => a.id === row.fromAddressId) || null;
    };

    const activeRow = rows[activeRowIndex] || null;
    const activeFromAddress = fromAddressFor(activeRow);
    const activeLane = useOwnerActionLane({
        messaging,
        walletId,
        chainId: activeRow?.chainId || '',
        owner: activeFromAddress,
        software: 'advancedAction',
        hardware: 'advancedActionHw',
    });

    // Network fee for the active row's chain: Low / Normal / Fast / Custom
    // via FeeSelector; feePerKb prices the broadcast of each signed row.
    const activeChainId = activeRow?.chainId || null;
    const activeDescriptor = activeChainId ? chainRegistry.get(activeChainId) : null;
    const activeCoinTicker = activeDescriptor
        ? ({ bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' }[activeDescriptor.coin] || '')
        : '';
    const [feePick, setFeePick] = useState(
        /** @type {{ mode: 'low' | 'normal' | 'fast' | 'custom', customRate?: number }} */ ({ mode: 'normal' }),
    );
    const feeTiers = useMemo(
        () => estimateNativeSendFeeTiers({ chainId: activeChainId, chainRegistry }),
        [activeChainId],
    );
    const feeCustomEstimate = useMemo(
        () => (feePick.mode === 'custom'
            ? customFeeEstimate({ chainId: activeChainId, chainRegistry, rate: Number(feePick.customRate) || 0 })
            : null),
        [activeChainId, feePick],
    );
    const feeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : estimateNativeSendFee({ chainId: activeChainId, chainRegistry, speed: feePick.mode }));
    const feePerKb = (feeEstimate && feeEstimate.unit
        && Number.isFinite(feeEstimate.rateValue) && feeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue)
        : null;

    async function signActiveRow() {
        if (!activeRow) {
            signFormErrors.fail(t('screen.ParallelComposer.noActionToSign', {}, 'No action is available to sign.'), 'form:row');
            return;
        }
        if (activeLane.composing || activeRow.status === 'submitting') return;
        if (!signFormErrors.validate({
            'parallel-sign-from': !activeFromAddress
                ? t(
                    'screen.ParallelComposer.chooseFromAddress',
                    {},
                    'Choose an available From address before signing this action.',
                ) : null,
        })) return;
        if (activeRow.action === 'FILE'
            && (!(activeRow.fileBytes instanceof Uint8Array) || activeRow.fileBytes.length === 0)) {
            const message = t('screen.ParallelComposer.rowProblem', {
                row: activeRowIndex + 1,
                problem: t('parallelComposer.fileRequired'),
            }, 'Row {row}: {problem}');
            composeFormErrors.fail(message, `parallel-file-${activeRow.id}`);
            setStage('compose'); // i18n-ignore: stage id
            return;
        }
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) {
            if (feeStop.formError) signFormErrors.fail(feeStop.formError, 'form:fee');
            if (feeStop.formError) updateRow(activeRowIndex, { status: 'failed', error: feeStop.formError });
            return;
        }

        updateRow(activeRowIndex, { status: 'submitting', error: null });
        const params = JSON.parse(activeRow.paramsJson || '{}');
        try {
            const validation = await messaging.validateAction({
                chainId: activeRow.chainId,
                action: activeRow.action,
                params,
            });
            const message = actionValidationMessage(validation);
            if (message) {
                updateRow(activeRowIndex, { status: 'failed', error: message });
                const rowMessage = t('screen.ParallelComposer.rowProblem', {
                    row: activeRowIndex + 1,
                    problem: message,
                }, 'Row {row}: {problem}');
                setValidationError(rowMessage);
                composeFormErrors.fail(
                    rowMessage,
                    `parallel-params-${activeRow.id}`,
                );
                setStage('compose'); // i18n-ignore: stage id
                return;
            }
        } catch (err) {
            const message = userFacingMessage(err, t(
                'screen.ParallelComposer.validationRefreshFailed',
                {},
                "Validation couldn't be refreshed. Try again.",
            ));
            updateRow(activeRowIndex, { status: 'failed', error: message });
            const rowMessage = t('screen.ParallelComposer.rowProblem', {
                row: activeRowIndex + 1,
                problem: message,
            }, 'Row {row}: {problem}');
            setValidationError(rowMessage);
            composeFormErrors.fail(
                rowMessage,
                `parallel-params-${activeRow.id}`,
            );
            setStage('compose'); // i18n-ignore: stage id
            return;
        }
        // Off Bitcoin the native-coin output IS the protocol fee, so a row on
        // such a chain is composed with it; without it a fee-bearing row
        // broadcasts and the indexer refuses it after the miner fee is spent.
        const rowNativeFeeMandatory = isNativeFeeMandatory(activeRow.chainId);
        const rawData = activeRow.action === 'FILE' ? latin1Of(activeRow.fileBytes) : null;
        try {
            const result = await activeLane.run({
                actionData: { action: activeRow.action, params },
                encoderOpts: {
                    ...(feePerKb != null ? { feePerKb } : {}),
                    ...(rowNativeFeeMandatory ? { payFeeInNativeCoin: true } : {}),
                    ...(rawData != null ? { rawData } : {}),
                },
                submitExtra: { action: activeRow.action, params },
            });
            if (activeLane.isWatcherMode) {
                updateRow(activeRowIndex, { status: 'pending', error: null });
                setWatcherResult(result);
                return;
            }
            updateRow(activeRowIndex, {
                status: 'success',
                txid: result?.txid || null,
                // A transient broadcast failure resolves as queued: signed, held
                // in the queued-transactions banner, not on the network.
                queued: Boolean(result?.queued),
                error: null,
            });
            // Advance to the next pending row, or wrap up.
            const nextIdx = rows.findIndex((r, i) => i > activeRowIndex && r.status !== 'success');
            if (nextIdx === -1) {
                setStage('done'); // i18n-ignore: stage id
            } else {
                setActiveRowIndex(nextIdx);
            }
        } catch (err) {
            if (isUserRejection(err)) {
                updateRow(activeRowIndex, { status: 'pending', error: null });
                return;
            }
            const bad = err?.name === 'InvalidPasswordError';
            updateRow(activeRowIndex, {
                status: 'failed',
                // Each row carries its own chain, so the sentence is built
                // against the ROW's chain rather than a form-wide one.
                error: bad ? t('composeMessage.incorrectPassword', {}, 'Incorrect password.') : submitFailureMessage(err, {
                    chainId: activeRow.chainId,
                    coinTicker: activeCoinTicker,
                    mandatory: rowNativeFeeMandatory,
                    fallback: t('screen.CrossChainSwapForm.signFailed', {}, 'Sign failed.'),
                }),
            });
        }
    }

    const queuedRows = rows.filter((r) => r.status === 'success' && r.queued).length;
    const allRowsBroadcast = rows.every((r) => r.status === 'success') && queuedRows === 0;

    const header = (
        <PageHeader
            nested={stage === 'review'}
            onBack={stage === 'review' ? () => /* i18n-ignore: stage id */ setStage('compose') : leaveGuard.guardedOnBack}
            title={t('parallelComposer.title')}
        />
    );
    const wrap = (children) => (
        <Screen variant={variant} header={header} restoreScroll={stage !== 'review'}>
            {children}
            {leaveGuard.confirmation}
        </Screen>
    );

    // The load error, the loading line and every result state lay out
    // through ListPage, so no state draws straight into the Screen box.
    if (loadError) {
        return wrap(<ListPage notices={<StatusMessage variant="error">{loadError}</StatusMessage>} />);
    }

    if (!addressesByChain) {
        return wrap(<ListPage><p className={styles.hint}>{t('composeMessage.loadingWallet', {}, 'Loading wallet…')}</p></ListPage>);
    }

    const sourcePickerRowIndex = rows.findIndex((row) => row.id === sourcePickerRowId);
    const sourcePickerRow = sourcePickerRowIndex >= 0 ? rows[sourcePickerRowIndex] : null;
    if (sourcePickerRow) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress', {}, 'From Address')}
                walletId={walletId}
                chainId={sourcePickerRow.chainId}
                onChainChange={(nextChainId) => updateRowNetwork(sourcePickerRowIndex, nextChainId)}
                onPick={(address) => {
                    updateRow(sourcePickerRowIndex, { fromAddressId: address.id });
                    setSourcePickerRowId(null);
                }}
                onBack={() => setSourcePickerRowId(null)}
            />
        );
    }

    // Each row owns a separate confirm and dry-run. Reject closes this page
    // and returns to the same pending row without advancing the sequence.
    if (activeLane.open) {
        return (
            <ActionConfirmScreen
                {...activeLane.confirmProps}
                confirmAction={confirmActionWithPlainRefusal(activeLane.confirmProps.confirmAction)}
                // The row's action names the verb; its amount, token and
                // recipient come from the host's decode of the composed row. A
                // single action has no later one to fail, so it carries no notice.
                summary={{
                    verb: titleCase(actionDisplayLabel(activeRow?.action)),
                    chainId: activeChainId,
                    address: activeFromAddress?.address,
                    ...(rows.length > 1 ? { notice: t('parallelComposer.confirmNotice') } : {}),
                }}
                screenVariant={variant}
                chainLabel={activeDescriptor?.displayName || activeChainId || ''}
                feeEstimate={feeEstimate}
                feeText={feeEstimate?.coinAmount
                    ? t('batch.networkFeeFor', {
                        amount: feeEstimate.coinAmount,
                        ticker: activeCoinTicker,
                    }, 'Network fee: {amount} {ticker}').trim()
                    : undefined}
                coinTicker={activeCoinTicker}
                signerReady={signerReady}
                hintClassName={styles.hint}
            />
        );
    }

    if (watcherResult) {
        return wrap(
            <ListPage>
                <ResultScreen
                    state="unsigned"
                    result={watcherResult}
                    onBuildAnother={() => setWatcherResult(null)}
                    onDone={onBack}
                />
            </ListPage>,
        );
    }

    if (stage === 'done') {
        return wrap(
            <ListPage>
                <p className={styles.successTitle}>{t('screen.ParallelComposer.runComplete', {}, 'Parallel run complete')}</p>
                <SummaryList rows={rows} />
                <p className={styles.hint}>
                    {allRowsBroadcast
                        ? t('screen.ParallelComposer.allRowsBroadcast', {}, 'All rows broadcast. Link them in a follow-up action to thread them together in your History.')
                        : (queuedRows ? queuedRowsHint(queuedRows) : t(
                            'screen.ParallelComposer.runFinishedWithSkipped',
                            {},
                            'Run finished. Skipped rows were not signed or broadcast.',
                        ))}
                </p>
                <div className={styles.actions}>
                    <Button variant="success" icon={<CheckIcon />} onClick={onBack}>
                        {t('common.done', {}, 'Done')}
                    </Button>
                </div>
            </ListPage>,
        );
    }

    if (stage === 'signing') {
        if (!activeRow) {
            // Defensive: should not happen because successful runs flip
            // to 'done', but render a finished state if we get here.
            return wrap(
                <ListPage>
                    <SummaryList rows={rows} />
                    <div className={styles.actions}>
                        <Button variant="success" icon={<ForwardIcon />} onClick={() => /* i18n-ignore: stage id */ setStage('done')}>
                            {t('adsNotice.continue', {}, 'Continue')}
                        </Button>
                    </div>
                </ListPage>,
            );
        }
        const totalSucceeded = rows.filter((r) => r.status === 'success' && !r.queued).length;
        const totalSkipped = rows.filter((r) => r.status === 'skipped').length;
        const remaining = rows.length - totalSucceeded - totalSkipped;
        const progressText = t('screen.ParallelComposer.signingProgress', {
            current: activeRowIndex + 1,
            total: rows.length,
            broadcast: totalSucceeded,
            skipped: totalSkipped,
            remaining,
            status: statusLabel(activeRow.status),
        }, 'Action {current} of {total}. {broadcast} broadcast, {skipped} skipped, {remaining} remaining. Current row: {status}.');
        // The signing step on the Form Standard: the row being signed, the
        // Network fee section for its chain, the status slot, then Skip and Sign.
        return wrap(
            <FormFrame
                demoGuard={demoGuard}
                label={t('screen.ParallelComposer.signParallelActions', {}, 'Sign parallel actions')}
                errors={signFormErrors}
                status={activeRow.status === 'failed' && activeRow.error ? (
                    <StatusMessage variant="error">{activeRow.error}</StatusMessage>
                ) : null}
                fee={feeTiers ? (
                    <FeeSection
                        {...signSections.bind('fee')}
                        chainId={activeChainId}
                        coinTicker={activeCoinTicker}
                        tiers={feeTiers}
                        value={feePick}
                        onChange={setFeePick}
                        customEstimate={feeCustomEstimate}
                        // A custom rate that cannot be built stops the row; open the section holding it.
                        revealKey={activeRow.status === 'failed' && activeRow.error
                            && activeRow.error === customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate })?.formError
                            ? `fee-${activeRow.error}` : 0}
                        // Each queued row is its own confirmation, built from
                        // inputs the earlier rows leave; one set of Advanced
                        // choices cannot apply to them all, so none is offered.
                        advanced={false}
                    />
                ) : null}
                action={(
                    <>
                        <Button
                            type="button"
                            variant="ghost"
                            icon={<XIcon />}
                            onClick={() => {
                                updateRow(activeRowIndex, { status: 'skipped', error: null });
                                const nextIdx = rows.findIndex(
                                    (r, i) => i > activeRowIndex && r.status !== 'success',
                                );
                                if (nextIdx === -1) setStage('done'); // i18n-ignore: stage id
                                else setActiveRowIndex(nextIdx);
                            }}
                            disabled={activeRow.status === 'submitting'}
                        >
                            {t('onboarding.carousel.skip', {}, 'Skip')}
                        </Button>
                        <Button
                            type="button"
                            variant="success"
                            icon={activeRow.status === 'failed' ? <RefreshIcon /> : <SignIcon />}
                            loading={activeLane.composing || activeRow.status === 'submitting'}
                            onClick={signActiveRow}
                        >
                            {activeRow.status === 'failed'
                                ? t('screen.ParallelComposer.retryRow', {}, 'Retry row')
                                : t('send.review.sign', {}, 'Sign')}
                        </Button>
                    </>
                )}
            >
                <p
                    className={styles.summary}
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                >
                    {progressText}
                </p>
                <div
                    id="parallel-sign-from"
                    tabIndex={-1}
                    aria-invalid={signFormErrors.errorFor('parallel-sign-from') ? 'true' : undefined}
                    aria-describedby={signFormErrors.errorFor('parallel-sign-from') ? 'parallel-sign-from-error' : undefined}
                >
                    <RowDetail
                        row={activeRow}
                        addressesByChain={addressesByChain}
                    />
                    {signFormErrors.errorFor('parallel-sign-from') ? (
                        <FieldNote id="parallel-sign-from-error" variant="error">
                            {signFormErrors.errorFor('parallel-sign-from')}
                        </FieldNote>
                    ) : null}
                </div>
            </FormFrame>,
        );
    }

    if (stage === 'review') {
        return wrap(
            <FormPage
                demoGuard={demoGuard}
                label={t('screen.ParallelComposer.reviewParallelActions', {}, 'Review parallel actions')}
                actions={(
                    <>
                        {/* Prevent the reconciled button from submitting the compose form. */}
                        <Button
                            type="button"
                            variant="ghost"
                            icon={<BackIcon />}
                            onClick={(event) => { event.preventDefault(); setStage('compose'); /* i18n-ignore: stage id */ }}
                        >
                            {t('screen.ParallelComposer.backToComposer', undefined, 'Back to composer')}
                        </Button>
                        <Button
                            type="button"
                            variant="success"
                            icon={<SignIcon />}
                            onClick={startSigning}
                        >
                            {t('screen.ParallelComposer.signAll', {}, 'Sign all')}
                        </Button>
                    </>
                )}
            >
                <p className={styles.summary}>
                    {t('parallelComposer.summary', { actions: rows.length, networks: new Set(rows.map((r) => r.chainId)).size })}
                </p>
                <SummaryList rows={rows} addressesByChain={addressesByChain} showDetails />
                <FieldNote id="parallel-no-rollback-warning" variant="warning" role={null}>
                        <strong>{t('screen.ParallelComposer.noRollbackLabel', undefined, 'No rollback:')}</strong>{' '}
                        {t('screen.ParallelComposer.noRollbackBody', {}, 'each action signs and broadcasts independently. If a later row fails, successful earlier rows remain broadcast.')}{' '}
                        {t('parallelComposer.noRollback')}
                </FieldNote>
            </FormPage>,
        );
    }

    // stage === 'compose'. On the Form Standard: one collapsible section per
    // row (each row carries its own Network and From, so there is no single
    // From section), Add Action under the rows, the status slot, one action.
    const issueRowIndex = rows.findIndex((row, i) => {
        const issue = rowIssues[i];
        return issue && (!issue.missing || touchedRows[row.id]);
    });
    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={t('screen.ParallelComposer.composeParallelActions', {}, 'Compose parallel actions')}
            errors={composeFormErrors}
            onSubmit={async (event) => {
                event.preventDefault();
                await goReview();
            }}
            status={[
                shownComposeError && !composeFormErrors.hasErrors ? (
                    <StatusMessage key="error" variant="error">{shownComposeError}</StatusMessage>
                ) : null,
                resumeNotice ? (
                    <StatusMessage key="resume" variant="status">
                        {resumeNoticeText(resumeNotice)}
                    </StatusMessage>
                ) : null,
            ]}
            action={(
                <FormAction
                    icon={<SignIcon />}
                    loading={validating}
                >
                    {t('screen.ParallelComposer.signAndSendQueue', {}, 'Sign and Send Queue')}
                </FormAction>
            )}
        >
            {rows.map((row, i) => (
                <RowEditor
                    key={row.id}
                    index={i}
                    row={row}
                    open={rowOpen[row.id] ?? true}
                    onOpenChange={(open) => setRowOpen((current) => ({ ...current, [row.id]: open }))}
                    // A row's own problem reopens it, so the message is never behind a chevron.
                    revealKey={i === issueRowIndex ? `issue:${shownComposeError}` : 0}
                    chainIds={chainsWithAddresses}
                    addressesByChain={addressesByChain}
                    actionsList={actionsList}
                    onChange={(patch) => updateRow(i, patch)}
                    onFilePick={(file) => pickRowFile(i, file)}
                    onNetworkChange={(nextChainId) => updateRowNetwork(i, nextChainId)}
                    onOpenSourcePicker={() => setSourcePickerRowId(row.id)}
                    onRemove={() => removeRow(i)}
                    canRemove={rows.length > 1}
                />
            ))}
            {/* Extra rows stack under the last one, as Send's Add recipient does. */}
            <div className={parallelStyles.addRow}>
                <Button type="button" variant="secondary" size="sm" icon={<PlusIcon />} onClick={addRow}>
                    {t('screen.ParallelComposer.addAction', {}, 'Add Action')}
                </Button>
            </div>
        </FormFrame>,
    );
}

function RowEditor({ index, row, open, onOpenChange, revealKey, chainIds, addressesByChain, actionsList, onChange, onNetworkChange, onOpenSourcePicker, onFilePick, onRemove, canRemove }) {
    const addrs = (addressesByChain && row.chainId) ? (addressesByChain[row.chainId] || []) : [];
    const pickedAddress = addrs.find((address) => address.id === row.fromAddressId) || null;
    const network = row.chainId ? (chainRegistry.get(row.chainId)?.displayName || row.chainId) : null;
    // Closed, a row reads "Send on Bitcoin, bc1q...7c1c".
    const summary = joinSummaryParts([
        row.action
            ? (network
                ? t('screen.ParallelComposer.actionOnNetwork', {
                    action: actionDisplayLabel(row.action),
                    network,
                }, '{action} on {network}')
                : actionDisplayLabel(row.action))
            : network,
        pickedAddress?.address ? <SummaryAddress address={pickedAddress.address} /> : null,
    ]) || t('parallelComposer.rowEmpty');

    return (
        <FormSection
            id={row.id}
            title={t('screen.ParallelComposer.rowTitle', { row: index + 1 }, 'Row {row}')}
            icon={SignIcon}
            main={index === 0}
            open={open}
            onOpenChange={onOpenChange}
            revealKey={revealKey}
            summary={summary}
        >

            <div className={parallelStyles.rowStatus}>
                <span>{t('screen.ParallelComposer.rowState', {}, 'Row state')}</span>
                <StatusPill status={row.status} labelPrefix={t('parallelComposer.rowStatusPrefix', { row: index + 1 })} />
            </div>

            <NetworkField
                id={`parallel-network-${row.id}`}
                label={t('settings.network.label', {}, 'Network')}
                help={t('screen.ParallelComposer.networkHelp', {}, "The network this row's action is submitted on.")}
                value={row.chainId || ''}
                onChange={onNetworkChange}
                chainIds={chainIds}
                chainRegistry={chainRegistry}
            />

            <AddressField
                id={`parallel-from-${row.id}`}
                label={t('send.fields.from', {}, 'From')}
                help={t('screen.ParallelComposer.fromHelp', {}, 'The wallet address that signs this row and pays its network fee.')}
                icon="addresses"
                value={pickedAddress?.address || ''}
                readOnly
                onChange={() => {}}
                onIconClick={onOpenSourcePicker}
                iconLabel={t('screen.ParallelComposer.chooseFromAddressLabel', {}, 'Choose from address')}
            />

            <Select
                id={`parallel-action-${row.id}`}
                label={t('actionDetail.title', {}, 'Action')}
                help={t('screen.ParallelComposer.rawActionHelp', undefined, "The raw action this row sends. Each row is its own transaction, signed and broadcast one after another; the queue isn't atomic, so a later failure doesn't undo an earlier transaction.")}
                value={row.action || ''}
                onChange={(e) => onChange({
                    action: e.target.value,
                    fileName: null,
                    fileBytes: null,
                    fileReading: false,
                    fileError: null,
                })}
            >
                {/* One SDK list serves every row; drop what this row's chain refuses at every version. */}
                {actionSelectOptions(
                    actionsList.filter((a) => isActionOfferedOnChain(chainRegistry, row.chainId, a)),
                    t('screen.ParallelComposer.selectAction', {}, 'Select action'),
                )}
            </Select>

            {row.action === 'FILE' ? (
                <Input
                    id={`parallel-file-${row.id}`}
                    type="file"
                    label={t('parallelComposer.fileLabel')}
                    help={t('parallelComposer.fileHelp')}
                    hint={row.fileReading
                        ? t('parallelComposer.fileLoading', { name: row.fileName })
                        : row.fileName
                        ? t('parallelComposer.fileSelected', { name: row.fileName })
                        : t('parallelComposer.fileHint')}
                    error={row.fileError}
                    onChange={(event) => {
                        const file = event.target.files?.[0] || null;
                        event.target.value = '';
                        onFilePick(file);
                    }}
                />
            ) : null}

            <Textarea
                id={`parallel-params-${row.id}`}
                label={t('screen.ParallelComposer.paramsJsonObject', {}, 'Params (JSON object)')}
                help={t('screen.ParallelComposer.paramsHelp', {}, "A JSON object containing this action's fields, using the same format as Advanced action.")}
                rows={4}
                value={row.paramsJson}
                onChange={(e) => onChange({ paramsJson: e.target.value })}
                placeholder={t('screen.ParallelComposer.paramsPlaceholder', {}, "'{'\"VERSION\":\"0\", …'}'")}
                spellCheck={false}
            />

            <div className={styles.actions} style={{ justifyContent: 'flex-end' }}>
                {/* Remove is red, as every Remove is. */}
                <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    icon={<TrashIcon />}
                    onClick={onRemove}
                    disabled={!canRemove}
                >
                    {t('send.recipient.remove', {}, 'Remove')}
                </Button>
            </div>

        </FormSection>
    );
}

function RowDetail({ row, addressesByChain }) {
    const descriptor = row.chainId ? chainRegistry.get(row.chainId) : null;
    const fromAddress = (addressesByChain[row.chainId] || []).find((a) => a.id === row.fromAddressId);
    return (
        // Label-left value-right fact rows, never stacked uppercase labels.
        <dl className={facts.list}>
            {descriptor ? (
                <>
                    <dt className={facts.label}>{t('settings.network.label', {}, 'Network')}</dt>
                    <dd className={facts.value}><ChainBadge descriptor={descriptor} size="sm" showName={false} /></dd>
                </>
            ) : null}
            <dt className={facts.label}>{t('send.fields.from', {}, 'From')}</dt>
            <dd className={facts.value}>
                {fromAddress
                    ? <AddressText address={fromAddress.address} fit />
                    : t('components.balanceChanges.unknown', {}, 'unknown')}
            </dd>
            <dt className={facts.label}>{t('actionDetail.title', {}, 'Action')}</dt>
            <dd className={facts.value}>
                {row.action
                    ? t('screen.ParallelComposer.actionWithCode', {
                        action: actionDisplayLabel(row.action),
                        code: row.action,
                    }, '{action} ({code})')
                    : t('components.confirmSummary.none', {}, 'none')}
            </dd>
            <dt className={facts.label}>{t('parallelComposer.statusPrefix', {}, 'Status')}</dt>
            <dd className={facts.value}><StatusPill status={row.status} /></dd>
            <dt className={facts.label}>{t('screen.ParallelComposer.params', {}, 'Params')}</dt>
            <dd className={facts.value} style={{ fontFamily: 'var(--xc-font-mono, monospace)', fontSize: 'var(--xc-text-xs)' }}>
                {row.paramsJson}
            </dd>
            {row.action === 'FILE' && row.fileName ? (
                <>
                    <dt className={facts.label}>{t('parallelComposer.fileLabel')}</dt>
                    <dd className={facts.value}>{row.fileName}</dd>
                </>
            ) : null}
        </dl>
    );
}

function SummaryList({ rows, addressesByChain = null, showDetails = false }) {
    return (
        <ol className={parallelStyles.summaryList}>
            {rows.map((r) => {
                const d = r.chainId ? chainRegistry.get(r.chainId) : null;
                return (
                    <li key={r.id} className={parallelStyles.summaryItem}>
                        <div className={parallelStyles.summaryMain}>
                            <span>
                                <strong>{r.action
                                    ? actionDisplayLabel(r.action)
                                    : t('components.confirmSummary.none', {}, 'none')}</strong>
                                {t('screen.ParallelComposer.onNetwork', {
                                    network: d ? d.displayName : r.chainId,
                                }, ' on {network}')}
                            </span>
                            <StatusPill status={r.status === 'success' && r.queued ? 'queued' : r.status} />
                        </div>
                        {showDetails && addressesByChain ? (
                            <RowDetail row={r} addressesByChain={addressesByChain} />
                        ) : null}
                        {r.txid ? <code className={parallelStyles.summaryMeta}>{shortenTxid(r.txid)}</code> : null}
                        {r.error ? <span className={`${parallelStyles.summaryMeta} ${parallelStyles.summaryError}`}>{r.error}</span> : null}
                    </li>
                );
            })}
        </ol>
    );
}

function queuedRowsHint(count) {
    return t('screen.ParallelComposer.queuedRowsHint', { count }, '{count, plural, one {1 signed row is waiting in the queued-transactions banner and only goes out when you broadcast it from there. Don\'t sign it again} other {# signed rows are waiting in the queued-transactions banner and only go out when you broadcast them from there. Don\'t sign them again}}.');
}

function statusLabel(status) {
    return {
        pending: t('history.status.pending', {}, 'Pending'),
        submitting: t('screen.Settings.signing', {}, 'Signing'),
        success: t('actionDetail.step.broadcast', {}, 'Broadcast'),
        queued: t('screen.ParallelComposer.signedNotBroadcast', {}, 'Signed, not broadcast'),
        failed: t('history.status.failed', {}, 'Failed'),
        skipped: t('screen.ParallelComposer.skipped', {}, 'Skipped'),
    }[status] || status;
}

function StatusPill({ status, labelPrefix = t('parallelComposer.statusPrefix') }) {
    const label = statusLabel(status);
    return (
        <span
            className={parallelStyles.statusPill}
            data-state={status}
            aria-label={`${labelPrefix}: ${label}`}
        >
            {label}
        </span>
    );
}

/** @typedef {{
 *   id: string,
 *   chainId: string,
 *   fromAddressId: string | null,
 *   action: string,
 *   paramsJson: string,
 *   fileName: string | null,
 *   fileBytes: Uint8Array | null,
 *   fileReading: boolean,
 *   fileError: string | null,
 *   status: 'pending' | 'submitting' | 'success' | 'failed' | 'skipped',
 *   txid: string | null,
 *   error: string | null,
 * }} Row
 */

function blankRow(chainId, addressesByChain, activeByChain) {
    const addrs = (addressesByChain && addressesByChain[chainId]) || [];
    return {
        id: newRowId(),
        chainId,
        fromAddressId: pickDefaultAddressId(addrs, activeByChain?.[chainId]),
        action: '',
        paramsJson: '{\n  "VERSION": "0"\n}',
        fileName: null,
        fileBytes: null,
        fileReading: false,
        fileError: null,
        status: 'pending',
        txid: null,
        error: null,
    };
}

function latin1Of(bytes) {
    let value = '';
    for (let i = 0; i < bytes.length; i += 1) value += String.fromCharCode(bytes[i]);
    return value;
}

async function readPickedFile(file) {
    if (typeof file.arrayBuffer === 'function') {
        return new Uint8Array(await file.arrayBuffer());
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error || new Error(t(
            'publishFile.fileUnreadable',
            {},
            "Couldn't read that file.",
        )));
        reader.onload = () => reader.result instanceof ArrayBuffer
            ? resolve(new Uint8Array(reader.result))
            : reject(new Error(t('publishFile.fileUnreadable', {}, "Couldn't read that file.")));
        reader.readAsArrayBuffer(file);
    });
}

// Default from-address for a chain: the same resolution Send uses (active
// address, else newest HD external), never a dispenser-delegated address,
// and the first remaining record when the chain holds no HD address at all
// (a hardware-only wallet).
function pickDefaultAddressId(addrs, activeEntry) {
    if (!Array.isArray(addrs) || addrs.length === 0) return null;
    const funding = addrs.filter((a) => a.role !== 'dispenser');
    return preferredSourceId(funding, activeEntry) || funding[0]?.id || addrs[0].id;
}

function parseParamsJson(json) {
    if (typeof json !== 'string' || json.trim().length === 0) {
        return t('screen.ParallelComposer.paramsEmpty', {}, "params JSON can't be empty");
    }
    try {
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return t('screen.ParallelComposer.paramsMustBeObject', {}, 'params must be a JSON object');
        }
        return null;
    } catch (err) {
        return userFacingMessage(
            err,
            t('screen.ParallelComposer.paramsInvalid', {}, "Params JSON isn't valid. Check the syntax and try again."),
        );
    }
}

function actionValidationMessage(result) {
    if (result?.valid === true) return null;
    const errors = Array.isArray(result?.errors) ? result.errors : [];
    const messages = errors.map((error) => {
        if (typeof error === 'string' && error.trim()) return error.trim();
        if (error && typeof error === 'object') {
            if (typeof error.message === 'string' && error.message.trim()) return error.message.trim();
            if (typeof error.field === 'string' && error.field.trim()) {
                return t('screen.ParallelComposer.fieldInvalid', {
                    field: error.field.trim(),
                }, '{field}: enter a valid value.');
            }
        }
        return t('screen.ParallelComposer.enterValidValue', {}, 'Enter a valid value.');
    });
    return [...new Set(messages)].join(' ')
        || t('screen.ParallelComposer.actionParamsInvalid', {}, 'The action parameters are invalid.');
}

function confirmActionWithPlainRefusal(confirmAction) {
    const error = confirmAction?.error;
    if (!error || !['INPUTS_SPENT', 'NATIVE_FEE_CHANGED'].includes(error.code)) return confirmAction;
    return {
        ...confirmAction,
        error: typeof error.message === 'string' && error.message
            ? error.message
            : t(
                'screen.ParallelComposer.transactionStale',
                {},
                'The transaction became stale. Nothing was signed or sent. Start the action again.',
            ),
    };
}

function getAnyChainId() {
    // The SDK introspection helper just needs a chain to dispatch
    // through; the action list is global. Use the first bundled
    // chain id as a stable anchor.
    const all = chainRegistry.supportedChains();
    return all[0]?.id || 'bitcoin-mainnet';
}

function resumeNoticeText({ sent, unsent }) {
    if (sent === 0) {
        return t('screen.ParallelComposer.resumeBeforeFinished', { unsent }, 'Your earlier run stopped before it finished. {unsent, plural, one {# row has} other {# rows have}} not been sent yet.');
    }
    return t('screen.ParallelComposer.resumePartWay', { sent, unsent }, "Your earlier run stopped part-way. {sent} {sent, plural, one {row was} other {rows were}} already broadcast and won't be sent again. {unsent} {unsent, plural, one {row has} other {rows have}} not been sent yet.");
}

function shortenTxid(t) {
    if (!t || t.length <= 16) return t || '';
    return `${t.slice(0, 8)}…${t.slice(-4)}`;
}
