// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AddressText,
    Button,
    CopyButton,
    Icon,
    NetworkField,
    NoticeList,
    PageHeader,
    Screen,
    Select,
    StatusMessage,
    FormPage,
} from '@xchain-wallet/core/ui';
import { defaultRegistry } from '../../registry/index.js';
import { formatNativeBaseUnits, tickerForDescriptor } from '../../registry/coinTicker.js';
import { protocolCoinTickerFor } from '../../registry/nativeFee.js';
import { isTrackerCatchingUp } from '../../sdk/encoderErrorCode.js';
import { parseSendCsv, mergeDuplicates, paymentsCsv } from '../../flows/largeMultiSend/parseSendCsv.js';
import { reviewSendList, sendListPage } from '../../flows/largeMultiSend/reviewSendList.js';
import { jobConfirmSummary } from '../../flows/largeMultiSend/jobConfirmSummary.js';
import { jobProgressView, resumeBannerJob } from '../../flows/largeMultiSend/jobProgressView.js';
import { sendListBalances } from '../../flows/largeMultiSend/sendListBalances.js';
import { filterChainIdsByActiveNetwork } from '../../flows/effectiveNetwork.js';
import { COINS_HELD_NAME } from '../../flows/inputLiveness.js';
import {
    customFeeReviewStop,
    displayRateToPerByte,
    estimateNativeSendFeeTiers,
    fetchNativeSendFeeTiers,
    perByteRateToDisplay,
    resolveFeeUnit,
    settingsCustomToDisplayRate,
} from '../../flows/feeEstimate.js';
import { resolveFeeConfig } from '../../schemas/settings.js';
import { preferredSourceId } from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/largeMultiSend.js';
import '../../i18n/locales/en/firstPaint.js';
import '../../i18n/locales/en/onboarding.js';
import '../../i18n/locales/en/send.js';
import { FileField } from '../components/FileField.jsx';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { useDropZone } from '../hooks/useDropZone.js';
import { useFeeFiat } from '../hooks/useFeeFiat.js';
import { useLargeMultiSend } from '../hooks/useLargeMultiSend.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { useReachability } from '../hooks/useReachability.js';
import { useSettings } from '../hooks/useSettings.js';
import { screenVariantFor, useMessaging } from '../useMessaging.js';
import { checkMessage, LargeMultiSendJobPanel } from './LargeMultiSendJobPanel.jsx';
import { ActionList, ActionListItem } from '../components/ActionList.jsx';
import { ConfirmStandard } from '../components/ConfirmStandard.jsx';
import { FeeSection } from '../components/formStandard/FeeSection.jsx';
import { FormAction } from '../components/formStandard/FormAction.jsx';
import { ListFilterMenu } from '../components/ListFilterMenu.jsx';
import { TickerIcon } from '../components/TickerIcon.jsx';
import { formatWithThousands, sumDecimalStrings } from '../utils/amountFormat.js';
import { downloadText } from '../utils/contactsFileSave.js';
import { trackerCatchingUpMessage } from '../utils/userFacingMessage.js';
import styles from './LargeMultiSend.module.css';

const PAGE_SIZE = 100;
const DEFAULT_FEE_RATE = 1;
const FEE_QUOTE_TIMEOUT_MS = 10_000;
const FEE_SETTINGS_TIMEOUT_MS = 10_000;
const SEND_ESTIMATE_TIMEOUT_MS = 30_000;
const CONTINUE_REASON_KEYS = Object.freeze({
    estimateLoading: 'screen.LargeMultiSend.estimateLoading',
    estimateUnavailable: 'screen.LargeMultiSend.estimateUnavailable',
    feeQuoteLoading: 'screen.LargeMultiSend.feeQuoteLoading',
    feeQuoteUnavailable: 'screen.LargeMultiSend.feeQuoteUnavailable',
    feeRateInvalid: 'screen.LargeMultiSend.feeRateInvalid',
    feeUnavailable: 'screen.LargeMultiSend.feeUnavailable',
    fileLoading: 'screen.LargeMultiSend.fileLoading',
    nothingToSend: 'screen.LargeMultiSend.nothingToSend',
    settingsLoading: 'screen.LargeMultiSend.settingsLoading',
    settingsUnavailable: 'screen.LargeMultiSend.settingsUnavailable',
});
export const BALANCE_RETRY_DELAYS_MS = Object.freeze([5_000, 10_000, 20_000, 30_000]);
export const BALANCE_RETRY_INTERVAL_MS = 60_000;
// Fit a 200k-row airdrop list; other drop zones keep the 2 MB default.
const LARGE_SEND_MAX_BYTES = 16 * 1024 * 1024;
const registry = defaultRegistry();

const CONTINUE_FIELDS = Object.freeze(['settings', 'quote', 'estimate', 'fee']);
const CONTINUE_FAILURE_PRIORITY = Object.freeze(['estimate', 'fee', 'settings', 'quote']);
const CONTINUE_MESSAGES = Object.freeze({
    settings: Object.freeze({ loading: 'settingsLoading', failed: 'settingsUnavailable' }),
    quote: Object.freeze({ loading: 'feeQuoteLoading', failed: 'feeQuoteUnavailable' }),
    estimate: Object.freeze({ loading: 'estimateLoading', failed: 'estimateUnavailable' }),
    fee: Object.freeze({ loading: 'estimateLoading', failed: 'feeRateInvalid' }),
});

export function largeMultiSendContinueDecision({
    settings,
    quote,
    estimate,
    fee,
    review = 'ready',
}) {
    if (review === 'empty') {
        return { action: 'fix', reason: 'nothingToSend', retry: [] };
    }
    if (review === 'fileLoading') {
        return { action: 'wait', reason: 'fileLoading', retry: [] };
    }
    if (review === 'blocked') return { action: 'fix', reason: null, retry: [] };
    const state = { settings, quote, estimate, fee };
    const failed = CONTINUE_FAILURE_PRIORITY.find((field) => state[field] === 'failed');
    const loading = CONTINUE_FIELDS.find((field) => state[field] === 'loading');
    const retry = CONTINUE_FIELDS.filter((field) => (
        field !== 'fee' && state[field] === 'failed'
    ));
    const action = estimate === 'failed' || settings === 'failed'
        ? 'retry'
        : fee === 'failed'
            ? 'fix'
            : loading ? 'wait' : 'confirm';
    return {
        action,
        reason: failed
            ? CONTINUE_MESSAGES[failed].failed
            : loading ? CONTINUE_MESSAGES[loading].loading : null,
        retry,
    };
}

export function largeMultiSendEstimateTimeout(rowCount) {
    const rows = Number.isFinite(Number(rowCount)) ? Math.max(0, Math.ceil(Number(rowCount))) : 0;
    return SEND_ESTIMATE_TIMEOUT_MS + Math.ceil(rows / 2_000) * 1_000;
}

function boundedRead(read, timeoutMs) {
    let timeoutId;
    return Promise.race([
        Promise.resolve().then(read).then(
            (value) => ({ status: 'ready', value }),
            () => ({ status: 'failed', value: null }),
        ),
        new Promise((resolve) => {
            timeoutId = setTimeout(() => resolve({ status: 'failed', value: null }), timeoutMs);
        }),
    ]).finally(() => clearTimeout(timeoutId));
}

// Map each chain with an address to its active address, the Large Send source.
function sourcesByChain(byChain, activeByChain) {
    const sources = {};
    for (const [chainId, addresses] of Object.entries(byChain || {})) {
        if (!Array.isArray(addresses)) continue;
        const id = preferredSourceId(addresses, activeByChain?.[chainId]);
        const address = (addresses.find((entry) => id && entry.id === id) || addresses[0])?.address;
        if (address) sources[chainId] = address;
    }
    return sources;
}

