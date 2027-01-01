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
import { t } from '../../i18n/index.js';
import { cloneElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Network, From and the fee selector render inside the standard
// FromSection and FeeSection.
import { Button, ChainBadge, FieldIconButton, FieldNote, FormNotice, FormPage, Icon, InfoTip, Input, ListPage, NoticeList, PageHeader, Screen, StatusMessage, Textarea } from '@xchain-wallet/core/ui';
import { registry as registryLib } from '@xchain-wallet/core';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/batch.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/createWallet.js';
import '../../i18n/locales/en/execute.js';
import '../../i18n/locales/en/extension.js';
import '../../i18n/locales/en/flows.js';
import '../../i18n/locales/en/issue.js';
import '../../i18n/locales/en/publishFile.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/walletDetails.js';
import '../../i18n/locales/en/walletMenu.js';
import { normalizeConstructorParams } from '../../flows/deployChunked.js';
import { DEPLOY_ARGUMENT_WORDS, deployActionFit, variadicSizeMessage } from '../../flows/variadicActionSize.js';
import { indexerWaitMessage } from '../../flows/deployLegWait.js';
import { normalizeMetaRead, CONTRACT_META_REQUIRED } from '../../flows/contractMetaPreflight.js';
import { neutralizeControlText, revealHiddenText } from '../utils/textHardening.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useActionConfirmFlow, useConfirmSubmit, isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import { ConfirmActionModal } from '../components/ConfirmActionModal.jsx';
import { isHwSignBack } from '../../signers/hardwareSession.js';
import { NativeFeeToggle } from '../components/NativeFeeToggle.jsx';
// The Fees card renders inside the standard FeeSection.
import { useNativeFee } from '../hooks/useNativeFee.js';
import { protocolCoinTickerFor } from '../../registry/nativeFee.js';
import {
    NATIVE_FEE_WARNING,
    NATIVE_FEE_UNVERIFIED_NOTICE,
    NativeFeeForfeitError,
    invalidDetailFromMessage,
} from '../../sdk/nativeFeePreflight.js';
import { isTrackerCatchingUp } from '../../sdk/encoderErrorCode.js';
import { contractBlockLimitMessage, isNetworkRefusal, submitFailureMessage } from '../utils/submitFailureMessage.js';
import { contractQuoteFailureMessage, contractRefusalReason, lastingRefusalText, partsSentText } from '../utils/contractQuoteFailure.js';
import { checkActivityFirst } from '../alertCopy.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { humanizeDeployDiagnostic, humanizeGasRationale } from '../utils/deployDiagnostic.js';
import { SignCredentials } from '../components/SignCredentials.jsx';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useSupportedChains } from '../hooks/useSupportedChains.js';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { preferredSourceId } from '../addressSelection.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { publishNetworkFee } from '../../flows/publishNetworkFee.js';
import styles from './IssueTokenForm.module.css';
import contractStyles from './ContractScreens.module.css';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { useConfirmModal } from '../hooks/useConfirmModal.js';
import { isValidAddressForChain } from '../utils/addressValidation.js';
import { formatBytes } from '../utils/formatBytes.js';
import { SCREEN_REQUEST_TIMEOUT_MS } from '../utils/requestTimeout.js';
import { randomUUID } from '../../util/uuid.js';
import { useProtocolFeeQuote } from '../hooks/useProtocolFeeQuote.js';
import { normalizeProtocolFee } from '../../flows/protocolFeeRow.js';
import { formatCoinBaseUnits } from '../../flows/feesCard.js';
import { deployRefusalKind, startupFeeXchain } from '../../flows/deployFeeQuote.js';
import { actionRefusalCanChange, feeQuoteIsDefiniteRefusal } from '../../flows/feeQuoteRetry.js';
import { FINAL_DEPLOY_STOPS } from '../../flows/deployOutcome.js';
import { savedPartsAreUsed } from '../../flows/deployPartsUsed.js';
import {
    CONTRACT_CALL_GAS_LIMIT,
    contractCallGasLimitAtHeight,
} from '../../flows/protocolActivations.js';
import { walletContractGasLimitFinding } from '../../flows/walletPreflightPolicy.js';
import { trimAmountTail } from '../utils/amountFormat.js';
import { armedAdvancedOptions } from '../components/formStandard/advancedOptions.js';
// Publish contract is laid out on the Wallet Form Standard frame.
import {
    FeeSection,
    FormAction,
    FormFrame,
    FormSection,
    FromSection,
    joinSummary,
    useFormSections,
} from '../components/formStandard/index.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/pinned14b.js';

const chainRegistry = registryLib.defaultRegistry();
const NO_ACKNOWLEDGMENTS = new Set();

/** Why a resumed publish's gas, constructor and staking fields cannot be edited. */
const RESUME_FIELD_HINT = t('screen.DeployContractForm.fixedWhenThisPublishStartedDiscardItTo', {}, "Fixed when this publish started. Discard it to change this.");

/** How often a running chunked deploy's record is re-read for an indexer wait. */
const INDEXER_WAIT_POLL_MS = 5000;

/** How long typing must pause before the code source is checked. */
const CODE_CHECK_DELAY_MS = 500;
// A review can sit several blocks before it is mined. Price it on the safe side
// of a nearby flag day instead of presenting a quote that expires immediately.
const REVIEW_HEIGHT_LOOKAHEAD_BLOCKS = 3;
const REVIEW_CHECK_UNCHECKED = Symbol('review-check-unchecked');

function copyAdvancedOptions(options) {
    if (!options) return null;
    return {
        ...options,
        ...(Array.isArray(options.utxos) ? { utxos: options.utxos.map((utxo) => ({ ...utxo })) } : {}),
    };
}

function reviewInputKey(input) {
    return JSON.stringify({
        walletId: input.walletId,
        chainId: input.chainId,
        from: input.from,
        code: input.code,
        gasLimit: input.gasLimit,
        constructorParams: input.constructorParams,
        cooldownBlocks: input.cooldownBlocks,
        slashDestination: input.slashDestination,
        feePick: input.feePick,
        feePerKb: input.feePerKb,
        nativeFeeFlag: input.nativeFeeFlag,
        plan: input.plan,
        resumeId: input.resumeId,
        advancedOptions: input.advancedOptions,
    });
}

function reviewCheck(request, deadline) {
    const remaining = Math.max(0, deadline - Date.now());
    if (remaining === 0) return Promise.resolve(REVIEW_CHECK_UNCHECKED);
    let timer;
    const limit = new Promise((resolve) => {
        timer = setTimeout(() => resolve(REVIEW_CHECK_UNCHECKED), remaining);
    });
    return Promise.race([Promise.resolve(request), limit]).finally(() => clearTimeout(timer));
}

/**
 * The protocol's code size limit in bytes (the SDK's MAX_CODE_SIZE), used
 * until the SDK's own size answer, which carries the limit, comes back.
 */
const DEFAULT_CODE_SIZE_LIMIT = 65536;

const utf8 = new TextEncoder();

// Sizes read through the shared formatBytes: the source rounds up, the
// limit rounds down, so a source just over the limit never reads as under it.

// Which chains this form may deploy on, asked of the LIVE registry inside the
// component (useSupportedChains, filtered on supportedActions.includes('DEPLOY'))
// instead of pinned to a coin here or snapshotted at import. The gate has ONE
// home, the descriptor's supportedActions as registry/actions.js builds it:
// DEPLOY sits in COMMON_ACTIONS today, so the registry advertises it on all
// nine bundled chains (BTC / LTC / DOGE x mainnet / testnet / regtest), and a
// second hard-coded copy in this form would silently disagree the next time
// that list moves. Same descriptor-driven pattern as StakingList and
// BetFeedsList.

/** Coin ids read as 'bitcoin'; users read "Bitcoin". */
function coinLabel(c) {
    return t('screen.DeployContractForm.copy', { toUpperCase: String(c).charAt(0).toUpperCase(), slice: String(c).slice(1) }, "{toUpperCase}{slice}");
}

function positiveInteger(value) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : null;
}

function nonNegativeInteger(value) {
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 ? number : null;
}

function diagnosticLocation(value, message) {
    const object = value && typeof value === 'object' ? value : {};
    const location = object.location?.start || object.loc?.start || object.location || object.loc || {};
    let line = positiveInteger(object.line ?? location.line);
    let column = nonNegativeInteger(object.column ?? object.col ?? location.column);
    if (!line) {
        const words = message.match(/\bline\s+(\d+)(?:\D+column\s+(\d+))?/i);
        const parser = message.match(/\((\d+):(\d+)\)/);
        line = positiveInteger(words?.[1] ?? parser?.[1]);
        column = column ?? nonNegativeInteger(words?.[2] ?? parser?.[2]);
    }
    return { line, column };
}

function normalizeValidationDiagnostics(value) {
    const entries = Array.isArray(value) ? value : (value == null ? [] : [value]);
    return entries.map((entry) => {
        const object = entry && typeof entry === 'object' ? entry : {};
        const message = humanizeDeployDiagnostic(entry).message;
        const { line, column } = diagnosticLocation(entry, message);
        const identifier = object.ruleId || object.rule || object.code || null;
        const identifierLabel = object.ruleId || object.rule ? t('screen.DeployContractForm.rule', {}, "Rule") : (object.code ? t('screen.DeployContractForm.code', {}, "Code") : null);
        return { message, line, column, identifier, identifierLabel };
    }).filter((entry) => entry.message);
}

/**
 * Chunk transactions of an unfinished publish that are already sent, counted on
 * the txid as well as the action_index: the index is written after the indexer
 * answers, the txid at broadcast.
 */
function sentChunkCount(record) {
    return (record.chunks || []).filter((c) => c.actionIndex || c.txid).length;
}

/**
 * How far a saved publish is, counted the way its review lists it: every chunk
 * and the final transaction. A refused final one that Resume sends again does not count.
 */
function publishProgress(record) {
    const finalCounts = record.deployTxid && (record.stage === 'failed' || !record.failureCode);
    return { done: sentChunkCount(record) + (finalCounts ? 1 : 0), total: record.totalChunks + 1 };
}

/** What a stopped publish has cost so far, its final part included. */
function sentPartsText(record) {
    const count = record ? sentChunkCount(record) + (record.deployTxid ? 1 : 0) : 0;
    return partsSentText(count);
}

/** Why a full block ended a saved publish, and what stays paid. Empty for any other end. */
function fullBlockText(record, coinTicker, contractFeePaidInNativeCoin) {
    return record?.failureCode === 'final-part-refused' ? contractBlockLimitMessage(record.failureReason, {
        action: 'DEPLOY', multipartPublish: true, coinTicker, contractFeePaidInNativeCoin,
    }) : '';
}

/** Why a multipart publish stopped, in the wallet's own words. */
function publishStopReason(code) {
    const lasting = lastingRefusalText(code);
    if (lasting) return lasting;
    switch (code) {
    case 'contract-refused-soon':
        return t('screen.DeployContractForm.contractTooHeavySoon', {}, "A network rule that starts soon makes this contract too heavy to load, so the wallet stopped. Publish a smaller contract.");
    case 'constructor-failed':
        return t('screen.DeployContractForm.constructorFailed', {}, "The contract's start-up code failed, so no contract was created. To publish again, change the code or use another address.");
    case 'start-up-failed':
        return t('screen.DeployContractForm.startupFailedCanResume', {}, "The contract's start-up code failed, so no contract was created. Resuming pays for the last part again, and the same code can fail again.");
    case 'already-running':
        return t('screen.DeployContractForm.publishAlreadyRunning', {}, "A publish of this code from this address is already running.");
    case 'final-part-open':
        return t('screen.DeployContractForm.lastPartAwaitsResult', {}, "A publish of this code from this address has sent its last part. Go back and tap Resume Publishing to finish it.");
    case 'fee-not-checked':
        return t('extension.sign.protocolFeeUnavailable');
    case 'fee-over-limit':
        return t('screen.DeployContractForm.feeOverApproved', {}, "The protocol fee is now higher than you approved, so the wallet stopped before paying more.");
    case 'xchain-short':
        return t('screen.DeployContractForm.lastPartNeedsXchain', {}, "This address didn't have enough XCHAIN for the last part, so no contract was created. Add XCHAIN, then resume.");
    case 'coin-fee-refused':
        return t('screen.DeployContractForm.lastPartFeeNotAccepted', {}, "The network didn't accept the protocol fee paid with the last part, so no contract was created. Resuming sends that part again.");
    case 'source-asleep':
        return t('screen.DeployContractForm.lastPartSourceAsleep', {}, "This address is locked, so the network refused the last part and no contract was created. Resume when the lock ends.");
    case 'final-part-retry':
        return t('screen.DeployContractForm.lastPartNotAccepted', {}, "The network refused the last part, so no contract was created. Resuming sends that part again.");
    default:
        return t('screen.DeployContractForm.lastPartRefused', {}, "The network refused the last part, so no contract was created. To publish again, change the code or use another address.");
    }
}

/**
 * The review's one fee line for every part of a publish; null ticker means XCHAIN.
 * With parts already sent, the amounts are for the others and the line says so.
 */
function publishFeeRange(quote, coinTicker, someSent) {
    const total = coinTicker ? formatCoinBaseUnits(quote.requiredFeeSatsExact) : quote.xchainFee;
    const limit = coinTicker ? formatCoinBaseUnits(quote.limitFeeSatsExact) : quote.limitXchainFee;
    const ticker = coinTicker || 'XCHAIN';
    if (someSent) {
        return !coinTicker && quote.startupGasExtra
            ? t('screen.DeployContractForm.feeRangeLeftPlusGas', { total, limit, ticker }, "About {total} {ticker} for the transactions still to send, never more than {limit} {ticker}, on top of those already paid, plus the gas its start-up code uses")
            : t('screen.DeployContractForm.feeRangeLeft', { total, limit, ticker }, "About {total} {ticker} for the transactions still to send, never more than {limit} {ticker}, on top of those already paid");
    }
    return !coinTicker && quote.startupGasExtra
        ? t('screen.DeployContractForm.feeRangePlusGas', { total, limit, ticker }, "About {total} {ticker} in all, never more than {limit} {ticker}, plus the gas its start-up code uses")
        : t('screen.DeployContractForm.feeRange', { total, limit, ticker }, "About {total} {ticker} in all, never more than {limit} {ticker}");
}

function isResumableDeploy(record) {
    return record?.stage === 'chunking' || record?.stage === 'assembling';
}

