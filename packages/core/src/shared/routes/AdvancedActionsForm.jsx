// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { isDeviceAddressSource } from '../../schemas/constants.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { t } from '../../i18n/index.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NativeFeeToggle } from '../components/NativeFeeToggle.jsx';
import { isFeeBearingAction } from '../../flows/feeBearingActions.js';
import { NATIVE_FEE_WARNING } from '../../sdk/nativeFeePreflight.js';
import { isNetworkRefusal, submitFailureMessage } from '../utils/submitFailureMessage.js';
import { Button, FieldNote, FormNotice, Icon, Input, ListPage, PageHeader, Screen, Select, StatusMessage, Textarea } from '@xchain-wallet/core/ui';
// The Wallet Form Standard frame.
import { FeeSection, FormAction, FormFrame, FormSection, FromSection, useFormSections } from '../components/formStandard/index.js';
import {
    registry as registryLib,
    decoder as decoderLib,
} from '@xchain-wallet/core';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/issue.js';
import '../../i18n/locales/en/screens/pinned01.js';
import '../../i18n/locales/en/screens/pinned01c.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/addressPreferences.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/screens/g05.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { groupDecodedAmounts } from '../utils/amountFormat.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useGatedTickNotice } from '../hooks/useGatedTickNotice.js';
import { useActionConfirmFlow, useConfirmSubmit, isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import { ConfirmActionModal } from '../components/ConfirmActionModal.jsx';
import { irreversibleConfirmWord } from '../utils/irreversibleActionGate.js';
import { isExactTypedConfirmation } from '../../flows/typedConfirmation.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { actionDisplayLabel } from '../utils/actionDisplayLabel.js';
import { titleCase } from '../utils/titleCase.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { contractActionKind } from '../../flows/feeQuoteRetry.js';
import styles from './IssueTokenForm.module.css';
import { actionSelectOptions } from '../utils/actionOptionIcon.jsx';
import { useNativeFee } from '../hooks/useNativeFee.js';
import { preferredSourceId } from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { useProtocolFeeQuote } from '../hooks/useProtocolFeeQuote.js';
import { normalizeProtocolFee } from '../../flows/protocolFeeRow.js';
import { actionWarningIds } from '../../flows/actionWarnings.js';
import {
    BTC_EXCLUSIVE_ACTIONS,
    COMMON_ACTIONS,
    PROTOCOL_ONLY_ACTIONS,
    isActionOfferedOnChain,
    isActionDataOfferedInBuild,
    isActionOfferedInBuild,
} from '../../registry/actions.js';

const chainRegistry = registryLib.defaultRegistry();
const NO_ACKNOWLEDGMENTS = new Set();

const PROTOCOL_COIN_TICKER = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };

/**
 * Turn an SDK validator error into text a human (and a screen reader) can
 * read. The SDK's error shape is not contractual, so a message-less object
 * must never reach the alert as a raw JSON dump.
 *
 * @param {unknown} err
 * @returns {string}
 */
// Exported for its own unit suite (test/unit/routes/advancedActionsValidationMessage.test.jsx):
// a pure string-formatting helper is far cheaper to pin directly than through the
// rendered form.
export function formatValidationError(err) {
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object') {
        const message = /** @type {{ message?: unknown }} */ (err).message;
        if (typeof message === 'string' && message) return message;
        const field = /** @type {{ field?: unknown }} */ (err).field;
        if (typeof field === 'string' && field) return t('screen.AdvancedActionsForm.fieldInvalid', { field }, '{field}: invalid value');
    }
    return t('screen.AdvancedActionsForm.invalidValue', undefined, 'Invalid value');
}

// Rest-fields carry a '...' prefix in the SDK's field list (see
// xchain-sdk/src/formatSelector.js). The form splits array input on
// newlines/commas, same convention as AirdropForm's paste box.
const REST_PREFIX = '...';

/**
 * The label a field shows in the form: plain words where the protocol name is
 * a code, the protocol name otherwise.
 *
 * @param {string} base  field name without the rest-field prefix
 * @returns {string}
 */
export function fieldLabel(base) {
    // Protocol names that read as codes get a plain label; every other field
    // keeps the name the SDK lists.
    if (base === 'RESUME_BLOCK') return t('routes.advancedActions.resumeBlock');
    return base;
}

/**
 * The SDK introspection surface provides field names and whether a field is a
 * repeated list, but no prose descriptions. Keep that raw type information in
 * the label help so even fields added by a future SDK release explain what the
 * composer sends.
 *
 * @param {string} fieldName SDK field name, including a possible rest prefix
 * @returns {string}
 */
export function rawFieldHelp(fieldName) {
    const base = baseFieldName(fieldName);
    if (fieldName.startsWith(REST_PREFIX)) {
        return t('screen.AdvancedActionsForm.rawListHelp', { field: fieldLabel(base) }, 'Raw values for {field}, sent as a list. Enter one value per line or separate values with commas.');
    }
    return t('screen.AdvancedActionsForm.rawValueHelp', { field: fieldLabel(base) }, 'Raw value for {field}, sent as text.');
}

// VERSION is auto-selected by the SDK's FormatSelector, never
// user-provided in the form.
const AUTO_FIELDS = new Set(['VERSION']);