// Open on the last-used chain of the active network, else that network's first chain.
function defaultSourceChain(sources, settings) {
    const chainIds = Object.keys(sources);
    const onNetwork = filterChainIdsByActiveNetwork(chainIds, settings, registry);
    const candidates = Object.fromEntries((onNetwork.length ? onNetwork : chainIds).map((id) => [id, [sources[id]]]));
    return pickDefaultChainId(candidates, { settings }) || chainIds[0] || '';
}

const requestedJobByWallet = new Map();

function formatCount(value) {
    return formatWithThousands(Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0);
}
function formatAmount(value) {
    return formatWithThousands(String(value ?? '0').trim());
}

function sameListJob(jobs, chainId, comparisonIds) {
    if (!Array.isArray(jobs) || !chainId || !Array.isArray(comparisonIds)) return null;
    const wanted = new Set(comparisonIds);
    if (wanted.size === 0) return null;
    return jobs.find((job) => (
        job?.chainId === chainId
        && Array.isArray(job.listComparisonIds)
        && job.listComparisonIds.some((id) => wanted.has(id))
    )) ?? null;
}

function optionsFromBalances(balances, divisibilityByTick, nativeTick) {
    return Object.keys(balances || {}).map((tick) => ({
        tick,
        displayName: tick,
        balance: balances[tick],
        divisibility: Number.isInteger(divisibilityByTick?.[tick])
            ? divisibilityByTick[tick]
            : 8,
        isCoin: tick === nativeTick,
    }));
}

function tierAtRate(tiers, mode, chainId, ratePerByte) {
    if (!tiers || !mode || !Number.isFinite(ratePerByte) || ratePerByte < 1) return tiers;
    const unit = tiers.unit || resolveFeeUnit(registry.get(chainId));
    return {
        ...tiers,
        [mode]: {
            ...(tiers[mode] || {}),
            rateValue: perByteRateToDisplay(unit, ratePerByte),
            unit,
            coinAmount: '',
            source: 'user',
        },
    };
}

function selectedPerByteRate(feePick, tiers, chainId) {
    const unit = tiers?.unit || (chainId ? resolveFeeUnit(registry.get(chainId)) : null);
    const shown = feePick?.mode === 'custom'
        ? Number(feePick.customRate)
        : Number(tiers?.[feePick?.mode || 'normal']?.rateValue);
    if (!unit || !Number.isFinite(shown)) return null;
    // Drop float noise from the display-unit conversion before rounding up.
    const rate = Math.ceil(Number(displayRateToPerByte(unit, shown).toFixed(6)));
    return Number.isSafeInteger(rate) && rate >= 1 ? rate : null;
}

function safeFallbackRate(tiers, chainId) {
    const floor = selectedPerByteRate({ mode: 'custom', customRate: tiers?.minimumRate }, tiers, chainId);
    return Math.max(DEFAULT_FEE_RATE, floor || DEFAULT_FEE_RATE);
}

function orderedFeeTiers(tiers, chainId) {
    if (!tiers) return tiers;
    let floor = safeFallbackRate(tiers, chainId);
    let next = tiers;
    for (const mode of ['low', 'normal', 'fast']) {
        const rate = selectedPerByteRate({ mode }, next, chainId);
        floor = Math.max(floor, rate || floor);
        if (rate !== floor) next = tierAtRate(next, mode, chainId, floor);
    }
    return next;
}

function relayFloorTiers(tiers, chainId, fallback = false) {
    if (!tiers) return tiers;
    const floor = safeFallbackRate(tiers, chainId);
    const next = ['low', 'normal', 'fast'].reduce(
        (next, mode) => {
            const floored = tierAtRate(next, mode, chainId, floor);
            return {
                ...floored,
                [mode]: { ...floored[mode], etaMinutes: undefined },
            };
        },
        tiers,
    );
    return { ...next, fallback };
}

function totalFeeToDisplayRate(totalFee, vsize, unit) {
    if (!Number.isFinite(totalFee) || totalFee < 0 || !Number.isFinite(vsize) || vsize <= 0) return null;
    const raw = unit && /\/kB$/.test(unit)
        ? (totalFee * 1000) / vsize
        : (totalFee * 1e8) / vsize;
    const perByte = unit && /\/kB$/.test(unit) ? raw * 1e5 : raw;
    const rounded = Math.ceil(perByte);
    const rate = unit && /\/kB$/.test(unit)
        ? Number((rounded / 1e5).toFixed(8))
        : rounded;
    return Number.isFinite(rate) ? rate : null;
}

function payableRows(parsed, review) {
    if (!parsed || !review || review.feeLine?.over) return [];
    const affordable = new Set(review.lines.filter(({ over }) => !over).map(({ tick }) => tick));
    return parsed.rows.filter((row) => affordable.has(row.tick));
}

function peopleFromRows(rows) {
    const byAddress = new Map();
    for (const row of rows) {
        let person = byAddress.get(row.address);
        if (!person) {
            person = { address: row.address, search: row.address.toLocaleLowerCase(), payments: new Map() };
            byAddress.set(row.address, person);
        }
        person.payments.set(
            row.tick,
            sumDecimalStrings([person.payments.get(row.tick), row.amount]),
        );
    }
    return [...byAddress.values()].map((person) => ({
        address: person.address,
        search: person.search,
        payments: [...person.payments].map(([tick, amount]) => ({ tick, amount })),
    }));
}

function invalidReason(row) {
    switch (row.code) {
        case 'COLUMN_COUNT':
            return t('screen.LargeMultiSend.invalid.columnCount', { found: row.values?.found });
        case 'TOKEN_REQUIRED':
            return t('screen.LargeMultiSend.invalid.tokenRequired');
        case 'ADDRESS_WRONG_NETWORK':
            return t('screen.LargeMultiSend.invalid.wrongNetwork');
        case 'ADDRESS_INVALID':
            return t('screen.LargeMultiSend.invalid.addressInvalid');
        case 'AMOUNT_REQUIRED':
            return t('screen.LargeMultiSend.invalid.amountRequired');
        case 'AMOUNT_SHAPE':
            return t('screen.LargeMultiSend.invalid.amountShape');
        case 'AMOUNT_ZERO':
            return t('screen.LargeMultiSend.invalid.amountZero');
        case 'DIVISIBILITY_UNKNOWN':
            return t('screen.LargeMultiSend.invalid.divisibilityUnknown', { tick: row.values?.tick });
        case 'AMOUNT_PRECISION':
            return t('screen.LargeMultiSend.invalid.amountPrecision', {
                tick: row.values?.tick,
                divisibility: row.values?.divisibility,
            });
        default:
            return row.reason;
    }
}

const JOB_GROUP_TITLES = {
    own: 'screen.LargeMultiSend.groupTitle.own',
    paid: 'screen.LargeMultiSend.groupTitle.paid',
    coming: 'screen.LargeMultiSend.groupTitle.coming',
    unclear: 'screen.LargeMultiSend.group.unclear',
    unpaid: 'screen.LargeMultiSend.groupTitle.unpaid',
    leftOut: 'screen.LargeMultiSend.transactionState.leftOut',
};

function errorStatus(error) {
    if (!error) return null;
    const text = typeof error === 'string' ? error
        : isTrackerCatchingUp(error) ? trackerCatchingUpMessage()
            : error.name === 'RuntimeConnectionError' || error.name === COINS_HELD_NAME
                ? error.message : t('screen.LargeMultiSend.error.request');
    return <StatusMessage variant="error">{text}</StatusMessage>;
}

function ResumeBanner({ job, busy, onOpen }) {
    if (!job) return null;
    let message = job.running
        ? t('screen.LargeMultiSend.sendingGroup', {
            group: formatCount(job.batchNumber),
            count: formatCount(job.batchCount),
        })
        : t('screen.LargeMultiSend.resumeMessage', {
            batch: formatCount(job.batchNumber),
            count: formatCount(job.batchCount),
        });
    if (job.onlyChecks) message = checkMessage(job, !job.running);
    if (job.batchCount === 0) message = t('screen.LargeMultiSend.stopReason.unknown');
    return (
        <StatusMessage
            variant="warning"
            title={t('screen.LargeMultiSend.resumeTitle')}
            action={{
                label: t('screen.LargeMultiSend.openJob'),
                icon: <Icon.ArrowRightIcon />,
                onAction: onOpen,
                disabled: busy,
            }}
        >
            {message}
        </StatusMessage>
    );
}

