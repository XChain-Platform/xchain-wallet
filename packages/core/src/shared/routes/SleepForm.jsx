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
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/airdrop.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/execute.js';
import '../../i18n/locales/en/issue.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/ui.js';
import '../../i18n/locales/en/unbindForm.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/pinned14.js';
// Network, From and the fee selector come from the standard
// FromSection and FeeSection.
import { Button, FormNotice, FormPage, Icon, IconSelect, Input, PageHeader, Screen, StatusMessage, useFormErrors } from '@xchain-wallet/core/ui';
// The Wallet Form Standard frame.
import {
    FeeSection,
    FormAction,
    FormFrame,
    FormSection,
    FromSection,
    joinSummary,
    MemoSection,
    useFormSections,
} from '../components/formStandard/index.js';
import { withAdvancedOptions } from '../components/formStandard/advancedOptions.js';
import {
    registry as registryLib,
    decoder as decoderLib,
    flows as flowsLib,
} from '@xchain-wallet/core';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { isExactTypedConfirmation } from '../../flows/typedConfirmation.js';
import { typedConfirmationCopy } from '../utils/typedConfirmationCopy.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useSettings } from '../hooks/useSettings.js';
import { useConfirmAction } from '../hooks/useConfirmAction.js';
import { prebuiltPsbtFromComposed } from '../../flows/prebuiltPsbtFromComposed.js';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import { ConfirmActionModal } from '../components/ConfirmActionModal.jsx';
import { actionWarningIds } from '../../flows/actionWarnings.js';
import {
    resolvePreflightPrivacy,
} from '../../schemas/settings.js';
import { humanizeError } from '../utils/humanizeError.js';
import { TokenField } from '../components/TokenField.jsx';
import { SignCredentials } from '../components/SignCredentials.jsx';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { TokenPicker } from './TokenPicker.jsx';
import { useActionForm } from '../hooks/useActionForm.js';
import { useSignerInfo } from '../hooks/useSignerInfo.js';
import { nativeFeeForFeelessAction } from '../../flows/feeBearingActions.js';
import { useTokenInfo } from '../hooks/useTokenInfo.js';
import { interpretSleep } from '../../flows/sleepQueries.js';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { titleCase } from '../utils/titleCase.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { DurationSlider } from '../components/DurationSlider.jsx';
import styles from './IssueTokenForm.module.css';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { APPROVE_REFUSAL_NAME, approveRefusal } from '../utils/approveRefusal.js';
import { isValidAddressForChain } from '../utils/addressValidation.js';
import { MAX_MEMO_LENGTH, memoLengthError } from '../utils/memoLimit.js';
import { tickerReferenceError } from '../utils/tickerGrammar.js';
import { tokenIssuerEligibility } from '../utils/tokenIssuerEligibility.js';
import { addressLockStateError } from '../utils/addressLockState.js';
import {
    TOKEN_RECORD_GATE_KEYS, tokenRecordChangedMessage, tokenRecordChangedSince,
} from '../utils/tokenRecordDrift.js';
import { invalidateTokenInfo } from '../utils/tokenInfoCache.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/pinned14c.js';

const chainRegistry = registryLib.defaultRegistry();
const NO_ACKNOWLEDGMENTS = new Set();

const PROTOCOL_COIN_TICKER = {
    bitcoin: 'BTC',
    litecoin: 'LTC',
    dogecoin: 'DOGE',
};

function resumeBlockFor(height, duration) {
    if (!Number.isSafeInteger(height) || height < 0) return null;
    if (!Number.isSafeInteger(duration) || duration <= 0) return null;
    const target = height + duration;
    return Number.isSafeInteger(target) ? target : null;
}
/**
 * SLEEP form (PC-05). Two modes:
 *
 *  - `'tick'`: the token owner pauses/resumes a tick (SLEEP v1). Pause
 *    until a block, pause indefinitely (-1), or resume now (0). Reversible;
 *    honors LOCK_SLEEP. Copy states that open trades/dispenses still settle.
 *
 *  - `'address'`: the holder self-locks their own address (SLEEP v0). While
 *    asleep the address cannot submit ANY action, INCLUDING a resume, so a
 *    future block freezes it with no undo until that block. Guarded with a typed
 *    confirm and a review warning; no "resume now" option (an
 *    address sleep auto-resumes at its block and cannot be lifted early).
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 * @param {'tick' | 'address'} props.mode
 * @param {string} [props.initialChainId]
 * @param {string} [props.initialTick]              tick mode: the token to pause
 * @param {string} [props.initialFromAddress]
 */
