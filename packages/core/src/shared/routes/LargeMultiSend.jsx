// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Button,
    Icon,
    Input,
    NetworkField,
    PageHeader,
    Screen,
    SectionHeader,
    Select,
    StatusMessage,
    FormPage,
} from '@xchain-wallet/core/ui';
import { defaultRegistry } from '../../registry/index.js';
import { formatNativeBaseUnits, tickerForDescriptor } from '../../registry/coinTicker.js';
import { parseSendCsv, mergeDuplicates } from '../../flows/largeMultiSend/parseSendCsv.js';
import { reviewSendList, sendListPage } from '../../flows/largeMultiSend/reviewSendList.js';
import { jobConfirmSummary } from '../../flows/largeMultiSend/jobConfirmSummary.js';
import { jobProgressView, resumeBannerJob } from '../../flows/largeMultiSend/jobProgressView.js';
import { sendListBalances } from '../../flows/largeMultiSend/sendListBalances.js';
import { filterChainIdsByActiveNetwork } from '../../flows/effectiveNetwork.js';
import {
    displayRateToPerByte,
    fetchNativeSendFeeTiers,
    resolveFeeUnit,
    settingsCustomToDisplayRate,
} from '../../flows/feeEstimate.js';
import { resolveFeeConfig } from '../../schemas/settings.js';
import { preferredSourceId } from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/largeMultiSend.js';
import '../../i18n/locales/en/addressPreferences.js';
import '../../i18n/locales/en/batch.js';
import '../../i18n/locales/en/common.js';
import '../../i18n/locales/en/firstPaint.js';
import '../../i18n/locales/en/onboarding.js';
import '../../i18n/locales/en/pending.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/ui.js';
import { FileField } from '../components/FileField.jsx';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { useDropZone } from '../hooks/useDropZone.js';
import { useLargeMultiSend } from '../hooks/useLargeMultiSend.js';
import { useOnlineStatus } from '../hooks/useOnlineStatus.js';
import { useReachability } from '../hooks/useReachability.js';
import { explorerPageUrl } from '../utils/explorerLinks.js';
import { screenVariantFor, useMessaging } from '../useMessaging.js';
import dataStyles from '../components/DataTable.module.css';
import styles from './LargeMultiSend.module.css';

const PAGE_SIZE = 100;
const DEFAULT_FEE_RATE = 1;
export const BALANCE_RETRY_DELAYS_MS = Object.freeze([5_000, 10_000, 20_000, 30_000]);
export const BALANCE_RETRY_INTERVAL_MS = 60_000;
// Fit a 200k-row airdrop list; other drop zones keep the 2 MB default.
const LARGE_SEND_MAX_BYTES = 16 * 1024 * 1024;
const registry = defaultRegistry();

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

const countFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