/**
 * Name the actions that have a dedicated form: the registry's authorable set
 * minus its protocol-only set, which is where a form-less action belongs.
 * Exported so the derivation is pinned on its own, apart from the render.
 *
 * @param {{ authorable: readonly string[], protocolOnly: readonly string[] }} lists
 * @returns {Set<string>}
 */
export function dedicatedFormActions({ authorable, protocolOnly }) {
    const formless = new Set(protocolOnly);
    return new Set(authorable.filter((a) => !formless.has(a)));
}

// Actions that have their own dedicated forms, derived from the registry.
// The picker no longer prints this beside each option (operator ruling
// 2026-11-14); the set stays exported for callers that need to know.
export const ACTIONS_WITH_DEDICATED_FORMS = dedicatedFormActions({
    authorable: [...COMMON_ACTIONS, ...BTC_EXCLUSIVE_ACTIONS],
    protocolOnly: PROTOCOL_ONLY_ACTIONS,
});

/**
 * Advanced Actions form (§40.10).
 *
 * Generic "submit any XChain action" surface for power users, for the
 * versions and fields a curated form does not cover (a raw MESSAGE, a FILE
 * beyond collectibles), and for any action the SDK lists that the registry
 * gives no form. Fields are
 * driven entirely by the SDK's schema introspection; the form has no
 * per-action knowledge beyond generic rendering rules for rest-fields
 * + auto-fields.
 *
 * Stage machine: compose → review → submitting → done. Live
 * validation runs on every keystroke via `messaging.validateAction`.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 * @param {boolean} [props.hasDexSurface] false only in a build that compiled the DEX surface out; ORDER and SWAP are then absent from the picker
 */