/**
 * DEPLOY authoring form: §42.6.
 *
 * Surface:
 *
 *   Contract identity:  Name / Version / Description, READ-ONLY, parsed
 *                       from the pasted source
 *   Code source:        [ textarea (multi-line JS) ]
 *   Gas limit:          [ input, auto-suggested ]
 *   Constructor params: [ pipe-delimited ]
 *
 *   About 500 ms after typing stops in Code source, the form checks the code
 *   by itself, with no buttons:
 *     validation   sdk.validateContract (legacy: sdk.contracts.validate)
 *     size         sdk.contracts.checkCodeSize
 *     gas          sdk.contracts.suggestGasLimit, once the code is valid; it
 *                  fills Gas limit unless the user typed their own value, and
 *                  the icon in the Gas limit field puts it back.
 *
 *   [Preview] [Sign]
 *
 * The spec calls for Monaco for JavaScript authoring; Phase 4 Step 4
 * ships a plain textarea as the minimal authoring surface, routes the
 * validate / size / suggest-gas helpers through the SDK, and defers
 * the Monaco editor integration (its bundle weight + CDN trust
 * posture need their own discussion) to a follow-up.
 *
 * Hex-encoding of the source happens inside the SDK validator chain;
 * callers pass raw UTF-8 as `params.CODE`. GAS_LIMIT is a decimal
 * string per the protocol. CONSTRUCTOR_PARAMS is optional.
 *
 * THE NAME FIELD IS GONE. It used to be a device-local label, because no
 * DEPLOY version carries a NAME slot on the wire; under
 * CONTRACT_META_REQUIRED a contract's name, description and version are an
 * export of its own source, so asking the user to type one would invite them
 * to name a contract something the chain will not record. The form instead
 * shows what the chain is about to record, read-only, parsed out of the
 * pasted source by `sdk.contracts.getExportedMeta` through the messaging
 * layer.
 *
 * FEATURE-DETECTED BY RESULT SHAPE. The published SDK the wallet pins today
 * predates the check, and a shell may not relay it at all, so the panel shows
 * NOTHING rather than a stale or invented label unless a real answer comes
 * back. `normalizeMetaRead` is the same check the deploy flows apply
 * host-side; a `typeof` probe would pass against the web dev-shell's Proxy
 * mock, which answers every `get*` name.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 */