export function LargeMultiSendResumeBanner({ walletId, onOpen }) {
    const jobs = useLargeMultiSend(walletId);
    const unfinished = resumeBannerJob(jobs.unfinished);
    if (!unfinished) return null;
    return (
        <ResumeBanner
            job={unfinished}
            busy={jobs.busy}
            onOpen={() => {
                requestedJobByWallet.set(walletId, unfinished.jobId);
                onOpen?.();
            }}
        />
    );
}

function UnpaidListActions({ rows }) {
    const csv = useMemo(() => paymentsCsv(rows), [rows]);
    return (
        <div className={styles.jobActions}>
            <CopyButton value={csv} label={t('screen.LargeMultiSend.copyList')} appearance="secondary" />
            <Button
                type="button"
                variant="secondary"
                icon={<Icon.SaveIcon />}
                onClick={() => downloadText('large-send-not-paid.csv', csv, 'text/csv;charset=utf-8')}
            >
                {t('screen.LargeMultiSend.saveList')}
            </Button>
        </div>
    );
}

function PeoplePage({ people, showToken, query }) {
    const [page, setPage] = useState(1);
    const filtered = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase();
        return needle ? people.filter((person) => person.search.includes(needle)) : people;
    }, [people, query]);
    useEffect(() => setPage(1), [query]);
    const shown = sendListPage(filtered, page, PAGE_SIZE);
    return (
        <div className={styles.peoplePage}>
            {shown.rows.length > 0 ? (
                <div id="large-send-people-list" className={styles.peopleCard} role="list" aria-label={t('screen.LargeMultiSend.peopleList')}>
                    {shown.rows.map((person) => (
                        <div className={styles.person} role="listitem" key={person.address}>
                            <AddressText address={person.address} />
                            <span className={styles.personAmounts}>
                                {person.payments.map(({ tick, amount }) => (
                                    <span key={tick}>
                                        {formatAmount(amount)}{showToken ? ` ${tick}` : ''}
                                    </span>
                                ))}
                            </span>
                        </div>
                    ))}
                </div>
            ) : <p className={styles.noPeople} role="status">{t('screen.LargeMultiSend.noPeople')}</p>}
            {shown.pageCount > 1 ? (
                <nav className={styles.pagination} aria-label={t('screen.LargeMultiSend.pages')}>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        icon={<Icon.BackIcon />}
                        disabled={shown.page === 1}
                        onClick={() => setPage(shown.page - 1)}
                    >
                        {t('screen.LargeMultiSend.previous')}
                    </Button>
                    <span>{t('screen.LargeMultiSend.pageCount', {
                        page: formatCount(shown.page),
                        count: formatCount(shown.pageCount),
                    })}</span>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        icon={<Icon.ArrowRightIcon />}
                        disabled={shown.page === shown.pageCount}
                        onClick={() => setPage(shown.page + 1)}
                    >
                        {t('onboarding.carousel.next')}
                    </Button>
                </nav>
            ) : null}
        </div>
    );
}

/**
 * Large-list Send: choose a token for two-column CSV files, review the list,
 * confirm once, then follow the resumable host job.
 */