function formatCount(value) {
    return countFormatter.format(Number.isFinite(Number(value)) ? Number(value) : 0);
}
function formatAmount(value) {
    const raw = String(value ?? '0').trim();
    const [whole, fraction] = raw.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return fraction === undefined ? grouped : `${grouped}.${fraction}`;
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

// Read the rate Send would use for the chain, as the whole per-byte number the
// field takes, or null when only the built-in placeholder rates are known.
async function quotedFeeRate(messaging, chainId) {
    const [settings, tiers] = await Promise.all([
        Promise.resolve().then(() => messaging.getSettings?.()).catch(() => null),
        fetchNativeSendFeeTiers({ messaging, chainId, chainRegistry: registry }),
    ]);
    const descriptor = registry.get(chainId);
    const unit = resolveFeeUnit(descriptor);
    const saved = resolveFeeConfig(settings?.fees?.[chainId], descriptor);
    let shown;
    if (saved.strategy === 'custom' && Number.isFinite(saved.customSatsPerKb)) {
        shown = settingsCustomToDisplayRate(unit, saved.customSatsPerKb);
    } else {
        const tier = tiers?.[saved.strategy] ?? tiers?.normal;
        if (tier?.source !== 'sdk') return null;
        shown = tier.rateValue;
    }
    // Drop float noise from the unit conversion before rounding up.
    const rate = Math.ceil(Number(displayRateToPerByte(unit, shown).toFixed(6)));
    return rate >= 1 ? rate : null;
}

function errorStatus(error) {
    if (!error) return null;
    const text = typeof error === 'string' ? error
        : error.name === 'RuntimeConnectionError' ? error.message : t('screen.LargeMultiSend.error.request');
    return <StatusMessage variant="error">{text}</StatusMessage>;
}

function ResumeBanner({ job, busy, onOpen }) {
    if (!job) return null;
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
            {t('screen.LargeMultiSend.resumeMessage', {
                batch: formatCount(job.batchNumber),
                count: formatCount(job.batchCount),
            })}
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

function TxidList({ progress, chainId }) {
    if (progress.txids.length === 0) return null;
    return (
        <section className={styles.section} aria-labelledby="large-send-transactions">
            <SectionHeader id="large-send-transactions" title={t('batch.transactionsLabel')} />
            <ul className={styles.txids}>
                {progress.txids.map(({ batchNumber, txid }) => {
                    const href = explorerPageUrl({ chainId, kind: 'transaction', value: txid });
                    return (
                        <li key={`${batchNumber}:${txid}`}>
                            <span>{t('screen.LargeMultiSend.batchNumber', { batch: formatCount(batchNumber) })}</span>
                            {href ? (
                                <a href={href} target="_blank" rel="noopener noreferrer" className={styles.txid}>
                                    <bdi>{txid}</bdi>
                                    <Icon.ExternalLinkIcon aria-hidden="true" />
                                </a>
                            ) : <bdi className={styles.txid}>{txid}</bdi>}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

// What to do next. A halted job never sends again, so none of these offers a
// retry, and a batch that may have paid asks for a check first.
const STOP_NEXT = {
    mayArrive: () => t('screen.LargeMultiSend.stopNext.mayArrive'),
    mayBePaid: () => t('screen.LargeMultiSend.stopNext.mayBePaid'),
    payOthers: () => t('screen.LargeMultiSend.stopNext.payOthers'),
};

const STOP_COPY = {
    coinsSpent: [() => t('screen.LargeMultiSend.stopReason.coinsSpent'), STOP_NEXT.mayArrive],
    fundingMissing: [() => t('screen.LargeMultiSend.stopReason.fundingMissing'), STOP_NEXT.mayArrive],
    dropped: [() => t('screen.LargeMultiSend.stopReason.dropped'), STOP_NEXT.mayArrive],
    unchecked: [() => t('screen.LargeMultiSend.stopReason.unchecked'), STOP_NEXT.mayArrive],
    notSigned: [() => t('screen.LargeMultiSend.stopReason.notSigned'), STOP_NEXT.payOthers],
    refused: [() => t('screen.LargeMultiSend.stopReason.refused'), STOP_NEXT.payOthers],
    partlyRefused: [() => t('screen.LargeMultiSend.stopReason.partlyRefused'), STOP_NEXT.payOthers],
    unconfirmed: [() => t('screen.LargeMultiSend.stopReason.unconfirmed'), STOP_NEXT.mayBePaid],
    delayed: [() => t('screen.LargeMultiSend.stopReason.delayed'), STOP_NEXT.mayBePaid],
    noReason: [() => t('screen.LargeMultiSend.noStoppedReason'), STOP_NEXT.mayArrive],
    unknownStopped: [() => t('screen.LargeMultiSend.stopReason.unknown'), STOP_NEXT.mayArrive],
    unknownFailed: [() => t('screen.LargeMultiSend.stopReason.unknown'), STOP_NEXT.mayBePaid],
    unknownHeld: [() => t('screen.LargeMultiSend.stopReason.unknown'), STOP_NEXT.mayBePaid],
};

function StoppedNotice({ stopped }) {
    const [reason, next] = STOP_COPY[stopped.kind];
    return (
        <StatusMessage
            variant="error"
            title={t('screen.LargeMultiSend.stoppedTitle')}
            details={stopped.reason}
        >
            <p>
                {t('screen.LargeMultiSend.stoppedMessage', {
                    batch: formatCount(stopped.batchNumber),
                    reason: reason(),
                })}
            </p>
            <p>{next()}</p>
        </StatusMessage>
    );
}

function JobPanel({ job, busy, onResume, onDone }) {
    const progress = jobProgressView(job);
    const chainId = job.chainId || '';
    const status = progress.done
        ? t('screen.LargeMultiSend.doneMessage')
        : t('screen.LargeMultiSend.progressMessage', {
            batch: formatCount(progress.batchNumber),
            count: formatCount(progress.batchCount),
        });
    const stopped = progress.stopped;

    return (
        <FormPage
            as="div"
            status={stopped ? <StoppedNotice stopped={stopped} /> : null}
            actions={progress.done ? (
                <Button type="button" icon={<Icon.CheckIcon />} onClick={onDone}>
                    {t('common.done')}
                </Button>
            ) : (
                <Button type="button" icon={<Icon.RefreshIcon />} loading={busy} disabled={busy} onClick={onResume}>
                    {t('ui.animatedQrFrames.resume')}
                </Button>
            )}
        >
            <div className={styles.progress} aria-live="polite">
                <Icon.SendIcon aria-hidden="true" />
                <p>{status}</p>
            </div>
            <TxidList progress={progress} chainId={chainId} />
        </FormPage>
    );
}

function ReviewTable({ parsed, page, onPage }) {
    const combined = [
        ...parsed.rows.map((row) => ({ ...row, valid: true })),
        ...parsed.invalid.map((row) => ({ ...row, valid: false })),
    ].sort((left, right) => left.line - right.line);
    const shown = sendListPage(combined, page, PAGE_SIZE);

    return (
        <div className={styles.tableCard}>
            <table className={dataStyles.table}>
                <caption className={dataStyles.caption}>{t('screen.LargeMultiSend.reviewTable')}</caption>
                <thead>
                    <tr>
                        <th className={dataStyles.headerCell} scope="col">{t('screen.LargeMultiSend.line')}</th>
                        <th className={dataStyles.headerCell} scope="col">{t('addressPreferences.address')}</th>
                        <th className={dataStyles.headerCell} scope="col">{t('send.fields.token')}</th>
                        <th className={`${dataStyles.headerCell} ${dataStyles.numeric}`} scope="col">{t('send.fields.amount')}</th>
                    </tr>
                </thead>
                <tbody>
                    {shown.rows.map((row) => (
                        <tr key={`${row.line}:${row.valid ? row.address : row.code}`}>
                            <td className={dataStyles.cell} data-label={t('screen.LargeMultiSend.line')}>
                                {formatCount(row.line)}
                            </td>
                            {row.valid ? (
                                <>
                                    <td className={`${dataStyles.cell} ${dataStyles.mono}`} data-label={t('addressPreferences.address')}>
                                        <bdi>{row.address}</bdi>
                                    </td>
                                    <td className={dataStyles.cell} data-label={t('send.fields.token')}>{row.tick}</td>
                                    <td className={`${dataStyles.cell} ${dataStyles.numeric}`} data-label={t('send.fields.amount')}>
                                        {formatAmount(row.amount)}
                                    </td>
                                </>
                            ) : (
                                <td className={dataStyles.cell} data-label={t('screen.LargeMultiSend.problem')} colSpan={3}>
                                    {row.reason}
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
            {shown.pageCount > 1 ? (
                <nav className={styles.pagination} aria-label={t('screen.LargeMultiSend.pages')}>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        icon={<Icon.BackIcon />}
                        disabled={shown.page === 1}
                        onClick={() => onPage(shown.page - 1)}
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
                        onClick={() => onPage(shown.page + 1)}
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
    const [stage, setStage] = useState('upload');
    const [configuration, setConfiguration] = useState(null);
    const [sources, setSources] = useState(null);
    const [sourceChainId, setSourceChainId] = useState('');
    const [loadError, setLoadError] = useState(null);
    const [balanceLoadState, setBalanceLoadState] = useState('idle');
    const [fileError, setFileError] = useState(null);
    const [fileName, setFileName] = useState('');
    const [selectedTick, setSelectedTick] = useState('');
    const [parsed, setParsed] = useState(null);
    const [page, setPage] = useState(1);
    const [feeRate, setFeeRate] = useState(String(initialFeeRate ?? DEFAULT_FEE_RATE));
    const [estimate, setEstimate] = useState(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const startRef = useRef(false);
    const balanceSourceRef = useRef('');
    const feeRateSettledRef = useRef(initialFeeRate !== null);
    const feeRateValid = /^[0-9]+$/.test(feeRate) && Number(feeRate) >= 1;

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
                const chainId = chainIdProp || defaultSourceChain(next, settings);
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
            setSelectedTick('');
            setParsed(null);
            setEstimate(null);
            setConfirmOpen(false);
            setFileName('');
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

    // Switch the sending chain and drop any list, estimate, tick or fee rate from the old one.
    const chooseChain = (chainId) => {
        if (!chainId || chainId === sourceChainId) return;
        setSourceChainId(chainId);
        setFeeRate(String(initialFeeRate ?? DEFAULT_FEE_RATE));
        feeRateSettledRef.current = initialFeeRate !== null;
        setSelectedTick('');
        setParsed(null);
        setEstimate(null);
        setConfirmOpen(false);
        setFileName('');
        setFileError(null);
    };

    useEffect(() => {
        if (!sourceChainId || feeRateSettledRef.current) return undefined;
        let cancelled = false;
        quotedFeeRate(messaging, sourceChainId).then((rate) => {
            if (!cancelled && rate !== null && !feeRateSettledRef.current) setFeeRate(String(rate));
        }).catch(() => { /* keep the default rate */ });
        return () => { cancelled = true; };
    }, [messaging, sourceChainId]);

    const parseFile = useCallback(({ file, content }) => {
        if (!configuration) return;
        const next = parseSendCsv(content, {
            chain: registry.get(configuration.chainId),
            defaultTick: selectedTick,
            divisibilityByTick: configuration.divisibilityByTick,
        });
        setFileName(file.name);
        setFileError(null);
        setParsed(next);
        setPage(1);
        setStage('review');
    }, [configuration, selectedTick]);

    const drop = useDropZone({
        accept: ['.csv', 'text/csv', 'text/plain'],
        onFile: parseFile,
        onError: setFileError,
        maxBytes: LARGE_SEND_MAX_BYTES,
        disabled: !configuration || !selectedTick,
    });

    useEffect(() => {
        let cancelled = false;
        if (!parsed?.rows.length || !configuration || !feeRateValid) {
            setEstimate(null);
            return undefined;
        }
        setEstimate(null);
        messaging.largeMultiSendEstimate({
            walletId,
            chainId: configuration.chainId,
            from: configuration.from,
            rows: parsed.rows.map(({ address, tick, amount }) => ({ address, tick, amount })),
            feeRate: Number(feeRate),
        }).then((nextEstimate) => {
            if (!cancelled) setEstimate(nextEstimate);
        }).catch(() => {
            if (!cancelled) setEstimate(null);
        });
        return () => { cancelled = true; };
    }, [configuration, feeRate, feeRateValid, messaging, parsed, walletId]);
    const estimatedTransactions = estimate?.transactions ?? 0;
    const estimatedFee = configuration && estimate
        ? formatNativeBaseUnits(BigInt(estimate.fee), configuration.chainId)
        : '0';
    // Gate on all the coin the job locks up, which is more than the fee it spends.
    const coinNeeded = configuration && estimate
        ? formatNativeBaseUnits(estimate.coinNeeded, configuration.chainId)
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

    const openUnfinished = async () => {
        const listed = jobs.unfinished.find((entry) => entry.jobId === unfinished?.jobId);
        await jobs.open(unfinished.jobId, listed?.chainId);
        setStage('job');
    };

    const confirmStart = async () => {
        if (startRef.current || !parsed || !configuration || !feeRateValid
            || !estimate || !review?.canContinue) return;
        startRef.current = true;
        const jobId = await jobs.start({
            chainId: configuration.chainId,
            from: configuration.from,
            rows: parsed.rows.map(({ address, tick, amount }) => ({ address, tick, amount })),
            feeRate: Number(feeRate),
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
        setParsed(null);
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
    const balanceNotice = balanceLoadState === 'retrying'
        ? t('screen.LargeMultiSend.balanceRetrying')
        : tokensUnavailable && t(hasLoadedTokens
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

    return (
        <Screen variant={variant} header={<PageHeader onBack={onBack} title={title} />}>
            {stage === 'job' && jobs.job ? (
                <JobPanel job={jobs.job} busy={jobs.busy} onResume={jobs.resume} onDone={reset} />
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
                        variant="area"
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

            {stage === 'review' && parsed && review && summary ? (
                <FormPage
                    as="div"
                    label={t('screen.LargeMultiSend.reviewTitle')}
                    status={pageStatus}
                    actions={(
                        <>
                            {review.duplicateCount > 0 ? (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    icon={<Icon.UsersIcon />}
                                    onClick={() => {
                                        setParsed((current) => mergeDuplicates(current));
                                        setPage(1);
                                    }}
                                >
                                    {t('screen.LargeMultiSend.mergeDuplicates')}
                                </Button>
                            ) : null}
                            <Button
                                type="button"
                                icon={<Icon.ArrowRightIcon />}
                                disabled={coinNeeded === null || !review.canContinue || !feeRateValid}
                                onClick={() => {
                                    feeRateSettledRef.current = true;
                                    setConfirmOpen(true);
                                }}
                            >
                                    {t('adsNotice.continue')}
                            </Button>
                        </>
                    )}
                >
                    <div className={styles.summaryGrid}>
                        <div className={styles.summaryCard}>
                            <span>{t('screen.LargeMultiSend.validRows')}</span>
                            <strong>{formatCount(review.rowCount)}</strong>
                        </div>
                        <div className={styles.summaryCard}>
                            <span>{t('screen.LargeMultiSend.invalidRows')}</span>
                            <strong>{formatCount(review.invalidCount)}</strong>
                        </div>
                        <div className={styles.summaryCard}>
                            <span>{t('screen.LargeMultiSend.duplicateGroups')}</span>
                            <strong>{formatCount(review.duplicateCount)}</strong>
                        </div>
                        <div className={styles.summaryCard}>
                            <span>{t('screen.LargeMultiSend.transactionCount')}</span>
                            <strong>{formatCount(estimatedTransactions)}</strong>
                        </div>
                    </div>
                    <ReviewTable parsed={parsed} page={page} onPage={setPage} />
                    <section className={styles.section} aria-labelledby="large-send-totals">
                        <SectionHeader id="large-send-totals" title={t('settings.ads.groupTotals')} />
                        <dl className={styles.totals}>
                            {review.lines.map((line) => (
                                <div key={line.tick} data-over={line.over ? 'true' : 'false'}>
                                    <dt>{line.tick}</dt>
                                    <dd>{t('screen.LargeMultiSend.totalAgainstBalance', {
                                        total: formatAmount(line.total),
                                        balance: formatAmount(line.balance),
                                    })}</dd>
                                </div>
                            ))}
                            <div data-over={review.feeLine?.over ? 'true' : 'false'}>
                                <dt>{t('screen.LargeMultiSend.networkFee')}</dt>
                                <dd>{t('pending.amount.entry', {
                                    amount: formatAmount(estimatedFee),
                                    tick: configuration.nativeTick,
                                })}</dd>
                            </div>
                        </dl>
                    </section>
                    <Input
                        id="large-send-fee-rate"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        enterKeyHint="done"
                        label={t('screen.LargeMultiSend.feeRate')}
                        help={t('screen.LargeMultiSend.feeRateHelp')}
                        value={feeRate}
                        onChange={(event) => {
                            feeRateSettledRef.current = true;
                            setFeeRate(event.target.value);
                        }}
                    />
                </FormPage>
            ) : null}

            {confirmOpen && summary ? (
                <ConfirmModal
                    title={t('screen.LargeMultiSend.confirmTitle')}
                    message={t('screen.LargeMultiSend.confirmMessage', {
                        rows: formatCount(summary.rowCount),
                        recipients: formatCount(summary.recipientCount),
                        transactions: formatCount(summary.transactionCount),
                    })}
                    confirmLabel={t('screen.LargeMultiSend.confirmSend')}
                    confirmIcon={<Icon.SendIcon />}
                    busy={jobs.busy}
                    confirmDisabled={!estimate || !review?.canContinue}
                    error={jobs.error}
                    onCancel={() => setConfirmOpen(false)}
                    onConfirm={confirmStart}
                />
            ) : null}
        </Screen>
    );
}