export function DeployContractForm({ walletId, onBack }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);

    const supportedChains = useSupportedChains(chainRegistry);
    const deployChains = useMemo(
        () => supportedChains.filter((d) => Array.isArray(d.supportedActions) && d.supportedActions.includes('DEPLOY')),
        [supportedChains],
    );
    const deployChainIds = useMemo(() => deployChains.map((d) => d.id), [deployChains]);
    const deployChainCoins = useMemo(
        () => [...new Set(deployChains.map((d) => d.coin))].map(coinLabel),
        [deployChains],
    );

    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, { id: string, address: string }>} */ ({}),
    );
    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [chainId, setChainId] = useState(/** @type {string | null} */ (null));
    const [fromAddressId, setFromAddressId] = useState(/** @type {string | null} */ (null));

    const [code, setCode] = useState('');
    const [gasLimit, setGasLimit] = useState('');
    const [constructorParams, setConstructorParams] = useState('');
    // DEPLOY v1: optional staking config. Leaving cooldownBlocks blank deploys a
    // non-stakeable contract (DEPLOY v0 behavior). Setting it opts into contract-staking;
    // slashDestination defaults to 'BURN' when cooldown is set but destination is blank.
    const [cooldownBlocks, setCooldownBlocks] = useState('');
    const [slashDestination, setSlashDestination] = useState('');
    const [password, setPassword] = useState('');

    const [validation, setValidation] = useState(
        /** @type {{ ok: boolean, msg: string, warnings: object[], errors: object[] } | null} */ (null),
    );
    const validationRef = useRef(validation);
    validationRef.current = validation;
    const codeRef = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
    const latestCodeRef = useRef(code);
    latestCodeRef.current = code;
    const validationRequestRef = useRef(0);
    const reviewValidationRequestRef = useRef(0);
    const sizeRequestRef = useRef(0);
    const gasRequestRef = useRef(0);
    const reviewGasRequestRef = useRef(0);
    const codeCheckKeyRef = useRef('');
    // True while Gas limit holds a value the user typed (or a resumed run
    // restored), which the automatic suggestion never overwrites.
    const gasTypedRef = useRef(false);
    const [sizeInfo, setSizeInfo] = useState(
        /** @type {{ bytes: number, withinLimit: boolean, limit?: number } | null} */ (null),
    );
    // Size of the source as the network counts it (UTF-8 bytes), live while
    // typing; the SDK's answer replaces it once the check has run.
    const localCodeBytes = useMemo(() => utf8.encode(code).length, [code]);
    const codeBytes = sizeInfo ? sizeInfo.bytes : localCodeBytes;
    const codeSizeLimit = sizeInfo && Number.isFinite(sizeInfo.limit) && sizeInfo.limit > 0
        ? sizeInfo.limit
        : DEFAULT_CODE_SIZE_LIMIT;
    const codeOverLimit = codeBytes > codeSizeLimit || sizeInfo?.withinLimit === false;
    const [suggestedGas, setSuggestedGas] = useState(/** @type {number | null} */ (null));
    // The one gas value the form checks, plans with and composes: the typed
    // field with its spaces trimmed, else the suggestion. Validating one string
    // and sending another let " 250000 " pass review and reach the encoder padded.
    const effectiveGasLimit = String(gasLimit).trim() || (suggestedGas ? String(suggestedGas) : '');
    // A deploy submitted now is intended for the next block. Read the indexed
    // tip once per chain and reuse it while code and gas are edited.
    const [targetHeight, setTargetHeight] = useState(/** @type {number | null} */ (null));
    // False when that tip is another coin's: such a height refuses no source.
    const [ownCoinHeight, setOwnCoinHeight] = useState(true);
    const targetHeightRef = useRef(targetHeight);
    targetHeightRef.current = targetHeight;
    const [suggestedRationale, setSuggestedRationale] = useState(/** @type {string | null} */ (null));
    const [reviewSnapshot, setReviewSnapshot] = useState(
        /** @type {Record<string, any> | null} */ (null),
    );
    // The contract's own identity, as the SDK reads it out of the pasted
    // source. Null means "no answer" (an SDK or a shell without the check), and
    // renders nothing at all rather than a guess.
    const [metaRead, setMetaRead] = useState(
        /** @type {{ status: string, name?: string, description?: string, version?: string, computed?: string[] } | null} */ (null),
    );
    const metaAbsent = metaRead?.status === 'absent';

    // PC-38: the SDK's audited template library. Sync + no network host-side,
    // so this is a cheap one-shot load per chain.
    const [templates, setTemplates] = useState(
        /** @type {{ templates: string[], patterns: string[] } | null} */ (null),
    );
    // PC-38: single-shot vs chunked. A contract past one action's capacity
    // deploys as N carrier transactions plus an assembling one, each with its
    // own fee, so the user sees the shape BEFORE signing anything.
    const [plan, setPlan] = useState(
        /** @type {{ single: boolean, totalChunks: number, codeHash: string } | null} */ (null),
    );
    const [planError, setPlanError] = useState(/** @type {string | null} */ (null));
    // PC-38: chunk-by-chunk progress for the multi-leg run.
    const [chunkProgress, setChunkProgress] = useState(
        /** @type {{ done: number, total: number, phase: string } | null} */ (null),
    );
    // The leg a running chunked deploy is waiting on the indexer for, as the
    // run notes it on its pendingDeploy record; null while nothing is waiting.
    const [indexerWait, setIndexerWait] = useState(
        /** @type {{ leg: number|null, total: number, chainState: string } | null} */ (null),
    );
    // PC-38: interrupted runs whose chunks are already paid for on chain.
    const [resumable, setResumable] = useState(/** @type {any[]} */ ([]));
    const [resumeId, setResumeId] = useState(/** @type {string | null} */ (null));
    // The id of the resumed run whose phase-2 fields came from its own record.
    // The flow assembles from that record, so while it is the run being
    // resumed those fields are fixed: an edit would change the review and not
    // the transaction.
    const [resumeFieldsFrom, setResumeFieldsFrom] = useState(/** @type {string | null} */ (null));
    const assembleLocked = resumeId !== null && resumeId === resumeFieldsFrom;
    // The id a publish from this form saves itself under. The same publish asked
    // for again keeps it; another code, address or parameter gets its own.
    const publishRef = useRef({ key: '', id: '', approved: false });
    // Read by the automatic gas fill, which runs after an await.
    const assembleLockedRef = useRef(assembleLocked);
    assembleLockedRef.current = assembleLocked;

    const [stage, setStage] = useState(
        /** @type {'form' | 'review' | 'submitting' | 'done'} */ ('form'),
    );
    const [formError, setFormError] = useState(/** @type {string | null} */ (null));
    // The standard section a Publish refusal belongs to, and a counter
    // bumped on every attempt, so that section reopens each time.
    const [formErrorSection, setFormErrorSection] = useState(/** @type {string | null} */ (null));
    const [reviewAttempt, setReviewAttempt] = useState(0);
    // Open state held above the picker and review early returns.
    // From starts closed, Contract open, the rest closed.
    const formSections = useFormSections({ from: false, contract: true, constructor: false, staking: false, fee: false });
    const failIn = (section, message) => {
        setFormError(message);
        setFormErrorSection(section);
    };
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [networkRefused, setNetworkRefused] = useState(false);
    // A wrong password is marked on its field; every other stop is said once, at the top.
    const [passwordRefused, setPasswordRefused] = useState(false);
    useEffect(() => {
        if (submitError && !passwordRefused) {
            document.querySelector('[data-testid="confirm-error"]')?.scrollIntoView?.({ block: 'nearest' });
        }
    }, [submitError, passwordRefused]);
    const [toolBusy, setToolBusy] = useState(/** @type {string | null} */ (null));
    const [reviewBusy, setReviewBusy] = useState(false);
    const reviewBusyRef = useRef(false);
    const mountedRef = useRef(true);
    const confirmDialog = useConfirmModal();
    const [result, setResult] = useState(/** @type {any | null} */ (null));
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const submitInFlightRef = useRef(false);
    const runCheckRef = useRef(false);
    const shownReviewRef = useRef(null);
    shownReviewRef.current = reviewSnapshot;

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            messaging.getAddressesByChain(walletId),
            typeof messaging.getActiveAddresses === 'function'
                ? messaging.getActiveAddresses(walletId)
                : Promise.resolve({}),
        ])
            .then(([byChain, active]) => {
                if (cancelled) return;
                setAddressesByChain(byChain || {});
                setActiveByChain(active || {});
                const firstDeployable = deployChainIds.find(
                    (cid) => Array.isArray(byChain?.[cid]) && byChain[cid].length > 0,
                );
                if (!firstDeployable) {
                    // Names the chains the registry actually allows, so the
                    // sentence stays true the day that list grows.
                    const where = deployChainCoins.join(t('screen.DeployContractForm.or', {}, " or "));
                    setLoadError(
                        t('screen.DeployContractForm.contractsCanOnlyBePublishedOnUseReceive', { where: where }, "Contracts can only be published on {where}. Use Receive on one of those networks to generate an address before publishing."),
                    );
                    return;
                }
                setChainId(firstDeployable);
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(err, t('composeMessage.loadFailed', {}, "Failed to load addresses.")));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging, deployChainIds, deployChainCoins]);

    useEffect(() => {
        if (!chainId || !addressesByChain) return;
        // Deploy from the chain's active address (else newest HD external),
        // matching Send.
        setFromAddressId(preferredSourceId(addressesByChain[chainId] || [], activeByChain[chainId]));
    }, [chainId, addressesByChain, activeByChain]);

    useEffect(() => {
        let cancelled = false;
        setTargetHeight(null);
        if (!chainId || typeof messaging.getIndexerWatermark !== 'function') return undefined;
        messaging.getIndexerWatermark({ chainId })
            .then((res) => {
                if (cancelled) return;
                const rawTip = res?.watermark;
                const tip = rawTip === null || rawTip === undefined || rawTip === ''
                    ? NaN
                    : Number(rawTip);
                setTargetHeight(Number.isSafeInteger(tip) && tip >= 0
                    && tip <= Number.MAX_SAFE_INTEGER - REVIEW_HEIGHT_LOOKAHEAD_BLOCKS
                    ? tip + REVIEW_HEIGHT_LOOKAHEAD_BLOCKS
                    : null);
                setOwnCoinHeight(res?.ownCoinHeight !== false);
            })
            .catch(() => { if (!cancelled) setTargetHeight(null); });
        return () => { cancelled = true; };
    }, [chainId, messaging]);

    /** Stop resuming; the saved publish keeps its own Resume button. */
    function letGoOfRun() {
        setResumeId(null);
        setResumeFieldsFrom(null);
    }
    useEffect(() => { letGoOfRun(); }, [walletId, chainId]);

    useEffect(() => {
        if (stage === 'review') setTimeout(() => passwordRef.current?.focus(), 0);
    }, [stage]);

    const descriptor = chainId ? chainRegistry.get(chainId) : null;
    const coinTicker = protocolCoinTickerFor(descriptor || chainId);
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);

    // DEPLOY is fee-bearing, and this form had no fee lane at all
    // because BTC could always settle the protocol fee from an XCHAIN balance.
    // On every other protocol coin the hook forces the native output on, unless
    // the chain's servers say they take the fee from an XCHAIN balance too.
    // The quote behind it is that schedule price, which carries no verdict
    // (`valid:null`), hence `unverified` on the row: the amount is exact, the
    // acceptance is not pre-judged, and the fee is spent either way.
    const nativeFee = useNativeFee(chainId, { messaging, chainId });
    const fromAddress = useMemo(() => {
        if (!chainId || !fromAddressId || !addressesByChain) return null;
        return (addressesByChain[chainId] || []).find((a) => a.id === fromAddressId) || null;
    }, [chainId, fromAddressId, addressesByChain]);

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

    const deployChainsWithAddresses = useMemo(() => {
        if (!addressesByChain) return [];
        return deployChainIds.filter((cid) => Array.isArray(addressesByChain[cid]) && addressesByChain[cid].length > 0);
    }, [deployChainIds, addressesByChain]);

    const isHwSource = isDeviceAddressSource(fromAddress?.source);
    const [hwStatus, setHwStatus] = useState('idle');
    const onHwStatusChange = useCallback(({ status }) => setHwStatus(status), []);

    const actionParams = useMemo(() => {
        /** @type {Record<string, string>} */
        const hasCooldown = cooldownBlocks.trim() !== '';
        const p = {
            // Bump to v1 when the user opts into contract-staking metadata; otherwise stay on v0.
            VERSION: hasCooldown ? '1' : '0',
            CODE: code,
            GAS_LIMIT: effectiveGasLimit,
        };
        // PC-38: CONSTRUCTOR_PARAMS is a REST field on the non-stakeable
        // formats (`...CONSTRUCTOR_PARAMS` on v0/v2), so the wire wants the
        // ARRAY and emits one segment per entry. Sending the raw pipe-delimited
        // STRING made the SDK reject every multi-argument constructor
        // ("CONSTRUCTOR_PARAMS[0] cannot contain pipe"), i.e. this form could
        // not deploy a contract taking more than one argument. The stakeable
        // formats (v1/v3) carry ONE plain field instead and accept a single
        // entry, so they keep the scalar.
        const ctorParts = normalizeConstructorParams(constructorParams);
        if (ctorParts.length > 0) {
            p.CONSTRUCTOR_PARAMS = hasCooldown ? ctorParts[0] : ctorParts;
        }
        if (hasCooldown) {
            p.COOLDOWN_BLOCKS = /^\d+$/.test(cooldownBlocks.trim()) ? String(Number(cooldownBlocks.trim())) : cooldownBlocks.trim();
            // Default to BURN if cooldown is set but destination is blank; the indexer
            // applies the same default, but surfacing it here makes review honest.
            p.SLASH_DESTINATION = slashDestination.trim() || 'BURN';
        }
        return p;
    }, [code, effectiveGasLimit, constructorParams, cooldownBlocks, slashDestination]);
    const confirmedActionParams = reviewSnapshot?.actionParams || actionParams;
    const multipartReviewReport = useMemo(() => {
        const reviewedPlan = reviewSnapshot ? reviewSnapshot.plan : plan;
        const reviewedChainId = reviewSnapshot?.chainId || chainId;
        const reviewedHeight = reviewSnapshot ? reviewSnapshot.targetHeight : targetHeight;
        if (reviewedPlan?.single !== false) return null;
        const finding = walletContractGasLimitFinding({
            chainId: reviewedChainId,
            requestedGas: confirmedActionParams.GAS_LIMIT,
            stateHeight: reviewedHeight,
        });
        if (!finding) return null;
        return {
            schemaVersion: 1,
            verdict: 'warn',
            findings: [finding],
            checksRun: [],
            unverified: [],
            elapsedMs: 0,
            stateHeight: reviewedHeight,
        };
    }, [chainId, confirmedActionParams.GAS_LIMIT, plan, reviewSnapshot, targetHeight]);

    const deployQuoteActionData = useMemo(() => {
        if (!fromAddress?.address || !chainId || !code.trim()) return null;
        if (!/^\d+$/.test(effectiveGasLimit) || !/[1-9]/.test(effectiveGasLimit)) return null;
        if (validation?.ok === false || metaAbsent) return null;
        const cooldownText = cooldownBlocks.trim();
        if (cooldownText) {
            const cooldown = Number(cooldownText);
            if (!/^\d+$/.test(cooldownText) || !Number.isInteger(cooldown)
                || cooldown < 1 || cooldown > 100000) return null;
        } else if (slashDestination.trim()) {
            return null;
        }
        const slashTo = slashDestination.trim();
        if (slashTo && slashTo !== 'BURN' && (!descriptor?.coin || !descriptor?.networkKind
            || !isValidAddressForChain(slashTo, descriptor.coin, descriptor.networkKind))) return null;
        const constructorParts = String(constructorParams).split('|').map((part) => part.trim());
        if (constructorParams.trim() && constructorParts.some((part) => part === '')) return null;
        if (constructorParts.some((part) => part.includes(';'))) return null;
        if (cooldownText && constructorParts.filter(Boolean).length > 1) return null;
        if (!cooldownText && variadicSizeMessage(deployActionFit({
            code,
            gasLimit: effectiveGasLimit,
            constructorParams: normalizeConstructorParams(constructorParams),
        }), DEPLOY_ARGUMENT_WORDS)) return null;
        return { action: 'DEPLOY', params: actionParams };
    }, [fromAddress?.address, chainId, code, effectiveGasLimit, validation?.ok, metaAbsent,
        cooldownBlocks, slashDestination, descriptor, constructorParams, actionParams]);
    const [feeRetryKey, setFeeRetryKey] = useState(0);
    // An open multipart review shows and approves the live total of the publish
    // it was opened with, whatever wallet or chain is active behind it.
    const reviewedRun = reviewSnapshot?.plan?.single === false ? reviewSnapshot : null;
    const reviewedFeeFlag = reviewedRun ? reviewedRun.nativeFeeFlag : nativeFee.flag;
    const reviewedCoinTicker = reviewedRun
        ? protocolCoinTickerFor(chainRegistry.get(reviewedRun.chainId) || reviewedRun.chainId) : coinTicker;
    const { quote: protocolFeeQuote, pending: protocolFeePending } = useProtocolFeeQuote({
        messaging,
        chainId: reviewedRun ? reviewedRun.chainId : chainId,
        source: reviewedRun ? reviewedRun.from?.address : fromAddress?.address,
        actionData: reviewedRun ? { action: 'DEPLOY', params: reviewedRun.actionParams } : deployQuoteActionData,
        resumeId: reviewedRun ? reviewedRun.resumeId || reviewedRun.pricedRunId || null : resumeId,
        payFeeInNativeCoin: Boolean(reviewedFeeFlag),
        retryKey: feeRetryKey,
    });
    const multipartReview = (reviewSnapshot ? reviewSnapshot.plan : plan)?.single === false;
    const multipartTotal = multipartReview && protocolFeeQuote?.multipartFee === true ? protocolFeeQuote : null;
    // A publish that is already on chain has nothing left to send or pay.
    const nothingLeft = multipartTotal?.transactionCount === 0;
    const someSent = multipartTotal?.transactionCount <= reviewedRun?.plan.totalChunks;
    const reviewProtocolFeeQuote = multipartReview
        ? multipartTotal : reviewSnapshot?.protocolFeeQuote || protocolFeeQuote;
    const quotedProtocolFee = normalizeProtocolFee(reviewProtocolFeeQuote);
    const startupFee = protocolFeeQuote?.constructorFeeSelected === true
        ? startupFeeXchain(protocolFeeQuote) : null;
    const gasLimitHelp = startupFee !== null
        ? nativeFee.payFeeInNativeCoin
            ? t(
                'screen.DeployContractForm.constructorGasPaidInCoin',
                {},
                "The whole start-up gas limit is paid, and what isn't used isn't returned.",
            )
            : t(
                'screen.DeployContractForm.constructorGasPaidInXchain',
                { amount: startupFee },
                'Start-up code costs up to {amount} XCHAIN at this gas limit.',
            )
        : t('components.deployContractForm.gasLimitHelp');
    const legacyDecoded = useMemo(() => ({
        summary: t('components.confirmSummary.verbDeployContract'),
        details: [],
        warnings: [
            ...(nativeFee.payFeeInNativeCoin && !nothingLeft ? [NATIVE_FEE_WARNING, multipartReview
                ? t('flows.protocolFee.unverifiedNoticeInParts') : NATIVE_FEE_UNVERIFIED_NOTICE] : []),
            ...(reviewSnapshot?.partsUnchecked
                ? [t('screen.DeployContractForm.publishedBeforeNotChecked', {}, "The wallet couldn't check whether this code was already published from this address.")] : []),
            ...((validation?.warnings || []).map((warning) => humanizeDeployDiagnostic(warning).message)),
        ],
    }), [nativeFee.payFeeInNativeCoin, multipartReview, nothingLeft, reviewSnapshot?.partsUnchecked, validation?.warnings]);
    const legacyComposed = useMemo(() => ({
        action: 'DEPLOY',
        chainId: reviewedRun ? reviewedRun.chainId : chainId,
        decoded: legacyDecoded,
        nothingToSend: nothingLeft,
        quote: reviewedFeeFlag ? reviewProtocolFeeQuote : null,
        xchainFee: !reviewedFeeFlag && quotedProtocolFee.amount
            ? String(quotedProtocolFee.amount) : null,
        protocolFeeKnownFree: quotedProtocolFee.known && quotedProtocolFee.free,
        protocolFeeDisplay: multipartTotal
            ? publishFeeRange(multipartTotal, reviewedFeeFlag ? reviewedCoinTicker : null, someSent) : undefined,
    }), [chainId, legacyDecoded, multipartTotal, nothingLeft, quotedProtocolFee.amount, quotedProtocolFee.free,
        quotedProtocolFee.known, reviewProtocolFeeQuote, reviewedCoinTicker, reviewedFeeFlag, reviewedRun, someSent]);
    // PC-38: load the template list + any resumable run once the chain is known.
    useEffect(() => {
        let cancelled = false;
        if (!chainId) return undefined;
        if (typeof messaging.listContractTemplates === 'function') {
            messaging.listContractTemplates({ chainId })
                .then((templateData) => { if (!cancelled) setTemplates(templateData); })
                .catch(() => { if (!cancelled) setTemplates(null); });
        }
        if (typeof messaging.listPendingDeploys === 'function') {
            messaging.listPendingDeploys({ walletId })
                .then((rows) => {
                    if (cancelled) return;
                    setResumable((rows || []).filter((r) => r.stage !== 'done' && r.chainId === chainId));
                })
                .catch(() => { if (!cancelled) setResumable([]); });
        }
        return () => { cancelled = true; };
    }, [messaging, chainId, walletId]);

    // While a chunked run is in flight, read the run's own record for a leg
    // that is on chain but not yet indexed. The run lives in the host and
    // sends no progress events, so its pendingDeploy record is the only
    // place that state is visible from here.
    const chunkRunActive = stage === 'submitting' && chunkProgress !== null;
    const planHash = plan ? plan.codeHash : null;
    useEffect(() => {
        setIndexerWait(null);
        if (!chunkRunActive || typeof messaging.listPendingDeploys !== 'function') return undefined;
        let cancelled = false;
        const read = () => {
            messaging.listPendingDeploys({ walletId })
                .then((rows) => {
                    if (cancelled) return;
                    const run = (rows || []).find((r) => r && r.stage !== 'done' && r.chainId === chainId
                        && (resumeId ? r.id === resumeId : r.codeHash === planHash));
                    setIndexerWait(run && run.indexerWait ? run.indexerWait : null);
                })
                .catch(() => {});
        };
        read();
        const stopPoll = startVisibleInterval(read, INDEXER_WAIT_POLL_MS);
        return () => { cancelled = true; stopPoll(); };
    }, [chunkRunActive, messaging, walletId, chainId, resumeId, planHash]);

    // PC-38: re-plan whenever the source or the fields that share the action's
    // byte budget change. The plan is what decides which submit lane runs.
    useEffect(() => {
        let cancelled = false;
        setPlan(null);
        setPlanError(null);
        if (!chainId || !code.trim()) return undefined;
        if (typeof messaging.planDeploy !== 'function') return undefined;
        messaging.planDeploy({
            chainId,
            code,
            gasLimit: effectiveGasLimit,
            constructorParams: constructorParams.trim() || undefined,
            ...(actionParams.COOLDOWN_BLOCKS ? {
                cooldownBlocks: actionParams.COOLDOWN_BLOCKS,
                slashDestination: actionParams.SLASH_DESTINATION,
            } : {}),
        })
            .then((p) => { if (!cancelled) setPlan(p); })
            // The planner reports an over-budget contract as
            // "…exceeds MAX_DEPLOY_CHUNKS (16)"; deployDiagnostic restates the
            // SDK constant as a limit the author can act on.
            .catch((e) => { if (!cancelled) setPlanError(humanizeDeployDiagnostic(e).message || t('screen.DeployContractForm.couldnTSizeThisContract', {}, "Couldn't size this contract.")); });
        return () => { cancelled = true; };
    }, [messaging, chainId, code, effectiveGasLimit, constructorParams, actionParams]);

    // Re-read the contract's identity whenever the source changes. Static and
    // host-side (an acorn walk, no network), so it rides the same edit cadence
    // as the deploy plan above rather than waiting for a button.
    useEffect(() => {
        let cancelled = false;
        setMetaRead(null);
        if (!chainId || !code.trim()) return undefined;
        if (typeof messaging.getContractExportedMeta !== 'function') return undefined;
        messaging.getContractExportedMeta({ chainId, code })
            // The shape check, not the call, is what decides whether there is an
            // answer here: a shell relaying a mock returns something for every
            // method name.
            .then((res) => { if (!cancelled) setMetaRead(normalizeMetaRead(res)); })
            .catch(() => { if (!cancelled) setMetaRead(null); });
        return () => { cancelled = true; };
    }, [messaging, chainId, code]);

    // Validate, size and suggest gas by themselves once typing pauses. Gas-only
    // edits rerun validation with the current DEPLOY limit, but reuse the one
    // height read above and do not rerun size or suggestion work.
    useEffect(() => {
        if (!chainId || !code.trim()) return undefined;
        const codeCheckKey = `${chainId}\u0000${targetHeight ?? ''}\u0000${code}`;
        const sourceChanged = codeCheckKeyRef.current !== codeCheckKey;
        const timer = setTimeout(() => {
            if (sourceChanged) {
                codeCheckKeyRef.current = codeCheckKey;
                runCodeChecks();
            } else {
                handleValidate();
            }
        }, CODE_CHECK_DELAY_MS);
        return () => {
            clearTimeout(timer);
            validationRequestRef.current += 1;
            sizeRequestRef.current += 1;
            gasRequestRef.current += 1;
        };
        // The handlers read this render's source, limit and intended height.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chainId, code, effectiveGasLimit, targetHeight]);

    // What the chain will record, hardened for display: these are strings out
    // of a source the user may have pasted from anywhere, rendered on a
    // signing-adjacent screen.
    const metaName = metaRead?.status === 'present'
        ? neutralizeControlText(metaRead.name, { maxLength: 64 }) : '';
    const metaVersion = metaRead?.status === 'present'
        ? neutralizeControlText(metaRead.version, { maxLength: 32 }) : '';
    const metaDescription = metaRead?.status === 'present'
        ? neutralizeControlText(metaRead.description, { maxLength: 512 }) : '';
    // Proven absent: the chain refuses this deploy, so the form does too,
    // before anything is composed and therefore before any fee is spent. An
    // `undecidable` read (a computed meta) never refuses; the chain may accept
    // it, and refusing would block a legal deploy.
    async function handleUseTemplate(templateName) {
        if (!chainId || toolBusy) return;
        setToolBusy(`template:${templateName}`);
        setFormError(null);
        try {
            const { code: src } = await messaging.scaffoldContract({ chainId, name: templateName });
            setCode(src);
            letGoOfRun();
            setSuggestedGas(null);
            setSuggestedRationale(null);
            setValidation(null);
            setSizeInfo(null);
        } catch (e) {
            setFormError(userFacingMessage(e, t('screen.DeployContractForm.couldnTLoadTheTemplate', { templateName: templateName }, "Couldn't load the \"{templateName}\" template.")));
        } finally {
            setToolBusy(null);
        }
    }

    // The automatic checks, run once typing pauses. Size and validation run
    // side by side; gas is only suggested for code that validated.
    async function runCodeChecks() {
        handleCheckSize();
        if (await handleValidate()) await handleSuggestGas();
    }

    /** Validate this source. Null means the check did not answer or became stale. */
    async function handleValidate(
        height = targetHeight,
        gasToCheck = effectiveGasLimit,
        reviewRequest = false,
        reviewDeadline = null,
    ) {
        if (!chainId || typeof messaging.validateContractCode !== 'function') return null;
        const source = code;
        const requestRef = reviewRequest ? reviewValidationRequestRef : validationRequestRef;
        const requestNumber = ++requestRef.current;
        try {
            const request = messaging.validateContractCode({
                chainId,
                code: source,
                ...(gasToCheck ? { gasLimit: gasToCheck } : {}),
                ...(height !== null ? { targetHeight: height } : {}),
                ...(height !== null && !ownCoinHeight ? { ownCoinHeight } : {}),
            });
            const res = reviewRequest ? await reviewCheck(request, reviewDeadline) : await request;
            if (res === REVIEW_CHECK_UNCHECKED) {
                if (requestRef.current === requestNumber && latestCodeRef.current === source
                    && validationRef.current?.ok !== false) {
                    setValidation(null);
                }
                return null;
            }
            if (requestRef.current !== requestNumber || latestCodeRef.current !== source) return null;
            // No yes-or-no answer (a shell relaying a mock answers every
            // method with {}) is no verdict, so it neither passes nor blocks.
            if (typeof res?.valid !== 'boolean') {
                if (validationRef.current?.ok !== false) setValidation(null);
                return null;
            }
            const warnings = normalizeValidationDiagnostics(res?.warnings);
            if (res.valid) {
                setValidation({ ok: true, msg: 'Valid', warnings, errors: [] });
                return true;
            } else {
                const rawErrors = Array.isArray(res?.errors) && res.errors.length > 0
                    ? res.errors
                    : res?.error;
                setValidation({
                    ok: false,
                    msg: t('screen.DeployContractForm.validationFailed', {}, "Validation failed."),
                    warnings,
                    errors: normalizeValidationDiagnostics(rawErrors),
                });
                return false;
            }
        } catch (e) {
            if (requestRef.current !== requestNumber || latestCodeRef.current !== source) return null;
            if (validationRef.current?.ok === false) return false;
            setValidation({
                ok: false,
                msg: t('screen.DeployContractForm.validationFailed', {}, "Validation failed."),
                warnings: [],
                errors: normalizeValidationDiagnostics(e),
            });
            return false;
        }
    }

    function moveToCodeLine(line) {
        const textarea = codeRef.current;
        if (!textarea || !line) return;
        let offset = 0;
        for (let current = 1; current < line; current += 1) {
            const newline = code.indexOf('\n', offset);
            if (newline < 0) break;
            offset = newline + 1;
        }
        textarea.focus();
        textarea.setSelectionRange(offset, offset);
    }

    // The one status line under Code source once the checks have answered:
    // "Valid, 2.4 KB of 64 KB", the size refusal, or the first error with its
    // line (a link that puts the cursor there). Nothing while the box is empty
    // or the checks have not run yet.
    function renderCodeStatus() {
        if (!code.trim() || (!validation && !sizeInfo)) return null;
        const size = t('screen.DeployContractForm.of', { formatBytes: formatBytes(codeBytes), formatBytes2: formatBytes(codeSizeLimit, { limit: true }) }, "{formatBytes} of {formatBytes2}");
        /** @type {{ tone: 'success' | 'error', text: string, line?: number | null } | null} */
        let status = null;
        if (codeOverLimit) {
            status = { tone: 'error', text: t('screen.DeployContractForm.tooLarge', { size: size }, "Too large, {size}") };
        } else if (validation && !validation.ok) {
            const first = validation.errors[0];
            const moreCount = validation.errors.length - 1;
            status = first
                ? {
                    tone: 'error',
                    text: first.line
                        ? moreCount > 0
                            ? t('screen.DeployContractForm.validationErrorAtLineWithMore', { line: first.line, message: first.message, moreCount }, "Line {line}: {message} ({moreCount, plural, one {# more error} other {# more errors}})")
                            : t('screen.DeployContractForm.validationErrorAtLine', { line: first.line, message: first.message }, "Line {line}: {message}")
                        : moreCount > 0
                            ? t('screen.DeployContractForm.validationErrorWithMore', { message: first.message, moreCount }, "{message} ({moreCount, plural, one {# more error} other {# more errors}})")
                            : first.message,
                    line: first.line,
                }
                : { tone: 'error', text: validation.msg };
        } else if (validation && validation.ok) {
            const warningCount = validation.warnings.length;
            status = {
                tone: 'success',
                text: warningCount > 0
                    ? t('screen.DeployContractForm.validWithWarnings', { size, warningCount }, "Valid, {size} ({warningCount, plural, one {# warning} other {# warnings}})")
                    : t('screen.DeployContractForm.valid', { size }, "Valid, {size}"),
            };
        }
        if (!status) return null;
        return (
            <FieldNote variant={status.tone} testId="deploy-code-status">
                {status.line ? (
                    <Button
                        type="button"
                        className={styles.validationLink}
                        icon={<Icon.ArrowRightIcon />}
                        onClick={() => moveToCodeLine(status.line)}
                    >
                        {/* A diagnostic sentence from the validator, not a
                            Title Case label, as in the warnings list. */}
                        <span className={styles.validationMessage}>{status.text}</span>
                    </Button>
                ) : status.text}
            </FieldNote>
        );
    }

    // The list of diagnostics alone, so the failing summary and its errors can
    // share one error box instead of stacking two.
    function renderDiagnosticList(entries, kind) {
        return (
            <NoticeList
                label={t('screen.DeployContractForm.validationS', { kind: kind }, "Validation {kind}s")}
                items={entries.map((entry, index) => {
                    const meta = [
                        entry.line ? t('screen.DeployContractForm.lineNumber', { line: entry.line }, "Line {line}") : null,
                        entry.column !== null ? t('screen.DeployContractForm.columnNumber', { column: entry.column }, "Column {column}") : null,
                        entry.identifier ? `${entry.identifierLabel} ${entry.identifier}` : null,
                    ].filter(Boolean).join(', ');
                    const content = (
                        <>
                            <span className={styles.validationMessage}>{entry.message}</span>
                            {meta ? <span className={styles.validationMeta}>{meta}</span> : null}
                        </>
                    );
                    return {
                        key: `${entry.message}-${index}`,
                        className: styles.validationItem,
                        content: entry.line ? (
                            <Button
                                type="button"
                                className={styles.validationLink}
                                icon={<Icon.ArrowRightIcon />}
                                onClick={() => moveToCodeLine(entry.line)}
                            >
                                {content}
                            </Button>
                        ) : (
                            <div className={styles.validationText}>{content}</div>
                        ),
                    };
                })}
            />
        );
    }

    function renderDiagnostics(entries, kind) {
        if (entries.length === 0) return null;
        return (
            <StatusMessage variant={kind === 'error' ? 'error' : 'warning'} role={null}>
                {renderDiagnosticList(entries, kind)}
            </StatusMessage>
        );
    }

    // The automatic checks never clear the form error first: one landing
    // after a Publish click would erase the refusal the user is reading, and
    // typing in Code source already clears it.
    async function handleCheckSize() {
        if (!chainId) return;
        const source = code;
        const request = ++sizeRequestRef.current;
        try {
            const res = await messaging.checkContractCodeSize({ chainId, code: source });
            if (sizeRequestRef.current !== request || latestCodeRef.current !== source) return;
            // Only a real byte count is an answer; anything else leaves the
            // form's own UTF-8 count in place.
            if (res && Number.isFinite(res.bytes)) setSizeInfo(res);
        } catch (e) {
            if (sizeRequestRef.current !== request || latestCodeRef.current !== source) return;
            setFormError(userFacingMessage(e, t('screen.DeployContractForm.sizeCheckFailed', {}, "Size check failed.")));
        }
    }

    async function handleSuggestGas(
        height = targetHeight,
        reviewRequest = false,
        reviewDeadline = null,
    ) {
        if (!chainId) return null;
        const source = code;
        const requestRef = reviewRequest ? reviewGasRequestRef : gasRequestRef;
        const request = ++requestRef.current;
        try {
            // sdk.contracts.suggestGasLimit returns { suggested, rationale };
            // pull the scalar out (rendering the object crashed the form).
            const requestResult = messaging.suggestContractGasLimit({
                chainId,
                code: source,
                ...(height !== null ? { targetHeight: height } : {}),
            });
            const res = reviewRequest
                ? await reviewCheck(requestResult, reviewDeadline)
                : await requestResult;
            if (res === REVIEW_CHECK_UNCHECKED) return null;
            if (requestRef.current !== request || latestCodeRef.current !== source
                || targetHeightRef.current !== height) return null;
            const rawSuggested = Number(res?.suggested);
            if (!Number.isSafeInteger(rawSuggested) || rawSuggested <= 0) return null;
            const ceiling = contractCallGasLimitAtHeight(chainId, height);
            const suggested = ceiling === CONTRACT_CALL_GAS_LIMIT
                ? Math.min(rawSuggested, ceiling) : rawSuggested;
            setSuggestedGas(suggested);
            setSuggestedRationale(res.rationale || null);
            // Fill the field unless it holds the user's own value or a
            // resumed run's fixed one.
            if (!gasTypedRef.current && !assembleLockedRef.current) setGasLimit(String(suggested));
            return suggested;
        } catch (e) {
            if (requestRef.current !== request || latestCodeRef.current !== source) return null;
            setFormError(userFacingMessage(e, t('screen.DeployContractForm.gasSuggestionFailed', {}, "Gas suggestion failed.")));
            return null;
        }
    }

    function currentReviewInput() {
        const from = fromAddress ? {
            address: fromAddress.address,
            publicKey: fromAddress.publicKey,
            derivationPath: fromAddress.derivationPath,
            addressId: fromAddress.id,
            source: fromAddress.source,
            signerId: fromAddress.signerId,
        } : null;
        return {
            walletId,
            chainId,
            from,
            code,
            gasLimit,
            constructorParams,
            cooldownBlocks,
            slashDestination,
            feePick: { ...feePick },
            feePerKb,
            nativeFeeFlag: nativeFee.flag,
            plan: plan ? { ...plan } : null,
            resumeId,
        };
    }
    const liveReviewInputRef = useRef(null);
    liveReviewInputRef.current = currentReviewInput();

    function reviewInputStillCurrent(snapshot, allowedSuggestedGas = null) {
        if (!mountedRef.current) return false;
        let current;
        try {
            current = {
                ...liveReviewInputRef.current,
                // The planner is derived from the snapshotted fields and may finish
                // after the tap. Keep the tap's answer; edits to every planner input
                // are compared separately above.
                plan: snapshot.plan,
                advancedOptions: copyAdvancedOptions(armedAdvancedOptions({
                    chainId: liveReviewInputRef.current?.chainId,
                    address: liveReviewInputRef.current?.from?.address,
                })),
            };
        } catch {
            return false;
        }
        if (allowedSuggestedGas !== null && !snapshot.gasTyped
            && current.gasLimit === String(allowedSuggestedGas)) {
            current.gasLimit = snapshot.gasLimit;
        }
        return reviewInputKey(current) === snapshot.inputKey;
    }

    async function reviewHeight(snapshot, deadline) {
        const unknown = { height: null, ownCoin: true };
        if (typeof messaging.getIndexerWatermark !== 'function') return unknown;
        try {
            const res = await reviewCheck(
                messaging.getIndexerWatermark({ chainId: snapshot.chainId }),
                deadline,
            );
            if (res === REVIEW_CHECK_UNCHECKED) return unknown;
            const rawTip = res?.watermark;
            const tip = rawTip === null || rawTip === undefined || rawTip === '' ? NaN : Number(rawTip);
            return Number.isSafeInteger(tip) && tip >= 0
                && tip <= Number.MAX_SAFE_INTEGER - REVIEW_HEIGHT_LOOKAHEAD_BLOCKS
                ? { height: tip + REVIEW_HEIGHT_LOOKAHEAD_BLOCKS, ownCoin: res.ownCoinHeight !== false }
                : unknown;
        } catch {
            return unknown;
        }
    }

    async function reviewGasSuggestion(snapshot, height, deadline) {
        try {
            const res = await reviewCheck(messaging.suggestContractGasLimit({
                chainId: snapshot.chainId,
                code: snapshot.code,
                ...(height !== null ? { targetHeight: height } : {}),
            }), deadline);
            if (res === REVIEW_CHECK_UNCHECKED) return null;
            const rawSuggested = Number(res?.suggested);
            if (!Number.isSafeInteger(rawSuggested) || rawSuggested <= 0) return null;
            const ceiling = contractCallGasLimitAtHeight(snapshot.chainId, height);
            return ceiling === CONTRACT_CALL_GAS_LIMIT
                ? Math.min(rawSuggested, ceiling) : rawSuggested;
        } catch {
            return null;
        }
    }

    async function reviewValidation(snapshot, gas, { height, ownCoin }, deadline) {
        try {
            const res = await reviewCheck(messaging.validateContractCode({
                chainId: snapshot.chainId,
                code: snapshot.code,
                ...(gas ? { gasLimit: gas } : {}),
                ...(height !== null ? { targetHeight: height } : {}),
                ...(ownCoin ? {} : { ownCoinHeight: false }),
            }), deadline);
            if (res === REVIEW_CHECK_UNCHECKED || typeof res?.valid !== 'boolean') return null;
            return res;
        } catch {
            return null;
        }
    }

    /** Ask once whether this address already used up the parts of this source. */
    async function reviewParts(snapshot, savedId) {
        if (typeof messaging.checkDeployParts !== 'function') return null;
        try {
            const answer = await reviewCheck(messaging.checkDeployParts({
                walletId: snapshot.walletId,
                chainId: snapshot.chainId,
                source: snapshot.from.address,
                codeHash: snapshot.plan.codeHash,
                totalChunks: snapshot.plan.totalChunks,
                ...(savedId ? { savedId } : {}),
            }), Date.now() + SCREEN_REQUEST_TIMEOUT_MS);
            return answer === REVIEW_CHECK_UNCHECKED ? { unchecked: true } : answer;
        } catch {
            return { unchecked: true };
        }
    }

    /** The icon in Gas limit: put the suggestion back over a typed value. */
    function handleUseSuggestedGas() {
        if (suggestedGas === null || assembleLocked) return;
        gasTypedRef.current = false;
        setGasLimit(String(suggestedGas));
        setFormError(null);
    }

    async function handleDiscardPending(id) {
        if (toolBusy) return;
        // The record is the only way back to the chunks already paid for, so
        // forgetting it is asked about first.
        const record = resumable.find((r) => r.id === id);
        if (record && sentChunkCount(record) > 0) {
            const { done: sent, total } = publishProgress(record);
            const confirmed = await confirmDialog.confirm({
                title: t('screen.DeployContractForm.discardThisUnfinishedPublish', {}, "Discard this unfinished publish?"),
                message: t('screen.DeployContractForm.transactionsAlreadySentAndPaid', { sent, total }, "{sent} of {total} transactions are already sent and paid for. Discarding forgets them, and publishing this contract again pays for all of them again."),
                confirmLabel: t('screen.DeployContractForm.discard', {}, "Discard"),
                danger: true,
                // The network takes no second publish made of used parts.
                ...(savedPartsAreUsed(record) ? { message: `${publishStopReason('parts-used')} ${sentPartsText(record)}` } : {}),
            });
            if (!confirmed) return;
        }
        setToolBusy(`discard:${id}`);
        try {
            await messaging.clearPendingDeploy({ id });
            setResumable((rows) => rows.filter((x) => x.id !== id));
            if (resumeId === id) setResumeId(null);
        } catch (e) {
            setFormError(userFacingMessage(e, t('screen.DeployContractForm.couldnTDiscardThePendingPublish', {}, "Couldn't discard the pending publish.")));
        } finally {
            setToolBusy(null);
        }
    }

    async function handleReview(event) {
        event.preventDefault();
        if (reviewBusyRef.current) return;
        // Each attempt may reopen the section holding the refusal;
        // failIn names it (From, Contract, Constructor, Staking or the fee).
        setReviewAttempt((n) => n + 1);
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { failIn('fee', feeStop.formError); return; }
        if (!chainId || !fromAddress) {
            failIn('from', t('screen.DeployContractForm.noAddressAvailableToPublishFromOnThis', {}, "No address available to publish from on this network."));
            return;
        }
        if (!code.trim()) {
            failIn('contract', t('screen.DeployContractForm.contractSourceIsRequired', {}, "Contract source is required."));
            return;
        }
        if (codeOverLimit) {
            failIn('contract', t('screen.DeployContractForm.contractSourceIsOverTheLimitShortenIt', { formatBytes: formatBytes(codeBytes), formatBytes2: formatBytes(codeSizeLimit, { limit: true }) }, "Contract source is {formatBytes}, over the {formatBytes2} limit. Shorten it before publishing."));
            return;
        }
        if (validation?.ok === false) {
            failIn('contract', t('screen.DeployContractForm.fixTheCodeErrorShownUnderCodeSource', {}, "Fix the code error shown under Code source before publishing."));
            return;
        }
        if (!/^\d+$/.test(effectiveGasLimit) || !/[1-9]/.test(effectiveGasLimit)) {
            failIn('contract', t('screen.DeployContractForm.gasLimitMustBeAPositiveWholeNumber', {}, "Gas limit must be a positive whole number. Tap \"Use Suggested Gas\" in the field for an estimate."));
            return;
        }
        const initialInput = currentReviewInput();
        try {
            initialInput.advancedOptions = copyAdvancedOptions(armedAdvancedOptions({
                chainId: initialInput.chainId,
                address: initialInput.from?.address,
            }));
        } catch (err) {
            failIn('fee', userFacingMessage(err, t('publishFile.failed', {}, "Publish failed.")));
            return;
        }
        reviewBusyRef.current = true;
        setReviewBusy(true);
        const snapshot = {
            ...initialInput,
            gasTyped: gasTypedRef.current,
            inputKey: reviewInputKey(initialInput),
        };
        let gas = effectiveGasLimit;
        let reviewHeightValue = targetHeight;
        let freshSuggestion = null;
        try {
            const reviewDeadline = Date.now() + SCREEN_REQUEST_TIMEOUT_MS;
            const reviewTip = await reviewHeight(snapshot, reviewDeadline);
            reviewHeightValue = reviewTip.height;
            if (!reviewInputStillCurrent(snapshot)) return;
            if (validationRef.current?.ok === false) {
                failIn('contract', t('screen.DeployContractForm.fixTheCodeErrorShownUnderCodeSource', {}, "Fix the code error shown under Code source before publishing."));
                return;
            }
            freshSuggestion = !snapshot.gasTyped && !assembleLocked
                ? await reviewGasSuggestion(snapshot, reviewHeightValue, reviewDeadline) : null;
            if (!reviewInputStillCurrent(snapshot)) return;
            if (freshSuggestion !== null) {
                gas = String(freshSuggestion);
                setSuggestedGas(freshSuggestion);
                setGasLimit(gas);
            }
            if (!/^\d+$/.test(gas) || !/[1-9]/.test(gas)) {
                failIn('contract', t('screen.DeployContractForm.gasLimitMustBeAPositiveWholeNumber', {}, "Gas limit must be a positive whole number. Tap \"Use Suggested Gas\" in the field for an estimate."));
                return;
            }
            const reviewAnswer = await reviewValidation(
                snapshot, gas, reviewTip, reviewDeadline,
            );
            if (!reviewInputStillCurrent(snapshot, freshSuggestion)) return;
            if (reviewAnswer?.valid === false) {
                const nextValidation = {
                    ok: false,
                    msg: t('screen.DeployContractForm.validationFailed', {}, "Validation failed."),
                    warnings: normalizeValidationDiagnostics(reviewAnswer?.warnings),
                    errors: normalizeValidationDiagnostics(
                        Array.isArray(reviewAnswer?.errors) && reviewAnswer.errors.length > 0
                            ? reviewAnswer.errors : reviewAnswer?.error,
                    ),
                };
                validationRef.current = nextValidation;
                setValidation(nextValidation);
            }
            if (reviewAnswer?.valid === false || validationRef.current?.ok === false) {
                failIn('contract', t('screen.DeployContractForm.fixTheCodeErrorShownUnderCodeSource', {}, "Fix the code error shown under Code source before publishing."));
                return;
            }
        } finally {
            reviewBusyRef.current = false;
            if (mountedRef.current) setReviewBusy(false);
        }
        if (!reviewInputStillCurrent(snapshot, freshSuggestion)) return;
        if (metaAbsent) {
            failIn('contract', t('screen.DeployContractForm.thisContractExportsNoMetaNameAndMeta', { CONTRACT_META_REQUIRED: CONTRACT_META_REQUIRED }, "This contract exports no meta.name and meta.description, so the network would reject the publication ({CONTRACT_META_REQUIRED}) after you paid for it. Add a meta block to the source and try again."));
            return;
        }
        if (cooldownBlocks.trim() !== '') {
            const cooldownText = cooldownBlocks.trim();
            const cb = Number(cooldownText);
            // Digits only: Number() also reads "1e3", "1.0" and "0x10" as whole
            // numbers, and the encoder is handed the text as typed.
            if (!/^\d+$/.test(cooldownText) || !Number.isInteger(cb) || cb < 1 || cb > 100000) {
                failIn('staking', t('screen.DeployContractForm.cooldownBlocksMustBeAnIntegerBetween1', {}, "Cooldown blocks must be an integer between 1 and 100000."));
                return;
            }
        } else if (slashDestination.trim() !== '') {
            failIn('staking', t('screen.DeployContractForm.slashDestinationRequiresACooldownDurationOtherwiseThe', {}, "Slash destination requires a cooldown duration (otherwise the contract isn't stakeable)."));
            return;
        }
        const slashTo = slashDestination.trim();
        if (slashTo && slashTo !== 'BURN' && !isValidAddressForChain(
            slashTo,
            descriptor.coin,
            descriptor.networkKind,
        )) {
            failIn('staking', t('screen.DeployContractForm.slashDestinationMustBeBurnOrAValid', { network: descriptor.displayName || t('send.rbf.thisChain', {}, "this network") }, "Slash destination must be BURN or a valid address for {network}."));
            return;
        }
        const constructorParts = String(constructorParams).split('|').map((part) => part.trim());
        if (constructorParams.trim() && constructorParts.some((part) => part === '')) {
            failIn('constructor', t('screen.DeployContractForm.constructorArgumentsCanTBeBlankBetweenSeparators', {}, "Constructor arguments can't be blank between \"|\" separators."));
            return;
        }
        if (constructorParts.some((part) => part.includes(';'))) {
            failIn('constructor', t('screen.DeployContractForm.constructorArgumentsCanTContain', {}, "Constructor arguments can't contain \";\"."));
            return;
        }
        if (cooldownBlocks.trim() !== '' && constructorParts.filter(Boolean).length > 1) {
            failIn('constructor', t('screen.DeployContractForm.aStakeEnabledContractAcceptsOneConstructorArgument', {}, "A stake-enabled contract accepts one constructor argument. Pack multiple values into one argument or remove the staking settings."));
            return;
        }
        // The deploy's action ends in a repeating constructor-argument field, which
        // the wallet cannot verify once it passes 8192 compiled bytes. Refuse here,
        // before anything is composed or any chunk is paid for.
        if (cooldownBlocks.trim() === '') {
            const tooLarge = variadicSizeMessage(deployActionFit({
                code,
                gasLimit: gas,
                constructorParams: normalizeConstructorParams(constructorParams),
            }), DEPLOY_ARGUMENT_WORDS);
            if (tooLarge) { failIn(constructorParams.trim() ? 'constructor' : 'contract', tooLarge); return; }
        }
        setFormError(null);
        setFormErrorSection(null);
        // The PLAN decides the lane, not just the wallet mode. `openConfirmScreen`
        // composes ONE `{ action: 'DEPLOY' }` and never consults `plan`, so routing
        // a chunked source there attempted a single-shot deploy of a source this
        // very form had just described as "N chunk transactions plus 1 assembling
        // transaction" - and the encoder refused it with "Combined compiled payload
        // (8194 bytes) exceeds maximum (8192)". That left PC-38's chunked lane
        // unreachable from BOTH sides: full mode never entered it, and watcher mode,
        // the only mode that reached `handleSubmit`, is refused inside it by design
        // because the legs must be signed one after another.
        // The review stage is the chunked lane's entry point and already renders
        // SignCredentials in full mode, so a chunked plan goes there instead.
        const reviewedParams = { ...actionParams, GAS_LIMIT: gas };
        const completedSnapshot = {
            ...snapshot,
            actionParams: reviewedParams,
            gasLimit: gas,
            targetHeight: reviewHeightValue,
            feeEstimate: feeEstimate ? { ...feeEstimate } : null,
            protocolFeeQuote: protocolFeeQuote ? { ...protocolFeeQuote } : null,
        };
        if (snapshot.plan?.single === false && !isWatcherMode) {
            const key = JSON.stringify([snapshot.walletId, snapshot.chainId, snapshot.from.address, reviewedParams]);
            if (publishRef.current.key !== key) publishRef.current = { key, id: randomUUID(), approved: false };
            const { id, approved } = publishRef.current;
            completedSnapshot.publishId = id;
            if (approved) completedSnapshot.pricedRunId = id;
            reviewBusyRef.current = true;
            setReviewBusy(true);
            let parts;
            try {
                parts = await reviewParts(snapshot, snapshot.resumeId || (approved ? id : null));
            } finally {
                reviewBusyRef.current = false;
                if (mountedRef.current) setReviewBusy(false);
            }
            if (!reviewInputStillCurrent(snapshot, freshSuggestion)) return;
            if (parts?.code) completedSnapshot.refusal = publishStopReason(parts.code);
            completedSnapshot.partsUnchecked = parts?.unchecked === true;
            if (parts?.code === 'final-part-open') {
                // It can be newer than this page, and the form has to offer its Resume.
                Promise.resolve(messaging.listPendingDeploys?.({ walletId: snapshot.walletId }))
                    .then((rows) => { if (mountedRef.current) setResumable(rows.filter((r) => r.stage !== 'done' && r.chainId === snapshot.chainId)); })
                    .catch(() => {});
            }
        }
        setReviewSnapshot(completedSnapshot);
        // Reviewing again asks again for a price that could not be read.
        if (!protocolFeePending && protocolFeeQuote?.valid !== true && protocolFeeQuote?.valid !== null) {
            setFeeRetryKey((key) => key + 1);
        }
        if (singleEncode && snapshot.plan?.single !== false) { openConfirmScreen(completedSnapshot); return; }
        setStage('review'); // i18n-ignore: internal state identifier
    }

    const { isWatcherMode } = useWalletMode();

    // (§5.6 slice 2): the software path composes ONE PSBT
    // host-side and confirms it on the shared confirm page, hardware
    // included. Watcher mode still branches: it encodes, it
    // never signs.
    const actionConfirm = useActionConfirmFlow({
        messaging,
        walletId,
        // A suggested gas limit fills in by itself, so only a typed one is part of the form's content.
        formKey: JSON.stringify([
            chainId, fromAddress?.id, code, gasTypedRef.current ? gasLimit : '', constructorParams,
            cooldownBlocks, slashDestination, feePick, nativeFee.flag, resumeId,
        ]),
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
        software: 'deployAction',
        hardware: 'deployActionHw',
    });

    // Compose + tamper-check + pre-flight all run HOST-side; Approve signs the
    // byte-identical prebuilt PSBT. Reject is a calm no-op back to the form.
    async function openConfirmScreen(snapshot) {
        const {
            walletId: reviewedWalletId,
            chainId: reviewedChainId,
            from,
            actionParams: reviewedParams,
        } = snapshot;
        const advanced = snapshot.advancedOptions || {};
        const { change, ...advancedSpend } = advanced;
        const encoderOpts = {
            payFeeInNativeCoin: snapshot.nativeFeeFlag,
            ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
            ...advancedSpend,
        };
        const composeRequest = {
            walletId: reviewedWalletId,
            chainId: reviewedChainId,
            from,
            actionData: { action: 'DEPLOY', params: reviewedParams },
            encoderOpts,
            ...(change ? { change } : {}),
        };
        setSubmitError(null);
        try {
            const res = await actionConfirm.run({
                chainId: reviewedChainId,
                from,
                actionData: { action: 'DEPLOY', params: reviewedParams },
                // The fee mode must reach COMPOSE, not just submit: the
                // FEE_DESTINATION output has to be inside the PSBT the user
                // approves and the tamper check verifies.
                encoderOpts,
                compose: () => messaging.composeForConfirm(composeRequest),
                onApprove: (prebuiltPsbt) => submitConfirmed({
                    walletId: reviewedWalletId,
                    chainId: reviewedChainId,
                    from,
                    params: reviewedParams,
                    payFeeInNativeCoin: snapshot.nativeFeeFlag,
                    ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
                    prebuiltPsbt,
                }),
            });
            setResult(res);
            setPassword('');
            setStage('done'); // i18n-ignore: internal state identifier
        } catch (err) {
            if (isUserRejection(err)) { setReviewSnapshot(null); return; }
            setFormError(submitFailureMessage(err, {
                chainId: reviewedChainId,
                coinTicker,
                mandatory: nativeFee.mandatory,
                contractFeePaidInNativeCoin: snapshot.nativeFeeFlag === true,
                action: 'DEPLOY',
                multipartPublish: snapshot.plan?.single === false,
                fallback: userFacingMessage(err, t('publishFile.failed', {}, "Publish failed.")),
            }));
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (stage === 'submitting' || submitInFlightRef.current) return;
        if (!isWatcherMode && !isHwSource && (!signerReady && password.length === 0)) return;
        if (!isWatcherMode && isHwSource && hwStatus !== 'available') return;
        submitInFlightRef.current = true;
        setStage('submitting'); // i18n-ignore: internal state identifier
        setSubmitError(null);
        try {
            const snapshot = reviewSnapshot;
            if (!snapshot) throw new Error(t(
                'screen.DeployContractForm.publishReviewIsNoLongerAvailable',
                {},
                'Publish review is no longer available. Go back and tap Publish Contract again.',
            ));
            const base = {
                walletId: snapshot.walletId,
                chainId: snapshot.chainId,
                from: snapshot.from,
                params: snapshot.actionParams,
                payFeeInNativeCoin: snapshot.nativeFeeFlag,
                ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
            };
            let res;
            // PC-38: a source past one action's capacity deploys as N chunk
            // carriers plus an assembling DEPLOY. The legs are sequential by
            // consensus (each carrier must be indexed, at a lower action_index,
            // before the assembler runs), so this lane cannot be an encode-only
            // build: watcher mode is refused rather than half-served.
            if (snapshot.plan && snapshot.plan.single === false) {
                if (isWatcherMode) {
                    throw new Error(
                        t('screen.DeployContractForm.thisContractNeedsChunkTransactionsPlusAnAssembling', { totalChunks: snapshot.plan.totalChunks }, "This contract needs {totalChunks} chunk transactions plus an assembling one, each signed only after the previous is confirmed. A wallet that signs on another phone can't complete that sequence; publish it from the wallet holding the key."),
                    );
                }
                // No total, no signature: the run gets the limit the review shows.
                if (!multipartTotal) throw new Error(t('extension.sign.protocolFeeUnavailable'));
                const chunkedBase = {
                    walletId: snapshot.walletId,
                    chainId: snapshot.chainId,
                    from: base.from,
                    code: snapshot.code,
                    gasLimit: snapshot.actionParams.GAS_LIMIT,
                    // No name is passed: the flow labels the run with the
                    // contract's own `meta.name`, read off the same source.
                    constructorParams: snapshot.constructorParams.trim() || undefined,
                    cooldownBlocks: snapshot.cooldownBlocks.trim() || undefined,
                    slashDestination: snapshot.slashDestination.trim() || undefined,
                    // Every leg of a chunked run is its own priced DEPLOY, so the
                    // flag rides the whole run rather than the assembler alone.
                    payFeeInNativeCoin: snapshot.nativeFeeFlag,
                    approvedNativeFeeSats: multipartTotal.limitFeeSatsExact,
                    approvedXchainFee: multipartTotal.limitXchainFee,
                    ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
                    ...(snapshot.advancedOptions || {}),
                    ...(snapshot.resumeId ? { resumeId: snapshot.resumeId } : { publishId: snapshot.publishId }),
                };
                if (!snapshot.resumeId) publishRef.current.approved = true;
                setChunkProgress({ done: 0, total: snapshot.plan.totalChunks, phase: 'chunking' });
                res = isHwSource
                    ? await messaging.deployChunkedHw({ ...chunkedBase, signerId: snapshot.from.signerId })
                    : await messaging.deployChunked({ ...chunkedBase, password });
                setChunkProgress(null);
                letGoOfRun();
                publishRef.current = { key: '', id: '', approved: false };
            } else if (isWatcherMode) {
                res = await messaging.buildActionPsbtRequest({
                    walletId: snapshot.walletId,
                    chainId: snapshot.chainId,
                    from: base.from,
                    actionData: { action: 'DEPLOY', params: snapshot.actionParams },
                    // The watcher lane builds the PSBT the signer wallet will
                    // sign blind, so the fee output has to be in it here.
                    encoderOpts: {
                        payFeeInNativeCoin: snapshot.nativeFeeFlag,
                        ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
                    },
                });
            } else if (isHwSource) {
                res = await messaging.deployActionHw({ ...base, signerId: snapshot.from.signerId });
            } else {
                res = await messaging.deployAction({ ...base, password });
            }
            setResult(res);
            setPassword('');
            setStage('done'); // i18n-ignore: internal state identifier
        } catch (err) {
            // Back on the hardware sign page returns to this review with no
            // error. Chunks signed before it stay paid for, so the resume
            // list below is still refreshed.
            const signBack = isHwSignBack(err);
            const isBadPassword = err?.name === 'InvalidPasswordError';
            setNetworkRefused(isNetworkRefusal(err));
            setPasswordRefused(isBadPassword);
            const stopped = err?.name === 'DeployStoppedError';
            const final = stopped && FINAL_DEPLOY_STOPS.includes(err.code);
            const alreadyRunning = stopped && err.code === 'already-running';
            const lastPartOpen = stopped && err.code === 'final-part-open';
            // Another run of this code decides what comes next, so this review ends too.
            let reviewOver = final || alreadyRunning || lastPartOpen;
            // The network's own verdict on the publish, given before the next part was signed.
            const refusedReason = !stopped && isNetworkRefusal(err) ? contractRefusalReason(err) : '';
            const refusedForGood = refusedReason !== '' && !actionRefusalCanChange(invalidDetailFromMessage(err));
            // The one saved publish Approve may finish: its own.
            const runId = reviewedRun && (reviewedRun.resumeId || reviewedRun.publishId);
            let failure = isBadPassword
                ? t('composeMessage.incorrectPassword', {}, "Incorrect password.")
                : stopped
                    ? publishStopReason(err.code)
                : submitFailureMessage(err, {
                    chainId,
                    coinTicker,
                    mandatory: nativeFee.mandatory,
                    contractFeePaidInNativeCoin: nativeFee.payFeeInNativeCoin,
                    action: 'DEPLOY',
                    multipartPublish: plan?.single === false,
                    fallback: userFacingMessage(err, t('publishFile.failed', {}, "Publish failed.")),
                });
            setChunkProgress(null);
            // PC-38: a failed chunked run leaves its record behind on purpose -
            // the chunks already on chain are paid for, so re-list so the resume
            // banner can offer to finish rather than restart.
            if (typeof messaging.listPendingDeploys === 'function' && !alreadyRunning) {
                const formShowsRun = !reviewedRun || (reviewedRun.walletId === walletId && reviewedRun.chainId === chainId);
                await messaging.listPendingDeploys({ walletId: reviewedRun ? reviewedRun.walletId : walletId })
                    .then((rows) => {
                        if (formShowsRun) setResumable((rows || []).filter((r) => r.stage !== 'done' && r.chainId === chainId));
                        const run = runId && rows.find((r) => r.stage !== 'done' && r.id === runId);
                        const chunksSent = run ? sentChunkCount(run) : 0;
                        const progress = () => {
                            const { done, total } = publishProgress(run);
                            return t('screen.DeployContractForm.unfinishedPublishProgress', { done, total });
                        };
                        if (lastPartOpen) return;
                        // Skip a lone chunk the network refused: it is counted before it is sent.
                        if (stopped) {
                            // A source the network will refuse is not worth finishing.
                            failure = chunksSent > 0 && isResumableDeploy(run) && err.code !== 'contract-refused-soon'
                                ? `${failure} ${progress()}`
                                : fullBlockText(run, reviewedCoinTicker, reviewedFeeFlag) || `${failure} ${sentPartsText(run)}`;
                        } else if (!contractBlockLimitMessage(err)
                            && chunksSent > (/^BroadcastFailed/.test(err?.name) ? 1 : 0)
                            && !isBadPassword && err?.name !== 'PanicModeActiveError') {
                            if (refusedForGood) {
                                reviewOver = true;
                                failure = `${refusedReason} ${sentPartsText(run)}`;
                            } else if (isResumableDeploy(run)) {
                                failure = `${refusedReason || checkActivityFirst()} ${progress()}`;
                            }
                        }
                        // Approve finishes this saved publish; it never starts a second one.
                        if (run && isResumableDeploy(run)) {
                            if (formShowsRun) {
                                setResumeId(run.id);
                                setResumeFieldsFrom(run.id);
                            }
                            setReviewSnapshot((shown) => (shown ? { ...shown, resumeId: run.id } : shown));
                            setFeeRetryKey((key) => key + 1);
                        }
                    })
                    .catch(() => {
                        // Not listed, so the page cannot say which parts were sent, and the
                        // publish is priced and approved as what it may be: a saved one.
                        if (!runId || reviewOver) return;
                        if (err?.name === 'NativeFeeForfeitError' || isTrackerCatchingUp(err)) {
                            failure = refusedReason || checkActivityFirst();
                        }
                        reviewOver = refusedForGood;
                        setReviewSnapshot((shown) => (shown ? { ...shown, pricedRunId: runId } : shown));
                        setFeeRetryKey((key) => key + 1);
                    });
            }
            if (reviewOver) setReviewSnapshot((shown) => (shown ? { ...shown, refusal: failure, refusedWhileRunning: alreadyRunning } : shown));
            setSubmitError(signBack || reviewOver ? null : failure);
            setStage('review'); // i18n-ignore: internal state identifier
            if (isBadPassword && !isWatcherMode && !isHwSource) {
                passwordRef.current?.focus();
                passwordRef.current?.select();
            }
        } finally {
            submitInFlightRef.current = false;
        }
    }

    /**
     * Ask again whether the other run of this code still goes on. Only this review's
     * own saved publish is continued here; another one is resumed from the form.
     * A saved publish the other run finished is shown as published, with nothing sent.
     */
    async function checkRunAgain() {
        const shown = reviewSnapshot;
        if (runCheckRef.current) return;
        runCheckRef.current = true;
        const parts = await reviewParts(shown, shown.resumeId || null);
        let finished = null;
        let unread = typeof parts?.running !== 'boolean';
        if (parts?.running === false && !parts.code && shown.resumeId) {
            try {
                const rows = await reviewCheck(
                    messaging.listPendingDeploys({ walletId: shown.walletId }), Date.now() + SCREEN_REQUEST_TIMEOUT_MS,
                );
                finished = rows.find((r) => r.id === shown.resumeId && r.stage === 'done');
            } catch {
                unread = true;
            }
        }
        runCheckRef.current = false;
        if (!mountedRef.current || shownReviewRef.current !== shown) return;
        if (unread || parts.running) {
            const refusal = unread
                ? t('screen.ConfirmModal.couldNotCompleteRequest', undefined, "Couldn't complete this request. Try again.")
                : publishStopReason('already-running');
            setReviewSnapshot({ ...shown, refusal });
        } else if (finished) {
            letGoOfRun();
            publishRef.current = { key: '', id: '', approved: false };
            setResult({ txid: finished.deployTxid, nothingSent: true });
            setPassword('');
            setStage('done'); // i18n-ignore: internal state identifier
        } else if (parts.code) {
            setReviewSnapshot({ ...shown, refusal: publishStopReason(parts.code), refusedWhileRunning: false });
        } else if (shown.resumeId) {
            setReviewSnapshot({ ...shown, refusal: null, refusedWhileRunning: false });
            setFeeRetryKey((key) => key + 1);
        } else {
            Promise.resolve(messaging.listPendingDeploys?.({ walletId: shown.walletId }))
                .then((rows) => { if (mountedRef.current) setResumable(rows.filter((r) => r.stage !== 'done' && r.chainId === shown.chainId)); })
                .catch(() => {});
            setReviewSnapshot(null);
            setStage('form'); // i18n-ignore: internal state identifier
        }
    }

    /**
     * Put a resumed deploy's phase-2 fields back on screen.
     *
     * The flow assembles from `record.assembleParams`, so the form must show the
     * same values or the review screen describes a different transaction than
     * the one being signed. Tolerant of an older record with no stored params:
     * it leaves the fields alone rather than clearing them.
     */
    function restoreAssembleFields(assembleParams) {
        if (!assembleParams || typeof assembleParams !== 'object') return;
        setSuggestedGas(null);
        setSuggestedRationale(null);
        // Every field is set, a blank for one the record does not carry, so the
        // form shows exactly the plan the run will assemble and nothing typed
        // before Resume survives beside it.
        setGasLimit(assembleParams.GAS_LIMIT ? String(assembleParams.GAS_LIMIT) : '');
        // The run's own gas counts as typed: a suggestion never replaces it.
        gasTypedRef.current = Boolean(assembleParams.GAS_LIMIT);
        const ctor = assembleParams.CONSTRUCTOR_PARAMS;
        // v2 stores the REST field as an array, v3 as a single value; the
        // form collects both as one pipe-delimited string.
        setConstructorParams(ctor === undefined || ctor === null ? '' : (Array.isArray(ctor) ? ctor.join('|') : String(ctor)));
        setCooldownBlocks(assembleParams.COOLDOWN_BLOCKS ? String(assembleParams.COOLDOWN_BLOCKS) : '');
        // The form's convention is that a BLANK destination means BURN, and the
        // wire params spell BURN out, so map it back rather than typing the
        // literal into a field whose placeholder already means it.
        setSlashDestination(assembleParams.SLASH_DESTINATION && String(assembleParams.SLASH_DESTINATION) !== 'BURN'
            ? String(assembleParams.SLASH_DESTINATION) : '');
    }

    function handleBuildAnother() {
        setResult(null);
        setSubmitError(null);
        setReviewSnapshot(null);
        setStage('form'); // i18n-ignore: internal state identifier
    }

    const header = (
        <PageHeader
            nested={stage === 'review' || stage === 'submitting'}
            onBack={stage === 'review'
                ? () => { setSubmitError(null); setReviewSnapshot(null); setStage('form'); } // i18n-ignore: internal state identifier
                : onBack}
            backDisabled={stage === 'submitting'}
            title={stage === 'review' || stage === 'submitting'
                    ? t('publishFile.titleReview', {}, "Review Publish")
                    : t('screen.DeployContractForm.publishContract', {}, "Publish Contract")}
        />
    );
    // The review always opens at its top instead of inheriting how far the
    // form was scrolled; the form keeps its own position for Back.
    const wrap = (children) => (
        <Screen variant={variant} header={header} restoreScroll={!(stage === 'review' || stage === 'submitting')}>
            {children}
        </Screen>
    );

    if (loadError) {
        return wrap(
            <ListPage>
                <StatusMessage variant="error">{loadError}</StatusMessage>
            </ListPage>,
        );
    }
    if (!addressesByChain) {
        return wrap(<ListPage><p>{t('execute.loadingAddresses', {}, "Loading addresses…")}</p></ListPage>);
    }

    if (stage === 'done' && result) {
        const txid = result?.txid || result?.tx_hash;
        // A queued result is SIGNED and not broadcast. The confirm
        // pipeline resolves that case rather than throwing, so without this
        // branch the done screen below reports it as a completed action.
        if (result?.queued) return wrap(<ListPage><ResultScreen state="signed-not-broadcast" onDone={onBack} unsaved={result.unsaved} /></ListPage>);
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
        return wrap(
            <ListPage>
                <p className={styles.summary}>{result?.nothingSent
                    ? t('screen.DeployContractForm.contractPublished', {}, "Contract published.")
                    : t('screen.DeployContractForm.contractPublishedTheTransactionWasBroadcastTheNetwork', {}, "Contract published. The transaction was broadcast; the network will record it shortly.")}</p>
                <dl className={styles.detailsList}>
                    <dt className={styles.detailsLabel}>{t('send.txid', {}, "Transaction ID")}</dt>
                    <dd className={styles.detailsValue}>{String(txid || t('screen.DeployContractForm.nA', {}, "N/A"))}</dd>
                    {metaName ? (
                        <>
                            <dt className={styles.detailsLabel}>{t('execute.contract', {}, "Contract")}</dt>
                            <dd className={styles.detailsValue}>
                                {metaName}{metaVersion ? t('screen.DeployContractForm.v', { metaVersion: metaVersion }, " v{metaVersion}") : ''}
                            </dd>
                        </>
                    ) : null}
                </dl>
                <div className={styles.actions}>
                    <Button variant="success" icon={<Icon.CheckIcon />} onClick={onBack}>{t('common.done', undefined, 'Done')}</Button>
                </div>
            </ListPage>,
        );
    }

    if (stage === 'review' || stage === 'submitting') {
        const reviewedPlan = reviewSnapshot ? reviewSnapshot.plan : plan;
        const reviewedChainId = reviewSnapshot?.chainId || chainId;
        const reviewedFrom = reviewSnapshot?.from || fromAddress;
        const reviewedCode = reviewSnapshot?.code ?? code;
        const reviewedFeeEstimate = reviewSnapshot ? reviewSnapshot.feeEstimate : feeEstimate;
        // Parts differ in size, so only their own bytes can price them.
        const networkEstimate = reviewedPlan?.single === false ? publishNetworkFee({
            payloadBytes: multipartTotal?.payloadBytes,
            paidInCoin: Boolean(reviewedFeeFlag),
            from: reviewedFrom,
            descriptor: chainRegistry.get(reviewedChainId),
            feeEstimate: reviewedFeeEstimate,
        }) : reviewedFeeEstimate;
        // No amount, no Approve: say why the total is missing instead.
        const refusedSource = multipartReview ? deployRefusalKind(protocolFeeQuote) : null;
        const refusedPublish = multipartReview && !reviewSnapshot?.resumeId && !reviewSnapshot?.pricedRunId
            && feeQuoteIsDefiniteRefusal(protocolFeeQuote, { payFeeInNativeCoin: reviewedFeeFlag })
            ? contractQuoteFailureMessage(new NativeFeeForfeitError({ reason: 'invalid', quote: protocolFeeQuote })) : '';
        const feeStop = reviewSnapshot?.refusal
            || (multipartReview && !isWatcherMode && stage === 'review' && !protocolFeePending && !multipartTotal
                ? (refusedSource ? publishStopReason(refusedSource) : refusedPublish || t('extension.sign.protocolFeeUnavailable'))
                : null);
        const constructorValue = confirmedActionParams.CONSTRUCTOR_PARAMS
            ? (Array.isArray(confirmedActionParams.CONSTRUCTOR_PARAMS)
                ? confirmedActionParams.CONSTRUCTOR_PARAMS.map((value) => revealHiddenText(value)).join(', ')
                : revealHiddenText(confirmedActionParams.CONSTRUCTOR_PARAMS))
            : '';
        return (
            <ConfirmActionModal
                phase={stage === 'submitting' ? 'signing' : 'ready'}
                composed={legacyComposed}
                report={multipartReviewReport}
                reportLoading={multipartReview && stage === 'review' && protocolFeePending}
                refusal={feeStop}
                refusalFirst
                acknowledged={NO_ACKNOWLEDGMENTS}
                onAcknowledge={() => {}}
                canApprove={stage === 'review'}
                onApprove={() => handleSubmit({ preventDefault() {} })}
                // Another try can clear a price that was not read, and a run that has ended since.
                onApproveBlocked={(reason) => {
                    if (reason === 'refusal' && reviewSnapshot?.refusedWhileRunning) { checkRunAgain(); return; }
                    if (reason === 'refusal' && !reviewSnapshot?.refusal && !refusedSource && !refusedPublish) setFeeRetryKey((key) => key + 1);
                }}
                onReject={() => { setReviewSnapshot(null); setStage('form'); setSubmitError(null); }} // i18n-ignore: internal state identifier
                decoded={legacyDecoded}
                chainLabel={chainRegistry.get(reviewedChainId)?.displayName || reviewedChainId}
                screenVariant={variant}
                error={submitError}
                networkRefused={networkRefused}
                sourceAddress={reviewedFrom?.address}
                nativeTicker={reviewedCoinTicker}
                credentialsReady={isWatcherMode || (isHwSource
                    ? hwStatus === 'available'
                    : (signerReady || password.length > 0))}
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
                                submitError={passwordRefused ? submitError : null}
                                disabled={stage === 'submitting'}
                                getSignerStatus={messaging.getSignerStatus}
                            />
                        )}
                        {chunkProgress ? (
                            <p className={styles.summary} role="status">{t('screen.DeployContractForm.publishing', {}, "Publishing")} {chunkProgress.total} {t('screen.DeployContractForm.chunkTransactionsThenTheAssemblingOneEachWaits', {}, "chunk transactions, then the assembling one. Each waits for confirmation before the next is signed. Leave the wallet open; if interrupted, you can resume without paying again for chunks already sent.")}</p>
                        ) : null}
                        {chunkProgress && indexerWaitMessage(indexerWait) ? (
                            <p className={styles.summary} role="status" data-testid="deploy-indexer-wait">
                                {indexerWaitMessage(indexerWait)}
                            </p>
                        ) : null}
                    </>
                )}
                summary={{
                    verb: t('components.confirmSummary.verbDeployContract'),
                    direction: 'none',
                    chainId: reviewedChainId,
                    address: reviewedFrom?.address,
                    facts: [
                        { label: t('walletDetails.name', {}, "Name"), value: metaName || t('screen.DeployContractForm.unnamedContract', {}, "Unnamed contract") },
                        ...(metaVersion ? [{ label: t('settings.about.version', {}, "Version"), value: metaVersion }] : []),
                        { label: t('screen.DeployContractForm.code', {}, "Code"), value: formatBytes(new Blob([reviewedCode]).size) },
                        { label: t('screen.DeployContractForm.gasLimit', {}, "Gas limit"), value: confirmedActionParams.GAS_LIMIT },
                        ...(constructorValue ? [{ label: t('screen.DeployContractForm.constructor', {}, "Constructor"), value: constructorValue }] : []),
                        ...(confirmedActionParams.COOLDOWN_BLOCKS ? [
                            { label: t('screen.DeployContractForm.cooldown', {}, "Cooldown"), value: t('screen.DeployContractForm.blockCount', { count: confirmedActionParams.COOLDOWN_BLOCKS }, "{count} blocks") },
                            { label: t('screen.DeployContractForm.slashToLabel', {}, "Slash to"), value: confirmedActionParams.SLASH_DESTINATION },
                        ] : []),
                        ...(reviewedPlan && reviewedPlan.single === false && !nothingLeft ? [{
                            label: t('batch.transactionsLabel', {}, "Transactions"),
                            value: t('screen.DeployContractForm.chunkTransactionCount', { totalChunks: reviewedPlan.totalChunks }, "{totalChunks} chunks and 1 assembling transaction"),
                            wrap: true,
                        }] : []),
                    ],
                    ...(!reviewedFeeFlag && quotedProtocolFee.known ? {
                        protocolFee: {
                            amount: quotedProtocolFee.free ? '0' : String(quotedProtocolFee.amount ?? ''),
                            ticker: 'XCHAIN',
                        },
                    } : {}),
                }}
                networkFee={nothingLeft ? { amount: '0', ticker: reviewedCoinTicker } : networkEstimate?.coinAmount ? {
                    amount: trimAmountTail(String(networkEstimate.coinAmount)), ticker: reviewedCoinTicker, estimate: true, wrap: true,
                } : null}
            />
        );
    }

    // confirm page, rendered in place of the form (the overlay modal
    // didn't fit small/mobile viewports); form state stays intact behind it.
    if (actionConfirm.open) {
        const reviewedChainId = reviewSnapshot?.chainId || chainId;
        const reviewedFrom = reviewSnapshot?.from || fromAddress;
        const reviewedDescriptor = chainRegistry.get(reviewedChainId);
        const reviewedFeeEstimate = reviewSnapshot ? reviewSnapshot.feeEstimate : feeEstimate;
        return (
            <ActionConfirmScreen
                confirmAction={actionConfirm.confirmAction}
                summary={{
                    verb: t('components.confirmSummary.verbDeployContract'),
                    direction: 'none',
                    chainId: reviewedChainId,
                    address: reviewedFrom?.address,
                }}
                screenVariant={variant}
                chainLabel={reviewedDescriptor ? <ChainBadge descriptor={reviewedDescriptor} size="sm" /> : null}
                feeEstimate={reviewedFeeEstimate}
                feeText={reviewedFeeEstimate?.coinAmount
                    ? t('screen.DelegateVoteForm.networkFee', { coinAmount: reviewedFeeEstimate.coinAmount, coinTicker: coinTicker }, "Network fee: {coinAmount} {coinTicker}").trim()
                    : undefined}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hintClassName={styles.hint}
                // Hardware swaps the password field for the device block
                // and gates Approve on the device being available (§5.1).
                hwSource={isHwSource ? reviewedFrom : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                chainId={reviewedChainId}
                getSignerStatus={messaging.getSignerStatus}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress', {}, "From Address")}
                walletId={walletId}
                chainId={chainId}
                onChainChange={setChainId}
                onPick={(a) => {
                    const run = resumable.find((r) => r.id === resumeId);
                    if (a.address !== (run?.sourceAddress || fromAddress?.address)) letGoOfRun();
                    setFromAddressId(a.id);
                    setSourcePickerOpen(false);
                }}
                onBack={() => setSourcePickerOpen(false)}
            />
        );
    }

    // Reveal keys and closed summaries of the standard sections.
    const sectionErrorKey = (section) => (formError && formErrorSection === section && reviewAttempt > 0 ? reviewAttempt : 0);
    const contractSummary = joinSummary(
        metaName || (code.trim() ? t('screen.DeployContractForm.customSource', {}, "Custom source") : t('screen.DeployContractForm.noSourceYet', {}, "No source yet")),
        effectiveGasLimit ? t('screen.DeployContractForm.gas', { effectiveGasLimit: effectiveGasLimit }, "gas {effectiveGasLimit}") : null,
    );
    const stakingSummary = cooldownBlocks.trim()
        ? joinSummary(t('screen.DeployContractForm.blocksCooldown', { trim: cooldownBlocks.trim() }, "{trim} blocks cooldown"), t('screen.DeployContractForm.slashTo', { bURN: slashDestination.trim() || 'BURN' }, "slash to {bURN}"))
        : t('createWallet.extraPassphraseOff', {}, "Off");
    const chainRecords = addressesByChain && chainId ? (addressesByChain[chainId] || []) : null;

    return wrap(
        <>
        <FormFrame
            demoGuard={demoGuard}
            label={t('walletMenu.row.publishContract', {}, "Publish contract")}
            onSubmit={handleReview}
            status={[
                formError ? <StatusMessage key="form" variant="error">{formError}</StatusMessage> : null,
                // PC-38: resume an interrupted chunked deploy. Those chunks are
                // already on chain and already paid for; restarting re-pays.
                resumable.length > 0 ? (
                    <StatusMessage key="resume" variant="warning" role={null}>
                        {resumable.map((r) => {
                            // Count a chunk as SENT on its txid, not only on
                            // its action_index. The index is written after the
                            // indexer answers; the txid at broadcast. Counting
                            // indexes alone made the banner read "0 of 2" over a
                            // run whose first chunk was on chain and paid for -
                            // measured live - which is the one number a user reads
                            // to decide between finishing and starting over.
                            // "Sent" rather than "on chain" because a broadcast that
                            // never confirmed is still only sent; the resumed run
                            // re-checks each one against the chain and re-sends
                            // whatever is genuinely missing.
                            const { done, total } = publishProgress(r);
                            const failed = r.stage === 'failed';
                            const reason = r.failureCode || failed ? publishStopReason(r.failureCode) : null;
                            return (
                                <div key={r.id}>
                                    {!failed && reason ? <p>{reason}</p> : null}
                                    <p>{failed ? fullBlockText(r, coinTicker, nativeFee.mandatory) || `${reason} ${sentPartsText(r)}` : r.name
                                        ? t('screen.DeployContractForm.unfinishedNamedPublishProgress', { name: r.name, done, total }, "Unfinished publish of \"{name}\": {done} of {total} transactions have already been sent. Finishing costs only the remaining ones; starting over pays for all of them again.")
                                        : t('screen.DeployContractForm.unfinishedPublishProgress', { done, total }, "Unfinished publish: {done} of {total} transactions have already been sent. Finishing costs only the remaining ones; starting over pays for all of them again.")}
                                    </p>
                                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                        {!failed ? <Button
                                            type="button"
                                            variant="secondary"
                                            onClick={() => {
                                                setCode(r.code);
                                                setResumeId(r.id);
                                                // Only the address that started it can finish it.
                                                const starter = (addressesByChain[chainId] || [])
                                                    .find((a) => a.address === r.sourceAddress);
                                                if (starter) setFromAddressId(starter.id);
                                                setValidation(null);
                                                setSizeInfo(null);
                                                // Restore the rest of the plan, not just the
                                                // source. The flow assembles phase 2 from the
                                                // record, so leaving these fields blank would show a
                                                // review screen that disagrees with the transaction
                                                // about to be signed - measured: the gas field came
                                                // back empty against an original 50000. `assembleParams`
                                                // is the record's copy of exactly these values.
                                                restoreAssembleFields(r.assembleParams);
                                                setResumeFieldsFrom(r.assembleParams && typeof r.assembleParams === 'object' ? r.id : null);
                                            }}
                                        >{t('screen.DeployContractForm.resumePublishing', {}, 'Resume Publishing')}</Button> : null}
                                        <Button
                                            type="button"
                                            variant="danger"
                                            onClick={() => handleDiscardPending(r.id)}
                                            loading={toolBusy === `discard:${r.id}`}
                                            disabled={toolBusy !== null}
                                        >{t('screen.DeployContractForm.discard', {}, 'Discard')}</Button>
                                    </div>
                                </div>
                            );
                        })}
                    </StatusMessage>
                ) : null,
            ]}
            action={(
                <FormAction
                    icon={<Icon.UploadIcon />}
                    loading={reviewBusy || actionConfirm.composing}
                    disabled={reviewBusy || actionConfirm.composing}
                >{t('screen.DeployContractForm.publishContract', {}, 'Publish Contract')}</FormAction>
            )}
            from={(
                <FromSection
                    {...formSections.bind('from')}
                    chainId={chainId}
                    chainIds={deployChainsWithAddresses.length ? deployChainsWithAddresses : (chainId ? [chainId] : [])}
                    chainRegistry={chainRegistry}
                    onNetworkChange={setChainId}
                    networkHelp={t('screen.DeployContractForm.theChainTheContractIsPublishedOnThe', {}, "The chain the contract is published on. The From address, the publishing fee and the network fee are on this network.")}
                    address={fromAddress?.address || null}
                    addressLabel={t('execute.caller', {}, "From")}
                    addressHelp={t('screen.DeployContractForm.theAddressThatPublishesTheContractPaysThe', {}, "The address that publishes the contract, pays the network and publishing fees, and becomes its owner.")}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t('send.source.choose', {}, "Choose source address")}
                    revealKey={sectionErrorKey('from')}
                    // Only once this network's addresses are known to be
                    // empty, so the moment before the source resolves does not
                    // open From for good.
                    missing={chainRecords && chainRecords.length === 0 ? (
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
                    revealKey={sectionErrorKey('fee')}
                    fees={{
                        quote: protocolFeeQuote,
                        pending: protocolFeePending,
                        children: <NativeFeeToggle {...nativeFee.toggleProps} coinTicker={coinTicker} unverified />,
                    }}
                />
            )}
        >
            {/* The main section holds the contract itself: its
                identity, templates, source, the helper tools and their
                results, and the gas limit. */}
            <FormSection
                id="contract"
                title={t('execute.contract', {}, "Contract")}
                icon={Icon.ContractIcon}
                {...formSections.bind('contract')}
                revealKey={sectionErrorKey('contract')}
                summary={contractSummary}
            >

            {/* Contract identity, READ-ONLY, off the source below. Nothing is
                rendered when the installed SDK or this shell cannot answer:
                showing an empty "Name" row would read as "this contract has no
                name", which is a different and possibly false claim. */}
            {metaRead && metaRead.status === 'present' ? (
                <dl className={styles.detailsList} aria-label={t('screen.DeployContractForm.contractIdentity', {}, "Contract identity")}>
                    <dt className={styles.detailsLabel}>{t('settings.notifications.soundName', {}, "Name")}</dt>
                    <dd className={styles.detailsValue}>{metaName || t('screen.DeployContractForm.notAStringLiteral', {}, "(not a string literal)")}</dd>
                    {metaVersion ? (
                        <>
                            <dt className={styles.detailsLabel}>{t('settings.about.version', {}, "Version")}</dt>
                            <dd className={styles.detailsValue}>{metaVersion}</dd>
                        </>
                    ) : null}
                    {metaDescription ? (
                        <>
                            <dt className={styles.detailsLabel}>{t('issue.section.description', {}, "Description")}</dt>
                            <dd className={styles.detailsValue}>{metaDescription}</dd>
                        </>
                    ) : null}
                </dl>
            ) : null}
            {/* A computed name ('Escrow ' + xchain.getBlockHeight()) is legal
                and the chain evaluates it at deploy, so this advises rather
                than refusing: the wallet cannot show a value it cannot read. */}
            {metaRead && metaRead.status === 'undecidable' ? (
                <p className={styles.hint}>{t('screen.DeployContractForm.thisContractSNameIsComputedRatherThan', {}, "This contract's name is computed rather than written out, so it can only be read once the network evaluates it during publishing.")}</p>
            ) : null}
            {metaAbsent ? (
                <FieldNote variant="error">{t('screen.DeployContractForm.thisContractExportsNoNameOrDescriptionThe', {}, "This contract exports no name or description. The network rejects publication without them, so add a meta block to the source before publishing.")}</FieldNote>
            ) : null}


            {/* PC-38: the SDK ships audited scaffolds; the wallet had no path to them. */}
            {templates && (templates.templates?.length || templates.patterns?.length) ? (
                <div style={{ marginBottom: '0.75rem' }}>
                    <p className={styles.detailsLabel}>{t('screen.DeployContractForm.startFromAnAuditedTemplate', {}, "Start from an audited template")}{' '}
                        <InfoTip aria={t('screen.DeployContractForm.aboutTemplates', {}, "About templates")} label={t('screen.DeployContractForm.loadingATemplateReplacesTheCodeSourceBelow', {}, "Loading a template replaces the code source below. Review and customize it before publishing.")} />
                    </p>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        {/* i18n-ignore: template names are SDK-provided data */}
                        {[...(templates.templates || []), ...(templates.patterns || [])].map((templateName) => cloneElement(
                            <Button
                                key={templateName}
                                type="button"
                                variant="ghost"
                                // A template name is data; the label lookup would
                                // give "validation" a check icon as if it were chosen,
                                // so every template carries the contract icon.
                                icon={<Icon.ContractIcon />}
                                onClick={() => handleUseTemplate(templateName)}
                                loading={toolBusy === `template:${templateName}`}
                                disabled={toolBusy !== null}
                            >
                                {t}
                            </Button>,
                            { children: templateName },
                        ))}
                    </div>
                </div>
            ) : null}

            <Textarea
                label={t('screen.DeployContractForm.codeSource', {}, "Code source")}
                help={t('screen.DeployContractForm.theContractSJavascriptSourceItMustExport', {}, "The contract's JavaScript source. It must export a name and description, and is published exactly as written.")}
                ref={codeRef}
                value={code}
                onChange={(e) => {
                    setCode(e.target.value);
                    letGoOfRun();
                    setSuggestedGas(null);
                    setSuggestedRationale(null);
                    setValidation(null);
                    setSizeInfo(null);
                    validationRequestRef.current += 1;
                    sizeRequestRef.current += 1;
                    gasRequestRef.current += 1;
                    setFormError(null);
                }}
                // The source size against the limit, at the header's trailing
                // edge like the memo's character count.
                counter={code ? `${formatBytes(codeBytes)} / ${formatBytes(codeSizeLimit, { limit: true })}` : undefined}
                rows={10}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                wrap="off"
                placeholder={t('screen.DeployContractForm.javascriptContractSource', {}, "// JavaScript contract source…")}
                className={contractStyles.codeSource}
            />

            {renderCodeStatus()}
            {validation ? renderDiagnostics(validation.warnings, t('screen.DeployContractForm.warning', {}, "warning")) : null}

            {/* PC-38: how many transactions this deploy actually costs. */}
            {planError ? (
                <FieldNote variant="error">{planError}</FieldNote>
            ) : plan && plan.single ? (
                <p className={styles.summary}>{t('screen.DeployContractForm.fitsInASingleTransaction', {}, "Fits in a single transaction.")}</p>
            ) : plan ? (
                <FieldNote variant="warning" role={null}>
                    {t('screen.DeployContractForm.tooLargeForOneTransactionPublishingRequiresChunk', { totalChunks: plan.totalChunks, totalChunks2: plan.totalChunks + 1 }, "Too large for one transaction: publishing requires {totalChunks} chunk transactions plus 1 assembling transaction ({totalChunks2} total, each paying its own network fee). They are signed one at a time, and each must confirm before the next is built, so keep the wallet open until it finishes. If it's interrupted you can resume without re-paying for the chunks already sent.")}
                </FieldNote>
            ) : null}

            {/* PC-38: the run is host-side and does not stream per-leg events
                back here, so this states what is happening WITHOUT claiming a
                live count it cannot know (a frozen "0 of N" would read as a
                stall). Per-leg progress is recorded in the pendingDeploy
                record, which is what the resume banner reads. */}
            {suggestedGas !== null ? (
                <p className={styles.summary}>{t('screen.DeployContractForm.suggestedGasLimit', {}, "Suggested gas limit:")} {suggestedGas}
                    {/* Compare what submit will send (trimmed field, else the
                        suggestion), the same fallback handleReview uses. */}
                    {(String(gasLimit).trim() || String(suggestedGas)) === String(suggestedGas)
                        ? t('screen.DeployContractForm.applied', {}, " (applied)")
                        : t('screen.DeployContractForm.notAppliedYourGasLimitIsUsed', {}, " (not applied: your gas limit is used)")}
                    {/* The SDK's rationale is a raw count dump ("… 1 indexed
                        for, charged 2x/iteration …"); restate it in plain
                        counts, keeping the raw string when the shape moves
                        upstream. */}
                    {suggestedRationale ? t('screen.DeployContractForm.copy4', { suggestedRationale: humanizeGasRationale(suggestedRationale) || suggestedRationale }, " ({suggestedRationale})") : ''}
                </p>
            ) : null}

            <Input
                label={t('screen.DeployContractForm.gasLimit', {}, "Gas limit")}
                help={gasLimitHelp}
                hint={assembleLocked ? RESUME_FIELD_HINT : undefined}
                disabled={assembleLocked}
                inputMode="numeric"
                value={gasLimit}
                onChange={(e) => {
                    gasTypedRef.current = e.target.value.trim() !== '';
                    setGasLimit(e.target.value);
                    setFormError(null);
                }}
                fieldAction={(
                    <FieldIconButton
                        icon={<Icon.RefreshIcon />}
                        label={t('screen.DeployContractForm.useSuggestedGas', {}, "Use Suggested Gas")}
                        onClick={handleUseSuggestedGas}
                        disabled={suggestedGas === null}
                        lockedReason={assembleLocked ? RESUME_FIELD_HINT : undefined}
                    />
                )}
                autoComplete="off"
            />
            </FormSection>

            {/* Constructor arguments and the staking settings are optional
                closed sections; the sections carry the Optional tags. */}
            <FormSection
                id="constructor"
                title={t('screen.DeployContractForm.constructor', {}, "Constructor")}
                icon={Icon.PencilIcon}
                optional
                {...formSections.bind('constructor')}
                revealKey={sectionErrorKey('constructor')}
                summary={constructorParams.trim() || t('send.advanced.none', {}, "None")}
            >
            <Input
                label={t('screen.DeployContractForm.constructorParams', {}, "Constructor params")}
                help={t('screen.DeployContractForm.valuesPassedToTheContractWhenItS', {}, "Values passed to the contract when it's created. Separate them with |.")}
                hint={assembleLocked ? RESUME_FIELD_HINT : undefined}
                disabled={assembleLocked}
                value={constructorParams}
                onChange={(e) => { setConstructorParams(e.target.value); setFormError(null); }}
                className={contractStyles.monospaceInput}
                autoComplete="off"
            />
            </FormSection>

            <FormSection
                id="staking"
                title={t('walletMenu.row.staking', {}, "Staking")}
                icon={Icon.StakeIcon}
                optional
                {...formSections.bind('staking')}
                revealKey={sectionErrorKey('staking')}
                summary={stakingSummary}
            >
            <Input
                label={t('screen.DeployContractForm.cooldownBlocks', {}, "Cooldown blocks")}
                help={t('screen.DeployContractForm.enablesContractStakingAndSetsTheBlocksBetween', {}, "Enables contract staking and sets the blocks between unstaking and token release. Leave blank to disable staking.")}
                hint={assembleLocked ? RESUME_FIELD_HINT : t('screen.DeployContractForm.cooldownBlockRange', {}, "1–100000 blocks.")}
                disabled={assembleLocked}
                inputMode="numeric"
                value={cooldownBlocks}
                onChange={(e) => setCooldownBlocks(e.target.value)}
                autoComplete="off"
            />

            <Input
                label={t('screen.DeployContractForm.slashDestination', {}, "Slash destination")}
                help={t('screen.DeployContractForm.addressThatReceivesSlashedTokensEnterBurnOr', {}, "Address that receives slashed tokens. Enter BURN or leave blank to destroy them. Can't change after deployment.")}
                hint={assembleLocked ? RESUME_FIELD_HINT : undefined}
                disabled={assembleLocked}
                value={slashDestination}
                onChange={(e) => setSlashDestination(e.target.value)}
                className={contractStyles.monospaceInput}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
            />
            </FormSection>
        </FormFrame>
        {confirmDialog.request ? (
            <ConfirmModal
                {...confirmDialog.request}
                onConfirm={confirmDialog.onConfirm}
                onCancel={confirmDialog.onCancel}
            />
        ) : null}
        </>,
    );
}