export function LargeMultiSend({
    walletId,
    accountId,
    onBack,
    onDone,
    chainId: chainIdProp = '',
    from: fromProp = '',
    initialFromAddress = '',
    balances: balancesProp = null,
    divisibilityByTick: divisibilityProp = null,
    nativeTick: nativeTickProp = '',
    tokenOptions: tokenOptionsProp = null,
    initialFeeRate = null,
}) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    const online = useOnlineStatus();
    const { overall: reachabilityOverall } = useReachability({});
    const jobs = useLargeMultiSend(walletId);
    const { settings } = useSettings();
    const [stage, setStage] = useState('upload');
    const [jobGroup, setJobGroup] = useState(null);
    const [configuration, setConfiguration] = useState(null);
    const [sources, setSources] = useState(null);
    const [sourceChainId, setSourceChainId] = useState('');
    const [loadError, setLoadError] = useState(null);
    const [balanceLoadState, setBalanceLoadState] = useState('idle');
    const [fileError, setFileError] = useState(null);
    const [fileName, setFileName] = useState('');
    const [fileSnapshot, setFileSnapshot] = useState(null);
    const [selectedTick, setSelectedTick] = useState('');
    const [mergedParsed, setMergedParsed] = useState(null);
    const [feePick, setFeePick] = useState({ mode: 'normal' });
    const [feeTiers, setFeeTiers] = useState(null);
    const [feeQuoteState, setFeeQuoteState] = useState('idle');
    const [feeSettingsState, setFeeSettingsState] = useState('idle');
    const [feeSourceAttempt, setFeeSourceAttempt] = useState(0);
    const [estimate, setEstimate] = useState(null);
    const [estimateFeeRate, setEstimateFeeRate] = useState(null);
    const [estimateState, setEstimateState] = useState('idle');
    const [estimateAttempt, setEstimateAttempt] = useState(0);
    const [jobVsize, setJobVsize] = useState(null);
    const [refusalTick, setRefusalTick] = useState(0);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [endOpen, setEndOpen] = useState(false);
    const [peopleQuery, setPeopleQuery] = useState('');
    const startRef = useRef(false);
    const fileRevisionRef = useRef(0);
    const sourceChainIdRef = useRef('');
    const balanceSourceRef = useRef('');
    const feeRateSettledRef = useRef(initialFeeRate !== null);
    const feeChoiceTouchedRef = useRef(false);
    const pendingFeeSourceRef = useRef(null);
    const lastValidFeeRateRef = useRef(null);
    const refusalRef = useRef(null);
    // A stored job without a fee rate asks for one before it goes on.
    const ratelessJob = stage === 'job' && jobs.job?.needsFeeRate && jobs.job.chainId ? jobs.job : null;
    const ratelessJobId = ratelessJob?.jobId ?? null;
    const ratelessRows = ratelessJob?.batches?.reduce((sum, batch) => sum + (batch?.rowCount ?? 0), 0) ?? 0;
    const feeChainId = ratelessJob?.chainId ?? sourceChainId;
    const pickedFeeRate = selectedPerByteRate(feePick, feeTiers, feeChainId);
    const customFeePendingSize = feePick.mode === 'custom'
        && Number.isFinite(Number(feePick.customFee))
        && Number(feePick.customFee) > 0
        && jobVsize === null;
    const feeRate = customFeePendingSize ? null : pickedFeeRate;
    const feeRateValid = feeRate !== null;
    if (feeRateValid) lastValidFeeRateRef.current = feeRate;
    const measurementRate = lastValidFeeRateRef.current
        ?? selectedPerByteRate({ mode: 'normal' }, feeTiers, feeChainId)
        ?? safeFallbackRate(feeTiers, feeChainId);
    const estimateRequestRate = feeRate ?? (customFeePendingSize ? measurementRate : null);
    sourceChainIdRef.current = sourceChainId;
    const parseInputKey = fileSnapshot && configuration && selectedTick
        ? JSON.stringify([
            fileSnapshot.revision,
            configuration.chainId,
            configuration.from,
            selectedTick,
            configuration.divisibilityByTick,
        ])
        : '';
    const reparsed = useMemo(() => (parseInputKey ? parseSendCsv(fileSnapshot.content, {
        chain: registry.get(configuration.chainId),
        defaultTick: selectedTick,
        divisibilityByTick: configuration.divisibilityByTick,
    }) : null), [configuration, fileSnapshot, parseInputKey, selectedTick]);
    const parsed = mergedParsed?.key === parseInputKey ? mergedParsed.value : reparsed;

    // This is the single invalidation boundary for everything derived from the
    // retained file and the chain, source address or token used to parse it.
    useEffect(() => {
        startRef.current = false;
        setMergedParsed(null);
        setEstimate(null);
        setEstimateFeeRate(null);
        setEstimateState('idle');
        setEstimateAttempt(0);
        setJobVsize(null);
        setConfirmOpen(false);
        setPeopleQuery('');
    }, [parseInputKey]);

    // Load every chain the wallet holds an address on, and pick the opening chain.
    useEffect(() => {
        let cancelled = false;
        setLoadError(null);
        const fixedFrom = fromProp || initialFromAddress;
        if (chainIdProp && fixedFrom) {
            setSources({ [chainIdProp]: fixedFrom });
            setSourceChainId(chainIdProp);
            return () => { cancelled = true; };
        }
        Promise.all([
            Promise.resolve().then(() => messaging.getAddressesByChain(walletId, accountId)),
            // A failed read stops the load, so a send never opens on another address.
            typeof messaging.getActiveAddresses === 'function'
                ? Promise.resolve().then(() => messaging.getActiveAddresses(walletId, accountId))
                : null,
            typeof messaging.getSettings === 'function'
                ? Promise.resolve().then(() => messaging.getSettings()).catch(() => null)
                : null,
        ])
            .then(([byChain, activeByChain, settings]) => {
                const found = sourcesByChain(byChain, activeByChain);
                const next = chainIdProp
                    ? (found[chainIdProp] || fixedFrom ? { [chainIdProp]: fixedFrom || found[chainIdProp] } : {})
                    : found;
                const chainId = chainIdProp
                    || (next[sourceChainIdRef.current] ? sourceChainIdRef.current : defaultSourceChain(next, settings));
                if (!chainId || !next[chainId]) throw new Error('missing source'); // i18n-ignore: internal error the catch below replaces
                if (cancelled) return;
                setSources(next);
                setSourceChainId(chainId);
            })
            .catch(() => {
                if (!cancelled) setLoadError(t('screen.LargeMultiSend.error.load'));
            });
        return () => { cancelled = true; };
    }, [accountId, chainIdProp, fromProp, initialFromAddress, messaging, walletId]);

    // Load the chosen chain's balances and token choices from its own address.
    useEffect(() => {
        let cancelled = false;
        let retryTimer = null;
        let finishRetry = null;
        const from = sources?.[sourceChainId];
        if (!sourceChainId || !from) return undefined;
        const sourceKey = `${sourceChainId}\n${from}`;
        if (balanceSourceRef.current && balanceSourceRef.current !== sourceKey) {
            startRef.current = false;
            setStage('upload');
            setEstimate(null);
            setEstimateFeeRate(null);
            setEstimateState('idle');
            setJobVsize(null);
            setConfirmOpen(false);
            setFileError(null);
        }
        balanceSourceRef.current = sourceKey;
        const waitToRetry = (delay) => new Promise((resolve) => {
            finishRetry = () => {
                retryTimer = null;
                finishRetry = null;
                resolve();
            };
            retryTimer = setTimeout(finishRetry, delay);
        });
        const publishConfiguration = (chainId, balanceInfo, state = 'ready') => {
            const tokenOptions = tokenOptionsProp || balanceInfo.tokenOptions;
            setConfiguration({ chainId, from, ...balanceInfo, tokenOptions });
            setSelectedTick((current) => (tokenOptions.some(
                (option) => option.tick === current,
            ) ? current : tokenOptions[0]?.tick || ''));
            setBalanceLoadState(state);
            setLoadError(null);
        };
        const useConfiguration = async (chainId) => {
            if (balancesProp) {
                const nativeTick = nativeTickProp || tickerForDescriptor(registry.get(chainId));
                const divisibilityByTick = divisibilityProp || {};
                const balanceInfo = {
                    balances: balancesProp,
                    divisibilityByTick,
                    nativeTick,
                    tokenOptions: tokenOptionsProp
                        || optionsFromBalances(balancesProp, divisibilityByTick, nativeTick),
                };
                if (cancelled) return;
                publishConfiguration(chainId, balanceInfo);
                return;
            }

            for (let attempt = 0; ; attempt += 1) {
                if (cancelled) return;
                let balanceInfo = null;
                let sdkBalances = null;
                try {
                    sdkBalances = await messaging.getAddressBalances(chainId, from);
                    balanceInfo = sendListBalances(sdkBalances);
                } catch {
                    // The same bounded schedule handles a rejected read and an
                    // SDK answer that marks one half unavailable.
                }
                if (cancelled) return;
                if (balanceInfo?.unavailable.length === 0) {
                    publishConfiguration(chainId, balanceInfo);
                    return;
                }
                const retryScheduleUsed = attempt >= BALANCE_RETRY_DELAYS_MS.length;
                const onlyTokensUnavailable = balanceInfo?.unavailable.length === 1
                    && balanceInfo.unavailable[0] === 'tokens';
                if (retryScheduleUsed && onlyTokensUnavailable) {
                    const usableAnswer = sendListBalances({
                        ...sdkBalances,
                        unavailable: sdkBalances.unavailable.filter((part) => part !== 'tokens'),
                    });
                    publishConfiguration(chainId, usableAnswer, 'tokens-unavailable');
                    return;
                }
                setBalanceLoadState('retrying');
                await waitToRetry(
                    BALANCE_RETRY_DELAYS_MS[attempt] ?? BALANCE_RETRY_INTERVAL_MS,
                );
            }
        };

        setLoadError(null);
        setBalanceLoadState('idle');
        setConfiguration(null);
        useConfiguration(sourceChainId).catch(() => {
            if (!cancelled) setLoadError(t('screen.LargeMultiSend.error.load'));
        });
        return () => {
            cancelled = true;
            if (retryTimer !== null) clearTimeout(retryTimer);
            finishRetry?.();
        };
    }, [balancesProp, divisibilityProp, messaging, nativeTickProp, sourceChainId, sources, tokenOptionsProp]);

    // Switch the sending chain. The retained file and token are re-read against
    // the new configuration by the parse-input boundary above.
    const chooseChain = (chainId) => {
        if (!chainId || chainId === sourceChainId) return;
        setSourceChainId(chainId);
        feeRateSettledRef.current = initialFeeRate !== null;
        feeChoiceTouchedRef.current = false;
        setFeePick({ mode: 'normal' });
        setFeeTiers(null);
        setFeeQuoteState('idle');
        setFeeSettingsState('idle');
        setFeeSourceAttempt(0);
        setEstimate(null);
        setEstimateFeeRate(null);
        setEstimateState('idle');
        setJobVsize(null);
        setConfirmOpen(false);
        setFileError(null);
    };

    useEffect(() => {
        if (!feeChainId) return undefined;
        let cancelled = false;
        const local = estimateNativeSendFeeTiers({ chainId: feeChainId, chainRegistry: registry });
        const seeded = initialFeeRate === null
            ? relayFloorTiers(local, feeChainId)
            : tierAtRate(local, 'normal', feeChainId, Number(initialFeeRate));
        if (feeSourceAttempt === 0) {
            setFeePick({ mode: 'normal' });
            setFeeTiers(seeded);
        } else {
            setFeeTiers((current) => current || seeded);
        }
        setFeeQuoteState(initialFeeRate === null ? 'loading' : 'ready');
        setFeeSettingsState(initialFeeRate === null ? 'loading' : 'ready');
        if (initialFeeRate !== null) return () => { cancelled = true; };

        const settingsRead = typeof messaging.getSettings === 'function'
            ? boundedRead(() => messaging.getSettings(), FEE_SETTINGS_TIMEOUT_MS)
            : Promise.resolve({ status: 'ready', value: null });
        const quoteRead = fetchNativeSendFeeTiers({
            messaging,
            chainId: feeChainId,
            chainRegistry: registry,
            timeoutMs: FEE_QUOTE_TIMEOUT_MS,
        }).then((liveTiers) => {
            const hasLiveQuote = ['low', 'normal', 'fast'].some(
                (mode) => liveTiers?.[mode]?.source === 'sdk',
            );
            return {
                status: hasLiveQuote ? 'ready' : 'failed',
                value: liveTiers,
            };
        }, () => ({ status: 'failed', value: null }));

        settingsRead.then(({ status }) => {
            if (!cancelled) setFeeSettingsState(
                status === 'failed' && feeSourceAttempt > 0 ? 'ready' : status,
            );
        });
        quoteRead.then(({ status }) => {
            if (!cancelled) setFeeQuoteState(status);
        });
        Promise.all([settingsRead, quoteRead]).then(([settingsResult, quoteResult]) => {
            if (cancelled) return;
            const settings = settingsResult.value;
            const liveTiers = quoteResult.value;
            const descriptor = registry.get(feeChainId);
            const unit = resolveFeeUnit(descriptor);
            const saved = resolveFeeConfig(settings?.fees?.[feeChainId], descriptor);
            const nextTiers = quoteResult.status === 'ready'
                ? orderedFeeTiers(liveTiers, feeChainId)
                : relayFloorTiers(local, feeChainId, true);
            let nextPick;
            if (saved.strategy === 'custom' && Number.isFinite(saved.customSatsPerKb)) {
                nextPick = {
                    mode: 'custom',
                    customRate: settingsCustomToDisplayRate(unit, saved.customSatsPerKb),
                };
            } else {
                const mode = ['low', 'normal', 'fast'].includes(saved.strategy)
                    ? saved.strategy
                    : 'normal';
                nextPick = { mode };
            }
            if (feeRateSettledRef.current) {
                pendingFeeSourceRef.current = {
                    chainId: feeChainId,
                    tiers: nextTiers,
                    pick: nextPick,
                };
                return;
            }
            setFeeTiers(nextTiers);
            if (!feeChoiceTouchedRef.current) setFeePick(nextPick);
        }).catch(() => {
            if (!cancelled) {
                setFeeTiers(relayFloorTiers(local, feeChainId, true));
                setFeeQuoteState('failed');
                setFeeSettingsState('failed');
            }
        });
        return () => { cancelled = true; };
    }, [feeSourceAttempt, initialFeeRate, messaging, feeChainId]);

    const parseFile = useCallback(({ file, content }) => {
        if (!configuration) return;
        setFileName(file.name);
        setFileSnapshot({ name: file.name, content, revision: fileRevisionRef.current += 1 });
        setMergedParsed(null);
        setFileError(null);
        setJobVsize(null);
        setStage('review');
    }, [configuration]);

    const rejectFile = useCallback((message) => {
        setFileName('');
        setFileSnapshot(null);
        setMergedParsed(null);
        setFileError(/^File (?:is too large|type not accepted)/.test(message)
            ? message
            : t('screen.LargeMultiSend.fileUnavailable'));
        setStage('upload');
    }, []);

    const drop = useDropZone({
        accept: ['.csv', 'text/csv', 'text/plain'],
        onFile: parseFile,
        onError: rejectFile,
        maxBytes: LARGE_SEND_MAX_BYTES,
        disabled: !configuration || !selectedTick,
    });

    useEffect(() => {
        let cancelled = false;
        const listed = ratelessJobId || (parsed?.rows.length && configuration);
        if (!listed || !Number.isFinite(estimateRequestRate)) {
            setEstimate(null);
            setEstimateFeeRate(null);
            setEstimateState('idle');
            return undefined;
        }
        setEstimate(null);
        setEstimateFeeRate(null);
        setEstimateState('loading');
        boundedRead(() => messaging.largeMultiSendEstimate({
            walletId,
            ...(ratelessJobId ? { jobId: ratelessJobId } : {
                chainId: configuration.chainId,
                from: configuration.from,
                rows: parsed.rows.map(({ address, tick, amount }) => ({ address, tick, amount })),
            }),
            feeRate: estimateRequestRate,
        }), largeMultiSendEstimateTimeout(ratelessJobId ? ratelessRows : parsed.rows.length)).then(({ status, value: nextEstimate }) => {
            if (cancelled) return;
            if (status === 'ready' && nextEstimate) {
                setEstimate(nextEstimate);
                setEstimateFeeRate(estimateRequestRate);
                setEstimateState('ready');
                const measured = Number(nextEstimate?.fee) / estimateRequestRate;
                if (Number.isFinite(measured) && measured > 0) setJobVsize(measured);
                return;
            }
            setEstimate(null);
            setEstimateFeeRate(null);
            setEstimateState('failed');
        });
        return () => { cancelled = true; };
    }, [
        configuration, estimateAttempt, estimateRequestRate, messaging, parsed,
        ratelessJobId, ratelessRows, walletId,
    ]);

    useEffect(() => {
        if (feePick.mode !== 'custom' || jobVsize === null) return;
        const customRate = totalFeeToDisplayRate(
            Number(feePick.customFee),
            jobVsize,
            feeTiers?.unit,
        );
        if (customRate === null || customRate === feePick.customRate) return;
        setFeePick((current) => current.mode === 'custom'
            ? { ...current, customRate }
            : current);
    }, [feePick.customFee, feePick.customRate, feePick.mode, feeTiers?.unit, jobVsize]);
    const estimatedTransactions = estimate?.transactions ?? 0;
    const payChainId = ratelessJob ? feeChainId : configuration?.chainId;
    const payDescriptor = payChainId ? registry.get(payChainId) : null;
    const payTicker = ratelessJob ? protocolCoinTickerFor(payDescriptor) : configuration?.nativeTick;
    const estimatedFee = payChainId && estimate
        ? formatNativeBaseUnits(BigInt(estimate.fee), payChainId)
        : null;
    // Gate on all the coin the job locks up, which is more than the fee it spends.
    const coinNeeded = payChainId && estimate
        ? formatNativeBaseUnits(estimate.coinNeeded, payChainId)
        : null;
    const review = useMemo(() => (parsed && configuration ? reviewSendList(parsed, {
        balances: configuration.balances,
        nativeTick: configuration.nativeTick,
        coinNeeded,
    }) : null), [coinNeeded, configuration, parsed]);
    const summary = useMemo(() => (parsed && configuration ? jobConfirmSummary({
        rows: parsed.rows,
        from: configuration.from,
        estimate: { transactions: estimatedTransactions, fee: estimate?.fee ?? 0 },
    }) : null), [configuration, estimate, estimatedTransactions, parsed]);
    const unfinished = resumeBannerJob(jobs.unfinished);
    const matchingUnfinished = useMemo(() => sameListJob(
        jobs.unfinished,
        configuration?.chainId,
        estimate?.listComparisonIds,
    ), [configuration?.chainId, estimate?.listComparisonIds, jobs.unfinished]);
    const matchingProgress = matchingUnfinished ? jobProgressView(matchingUnfinished) : null;
    const rowsThatCanBePaid = useMemo(
        () => payableRows(parsed, review),
        [parsed, review],
    );
    const people = useMemo(() => peopleFromRows(rowsThatCanBePaid), [rowsThatCanBePaid]);
    const jobPeople = useMemo(() => peopleFromRows(jobGroup?.rows ?? []), [jobGroup]);
    const payableTotals = review && !review.feeLine?.over
        ? review.lines.filter(({ over }) => !over)
        : [];
    const showTokenInPeople = payableTotals.length > 1;
    const nothingPayable = payableTotals.length === 0 || people.length === 0;
    const sentence = nothingPayable
        ? t('screen.LargeMultiSend.nothingPayable')
        : t(payableTotals.length === 1
            ? 'screen.LargeMultiSend.sendOneToken'
            : 'screen.LargeMultiSend.sendManyTokens', {
            amount: formatAmount(payableTotals[0]?.total),
            tick: payableTotals[0]?.tick,
            tokens: payableTotals.length,
            people: people.length,
        });
    const confirmQuestion = nothingPayable
        ? sentence
        : t(payableTotals.length === 1
            ? 'screen.LargeMultiSend.confirmOneToken'
            : 'screen.LargeMultiSend.confirmManyTokens', {
            amount: formatAmount(payableTotals[0]?.total),
            tick: payableTotals[0]?.tick,
            tokens: payableTotals.length,
            people: people.length,
        });
    const descriptor = configuration?.chainId ? registry.get(configuration.chainId) : null;
    const reviewFacts = configuration ? [
        {
            key: 'from',
            label: t('send.fields.from'),
            value: configuration.from,
            address: true,
        },
        {
            key: 'network',
            label: t('screen.LargeMultiSend.network'),
            value: descriptor?.displayName || configuration.chainId,
        },
        ...(estimatedTransactions > 0 ? [{
            key: 'transactions',
            label: t('screen.LargeMultiSend.transactions', { count: estimatedTransactions }),
            value: formatCount(estimatedTransactions),
        }] : []),
        ...(payableTotals.length > 1 ? payableTotals.map(({ tick, total }) => ({
            key: `token-${tick}`,
            label: tick,
            value: formatAmount(total),
        })) : []),
    ] : [];
    const aggregateFeeEstimate = estimate && estimatedFee !== null
        && estimateFeeRate === feeRate && feeRate !== null
        ? {
            coinAmount: estimatedFee,
            sats: Number(estimate.fee),
            source: 'user',
            confidence: 'high',
            unit: feeTiers?.unit,
            rateValue: feePick.mode === 'custom'
                ? Number(feePick.customRate)
                : feeTiers?.[feePick.mode]?.rateValue,
            vsize: jobVsize,
        }
        : null;
    // The review's fee line and the confirm window print the same price.
    const feeFiat = useFeeFiat({
        chainId: payChainId,
        chainCoin: payDescriptor?.coin,
        nativeTicker: protocolCoinTickerFor(payDescriptor),
        settings,
        active: (stage === 'review' || Boolean(ratelessJob)) && Boolean(feeTiers),
    });
    const confirmFee = aggregateFeeEstimate?.sats > 0
        ? feeFiat.formatNativeFee(aggregateFeeEstimate.coinAmount)?.replace('~', '')
            ?? `${formatAmount(aggregateFeeEstimate.coinAmount)} ${configuration.nativeTick}`
        : '';
    const feeState = confirmFee ? 'known' : 'unknown'; // i18n-ignore: message branch name
    const shownFeeTiers = useMemo(() => {
        if (!feeTiers) return null;
        const next = { ...feeTiers };
        for (const mode of ['low', 'normal', 'fast']) {
            const modeRate = selectedPerByteRate({ mode }, feeTiers, payChainId);
            if (aggregateFeeEstimate && modeRate === estimateFeeRate) {
                next[mode] = { ...next[mode], ...aggregateFeeEstimate, rateValue: next[mode]?.rateValue };
            } else if (feePick.mode === mode) {
                next[mode] = { ...next[mode], coinAmount: '' };
            }
            if (Number.isFinite(jobVsize) && jobVsize > 0) {
                next[mode] = { ...next[mode], vsize: jobVsize };
            }
        }
        return next;
    }, [aggregateFeeEstimate, estimateFeeRate, feePick.mode, feeTiers, jobVsize, payChainId]);
    const feeStop = customFeeReviewStop({
        feePick,
        tiers: feeTiers,
        estimate: aggregateFeeEstimate,
    });
    const typedTotalUsesLowestRate = feePick.mode === 'custom'
        && Number.isFinite(Number(feePick.customFee))
        && Number(feePick.customFee) >= 0
        && feeRate === safeFallbackRate(feeTiers, payChainId)
        && estimateFeeRate === feeRate;
    const reviewContinueState = ratelessJob ? 'ready'
        : drop.isReading ? 'fileLoading'
        : !review || review.rowCount === 0 ? 'empty'
        : review.invalidCount > 0 || review.lines.some(({ over }) => over) || review.feeLine?.over
            ? 'blocked'
            : 'ready';
    const shouldEstimate = Boolean(
        (ratelessJob || (parsed?.rows.length && configuration)) && Number.isFinite(estimateRequestRate),
    );
    const invalidTypedFee = feePick.mode === 'custom'
        && feeRate === null
        && !customFeePendingSize;
    const estimateContinueState = invalidTypedFee
        ? 'ready'
        : estimateState === 'ready'
        ? estimate && coinNeeded !== null ? 'ready' : 'failed'
        : estimateState === 'failed' ? 'failed'
        : shouldEstimate ? 'loading' : 'failed';
    const customFeeNeedsEstimate = feePick.mode === 'custom'
        && Number.isFinite(Number(feePick.customFee))
        && Number(feePick.customFee) > 0
        && !aggregateFeeEstimate;
    const feeContinueState = aggregateFeeEstimate && feeRateValid && !feeStop
        ? 'ready'
        : (customFeeNeedsEstimate && estimateState !== 'failed') || estimateState === 'loading'
            ? 'loading'
            : 'failed';
    const continueState = {
        settings: feeSettingsState === 'ready' || feeSettingsState === 'failed'
            ? feeSettingsState
            : 'loading',
        quote: feeQuoteState === 'ready' || feeQuoteState === 'failed'
            ? feeQuoteState
            : 'loading',
        estimate: estimateContinueState,
        fee: feeContinueState,
        review: reviewContinueState,
    };
    const continueDecision = largeMultiSendContinueDecision(continueState);

    useEffect(() => {
        if (stage !== 'upload' || jobs.busy || !unfinished) return;
        const requestedJobId = requestedJobByWallet.get(walletId);
        if (!requestedJobId || requestedJobId !== unfinished.jobId) return;
        const listed = jobs.unfinished.find((entry) => entry.jobId === requestedJobId);
        requestedJobByWallet.delete(walletId);
        jobs.open(requestedJobId, listed?.chainId).then((opened) => {
            if (opened) setStage('job');
        });
    }, [jobs, stage, unfinished, walletId]);

    // Show the progress view as soon as the job being started is running.
    useEffect(() => {
        if (!startRef.current || !confirmOpen || !jobs.job) return;
        setConfirmOpen(false);
        setStage('job');
    }, [confirmOpen, jobs.job]);

    const openListedJob = async (listed) => {
        if (!listed?.jobId) return;
        feeRateSettledRef.current = initialFeeRate !== null;
        setFeeSourceAttempt(0);
        const opened = await jobs.open(listed.jobId, listed.chainId);
        if (opened) setStage('job');
    };
    const openUnfinished = () => openListedJob(
        jobs.unfinished.find((entry) => entry.jobId === unfinished?.jobId),
    );

    const confirmStart = async () => {
        if (startRef.current || !parsed || !configuration || !feeRateValid
            || !estimate || coinNeeded === null || !review?.canContinue || feeStop) return;
        startRef.current = true;
        const jobId = await jobs.start({
            chainId: configuration.chainId,
            from: configuration.from,
            rows: parsed.rows.map(({ address, tick, amount }) => ({ address, tick, amount })),
            feeRate,
            jobId: estimate?.jobId,
        });
        // Stay put when Done in the progress view already left this send.
        if (!startRef.current) return;
        if (jobId) {
            setConfirmOpen(false);
            setStage('job');
        } else {
            // Show a failed start in the dialog it was confirmed from.
            startRef.current = false;
            setStage('review');
            setConfirmOpen(true);
        }
    };

    const reset = () => {
        startRef.current = false;
        setStage('upload');
        setFileSnapshot(null);
        setMergedParsed(null);
        setFileName('');
        setFileError(null);
        if (onDone) onDone();
    };

    const offline = !online || reachabilityOverall === 'offline';
    const pageError = errorStatus(offline ? fileError : (loadError || fileError || jobs.error));
    const tokensUnavailable = balanceLoadState === 'tokens-unavailable';
    const hasLoadedTokens = tokensUnavailable && configuration?.tokenOptions.some(
        ({ tick }) => tick !== configuration.nativeTick,
    );
    const balanceNotice = !offline && balanceLoadState === 'retrying'
        ? t('screen.LargeMultiSend.balanceRetrying')
        : !offline && tokensUnavailable && t(hasLoadedTokens
            ? 'screen.LargeMultiSend.tokensPartlyUnavailable'
            : 'screen.LargeMultiSend.tokensUnavailable', {
            nativeTick: configuration.nativeTick,
        });
    const pageStatus = pageError || (balanceNotice ? (
        <StatusMessage variant="warning">
            {balanceNotice}
        </StatusMessage>
    ) : null);
    const title = t('screen.LargeMultiSend.title');
    const duplicatePeople = new Set(parsed?.duplicates?.map(({ address }) => address) || []).size;
    const invalidItems = (parsed?.invalid || []).slice(0, 10).map((row) => ({
        key: String(row.line),
        content: t('screen.LargeMultiSend.invalidLine', {
            line: formatCount(row.line),
            reason: invalidReason(row),
        }),
    }));
    const invalidMore = Math.max(0, (parsed?.invalid?.length || 0) - invalidItems.length);
    if (invalidMore > 0) {
        invalidItems.push({
            key: 'more',
            content: t('screen.LargeMultiSend.moreMistakes', { count: invalidMore }),
        });
    }
    const balanceNotices = review ? [
        ...review.lines.filter(({ over, tick }) => (
            over && !(tick === configuration?.nativeTick && review.feeLine?.over)
        )).map((line) => (
            <StatusMessage key={`balance-${line.tick}`} variant="warning">
                {t('screen.LargeMultiSend.notEnoughToken', {
                    tick: line.tick,
                    needed: formatAmount(line.total),
                    available: formatAmount(line.balance),
                })}
            </StatusMessage>
        )),
        ...(review.feeLine?.over ? [(
            <StatusMessage key="balance-fee" variant="warning">
                {t('screen.LargeMultiSend.notEnoughCoin', {
                    tick: review.feeLine.tick,
                    needed: formatAmount(review.feeLine.required),
                    available: formatAmount(review.feeLine.balance),
                })}
            </StatusMessage>
        )] : []),
    ] : [];
    const selectedTierUsesFallback = feePick.mode !== 'custom'
        && feeTiers?.[feePick.mode]?.source === 'static-placeholder';
    const fallbackFeeNumbers = feeTiers?.fallback === true || selectedTierUsesFallback;
    const fallbackNoticeCanLead = !continueDecision.reason
        || continueDecision.reason === 'settingsLoading'
        || continueDecision.reason === 'feeQuoteLoading'
        || continueDecision.reason === 'feeQuoteUnavailable';
    const fallbackNoticeKey = feeRate === safeFallbackRate(feeTiers, payChainId)
        ? 'screen.LargeMultiSend.feeQuoteUnavailable'
        : 'screen.LargeMultiSend.feeQuoteFallback';
    const continueMessage = fallbackFeeNumbers && fallbackNoticeCanLead
        ? t(fallbackNoticeKey)
        : continueDecision.reason ? t(CONTINUE_REASON_KEYS[continueDecision.reason]) : null;
    useEffect(() => {
        if (refusalTick === 0) return;
        const target = refusalRef.current;
        target?.scrollIntoView?.({ block: 'nearest' });
        target?.focus();
    }, [refusalTick]);
    const refuseContinue = () => {
        setRefusalTick((current) => current + 1);
    };
    const feeChoiceIsReady = () => {
        const decision = largeMultiSendContinueDecision(continueState);
        if (decision.retry.includes('settings') || decision.retry.includes('quote')) {
            setFeeSourceAttempt((current) => current + 1);
        }
        if (decision.retry.includes('estimate')) {
            setEstimateAttempt((current) => current + 1);
        }
        if (decision.action !== 'confirm' || !estimate || coinNeeded === null) {
            refuseContinue();
            return false;
        }
        feeRateSettledRef.current = true;
        return true;
    };
    const handleContinue = () => {
        if (feeChoiceIsReady()) setConfirmOpen(true);
    };
    const handleResume = async (answer) => {
        if (!ratelessJob) {
            await jobs.resume(undefined, answer);
            return;
        }
        if (!feeChoiceIsReady()) return;
        await jobs.resume(feeRate, answer);
        feeRateSettledRef.current = false;
    };
    const handleEnd = async () => {
        await jobs.end();
        setEndOpen(false);
    };
    const openJobPeople = async (group) => {
        const people = await jobs.people();
        if (!people) return;
        setPeopleQuery('');
        setJobGroup({ group, rows: people[group] ?? [] });
        setStage('jobPeople');
    };
    const cancelConfirm = () => {
        setConfirmOpen(false);
        feeRateSettledRef.current = false;
        const pending = pendingFeeSourceRef.current;
        pendingFeeSourceRef.current = null;
        if (!pending || pending.chainId !== sourceChainId) return;
        setFeeTiers(pending.tiers);
        if (!feeChoiceTouchedRef.current) setFeePick(pending.pick);
    };
    const jobPeoplePage = stage === 'jobPeople' && Boolean(jobGroup);
    const peoplePage = stage === 'people' || jobPeoplePage;
    const backStage = jobPeoplePage ? 'job' : { people: 'review', review: 'upload' }[stage];
    const peopleTitle = t(jobPeoplePage
        ? JOB_GROUP_TITLES[jobGroup.group]
        : 'screen.LargeMultiSend.peopleTitle');
    // A list for paying people elsewhere is only offered once this job cannot pay them.
    const jobGoesOn = jobs.job?.state === 'running' && !jobs.job.coinTaken
        && jobs.job.paidElsewhere?.canSplit !== false;
    const feeSection = (
        <FeeSection
            chainId={payChainId}
            coinTicker={payTicker}
            fiat={feeFiat}
            tiers={shownFeeTiers}
            value={feePick}
            onChange={(next) => {
                feeChoiceTouchedRef.current = true;
                setFeePick(next);
            }}
            customEstimate={feePick.mode === 'custom' ? aggregateFeeEstimate : null}
            customFeeVsize={jobVsize}
            minimumFeeMessage={!typedTotalUsesLowestRate || estimatedFee === null ? null : t(
                'screen.LargeMultiSend.lowestFee',
                { fee: estimatedFee },
            )}
            advanced={false}
        />
    );

    return (
        <Screen
            variant={variant}
            header={(
                <PageHeader
                    nested
                    onBack={backStage ? () => setStage(backStage) : onBack}
                    title={peoplePage ? peopleTitle : title}
                    trailing={peoplePage ? (
                        <ListFilterMenu
                            query={peopleQuery}
                            onQueryChange={setPeopleQuery}
                            searchPlaceholder={t('screen.LargeMultiSend.lookupPlaceholder')}
                            searchLabel={t('screen.LargeMultiSend.lookupLabel')}
                            label={t('screen.LargeMultiSend.filterPeople')}
                            resultsId="large-send-people-list"
                        />
                    ) : undefined}
                />
            )}
            footer={stage === 'review' ? (
                <FormAction type="button" icon={<Icon.ArrowRightIcon />} onClick={handleContinue}>
                    {t('adsNotice.continue')}
                </FormAction>
            ) : stage === 'upload' && parsed ? (
                <FormAction type="button" icon={<Icon.ArrowRightIcon />} onClick={() => setStage('review')}>
                    {t('adsNotice.continue')}
                </FormAction>
            ) : jobPeoplePage && jobGroup.group === 'unpaid' && !jobGoesOn ? (
                <UnpaidListActions rows={jobGroup.rows} />
            ) : undefined}
        >
            {stage === 'job' && jobs.job ? (
                <LargeMultiSendJobPanel
                    job={jobs.job}
                    busy={jobs.busy}
                    status={errorStatus(jobs.error)}
                    onResume={handleResume}
                    onEnd={() => setEndOpen(true)}
                    onPeople={openJobPeople}
                    onDone={reset}
                >
                    {ratelessJob ? (
                        <>
                            {continueMessage ? (
                                <div ref={refusalRef} tabIndex={-1}>
                                    <StatusMessage variant="warning">{continueMessage}</StatusMessage>
                                </div>
                            ) : null}
                            {feeSection}
                        </>
                    ) : null}
                </LargeMultiSendJobPanel>
            ) : null}

            {endOpen && stage === 'job' && jobs.job ? (
                <ConfirmModal
                    title={t('screen.LargeMultiSend.endTitle')}
                    message={t('screen.LargeMultiSend.endMessage')}
                    detail={t('screen.LargeMultiSend.endDetail')}
                    confirmLabel={t('screen.LargeMultiSend.endConfirm')}
                    confirmIcon={<Icon.BanIcon />}
                    danger
                    busy={jobs.busy}
                    onConfirm={handleEnd}
                    onCancel={() => setEndOpen(false)}
                />
            ) : null}

            {stage === 'upload' ? (
                <FormPage
                    as="div"
                    label={title}
                    status={pageStatus}
                    intro={t('screen.LargeMultiSend.uploadIntro')}
                >
                    <ResumeBanner job={unfinished} busy={jobs.busy} onOpen={openUnfinished} />
                    {!chainIdProp && sourceChainId ? (
                        <NetworkField
                            id="large-send-network"
                            size="md"
                            value={sourceChainId}
                            onChange={chooseChain}
                            chainIds={Object.keys(sources || {})}
                            chainRegistry={registry}
                            help={t('send.networkHelp')}
                        />
                    ) : null}
                    <Select
                        id="large-send-token"
                        label={t('screen.LargeMultiSend.tokenForFile')}
                        help={t('screen.LargeMultiSend.tokenForFileHelp')}
                        value={selectedTick}
                        disabled={!configuration}
                        onChange={(event) => setSelectedTick(event.target.value)}
                        options={(configuration?.tokenOptions || []).map((option) => ({
                            icon: <Icon.TokenIcon />,
                            value: option.tick,
                            label: `${option.displayName} (${option.tick})`,
                            sub: t('screen.LargeMultiSend.availableAmount', {
                                amount: formatAmount(option.balance),
                                tick: option.tick,
                            }),
                        }))}
                    />
                    <FileField
                        variant={fileName ? 'field' : 'area'}
                        id="large-send-file"
                        label={t('screen.LargeMultiSend.chooseCsv')}
                        help={t('screen.LargeMultiSend.chooseCsvHelp')}
                        hint={t('screen.LargeMultiSend.fileHint')}
                        inputLabel={t('screen.LargeMultiSend.fileInput')}
                        fileName={fileName}
                        accept={['.csv', 'text/csv', 'text/plain']}
                        drop={drop}
                        disabled={!configuration || !selectedTick}
                    />
                </FormPage>
            ) : null}

            {jobPeoplePage ? (
                <PeoplePage people={jobPeople} showToken query={peopleQuery} />
            ) : peoplePage ? (
                <PeoplePage people={people} showToken={showTokenInPeople} query={peopleQuery} />
            ) : null}

            {stage === 'review' && parsed && review && summary ? (
                <ConfirmStandard
                    label={t('screen.LargeMultiSend.reviewTitle')}
                    top={(
                        <div
                            ref={refusalRef}
                            tabIndex={-1}
                            className={styles.refusal}
                            data-testid="large-send-refusal"
                        >
                            {pageStatus}
                            {matchingUnfinished ? (
                                <StatusMessage
                                    variant="warning"
                                    title={matchingProgress.stopped ? t('screen.LargeMultiSend.stoppedTitle')
                                        : matchingProgress.onlyChecks
                                            ? t('screen.LargeMultiSend.resumeTitle')
                                            : undefined}
                                    action={{
                                        label: t('screen.LargeMultiSend.openJob'),
                                        icon: <Icon.ArrowRightIcon />,
                                        onAction: () => openListedJob(matchingUnfinished),
                                        disabled: jobs.busy,
                                    }}
                                >
                                    {matchingProgress.onlyChecks ? (
                                        <>
                                            <p>{checkMessage(matchingProgress, !matchingUnfinished.running)}</p>
                                            <p>{t('screen.LargeMultiSend.stopNext.mayBePaid')}</p>
                                        </>
                                    ) : t(matchingProgress.stopped
                                        ? 'screen.LargeMultiSend.stopNext.checkFirst'
                                        : 'screen.LargeMultiSend.sameListWarning')}
                                </StatusMessage>
                            ) : null}
                            <StatusMessage variant="warning" role="note" testId="large-send-device-notice">
                                {t('screen.LargeMultiSend.deviceNotice')}
                            </StatusMessage>
                            {review.invalidCount > 0 ? (
                                <StatusMessage
                                    variant="warning"
                                    title={t('screen.LargeMultiSend.mistakesTitle', { count: review.invalidCount })}
                                >
                                    <p>{t('screen.LargeMultiSend.fixMistakes', { count: review.invalidCount })}</p>
                                    <NoticeList items={invalidItems} />
                                </StatusMessage>
                            ) : null}
                            {duplicatePeople > 0 ? (
                                <StatusMessage
                                    variant="info"
                                    title={t('screen.LargeMultiSend.duplicatesTitle', { count: duplicatePeople })}
                                    action={{
                                        label: t('screen.LargeMultiSend.mergeDuplicates'),
                                        icon: <Icon.UsersIcon />,
                                        onAction: () => {
                                            setMergedParsed({ key: parseInputKey, value: mergeDuplicates(parsed) });
                                            setJobVsize(null);
                                        },
                                    }}
                                >
                                    {t('screen.LargeMultiSend.duplicatesBody')}
                                </StatusMessage>
                            ) : null}
                            {balanceNotices}
                            {continueMessage ? <StatusMessage variant="warning">{continueMessage}</StatusMessage> : null}
                        </div>
                    )}
                    mark={payableTotals.length === 1 ? (
                        <TickerIcon
                            chainId={configuration.chainId}
                            tick={payableTotals[0].tick}
                            context="hero"
                        />
                    ) : null}
                    icon={payableTotals.length > 1 ? 'coins' : 'send'}
                    sentence={sentence}
                    preserveFactOrder
                    facts={reviewFacts}
                >
                    <div className={styles.reviewSections}>
                        {feeSection}
                        {people.length > 0 ? (
                            <ActionList label={t('screen.LargeMultiSend.peopleList')}>
                                <ActionListItem
                                    icon={<Icon.UsersIcon />}
                                    title={t('screen.LargeMultiSend.viewPeople')}
                                    description={t('screen.LargeMultiSend.viewPeopleDescription')}
                                    onClick={() => setStage('people')}
                                />
                            </ActionList>
                        ) : null}
                    </div>
                </ConfirmStandard>
            ) : null}

            {confirmOpen && summary ? (
                <ConfirmModal
                    title={t('screen.LargeMultiSend.confirmTitle')}
                    message={confirmQuestion}
                    detail={!nothingPayable && estimatedTransactions > 0 ? t('screen.LargeMultiSend.confirmDetail', {
                        count: estimatedTransactions,
                        transactions: formatCount(estimatedTransactions),
                        feeState,
                        fee: confirmFee,
                    }) : null}
                    confirmLabel={t('screen.LargeMultiSend.confirmSend')}
                    confirmIcon={<Icon.SendIcon />}
                    busy={jobs.busy}
                    confirmDisabled={!estimate || coinNeeded === null || !review?.canContinue || Boolean(feeStop)}
                    error={jobs.error}
                    onCancel={cancelConfirm}
                    onConfirm={confirmStart}
                />
            ) : null}
        </Screen>
    );
}