export function AdvancedActionsForm({ walletId, onBack, hasDexSurface = true }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    // getActiveAddresses()[chainId], loaded in the same batch as the
    // address list so the source default resolves once, not fallback-then-swap.
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, any> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [chainId, setChainId] = useState(/** @type {string | null} */ (null));
    const [fromAddressId, setFromAddressId] = useState(
        /** @type {string | null} */ (null),
    );

    const [actions, setActions] = useState(/** @type {string[] | null} */ (null));
    const [action, setAction] = useState('');
    const [formats, setFormats] = useState(
        /** @type {Record<string, string> | null} */ (null),
    );
    const [version, setVersion] = useState('');
    const [fields, setFields] = useState(/** @type {string[]} */ ([]));
    const [values, setValues] = useState(/** @type {Record<string, string>} */ ({}));
    // PC-26: raw SEND/BATCH composition is deliberately NOT rewritten by
    // the gated-send guard (this form is the escape hatch and the indexer
    // rejects an unpaired gated send anyway), so it warns loudly instead.
    // Live-detects the SEND TICK field; BATCH gets the static warning only
    // (its COMMAND is freeform).
    const gatedRawNotice = useGatedTickNotice({
        messaging,
        chainId,
        tick: action === 'SEND' ? (values.TICK || '') : null,
    });
    const [validation, setValidation] = useState(
        /** @type {{ valid: boolean, errors: any[] } | null} */ (null),
    );

    const { payFeeInNativeCoin, setPayFeeInNativeCoin, mandatory: nativeFeeMandatory, flag: nativeFeeFlag } =
        useNativeFee(chainId, { messaging, chainId });

    const [stage, setStage] = useState(
        /** @type {'compose' | 'review' | 'submitting' | 'done'} */ ('compose'),
    );
    const [formError, setFormError] = useState(/** @type {string | null} */ (null));
    // The field named by the blank-form refusal, so its input carries the error too.
    const [blankField, setBlankField] = useState(/** @type {string | null} */ (null));
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [networkRefused, setNetworkRefused] = useState(false);
    const [result, setResult] = useState(/** @type {any | null} */ (null));
    const [password, setPassword] = useState('');
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
    // Section open state, held above the picker page, the review
    // step and the confirm page. The Action section is the main one.
    const formSections = useFormSections({ from: false, action: true, fee: false });
    // Which section holds the error Review refused on; each attempt
    // bumps the counter so that section reopens every time.
    const [errorAt, setErrorAt] = useState(/** @type {{ section: string | null, attempt: number }} */ ({ section: null, attempt: 0 }));
    const markError = (section) => setErrorAt((prev) => ({ section, attempt: prev.attempt + 1 }));
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));

    // The active map and the settings read are best-effort: a host without
    // `getActiveAddresses` / `getSettings`, or one whose call fails, still
    // yields a usable form (newest-HD source, first-chain default).
    useEffect(() => {
        let cancelled = false;
        Promise.all([
            messaging.getAddressesByChain(walletId),
            typeof messaging.getActiveAddresses === 'function'
                ? Promise.resolve(messaging.getActiveAddresses(walletId)).catch(() => ({}))
                : Promise.resolve({}),
            typeof messaging.getSettings === 'function'
                ? Promise.resolve(messaging.getSettings()).catch(() => null)
                : Promise.resolve(null),
        ])
            .then(([byChain, active, settings]) => {
                if (cancelled) return;
                setAddressesByChain(byChain);
                setActiveByChain(active || {});
                if (Object.keys(byChain || {}).length === 0) {
                    setLoadError(
                        t('screen.AdvancedActionsForm.noAddresses', undefined, 'No addresses on any network yet. Use Receive to generate one before authoring an action.'),
                    );
                    return;
                }
                // `byChain` is in address-creation order, so opening on its
                // first key opened the raw action composer on the wallet's
                // OLDEST chain forever. Open on the last-used chain instead,
                // ahead of the first-key fallback, exactly as Send does.
                setChainId((prev) => pickDefaultChainId(byChain, {
                    explicitChainId: prev,
                    settings,
                }));
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(err, t('composeMessage.loadFailed', undefined, 'Failed to load addresses.')));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    // Same default as Send and every other spend-from-balance form: the
    // chain's active address, else the newest HD external. A dispenser-
    // delegated address is never the default; it vends rather than funds.
    useEffect(() => {
        if (!chainId || !addressesByChain || !activeByChain) return;
        const funding = (addressesByChain[chainId] || []).filter((a) => a.role !== 'dispenser');
        setFromAddressId(preferredSourceId(funding, activeByChain[chainId]));
    }, [chainId, addressesByChain, activeByChain]);

    useEffect(() => {
        if (!chainId) return;
        let cancelled = false;
        messaging.listActions({ chainId })
            .then((list) => {
                if (!cancelled) {
                    // The SDK lists every action; drop one this chain's indexer refuses at every version.
                    const sorted = [...(list || [])]
                        .filter((name) => isActionOfferedOnChain(chainRegistry, chainId, name))
                        .filter((name) => isActionOfferedInBuild(name, { hasDexSurface }))
                        .sort();
                    setActions(sorted);
                }
            })
            .catch((err) => {
                if (!cancelled) setFormError(userFacingMessage(err, t('screen.AdvancedActionsForm.loadActionsFailed', undefined, 'Failed to load actions.')));
            });
        return () => { cancelled = true; };
    }, [chainId, messaging, hasDexSurface]);

    useEffect(() => {
        if (!chainId || !action) {
            setFormats(null);
            setFields([]);
            setValues({});
            setValidation(null);
            return;
        }
        let cancelled = false;
        Promise.all([
            messaging.getActionFormats({ chainId, action }),
            messaging.getActionFields({ chainId, action }),
        ])
            .then(([fmts, fls]) => {
                if (cancelled) return;
                setFormats(fmts || {});
                const filtered = (fls || []).filter((f) => !AUTO_FIELDS.has(baseFieldName(f)));
                // Deduplicate: multi-version formats repeat rest-field
                // slots across versions; we only want one input per
                // canonical name.
                const seen = new Set();
                const unique = [];
                for (const f of filtered) {
                    const key = f; // preserve '...' prefix so rest-fields render as arrays
                    if (!seen.has(key)) { seen.add(key); unique.push(f); }
                }
                setFields(unique);
                setValues({});
                setValidation(null);
            })
            .catch((err) => {
                if (!cancelled) setFormError(userFacingMessage(err, t('screen.AdvancedActionsForm.loadFieldsFailed', undefined, 'Failed to load action fields.')));
            });
        return () => { cancelled = true; };
    }, [chainId, action, messaging]);

    // Live validation: runs on every keystroke. The SDK validator is
    // in-memory only (no network), so the cost is negligible.
    useEffect(() => {
        if (!chainId || !action || fields.length === 0) {
            setValidation(null);
            return;
        }
        const populated = buildParams(fields, values, version);
        // Only validate if at least one field is filled. Empty forms
        // shouldn't splash red on first load.
        const anyFilled = Object.values(populated).some(
            (v) => v !== '' && (!Array.isArray(v) || v.length > 0),
        );
        if (!anyFilled) { setValidation(null); return; }
        let cancelled = false;
        messaging.validateAction({ chainId, action, params: populated })
            .then((res) => { if (!cancelled) setValidation(res); })
            .catch(() => { /* validation is advisory; swallow network hiccups */ });
        return () => { cancelled = true; };
    }, [chainId, action, fields, values, version, messaging]);

    useEffect(() => {
        if (stage === 'review') {
            setTimeout(() => passwordRef.current?.focus(), 0);
        }
    }, [stage]);

    const descriptor = chainId ? chainRegistry.get(chainId) : null;
    const coinTicker = descriptor ? (PROTOCOL_COIN_TICKER[descriptor.coin] || '') : '';
    const fromAddress = useMemo(() => {
        if (!chainId || !fromAddressId || !addressesByChain) return null;
        return (addressesByChain[chainId] || []).find((a) => a.id === fromAddressId) || null;
    }, [chainId, fromAddressId, addressesByChain]);

    const chainsWithAddresses = addressesByChain ? Object.keys(addressesByChain) : [];

    // Network fee: Low / Normal / Fast / Custom via FeeSelector; feePerKb
    // prices the broadcast (mirrors DispenserForm / SwapForm).
    const [feePick, setFeePick] = useState(
        /** @type {{ mode: 'low' | 'normal' | 'fast' | 'custom', customRate?: number }} */ ({ mode: 'normal' }),
    );
    const feeTiers = useMemo(
        () => estimateNativeSendFeeTiers({ chainId, chainRegistry }),
        [chainId],
    );
    const feeCustomEstimate = useMemo(
        () => (feePick.mode === 'custom'
            ? customFeeEstimate({ chainId, chainRegistry, rate: Number(feePick.customRate) || 0 })
            : null),
        [chainId, feePick],
    );
    const feeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : estimateNativeSendFee({ chainId, chainRegistry, speed: feePick.mode }));
    const feePerKb = (feeEstimate && feeEstimate.unit
        && Number.isFinite(feeEstimate.rateValue) && feeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue)
        : null;

    const actionParams = useMemo(
        () => buildParams(fields, values, version),
        [fields, values, version],
    );
    const feeBearingAction = isFeeBearingAction(action, { newToken: action === 'ISSUE' });
    const quoteActionData = useMemo(() => {
        if (!feeBearingAction || !action || formats === null || !fromAddress?.address) return null;
        const hasInput = fields.length === 0
            || Object.keys(actionParams).some((key) => key !== 'VERSION');
        if (!hasInput || (fields.length > 0 && validation?.valid !== true)) return null;
        if (!isActionDataOfferedInBuild({ action, params: actionParams }, { hasDexSurface })) return null;
        return { action, params: actionParams };
    }, [feeBearingAction, action, formats, fromAddress?.address, fields, actionParams,
        validation, hasDexSurface]);
    const { quote: protocolFeeQuote, pending: protocolFeePending } = useProtocolFeeQuote({
        messaging,
        chainId,
        source: fromAddress?.address,
        actionData: quoteActionData,
        feeMode: nativeFeeFlag === false ? 'xchain' : undefined,
        enabled: feeBearingAction,
    });

    // Destroy, a lock and an address lock cannot be undone: the confirm page asks for the typed word the
    // dedicated forms ask for, and opening the confirm page starts the typing over.
    const confirmWord = irreversibleConfirmWord(action, actionParams);
    const [typedConfirm, setTypedConfirm] = useState('');
    const typedConfirmOk = !confirmWord || isExactTypedConfirmation(typedConfirm, confirmWord);

    const decoded = useMemo(() => {
        if (stage !== 'review' && stage !== 'submitting') return null;
        return groupDecodedAmounts(decoderLib.decodeAction({
            action,
            params: actionParams,
            chainId: chainId || undefined,
            chainRegistry,
        }));
    }, [stage, action, actionParams, chainId]);
    const quotedProtocolFee = normalizeProtocolFee(protocolFeeQuote);
    const reviewDecoded = useMemo(() => (decoded ? {
        ...decoded,
        warnings: [
            ...(decoded.warnings || []),
            ...(payFeeInNativeCoin ? [NATIVE_FEE_WARNING] : []),
        ],
    } : null), [decoded, payFeeInNativeCoin]);
    const legacyComposed = useMemo(() => (reviewDecoded ? {
        action,
        chainId,
        decoded: reviewDecoded,
        quote: protocolFeeQuote,
        protocolFeeKnownFree: quotedProtocolFee.known && quotedProtocolFee.free,
        actionWarnings: actionWarningIds({ action, params: actionParams }),
    } : null), [action, actionParams, chainId, protocolFeeQuote, quotedProtocolFee.free, quotedProtocolFee.known, reviewDecoded]);

    const handleFieldChange = useCallback((field, rawValue) => {
        setValues((prev) => ({ ...prev, [field]: rawValue }));
        setValidation(null);
        setBlankField(null);
    }, []);

    function handleActionChange(nextAction) {
        setAction(nextAction);
        setFormats(null);
        setVersion('');
        setFields([]);
        setValues({});
        setValidation(null);
        setFormError(null);
        setBlankField(null);
    }

    function handleChainChange(nextChainId) {
        handleActionChange('');
        setActions(null);
        setChainId(nextChainId);
    }

    function handleReview(event) {
        event.preventDefault();
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { setFormError(feeStop.formError); markError('fee'); return; }
        if (!chainId || !fromAddress) {
            setFormError(t('screen.CreateOrderForm.sourceAddressRequired', undefined, 'Pick a source address first.'));
            markError('from');
            return;
        }
        if (!action) {
            setFormError(t('screen.AdvancedActionsForm.pickAction', undefined, 'Pick an action.'));
            markError('action');
            return;
        }
        // A form nobody has typed in has nothing to encode; name the field to fill instead of
        // letting the encoder answer with a generic failure.
        if (fields.length > 0 && Object.keys(actionParams).every((k) => k === 'VERSION')) {
            const first = baseFieldName(fields[0]);
            setBlankField(first);
            setFormError(t('screen.AdvancedActionsForm.enterFieldValue', { field: first }, 'Enter a value for {field}.'));
            markError('action');
            return;
        }
        if (validation && !validation.valid) {
            setFormError(t('screen.AdvancedActionsForm.fixValidationErrors', undefined, 'Fix the validation errors below before previewing.'));
            markError('action');
            return;
        }
        // A raw BATCH COMMAND can name ORDER or SWAP legs the picker never offered.
        if (!isActionDataOfferedInBuild({ action, params: actionParams }, { hasDexSurface })) {
            setFormError(t('screen.AdvancedActionsForm.orderSwapUnavailable', undefined, "Order and swap actions aren't available in this build, including as BATCH steps."));
            markError('action');
            return;
        }
        setFormError(null);
        setErrorAt((prev) => (prev.section ? { ...prev, section: null } : prev));
        if (singleEncode) { openConfirmScreen(); return; }
        setStage('review'); // i18n-ignore: internal state
    }

    const isHwSource = isDeviceAddressSource(fromAddress?.source);
    const [hwStatus, setHwStatus] = useState('idle');
    const onHwStatusChange = useCallback(({ status }) => setHwStatus(status), []);

    // §20 / Cluster W FOLLOWUP 5: watcher-mode encode-only branch.
    // The user-chosen `action` is passed straight into actionData.
    const { isWatcherMode, isSignerMode } = useWalletMode();

    // (§5.6 slice 2): the software path composes ONE PSBT
    // host-side and confirms it on the shared confirm page, hardware
    // included. Watcher mode still branches: it encodes, it
    // never signs.
    const actionConfirm = useActionConfirmFlow({
        messaging,
        walletId,
        formKey: JSON.stringify([chainId, fromAddressId, action, actionParams, feePick, payFeeInNativeCoin]),
    });
    const singleEncode = !isWatcherMode;
    // The confirm page's password field writes `password` state; the approve
    // callback reads the ref so it sees the latest keystrokes.
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;
    // Hardware signs the SAME prebuilt PSBT through the same host
    // flow, with the device standing in for the password.
    const submitConfirmed = useConfirmSubmit({
        messaging,
        isHw: isHwSource,
        signerId: fromAddress?.signerId,
        passwordRef: passwordValueRef,
        software: 'advancedAction',
        hardware: 'advancedActionHw',
    });

    // Compose + tamper-check + pre-flight all run HOST-side; Approve signs the
    // byte-identical prebuilt PSBT. Reject is a calm no-op back to the form.
    async function openConfirmScreen() {
        const from = {
            address: fromAddress.address,
            publicKey: fromAddress.publicKey,
            derivationPath: fromAddress.derivationPath,
            addressId: fromAddress.id,
            source: fromAddress.source,
            signerId: fromAddress.signerId,
        };
        setSubmitError(null);
        setTypedConfirm('');
        try {
            const res = await actionConfirm.run({
                chainId,
                from,
                actionData: { action, params: actionParams },
                encoderOpts: {
                    payFeeInNativeCoin: nativeFeeFlag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                onApprove: (prebuiltPsbt) => submitConfirmed({
                    walletId,
                    chainId,
                    from,
                    params: actionParams,
                    action,
                    payFeeInNativeCoin: nativeFeeFlag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                    prebuiltPsbt,
                }),
            });
            setResult(res);
            setPassword('');
            setStage('done'); // i18n-ignore: internal state
        } catch (err) {
            if (isUserRejection(err)) return;
            // Same mapping the sign path already does: NativeFeeForfeitError's own message is
            // wire wording, and this confirm path is the one the flow actually takes.
            setFormError(submitFailureMessage(err, {
                chainId,
                coinTicker,
                mandatory: nativeFeeMandatory,
                action: contractActionKind({ action, params: actionParams }),
                fallback: err?.message || t('screen.AdvancedActionsForm.actionFailed', undefined, 'Action failed.'),
            }));
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (stage === 'submitting') return;
        if (!isWatcherMode && !isHwSource && (!signerReady && password.length === 0)) return;
        if (!isWatcherMode && isHwSource && hwStatus !== 'available') return;
        setStage('submitting'); // i18n-ignore: internal state
        setSubmitError(null);
        try {
            const base = {
                walletId,
                chainId,
                from: {
                    address: fromAddress.address,
                    publicKey: fromAddress.publicKey,
                    derivationPath: fromAddress.derivationPath,
                    addressId: fromAddress.id,
                    source: fromAddress.source,
                    signerId: fromAddress.signerId,
                },
                action,
                params: actionParams,
                ...(feePerKb != null ? { feePerKb } : {}),
            };
            let res;
            if (isWatcherMode) {
                res = await messaging.buildActionPsbtRequest({
                    chainId,
                    from: base.from,
                    actionData: { action, params: actionParams },
                    encoderOpts: {
                        payFeeInNativeCoin: nativeFeeFlag,
                        ...(feePerKb != null ? { feePerKb } : {}),
                    },
                });
            } else if (isHwSource) {
                res = await messaging.advancedActionHw({
                    ...base,
                    signerId: fromAddress.signerId,
                    payFeeInNativeCoin: nativeFeeFlag,
                });
            } else {
                res = await messaging.advancedAction({
                    ...base,
                    password,
                    payFeeInNativeCoin: nativeFeeFlag,
                });
            }
            setResult(res);
            setPassword('');
            setStage('done'); // i18n-ignore: internal state
        } catch (err) {
            const isBadPassword = err?.name === 'InvalidPasswordError';
            setNetworkRefused(isNetworkRefusal(err));
            setSubmitError(
                isBadPassword
                    ? t('composeMessage.incorrectPassword', undefined, 'Incorrect password.')
                    : submitFailureMessage(err, {
                        chainId,
                        coinTicker,
                        mandatory: nativeFeeMandatory,
                        action: contractActionKind({ action, params: actionParams }),
                        fallback: err?.message || t('screen.AdvancedActionsForm.actionFailed', undefined, 'Action failed.'),
                    }),
            );
            setStage('review'); // i18n-ignore: internal state
            if (!isWatcherMode && !isHwSource) {
                passwordRef.current?.focus();
                passwordRef.current?.select();
            }
        }
    }

    function handleBuildAnother() {
        setResult(null);
        setSubmitError(null);
        setStage('form'); // i18n-ignore: internal state
    }

    // Name the action in words on the review stage, as the queued and success copy do.
    const actionLabelLower = actionDisplayLabel(action).toLowerCase() || t('screen.AdvancedActionsForm.actionLower', undefined, 'action');
    const header = (
        <PageHeader
            nested={stage === 'review' || stage === 'submitting'}
            onBack={stage === 'review'
                ? () => {
                    setSubmitError(null);
                    // i18n-ignore: internal state
                    setStage('form');
                }
                : onBack}
            backDisabled={stage === 'submitting'}
            title={stage === 'review' || stage === 'submitting'
                    ? titleCase(t('screen.AdvancedActionsForm.reviewAction', { action: actionLabelLower }, 'Review {action}'))
                    : t('screen.AdvancedActionsForm.title', undefined, 'Advanced Action')}
        />
    );
    const wrap = (children) => (
        <Screen variant={variant} header={header} restoreScroll={!(stage === 'review' || stage === 'submitting')}>
            {children}
        </Screen>
    );

    // The signer-mode notice, the load error, the loading line and the done
    // panels lay out through ListPage, so no state draws straight into the
    // Screen content box.
    if (isSignerMode) {
        return wrap(
            <ListPage>
                <StatusMessage variant="status">
                    {t('screen.AdvancedActionsForm.signerModeUnavailable', undefined, 'This wallet is in signer mode, so Advanced action is unavailable. Use Sign transaction to sign an unsigned transaction from a watch-only wallet. The wallet mode is shown on Wallet Details.')}
                </StatusMessage>
            </ListPage>,
        );
    }
    if (loadError) {
        return wrap(
            <ListPage>
                <StatusMessage variant="error">{loadError}</StatusMessage>
            </ListPage>,
        );
    }
    if (!addressesByChain || !chainId) {
        return wrap(<ListPage><p className={styles.hint}>{t('common.loading', undefined, 'Loading…')}</p></ListPage>);
    }

    if (stage === 'done') {
        const txid = result?.txid || result?.broadcast?.txid;
        if (result?.psbtHex && !txid) {
            return wrap(
                <ListPage>
                    <ResultScreen
                        state="unsigned"
                        result={result}
                        onBuildAnother={handleBuildAnother}
                        onDone={onBack}
                    />
                </ListPage>,
            );
        }
        // Signed but not broadcast. "sent" is the claim this case
        // cannot make.
        if (result?.queued) {
            return wrap(
                <ListPage>
                    <ResultScreen
                        state="signed-not-broadcast"
                        onDone={onBack}
                        what={actionDisplayLabel(action).toLowerCase()}
                        unsaved={result?.unsaved}
                    />
                </ListPage>,
            );
        }
        return wrap(
            <ListPage>
                <h2 className={styles.successTitle}>{t('screen.AdvancedActionsForm.actionSent', { action: actionDisplayLabel(action) }, '{action} sent')}</h2>
                {txid ? (
                    <>
                        <p className={styles.successLabel}>{t('send.txid', undefined, 'Transaction ID')}</p>
                        <code className={styles.txid}>{txid}</code>
                    </>
                ) : (
                    <p className={styles.hint}>{t('issue.broadcastComplete', undefined, 'Broadcast complete.')}</p>
                )}
                <div className={styles.actions}>
                    <Button variant="success" icon={<Icon.CheckIcon />} onClick={onBack}>{t('common.done', undefined, 'Done')}</Button>
                </div>
            </ListPage>,
        );
    }

    if (stage === 'review' || stage === 'submitting') {
        return (
            <ConfirmActionModal
                phase={stage === 'submitting' ? 'signing' : 'ready'}
                composed={legacyComposed}
                report={null}
                reportLoading={false}
                acknowledged={NO_ACKNOWLEDGMENTS}
                onAcknowledge={() => {}}
                canApprove={stage === 'review'}
                onApprove={() => handleSubmit({ preventDefault() {} })}
                onReject={() => {
                    setSubmitError(null);
                    setTypedConfirm('');
                    // i18n-ignore: internal state
                    setStage('compose');
                }}
                decoded={reviewDecoded}
                chainLabel={descriptor?.displayName || chainId}
                screenVariant={variant}
                error={submitError}
                networkRefused={networkRefused}
                sourceAddress={fromAddress?.address}
                nativeTicker={coinTicker}
                credentialsReady={typedConfirmOk}
                credentials={(
                    <>
                        <p className={styles.hint}>{t('common.watcherBuildsUnsigned')}</p>
                        {confirmWord ? (
                            <Input
                                label={t('screen.AdvancedActionsForm.typeWordToConfirm', { word: confirmWord }, 'Type "{word}" to confirm')}
                                help={t('common.typedConfirmationHint', { word: confirmWord })}
                                value={typedConfirm}
                                onChange={(event) => setTypedConfirm(event.target.value)}
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck={false}
                            />
                        ) : null}
                    </>
                )}
                summary={{
                    verb: titleCase(actionDisplayLabel(action)),
                    chainId,
                    address: fromAddress?.address,
                    ...(!payFeeInNativeCoin && quotedProtocolFee.known ? {
                        protocolFee: {
                            amount: quotedProtocolFee.free ? '0' : String(quotedProtocolFee.amount ?? ''),
                            ticker: 'XCHAIN',
                        },
                    } : {}),
                }}
                networkFee={feeEstimate?.coinAmount ? {
                    amount: String(feeEstimate.coinAmount), ticker: coinTicker, estimate: true,
                } : null}
            />
        );
    }

    // confirm page, rendered in place of the form (the overlay modal
    // didn't fit small/mobile viewports); form state stays intact behind it.
    if (actionConfirm.open) {
        // Any action kind signs here, so the verb is the chosen action's own
        // name; its amount, token and recipient come from the host's decode
        // of the composed bytes, which this raw form cannot state better.
        const advancedSummary = {
            verb: titleCase(actionDisplayLabel(action)),
            chainId,
            address: fromAddress?.address,
        };
        return (
            <ActionConfirmScreen
                confirmAction={actionConfirm.confirmAction}
                summary={advancedSummary}
                screenVariant={variant}
                feeEstimate={feeEstimate}
                feeText={feeEstimate?.coinAmount
                    ? t('send.networkFeeValue', { amount: feeEstimate.coinAmount, ticker: coinTicker }, 'Network fee: {amount} {ticker}').trim()
                    : undefined}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hintClassName={styles.hint}
                // Hardware swaps the password field for the device block
                // and gates Approve on the device being available (§5.1).
                hwSource={isHwSource ? fromAddress : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                chainId={chainId}
                getSignerStatus={messaging.getSignerStatus}
                credentialsReady={(isHwSource
                    ? hwStatus === 'available'
                    : (signerReady || password.length > 0)) && typedConfirmOk}
                extraCredentials={confirmWord ? (
                    <Input
                        label={t('screen.AdvancedActionsForm.typeWordToConfirm', { word: confirmWord }, 'Type "{word}" to confirm')}
                        help={t('common.typedConfirmationHint', { word: confirmWord })}
                        value={typedConfirm}
                        onChange={(e) => setTypedConfirm(e.target.value)}
                        autoComplete="off"
                    />
                ) : null}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress', undefined, 'From Address')}
                walletId={walletId}
                chainId={chainId}
                onChainChange={handleChainChange}
                onPick={(a) => {
                    setFromAddressId(a.id);
                    setSourcePickerOpen(false);
                }}
                onBack={() => setSourcePickerOpen(false)}
            />
        );
    }

    // stage === 'compose'
    const errorKey = (section) => (errorAt.section === section ? errorAt.attempt : 0);
    // The closed summary of the Action section names the picked action; the
    // Fees section writes its own.
    const actionSummary = action ? actionDisplayLabel(action) : t('addressPreferences.notSet', undefined, 'Not set');
    // The Wallet Form Standard. From holds the Network and the From address;
    // Action holds the picker, format version and raw fields; then the Network
    // fee row (Fees card for a protocol fee), the status slot and Sign action.
    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={t('screen.AdvancedActionsForm.composeLabel', undefined, 'Compose advanced action')}
            onSubmit={handleReview}
            status={formError ? (
                <StatusMessage variant="error">{formError}</StatusMessage>
            ) : null}
            action={(
                <FormAction
                    icon={singleEncode ? <Icon.KeyIcon /> : <Icon.ForwardIcon />}
                    loading={actionConfirm.composing}
                    disabled={actionConfirm.composing || (!!action && formats === null)}
                >
                    {actionConfirm.composing
                        ? t('screen.CreateBetFeedForm.preparingReview', undefined, 'Preparing Review…')
                        : t('screen.AdvancedActionsForm.signAction', undefined, 'Sign Action')}
                </FormAction>
            )}
            from={(
                <FromSection
                    {...formSections.bind('from')}
                    chainId={chainId}
                    chainIds={chainsWithAddresses.length ? chainsWithAddresses : (chainId ? [chainId] : [])}
                    chainRegistry={chainRegistry}
                    onNetworkChange={handleChainChange}
                    networkHelp={t('screen.AdvancedActionsForm.networkHelp', undefined, 'The chain where the raw action is recorded. The available actions, From address, and fees follow this network.')}
                    address={fromAddress?.address || null}
                    addressHelp={t('screen.AdvancedActionsForm.addressHelp', undefined, 'The address that signs and pays for this action. Tap the icon to pick another of your addresses.')}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t('send.source.choose', undefined, 'Choose source address')}
                    revealKey={errorKey('from')}
                    // Only when this network has no address at all: the
                    // default address is picked by an effect after the list
                    // loads, and a notice on that first render would open
                    // the section for good.
                    missing={(addressesByChain[chainId] || []).length === 0 ? (
                        <FormNotice variant="error">
                            {t('send.source.noAddress')}
                        </FormNotice>
                    ) : null}
                />
            )}
            fee={(
                <FeeSection
                    {...formSections.bind('fee')}
                    chainId={chainId}
                    coinTicker={coinTicker}
                    tiers={feeTiers}
                    value={feePick}
                    onChange={setFeePick}
                    customEstimate={feeCustomEstimate}
                    revealKey={errorKey('fee')}
                    // The Fees card only for an action with a protocol fee path.
                    fees={isFeeBearingAction(action, { newToken: action === 'ISSUE' }) ? ({
                        quote: protocolFeeQuote,
                        pending: protocolFeePending,
                        nativeSwitch: action !== 'BATCH',
                        children: action !== 'BATCH' ? (
                            <NativeFeeToggle
                                checked={payFeeInNativeCoin}
                                onChange={setPayFeeInNativeCoin}
                                coinTicker={coinTicker}
                                mandatory={nativeFeeMandatory}
                                unverified={action === 'DEPLOY' || action === 'EXECUTE'}
                            />
                        ) : null,
                    }) : undefined}
                />
            )}
        >
            <FormSection
                id="action"
                title={t('actionDetail.title', undefined, 'Action')}
                icon={Icon.GearIcon}
                {...formSections.bind('action')}
                revealKey={errorKey('action')}
                summary={actionSummary}
            >
            <Select label={t('actionDetail.title', undefined, 'Action')}
                help={t('screen.AdvancedActionsForm.actionHelp', undefined, 'Pick any XChain action to compose it from its raw fields.')}
                className={styles.picker}
                value={action}
                onChange={(e) => handleActionChange(e.target.value)}
            >
                {actionSelectOptions(actions || [], t('screen.AdvancedActionsForm.pickActionLabel', undefined, 'Pick an action'))}
            </Select>

            {action === 'SEND' || action === 'BATCH' ? (
                <FormNotice
                    variant="warning"
                    role="alert"
                    lines={[
                        t('screen.AdvancedActionsForm.gatedRuleBody', undefined, 'Token-gated content rule: a SEND of a tick with active gated files is REJECTED by the network unless it rides in a BATCH with a MESSAGE v2 handing the unlock key to the same destination. This raw form composes exactly what you type and doesn\'t add that pairing; use the Send form for gated tokens unless you are building the BATCH yourself.'),
                        ...(gatedRawNotice.gated
                            ? [t('screen.AdvancedActionsForm.gatedActiveBody', {
                                ticker: String(values.TICK || '').trim().toUpperCase(),
                                count: gatedRawNotice.packCount,
                                suffix: gatedRawNotice.packCount === 1 ? '' : 's',
                            }, '{ticker} HAS active gated content ({count} pack{suffix}): a bare SEND of it will be rejected.')]
                            : []),
                    ]}
                />
            ) : null}

            {action && formats && Object.keys(formats).length > 1 ? (
                <Select
                    label={t('screen.AdvancedActionsForm.formatVersion', undefined, 'Format version')}
                    help={t('screen.AdvancedActionsForm.formatVersionHelp', undefined, 'Choose the raw SDK format version for this action. Auto-select lets the SDK choose a compatible version from the fields you provide.')}
                    className={styles.picker}
                    value={version}
                    onChange={(e) => { setVersion(e.target.value); setValidation(null); }}
                >
                    <Select.Option value="" icon={<Icon.ZapIcon />}>{t('screen.AdvancedActionsForm.autoSelect', undefined, 'Auto-select (recommended)')}</Select.Option>
                    {Object.keys(formats).map((v) => (
                        <Select.Option key={v} value={v} icon={<Icon.DocumentIcon />}>
                            {t('screen.AdvancedActionsForm.versionOption', { version: v, format: formats[v] }, 'v{version}: {format}')}
                        </Select.Option>
                    ))}
                </Select>
            ) : null}

            {action && formats !== null && fields.length === 0 ? (
                <p className={styles.hint}>
                    {t('screen.AdvancedActionsForm.noFields', undefined, 'This action takes no user-provided fields.')}
                </p>
            ) : null}

            {fields.map((fieldName) => {
                const base = baseFieldName(fieldName);
                const isRest = fieldName.startsWith(REST_PREFIX);
                const raw = values[base] ?? '';
                if (isRest) {
                    return (
                        <Textarea
                            key={fieldName}
                            label={fieldLabel(base)}
                            help={rawFieldHelp(fieldName)}
                            className={styles.picker}
                            value={raw}
                            onChange={(e) => handleFieldChange(base, e.target.value)}
                            rows={4}
                            spellCheck={false}
                            autoCapitalize="off"
                            autoCorrect="off"
                            aria-label={t('screen.AdvancedActionsForm.listValuesLabel', { field: base }, '{field}: list values, one per line or comma-separated')}
                        />
                    );
                }
                return (
                    <Input
                        key={fieldName}
                        label={fieldLabel(base)}
                        help={rawFieldHelp(fieldName)}
                        value={raw}
                        error={blankField === base ? t('screen.AdvancedActionsForm.enterFieldValue', { field: base }, 'Enter a value for {field}.') : undefined}
                        onChange={(e) => handleFieldChange(base, e.target.value)}
                        autoCapitalize="off"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                    />
                );
            })}

            {validation && !validation.valid && validation.errors.length > 0 ? (
                <FieldNote variant="warning" role="alert" lines={validation.errors.map((err) => formatValidationError(err))} />
            ) : null}
            </FormSection>
        </FormFrame>,
    );
}

function baseFieldName(fieldName) {
    return fieldName.startsWith(REST_PREFIX)
        ? fieldName.substring(REST_PREFIX.length)
        : fieldName;
}

// Compose the final params object submitted to the SDK. Rest-fields
// split their textarea value on newlines/commas; scalars trim; empty
// strings drop out (the SDK treats missing fields as default).
function buildParams(fields, values, version) {
    /** @type {Record<string, unknown>} */
    const out = {};
    if (version !== '' && version !== null && version !== undefined) {
        out.VERSION = String(version);
    }
    for (const fieldName of fields) {
        const base = baseFieldName(fieldName);
        const raw = values[base];
        if (raw === undefined || raw === null) continue;
        if (fieldName.startsWith(REST_PREFIX)) {
            const parts = String(raw)
                .split(/[\r\n,]+/g)
                .map((s) => s.trim())
                .filter((s) => s.length > 0);
            if (parts.length > 0) out[base] = parts;
        } else {
            const trimmed = String(raw).trim();
            if (trimmed.length > 0) out[base] = trimmed;
        }
    }
    return out;
}