export function SleepForm({ walletId, onBack, mode, initialChainId, initialTick, initialFromAddress }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const variant = screenVariantFor(shell);
    const isTick = mode === 'tick';

    const lockedToken = isTick && !!(initialChainId && initialTick);
    const {
        addressesByChain,
        loadError,
        chainId,
        setChainId,
        fromAddress,
        fromAddressId,
        setFromAddressId,
        chainsWithAddresses,
        descriptor,
        signerReady,
        isWatcherMode,
        isHwSource,
        hwStatus,
        onHwStatusChange,
        buildFrom,
        submit,
    } = useActionForm({
        walletId,
        action: 'SLEEP',
        submitMethods: { hw: 'sleepActionHw', software: 'sleepAction' },
        initialChainId,
        initialFromAddress,
        lockedToken,
        noAddressMessage:
            t("unbindForm.noAddresses", {}, "No addresses on any network yet. Use Receive to generate one first."),
    });

    const [ticker, setTicker] = useState(isTick ? (initialTick || '') : '');
    // Pause target: the tick (v1) or the signing address itself (v0).
    const [resumeMode, setResumeMode] = useState(
        /** @type {'until' | 'indefinite' | 'resume'} */ ('until'),
    );
    const [durationBlocksInput, setDurationBlocksInput] = useState('');
    const [memo, setMemo] = useState('');
    const [password, setPassword] = useState('');
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
    const [tokenPickerOpen, setTokenPickerOpen] = useState(false);
    // The standard sections' open state, held here so it survives
    // the address and token picker pages. Only the main section starts open.
    const formSections = useFormSections({ from: false, main: true, memo: false, fee: false });
    // Each Review attempt bumps this, so the section holding the
    // refusal reopens even after the user closed it.
    const [reviewAttempt, setReviewAttempt] = useState(0);
    // Set by a press of the main action (G22): an empty Token then shows red.
    const [attempted, setAttempted] = useState(false);
    const [feeRefused, setFeeRefused] = useState(false);
    // Address self-lock is irreversible: gate it behind a typed confirm.
    const [typedConfirm, setTypedConfirm] = useState('');
    const typedConfirmOk = isTick || isExactTypedConfirmation(typedConfirm, 'LOCK');

    const handleChainChange = (nextChainId) => {
        // The Network field is live even with a preset token, so a
        // network change clears the token as in the free case.
        if (nextChainId !== chainId) setTicker('');
        setFormError(null);
        setChainId(nextChainId);
    };

    const coinTicker = descriptor ? PROTOCOL_COIN_TICKER[descriptor.coin] : '';

    // Keep the chain-required flag in every submit path without presenting a
    // protocol-fee choice for this feeless action.
    const nativeFee = nativeFeeForFeelessAction(coinTicker);

    // Tick record: LOCK_SLEEP gate (tick mode only).
    const assetInfo = useTokenInfo({ chainId, tick: ticker, skip: !isTick || !ticker });
    const ownerAddress = assetInfo?.creator || null;
    const issuerEligibility = tokenIssuerEligibility({
        tokenInfo: isTick ? assetInfo : { creator: fromAddress?.address },
        addressesByChain,
        chainId,
        tick: ticker,
        sourceAddress: fromAddress?.address,
    });
    // An owner read can answer after the shared hook chose its default source.
    // Move that untouched default to the owner, but preserve a user's pick.
    const defaultFromIdRef = useRef(/** @type {string | null} */ (null));
    useEffect(() => {
        if (!addressesByChain || !fromAddressId) return;
        if (!defaultFromIdRef.current) defaultFromIdRef.current = fromAddressId;
        if (fromAddressId !== defaultFromIdRef.current || !ownerAddress) return;
        const match = (addressesByChain[chainId] || []).find((address) => address.address === ownerAddress);
        if (match && match.id !== fromAddressId) {
            defaultFromIdRef.current = null;
            setFromAddressId(match.id);
        }
    }, [addressesByChain, chainId, fromAddressId, ownerAddress, setFromAddressId]);
    const sleepLocked = isTick && !!assetInfo?.locks?.sleep;

    // Current chain height (future-block validation + date estimate + state).
    const [currentHeight, setCurrentHeight] = useState(/** @type {number | null} */ (null));
    useEffect(() => {
        setCurrentHeight(null);
        if (!chainId) return undefined;
        if (flowsLib.isDemoWallet(walletId)) return undefined;
        if (typeof messaging?.getIndexerWatermark !== 'function') return undefined;
        let cancelled = false;
        messaging.getIndexerWatermark({ chainId })
            .then((r) => { if (!cancelled) setCurrentHeight(r && r.watermark != null ? Number(r.watermark) : null); })
            .catch(() => { if (!cancelled) setCurrentHeight(null); });
        return () => { cancelled = true; };
    }, [chainId, messaging, walletId]);

    // Current pause state of the target (tick name, or the signing address).
    const stateQuery = isTick ? ticker : fromAddress?.address;
    const [sleepRow, setSleepRow] = useState(/** @type {any | null} */ (null));
    // 'loading' until the read answers, 'failed' when it does not. Without it a
    // slow or failed read renders as "active (not paused)", which tells the user
    // a paused token is running.
    const [sleepRead, setSleepRead] = useState(/** @type {'loading' | 'ready' | 'failed'} */ ('ready'));
    useEffect(() => {
        if (!chainId || !stateQuery) { setSleepRow(null); setSleepRead('ready'); return undefined; }
        if (flowsLib.isDemoWallet(walletId)) return undefined;
        if (typeof messaging?.sleepState !== 'function') return undefined;
        let cancelled = false;
        setSleepRow(null);
        setSleepRead('loading');
        messaging.sleepState({ chainId, query: stateQuery, type: isTick ? 'token' : 'address' })
            .then((s) => { if (!cancelled) { setSleepRow(s || null); setSleepRead('ready'); } })
            .catch(() => { if (!cancelled) { setSleepRow(null); setSleepRead('failed'); } });
        return () => { cancelled = true; };
    }, [chainId, stateQuery, isTick, messaging, walletId]);
    const currentState = useMemo(
        () => interpretSleep(sleepRow ? sleepRow.resumeBlock : null, currentHeight),
        [sleepRow, currentHeight],
    );
    // A token's state picks the one action offered: a paused token resumes, an
    // active one pauses (for a duration or indefinitely, per the pause setting).
    const effectiveResumeMode = !isTick ? 'until'
        : currentState.paused ? 'resume'
            : (resumeMode === 'resume' ? 'until' : resumeMode);
    const addressLockError = isTick ? null : addressLockStateError(sleepRead, sleepRow, currentHeight);
    const addressReadLoading = !isTick && sleepRead === 'loading';
    // A ready read that finds the address locked gets a plain line under the
    // field; an unread or failed state is the standard error notice instead.
    const addressAlreadyLocked = !isTick && sleepRead === 'ready' && !!addressLockError
        && addressLockError !== t('routes.sleepForm.lockStateUnread');
    const addressLockShown = addressReadLoading || addressAlreadyLocked ? null : addressLockError;

    const [feePick, setFeePick] = useState(
        /** @type {{ mode: 'low' | 'normal' | 'fast' | 'custom', customRate?: number }} */ ({ mode: 'normal' }),
    );
    const feeTiers = useMemo(() => estimateNativeSendFeeTiers({ chainId, chainRegistry }), [chainId]);
    const feeCustomEstimate = useMemo(
        () => (feePick.mode === 'custom' ? customFeeEstimate({ chainId, chainRegistry, rate: Number(feePick.customRate) || 0 }) : null),
        [chainId, feePick],
    );
    const feeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : estimateNativeSendFee({ chainId, chainRegistry, speed: feePick.mode }));
    const feePerKb = (feeEstimate && feeEstimate.unit && Number.isFinite(feeEstimate.rateValue) && feeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue)
        : null;

    const [stage, setStage] = useState(/** @type {'form' | 'review' | 'submitting' | 'done'} */ ('form'));
    const [formError, setFormError] = useState(/** @type {string | null} */ (null));
    const formErrors = useFormErrors();
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [result, setResult] = useState(/** @type {any | null} */ (null));
    const [reviewedParams, setReviewedParams] = useState(/** @type {Record<string, string> | null} */ (null));
    const [refreshingHeight, setRefreshingHeight] = useState(false);
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const mountedRef = useRef(true);
    const reviewInFlightRef = useRef(false);
    const submitInFlightRef = useRef(false);
    const chainIdRef = useRef(chainId);
    chainIdRef.current = chainId;

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    const { settings } = useSettings();
    const confirmAction = useConfirmAction();
    const CONFIRM_MODAL_PHASES = ['preflighting', 'ready', 'signing', 'rechecking'];
    const confirmModalOpen = CONFIRM_MODAL_PHASES.includes(confirmAction.phase);
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;

    useEffect(() => {
        if (stage === 'review') setTimeout(() => passwordRef.current?.focus(), 0);
    }, [stage]);

    const durationBlocks = String(durationBlocksInput).trim();
    const durationBlockCount = /^\d+$/.test(durationBlocks) ? Number(durationBlocks) : null;
    const calculatedResumeBlock = resumeBlockFor(currentHeight, durationBlockCount);

    // The duration stays a display convenience; the protocol receives its absolute block height.
    const resumeBlockValue = effectiveResumeMode === 'indefinite' ? '-1'
        : effectiveResumeMode === 'resume' ? '0'
            : calculatedResumeBlock == null ? '' : String(calculatedResumeBlock);
    const reviewedResumeBlock = reviewedParams && Number(reviewedParams.RESUME_BLOCK);
    const displayedResumeBlock = (stage === 'review' || stage === 'submitting')
        && Number.isSafeInteger(reviewedResumeBlock) && reviewedResumeBlock > 0
        ? reviewedResumeBlock
        : calculatedResumeBlock;
    const wakeCondition = effectiveResumeMode === 'resume'
        ? t("screen.SleepForm.immediately", {}, "Immediately.")
        : effectiveResumeMode === 'indefinite'
            ? t("screen.SleepForm.onlyWhenTheTokenOwnerResumesIt", {}, "Only when the token owner resumes it.")
            : displayedResumeBlock == null
                ? t("screen.SleepForm.enterAValidDurationToCalculateTheWakeBlock", {}, "Enter a valid duration to calculate the wake block.")
                : isTick
                    ? t("screen.SleepForm.atBlockValue0OrEarlierIfTheTokenOwnerResumesIt", { value0: String(displayedResumeBlock) }, "At block {value0}, or earlier if the token owner resumes it.")
                    : t('screen.SleepForm.addressWakeBlock', { block: String(displayedResumeBlock) }, "Automatically at block {block}. The address can't wake itself early.");

    const actionParams = useMemo(() => {
        /** @type {Record<string, string>} */
        const p = isTick
            ? { VERSION: '1', RESUME_BLOCK: resumeBlockValue, TICK: ticker }
            : { VERSION: '0', RESUME_BLOCK: resumeBlockValue };
        if (memo.trim().length > 0) p.MEMO = memo.trim();
        return p;
    }, [isTick, resumeBlockValue, ticker, memo]);

    const decoded = useMemo(() => {
        // residual (§5.6 slice 5): the confirm page renders the intent
        // the HOST described from the composed action string
        // (`composed.decoded`), so this local describer serves the LEGACY
        // review stage only - the watcher, demo and locked-ECDH path. It used
        // to also recompute while the confirm page was open, which was work
        // nothing read and, worse, read like the confirm surface still
        // depended on form state.
        if (stage !== 'review' && stage !== 'submitting') return null;
        return decoderLib.decodeAction({
            action: 'SLEEP', params: reviewedParams || actionParams, chainId: chainId || undefined, chainRegistry,
        });
    }, [stage, confirmModalOpen, reviewedParams, actionParams, chainId]);
    const reviewWarningIds = useMemo(
        () => (decoded
            ? actionWarningIds({ action: 'SLEEP', params: reviewedParams || actionParams })
            : []),
        [actionParams, decoded, reviewedParams],
    );
    const legacyComposed = useMemo(() => (decoded ? {
        action: 'SLEEP',
        chainId,
        decoded,
        actionWarnings: reviewWarningIds,
        protocolFeeKnownFree: true,
    } : null), [chainId, decoded, reviewWarningIds]);

    function validationError(height, { requireHeight = true } = {}) {
        if (!chainId || !fromAddress) return t('screen.CreateOrderForm.sourceAddressRequired', undefined, 'Pick a source address first.');
        if (isTick) {
            const tickerError = tickerReferenceError(ticker, { noun: t("execute.tokenLabel", {}, "Token"), allowRef: true });
            if (tickerError) return tickerError;
        }
        if (descriptor?.coin && descriptor?.networkKind && !isValidAddressForChain(
            fromAddress.address,
            descriptor.coin,
            descriptor.networkKind,
        )) return t(
            'screen.SleepForm.invalidSourceForChain',
            { chain: descriptor.displayName || t("send.rbf.thisChain", {}, "this network") },
            "The selected source address isn't valid for {chain}.",
        );
        if (!fromAddress.derivationPath && !fromAddress.id) return t("screen.SleepForm.theSelectedSourceAddressIsMissingItsWalletIdentifier", {}, "The selected source address is missing its wallet identifier.");
        if (isTick && sleepLocked) return t("screen.SleepForm.pauseAndResumeArePermanentlyLockedForValue0", { value0: ticker }, "Pause and resume are permanently locked for {value0}.");
        if (effectiveResumeMode === 'until') {
            if (!durationBlocks) return t("screen.SleepForm.enterADurationInBlocks", {}, "Enter a duration in blocks.");
            if (!/^\d+$/.test(durationBlocks)) return t("screen.SleepForm.durationMustBeAWholeNumberOfBlocks", {}, "Duration must be a whole number of blocks.");
            if (durationBlockCount === 0) return t("screen.SleepForm.durationMustBeAtLeast1Block", {}, "Duration must be at least 1 block.");
            if (!Number.isSafeInteger(durationBlockCount)) return t("screen.SleepForm.durationIsTooLargeEnterFewerBlocks", {}, "Duration is too large. Enter fewer blocks.");
            if (requireHeight && resumeBlockFor(height, durationBlockCount) == null) {
                if (!Number.isSafeInteger(height) || height < 0) {
                    return t("screen.SleepForm.currentBlockUnavailable", {}, "The current block is unavailable, so the wake block can't be calculated. Try again when the network is available.");
                }
                return t("screen.SleepForm.durationIsTooLargeEnterFewerBlocks", {}, "Duration is too large. Enter fewer blocks.");
            }
        }
        const m = memo.trim();
        if (m.includes('|') || m.includes(';')) return t('screen.CrossChainOrderForm.memoCanTContainOr', undefined, 'Memo can\'t contain "|" or ";".');
        const tooLong = memoLengthError(m);
        if (tooLong) return tooLong;
        return null;
    }

    async function refreshHeight({ fresh = false } = {}) {
        if (flowsLib.isDemoWallet(walletId) || typeof messaging?.getIndexerWatermark !== 'function') {
            throw new Error(t(
                'screen.SleepForm.currentBlockRefreshFailed',
                undefined,
                "The current block couldn't be refreshed. Check your connection and try again.",
            ));
        }
        const requestedChainId = chainId;
        try {
            const response = await messaging.getIndexerWatermark({
                chainId: requestedChainId,
                ...(fresh ? { fresh: true } : {}),
            });
            const value = response?.watermark;
            const height = value == null ? null : Number(value);
            if (!Number.isSafeInteger(height) || height < 0) throw new Error('invalid height'); // i18n-ignore: internal rejection reason, never rendered
            if (chainIdRef.current !== requestedChainId) throw new Error('network changed'); // i18n-ignore: internal rejection reason, never rendered
            setCurrentHeight(height);
            return height;
        } catch {
            throw new Error(t(
                'screen.SleepForm.currentBlockRefreshFailed',
                undefined,
                "The current block couldn't be refreshed. Check your connection and try again.",
            ));
        }
    }

    async function wakeBlockFreshnessError(params) {
        const wakeBlock = Number(params?.RESUME_BLOCK);
        if (!Number.isSafeInteger(wakeBlock) || wakeBlock <= 0) return null;
        let height;
        try {
            // This check runs just before signing, so the height is read fresh.
            height = await refreshHeight({ fresh: true });
        } catch (err) {
            return err.message;
        }
        if (height >= wakeBlock) {
            return t("screen.SleepForm.wakeBlockValue0HasPassedGoBackAndChooseANewDuration", { value0: String(wakeBlock) }, "Wake block {value0} has passed. Go back and choose a new duration.");
        }
        return null;
    }

    // A wake block at or below a known height has passed; any other wake block
    // is judged against a refreshed height.
    function addressLockNeedsHeight(read, row) {
        const resumeBlock = row ? row.resumeBlock : null;
        if (read !== 'ready' || !Number.isSafeInteger(resumeBlock) || resumeBlock <= 0) return false;
        return !(Number.isSafeInteger(currentHeight) && resumeBlock <= currentHeight);
    }

    async function addressLockRefusal(read, row, { fresh = false } = {}) {
        let height;
        try {
            height = await refreshHeight({ fresh });
        } catch {
            return addressLockStateError('failed', null, null);
        }
        return addressLockStateError(read, row, height);
    }

    // Another surface can lock the address after the review opened, so the
    // state is read again just before the signature.
    async function signTimeAddressLockRefusal() {
        if (isTick || flowsLib.isDemoWallet(walletId) || typeof messaging?.sleepState !== 'function') return null;
        let row;
        try {
            // Fresh: the review read this state moments ago, and a reused or
            // HTTP-cached answer would be that same state.
            row = await messaging.sleepState({ chainId, query: fromAddress.address, type: 'address', fresh: true });
        } catch {
            return addressLockStateError('failed', null, null);
        }
        return addressLockNeedsHeight('ready', row || null)
            ? addressLockRefusal('ready', row || null, { fresh: true })
            : addressLockStateError('ready', row || null, currentHeight);
    }

    async function openConfirmModal(params) {
        const from = buildFrom();
        if (!chainId || !from) return;
        setSubmitError(null);
        try {
            const res = await confirmAction.confirm({
                chainId,
                source: from.address,
                preflightOpts: { mode: resolvePreflightPrivacy(settings) === 'local' ? 'local' : 'report' },
                compose: () => messaging.composeForConfirm(withAdvancedOptions({
                    walletId, chainId, from,
                    actionData: { action: 'SLEEP', params },
                    // PC-51: the opt-in must reach COMPOSE so the FEE_DESTINATION
                    // output sits inside the PSBT the user approves.
                    encoderOpts: {
                        payFeeInNativeCoin: nativeFee.flag,
                        ...(feePerKb != null ? { feePerKb } : {}),
                    },
                })),
                preflight: (o) => messaging.preflight({ chainId, ...o }),
                // §4.6: the input-liveness half of the Approve-time re-check,
                // the same one useActionConfirmFlow.run gives every migrated form.
                checkInputs: (psbtHex) => messaging.checkInputLiveness({ chainId, psbtHex }),
                releaseEncoderInputs: (token) => messaging.releaseEncoderInputs({ token }),
                // §4.7: reserve the debited balance on the host-shared ledger,
                // so two windows cannot both approve against the same balance.
                reservationLedger: {
                    reserve: (e) => messaging.reserve(e),
                    release: (id) => messaging.releaseReservation({ id }),
                },
                // Re-price the native-coin protocol fee at Approve.
                // The output was sized at compose, and the amount consensus
                // requires moves inversely with the coin price, so a move while
                // the confirm screen sits open leaves it short - which the
                // chain rejects while keeping the fee.
                requoteNativeFee: ({ actionString, source }) => messaging.requoteNativeFee({
                    chainId, actionString, source,
                }),
                onApprove: async (_creds, composed) => {
                    // Review checked the owner before composing; the confirm page's
                    // pre-flight re-check waits for its report to age, so a transfer
                    // or lock that lands while the page is open is caught here.
                    if (isTick && await tokenRecordChangedSince({
                        messaging, chainId, tick: ticker, current: assetInfo, keys: TOKEN_RECORD_GATE_KEYS,
                    })) {
                        throw approveRefusal(tokenRecordChangedMessage(ticker));
                    }
                    const staleError = await wakeBlockFreshnessError(params);
                    if (staleError) throw approveRefusal(staleError);
                    return submit({
                        params,
                        password: passwordValueRef.current,
                        extraBase: {
                            payFeeInNativeCoin: nativeFee.flag,
                            ...(feePerKb != null ? { feePerKb } : {}),
                            // The shared mapping, envelope and deferred outputs included.
                            prebuiltPsbt: prebuiltPsbtFromComposed(composed),
                        },
                    });
                },
            });
            setResult(res);
            setPassword('');
            setStage('done');
        } catch (err) {
            if (err && (err.reason === 'user-rejected' || err.name === 'UserRejectedError')) return;
            // The form's own Approve-time refusal is an answer, not a fault.
            if (err?.name !== APPROVE_REFUSAL_NAME) console.error('Sleep (confirm) failed:', err); // eslint-disable-line no-console
            setFormError(submitFailureMessage(err, {
                chainId,
                coinTicker,
                mandatory: nativeFee.mandatory,
                fallback: humanizeError(err, titleNoun.toLowerCase()).message,
            }));
        }
    }

    async function handleReview(event) {
        event.preventDefault();
        if (actionUnavailable) return;
        setReviewAttempt((n) => n + 1);
        setAttempted(true);
        // G22: an empty Token (Pause token) is marked on the field and takes the cursor.
        if (isTick && !ticker.trim()) {
            setFormError(null);
            formErrors.validate({ 'sleep-token': t("screen.SleepForm.pickTheTokenToPauseOrResume", {}, "Pick the token to pause or resume.") });
            setTimeout(() => document.getElementById('sleep-token')?.focus(), 0);
            return;
        }
        // The token's state picks pause or resume: no review until it is read.
        if (isTick && sleepRead !== 'ready') {
            formErrors.fail(tokenReadError || t("screen.SleepForm.waitForTheWalletToFinishReadingTheTokenState", {}, "Wait for the wallet to finish reading the token state."));
            return;
        }
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        setFeeRefused(Boolean(feeStop));
        if (feeStop) { setFormError(null); formErrors.fail(feeStop.formError, 'form:fee'); return; }
        if (reviewInFlightRef.current) return;
        reviewInFlightRef.current = true;
        try {
            const initialError = validationError(currentHeight, { requireHeight: false });
            if (initialError) { setFormError(initialError); return; }
            if (!isTick) {
                const lockError = addressLockNeedsHeight(sleepRead, sleepRow)
                    ? await addressLockRefusal(sleepRead, sleepRow)
                    : addressLockStateError(sleepRead, sleepRow, currentHeight);
                if (lockError) { setFormError(lockError); return; }
            }
            if (isTick && issuerEligibility.pending) {
                // A tick read before it was issued can sit cached as unknown, so
                // the refused tap asks again.
                invalidateTokenInfo(chainId, ticker);
                setFormError(t("screen.SleepForm.waitForTheWalletToVerifyTheCurrentOwnerOfValue0", { value0: ticker }, "Wait for the wallet to verify the current owner of {value0}."));
                return;
            }
            if (isTick && issuerEligibility.error) {
                setFormError(issuerEligibility.error);
                return;
            }
            // Owner and LOCK_SLEEP came from the record read when the form opened.
            if (isTick && await tokenRecordChangedSince({
                messaging, chainId, tick: ticker, current: assetInfo, keys: TOKEN_RECORD_GATE_KEYS,
            })) {
                setFormError(tokenRecordChangedMessage(ticker));
                return;
            }
            let height = currentHeight;
            if (effectiveResumeMode === 'until') {
                setRefreshingHeight(true);
                try {
                    height = await refreshHeight();
                } catch (err) {
                    setFormError(err.message);
                    return;
                } finally {
                    setRefreshingHeight(false);
                }
            }
            if (!mountedRef.current) return;
            const freshError = validationError(height);
            if (freshError) { setFormError(freshError); return; }
            const params = effectiveResumeMode === 'until'
                ? { ...actionParams, RESUME_BLOCK: String(resumeBlockFor(height, durationBlockCount)) }
                : actionParams;
            setReviewedParams(params);
            setFormError(null);
            if (!isTick) setTypedConfirm('');
            // Address self-lock always uses the legacy review stage so the typed
            // confirm + irreversibility warning sit in front of the signature.
            if (!isWatcherMode && isTick) { await openConfirmModal(params); return; }
            setStage('review');
        } finally {
            reviewInFlightRef.current = false;
        }
    }

    const hwSignerInfo = useSignerInfo({ walletId, signerId: isHwSource ? fromAddress?.signerId : null });

    async function handleSubmit(event) {
        event.preventDefault();
        if (stage === 'submitting' || submitInFlightRef.current) return;
        if (!isWatcherMode && !isHwSource && (!signerReady && password.length === 0)) return;
        if (!isWatcherMode && isHwSource && hwStatus !== 'available') return;
        if (!typedConfirmOk) return;
        submitInFlightRef.current = true;
        try {
            setStage('submitting');
            setSubmitError(null);
            const params = reviewedParams || actionParams;
            const staleError = await signTimeAddressLockRefusal() || await wakeBlockFreshnessError(params);
            if (staleError) {
                setSubmitError(staleError);
                setStage('review');
                return;
            }
            try {
                const res = await submit({
                    params,
                    password,
                    extraBase: {
                        payFeeInNativeCoin: nativeFee.flag,
                        ...(feePerKb != null ? { feePerKb } : {}),
                    },
                    encoderOpts: {
                        payFeeInNativeCoin: nativeFee.flag,
                        ...(feePerKb != null ? { feePerKb } : {}),
                    },
                });
                setResult(res);
                setPassword('');
                setStage('done');
            } catch (err) {
                const isBadPassword = err?.name === 'InvalidPasswordError';
                setSubmitError(isBadPassword ? t("composeMessage.incorrectPassword", {}, "Incorrect password.") : submitFailureMessage(err, {
                    chainId,
                    coinTicker,
                    mandatory: nativeFee.mandatory,
                    fallback: humanizeError(err, titleNoun.toLowerCase()).message,
                }));
                setStage('review');
                if (!isWatcherMode && !isHwSource) { passwordRef.current?.focus(); passwordRef.current?.select(); }
            }
        } finally {
            submitInFlightRef.current = false;
        }
    }

    function handleBuildAnother() { setResult(null); setAttempted(false); setSubmitError(null); setReviewedParams(null); setStage('form'); }

    const titleNoun = isTick ? (effectiveResumeMode === 'resume' ? t("routes.manageToken.resumeToken", {}, "Resume token") : t("routes.manageToken.pauseToken", {}, "Pause token")) : t("screen.SleepForm.lockAddress", {}, "Lock address");
    // A picked token's state decides the action: the read must have answered.
    const tokenReadLoading = isTick && !!ticker.trim() && sleepRead === 'loading';
    const tokenReadError = isTick && !!ticker.trim() && sleepRead === 'failed'
        ? t(
            'screen.SleepForm.tokenStateReadFailed',
            undefined,
            "Couldn't read the token's current state. Try again in a moment.",
        )
        : null;
    const header = (
        <PageHeader
            nested={stage === 'review' || stage === 'submitting'}
            onBack={stage === 'review'
                ? () => { setSubmitError(null); setReviewedParams(null); setStage('form'); }
                : onBack}
            backDisabled={stage === 'submitting'}
            title={titleCase(stage === 'review' || stage === 'submitting' ? t("screen.SleepForm.reviewValue0", { value0: titleNoun.toLowerCase() }, "Review {value0}") : titleNoun)}
        />
    );
    const wrap = (children) => (
        <Screen
            variant={variant}
            header={header}
            restoreScroll={!(stage === 'review' || stage === 'submitting')}
        >
            {children}
        </Screen>
    );

    // The load error, the loading line and every result lay out through
    // FormPage like the form itself, so no state draws straight into Screen.
    // None of them submits anything, so each is the div form of the template.
    if (loadError) {
        return wrap(
            <FormPage as="div" label={titleNoun}>
                <StatusMessage variant="error">{loadError}</StatusMessage>
            </FormPage>,
        );
    }
    if (!addressesByChain || !chainId) {
        return wrap(<FormPage as="div" label={titleNoun}><p className={styles.hint}>{t('screen.SleepForm.loading', undefined, 'Loading…')}</p></FormPage>);
    }

    if (stage === 'done') {
        const txid = result?.txid || result?.broadcast?.txid;
        if (result?.psbtHex && !txid) {
            return wrap(
                <FormPage as="div" label={t("screen.SleepForm.unsignedValue0Transaction", { value0: titleNoun.toLowerCase() }, "Unsigned {value0} transaction")}>
                    <ResultScreen state="unsigned" result={result} onBuildAnother={handleBuildAnother} onDone={onBack} />
                </FormPage>,
            );
        }
        // Signed but not broadcast, which is the exact opposite of
        // what "<noun> broadcast" claims.
        if (result?.queued) {
            return wrap(
                <FormPage as="div" label={t("screen.SleepForm.queuedValue0Transaction", { value0: titleNoun.toLowerCase() }, "Queued {value0} transaction")}>
                    <ResultScreen
                        state="signed-not-broadcast"
                        onDone={onBack}
                        what={titleNoun.toLowerCase()}
                        unsaved={result.unsaved}
                    />
                </FormPage>,
            );
        }
        return wrap(
            <FormPage
                as="div"
                label={t("screen.SleepForm.value0Result", { value0: titleNoun }, "{value0} result")}
                actions={<Button variant="success" icon={<Icon.CheckIcon />} onClick={onBack}>{t("common.done", {}, "Done")}</Button>}
            >
                <h2 className={styles.successTitle}>{t('screen.SleepForm.broadcastTitle', { titleNoun }, '{titleNoun} broadcast')}</h2>
                {txid ? (
                    <>
                        <p className={styles.successLabel}>{t("send.txid", {}, "Transaction ID")}</p>
                        <code className={styles.txid}>{txid}</code>
                    </>
                ) : <p className={styles.hint}>{t("issue.broadcastComplete", {}, "Broadcast complete.")}</p>}
            </FormPage>,
        );
    }

    // No status line: the form offers only the action that applies. An address
    // that is already locked (a lock is one-way) disables the submit and says
    // so in one plain muted line, in the field hint style.
    const lockedLine = addressAlreadyLocked ? (
        <p className={`${styles.hint} ${styles.sleepStateRow}`}>{addressLockError}</p>
    ) : null;

    if (stage === 'review' || stage === 'submitting') {
        const params = reviewedParams || actionParams;
        const resumes = String(params.RESUME_BLOCK) === '0';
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
                onReject={() => { setSubmitError(null); setReviewedParams(null); setTypedConfirm(''); setStage('form'); }}
                decoded={decoded}
                chainLabel={descriptor?.displayName || chainId}
                screenVariant={variant}
                error={submitError}
                sourceAddress={fromAddress?.address}
                nativeTicker={coinTicker}
                credentialsReady={typedConfirmOk && (
                    isWatcherMode || (isHwSource ? hwStatus === 'available' : (signerReady || password.length > 0))
                )}
                credentials={(
                    <>
                        {isWatcherMode ? (
                            <p className={styles.hint}>{t('common.watcherBuildsUnsigned')}</p>
                        ) : (
                            <SignCredentials
                                unlocked={signerReady}
                                fromAddress={fromAddress}
                                chainId={chainId}
                                password={password}
                                onPasswordChange={(value) => { setPassword(value); if (submitError) setSubmitError(null); }}
                                onStatusChange={onHwStatusChange}
                                passwordRef={passwordRef}
                                disabled={stage === 'submitting'}
                                getSignerStatus={messaging.getSignerStatus}
                                signerInfo={hwSignerInfo}
                            />
                        )}
                        {!isTick ? (
                            <Input
                                label={t("screen.SleepForm.typeLOCKToConfirm", {}, "Type LOCK to confirm")}
                                help={typedConfirmationCopy.hint('LOCK')}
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
                    verb: isTick
                        ? (resumes ? t('components.confirmSummary.verbResumeToken') : t('components.confirmSummary.verbPauseToken'))
                        : (resumes ? t('components.confirmSummary.verbUnlockAddress') : t('components.confirmSummary.verbLockAddress')),
                    ...(isTick && params.TICK ? { ticker: String(params.TICK).toUpperCase() } : {}),
                    direction: 'none',
                    chainId,
                    address: fromAddress?.address,
                    facts: [
                        { label: t("screen.SleepForm.wakeCondition", {}, "Wake condition"), value: wakeCondition },
                        ...(effectiveResumeMode === 'until'
                            ? [{ label: t("components.durationSlider.duration", {}, "Duration"), value: t("screen.SleepForm.value0Blocks", { value0: Number(durationBlocks).toLocaleString('en-US') }, "{value0} blocks") }]
                            : []),
                    ],
                }}
                networkFee={feeEstimate?.coinAmount ? {
                    amount: String(feeEstimate.coinAmount), ticker: coinTicker, estimate: true,
                } : null}
            />
        );
    }

    if (confirmModalOpen) {
        // A resume block of 0 resumes now; any other value pauses. A token
        // pauses or resumes; the signing address itself locks or unlocks.
        const resumes = String(actionParams.RESUME_BLOCK) === '0';
        const sleepSummary = {
            verb: isTick
                ? (resumes ? t('components.confirmSummary.verbResumeToken') : t('components.confirmSummary.verbPauseToken'))
                : (resumes ? t('components.confirmSummary.verbUnlockAddress') : t('components.confirmSummary.verbLockAddress')),
            ...(isTick && actionParams.TICK ? { ticker: String(actionParams.TICK).toUpperCase() } : {}),
            direction: 'none',
            chainId,
            address: fromAddress?.address,
        };
        return (
            <ActionConfirmScreen
                confirmAction={confirmAction}
                summary={sleepSummary}
                screenVariant={variant}
                chainLabel={descriptor?.displayName || chainId}
                feeEstimate={feeEstimate}
                feeText={feeEstimate?.coinAmount ? t("screen.SleepForm.networkFeeValue0Value1", { value0: feeEstimate.coinAmount, value1: coinTicker }, "Network fee: {value0} {value1}") : undefined}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hintClassName={styles.hint}
                credentialsReady={isHwSource ? hwStatus === 'available' : (signerReady || password.length > 0)}
                extraCredentials={(
                    <>
                        <p className={styles.hint}>
                            <strong>{t("screen.SleepForm.wakeCondition2", {}, "Wake condition:")}</strong> {wakeCondition}
                        </p>
                        {reviewedParams?.MEMO ? (
                            <p className={styles.hint}>
                                <strong>{t("screen.SleepForm.memo", {}, "Memo:")}</strong> {reviewedParams.MEMO}
                            </p>
                        ) : null}
                    </>
                )}
                hwSource={isHwSource ? fromAddress : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                hwSignerInfo={hwSignerInfo}
                chainId={chainId}
                getSignerStatus={messaging.getSignerStatus}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t("send.fromAddress", {}, "From Address")}
                walletId={walletId}
                chainId={chainId}
                onChainChange={handleChainChange}
                onPick={(a) => { setFromAddressId(a.id); setSourcePickerOpen(false); }}
                onBack={() => setSourcePickerOpen(false)}
            />
        );
    }

    if (tokenPickerOpen) {
        return (
            <TokenPicker
                purpose="send"
                walletId={walletId}
                from={{ chainId, address: fromAddress?.address }}
                // SLEEP pauses a token its owner issued; the network coin has no owner to pause it.
                kindFilter="tokens"
                kindLocked
                title={t("airdrop.picker.selectToken", {}, "Select Token")}
                onSelect={(selection) => {
                    if (selection.chainId) setChainId(selection.chainId);
                    setTicker(String(selection.tick || ''));
                    setFormError(null);
                    setTokenPickerOpen(false);
                }}
                onBack={() => setTokenPickerOpen(false)}
            />
        );
    }

    // The section a refusal belongs to, so Review reopens it.
    const errorSection = !formError ? null
        : feeRefused ? 'fee'
            : /memo/i.test(formError) ? 'memo'
                : /source address/i.test(formError) ? 'from'
                    : 'main';
    // G22 mark: shown once the main action was pressed, cleared once picked.
    const tokenMark = attempted && isTick && !ticker.trim() ? t("screen.SleepForm.pickTheTokenToPauseOrResume", {}, "Pick the token to pause or resume.") : undefined;
    const revealFor = (id) => (errorSection === id || (id === 'main' && tokenMark) ? reviewAttempt : 0);
    // Closed-section summaries.
    const durationSummary = effectiveResumeMode === 'resume' ? t("screen.SleepForm.resumeNow", {}, "Resume now")
        : effectiveResumeMode === 'indefinite' ? t("screen.SleepForm.indefinitely", {}, "Indefinitely")
            : durationBlockCount ? t("screen.SleepForm.value0Blocks", { value0: durationBlockCount.toLocaleString('en-US') }, "{value0} blocks") : null;
    const mainSummary = joinSummary(isTick ? ticker.trim().toUpperCase() : null, durationSummary) || null;
    const noSourceOnChain = !((addressesByChain?.[chainId]) || []).length;
    const actionUnavailable = (isTick && sleepLocked) || !!tokenReadError || !!addressLockError;

    // The standard order. From (closed) holds Network and the
    // owner or locked address, the network following the token once one is
    // picked; the main section (open) holds the token, its state, the pause
    // setting and the duration; then Memo (optional) and the Network fee row.
    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={titleNoun}
            onSubmit={handleReview}
            errors={formErrors}
            status={formError || tokenReadError || (isTick && issuerEligibility.error) || addressLockShown ? (
                <StatusMessage variant="error">{formError || tokenReadError || (isTick ? issuerEligibility.error : addressLockShown)}</StatusMessage>
            ) : null}
            action={(
                <FormAction
                    icon={!isTick ? <Icon.LockIcon /> : effectiveResumeMode === 'resume' ? <Icon.PlayIcon /> : <Icon.ClockIcon />}
                    loading={refreshingHeight || confirmAction.composing || tokenReadLoading || addressReadLoading}
                    // Permanent protocol locks and failed state reads cannot apply.
                    aria-disabled={actionUnavailable ? 'true' : undefined}
                >
                    {titleCase(titleNoun)}
                </FormAction>
            )}
            from={(
                <FromSection
                    {...formSections.bind('from')}
                    chainId={chainId}
                    chainIds={chainsWithAddresses.length ? chainsWithAddresses : [chainId]}
                    chainRegistry={chainRegistry}
                    onNetworkChange={handleChainChange}
                    // A picked token decides the network; picking a
                    // token on another network moves the form there.
                    lockNetwork={isTick && !!ticker}
                    networkHelp={isTick ? t("screen.SleepForm.theChainTheTokenLivesOnThePauseOrResumeIsRecordedHereAn", {}, "The chain the token lives on. The pause or resume is recorded here, and your From address and the network fee are on this network.") : t("screen.SleepForm.theChainWhereThisAddressLockIsRecordedTheAddressAndNetw", {}, "The chain where this address lock is recorded. The address and network fee are on this network.")}
                    address={fromAddress?.address || null}
                    addressLabel={isTick ? t("screen.SleepForm.fromTokenOwner", {}, "From (token owner)") : t("screen.SleepForm.addressToLock", {}, "Address to lock")}
                    addressHelp={isTick
                        ? t("screen.SleepForm.theTokenOwnerSAddressOnlyTheOwnerCanPauseOrResumeAToken", {}, "The token owner's address. Only the owner can pause or resume a token.")
                        : t("screen.SleepForm.addressLockHelp", {}, "The wallet address to lock. It can't submit XChain actions until the chosen duration ends.")}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t("send.source.choose", {}, "Choose source address")}
                    revealKey={revealFor('from')}
                    missing={noSourceOnChain ? (
                        <FormNotice variant="error">{t("send.source.noAddress", {}, "No address on this network. Use Receive to generate one first.")}</FormNotice>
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
                    revealKey={revealFor('fee')}
                />
            )}
        >
            <FormSection
                id={isTick ? 'pause' : 'lock'}
                title={isTick ? t("ui.animatedQrFrames.pause", {}, "Pause") : t("screen.SleepForm.lock", {}, "Lock")}
                icon={isTick ? Icon.PauseIcon : Icon.LockIcon}
                {...formSections.bind('main')}
                revealKey={revealFor('main')}
                summary={mainSummary}
            >
            {isTick ? (
                <TokenField
                    id="sleep-token"
                    error={tokenMark}
                    label={t("execute.tokenLabel", {}, "Token")}
                    help={t("screen.SleepForm.theTokenToPauseOrResumeOnlyItsOwnerCanPauseItAndThePaus", {}, "The token to pause or resume. Only its owner can pause it, and the pause covers every XChain action that involves it.")}
                    value={ticker && chainId ? { chainId, tick: ticker } : null}
                    onOpenPicker={() => setTokenPickerOpen(true)}
                />
            ) : null}

            {isTick && sleepLocked ? (
                <FormNotice variant="warning" role="alert">
                    {t("screen.SleepForm.pauseAndResumeArePermanentlyLockedForValue0", { value0: ticker }, "Pause and resume are permanently locked for {value0}.")}
                </FormNotice>
            ) : null}

            {lockedLine}

            {/* A paused token offers only Resume, so the pause setting
                (a duration or indefinite) shows only while pausing. */}
            {isTick && effectiveResumeMode !== 'resume' ? (
                <IconSelect
                    label={t("screen.SleepForm.pauseSetting", {}, "Pause setting")}
                    help={t("screen.SleepForm.pausingATokenRejectsNewXChainActionsInvolvingItAlreadyO", {}, "Pausing a token rejects new XChain actions involving it. Already-open orders, swaps, and dispensers can still settle. The token owner can resume it early.")}
                    value={resumeMode}
                    onChange={(nextValue) => setResumeMode(nextValue)}
                    disabled={sleepLocked}
                    options={[{
                        value: 'until',
                        label: t("screen.SleepForm.pauseForADuration", {}, "Pause for a duration"),
                        icon: <Icon.ClockIcon />,
                        disabled: sleepLocked,
                    }, {
                        value: 'indefinite',
                        label: t("screen.SleepForm.pauseIndefinitely", {}, "Pause indefinitely"),
                        icon: <Icon.PauseIcon />,
                        disabled: sleepLocked,
                    }]}
                />
            ) : null}
            {effectiveResumeMode === 'until' ? (
                <DurationSlider
                    coin={descriptor?.coin}
                    value={durationBlocksInput}
                    onChange={setDurationBlocksInput}
                    disabled={isTick && sleepLocked}
                />
            ) : null}
            </FormSection>

            {/* Memo is its own optional section holding only the memo: the
                section title names the field and carries its count. */}
            <MemoSection
                {...formSections.bind('memo')}
                revealKey={revealFor('memo')}
                maxLength={MAX_MEMO_LENGTH}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
            />
        </FormFrame>,
    );
}
