// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, Icon, ListPage, ListRow, PageHeader, Screen, SegmentedControl, Select, Skeleton, StatusMessage } from '@xchain-wallet/core/ui';
import { registry as registryLib, flows as flowsLib } from '@xchain-wallet/core';
import * as branding from '../../branding/branding.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useWalletSource } from '../hooks/useDemoGuard.jsx';
// The standard list filter, on the title line.
import { ListFilterMenu } from '../components/ListFilterMenu.jsx';
import { OfflineEmptyState } from '../components/OfflineEmptyState.jsx';
import { useNetworkOffline } from '../hooks/useNetworkOffline.js';
import { coinFromChainId, isAssetImageSourceAllowed, tickerColor } from '../components/BalanceList.jsx';
import { useOracleFeeds } from '../hooks/useOracleFeeds.js';
import { useSettings } from '../hooks/useSettings.js';
import { isInlineImage, useTokenIcon } from '../tokenIcons.js';
import { dispenserFillPriceLabel } from '../utils/dispenserPricing.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { TickerIcon } from '../components/TickerIcon.jsx';
import { GiveGetQuick } from '../components/giveGet/index.js';
import {
    CHAIN_TIME_REFRESH_MS, chainClockFromTipRead, dispenserCancelTimestamp, dispenserCloseEta,
} from '../utils/dispenserCloseWindow.js';
import { dispenserStatusLabel } from '../utils/dispenserReopen.js';
import { dispenserStock } from '../utils/dispenserStock.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import {
    LIST_DETAIL_MIN_WIDTH, ListDetailSplit, listDetailStyles, useWideContent,
} from '../components/PanelSplit.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/governance.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/mySwaps.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/screens/g04.js';
import '../../i18n/locales/en/screens/g07.js';
import '../../i18n/locales/en/screens/g10a.js';
import '../../i18n/locales/en/screens/g13.js';
import styles from './ActionsMenu.module.css';
import local from './DispensersList.module.css';

const chainRegistry = registryLib.defaultRegistry();
// 2 min: BTC blocks are 10 min apart, so dispensers change at most once per block.
const DISPENSER_REFRESH_MS = 120_000;

/**
 * Dispensers marketplace and owner-facing list view.
 *
 * Loads every dispenser this wallet's addresses have opened, grouped by
 * chain. Each entry links to DispenserDetail for management (cancel /
 * edit). Explorer-side data is still thin (no live escrow balance / fill
 * count); the row surfaces what's available and defers live state to
 * the detail page.
 *
 * Indexer TODO at `xchain-explorer/src/db.js` `getDispensers()`: once
 * escrow balance + dispense count land, this component can surface
 * "remaining fills" inline; for now that detail waits for the detail
 * page.
 *
 * Scoped to the active account: only that account's addresses are
 * unioned over, so the list shows the dispensers opened under the
 * account currently selected in the switcher.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} [props.activeAccountId]   scope the address union to this account
 * @param {(chainId: string, actionIndex: string) => void} props.onOpenDispenser
 * @param {() => void} [props.onCreateDispenser]  opens the Create dispenser form
 * @param {() => void} props.onBack
 * @param {{ chainId: string, actionIndex: string } | null} [props.selectedDispenser]
 * @param {(ref: { chainId: string, actionIndex: string } | null) => void} [props.onSelectDispenser]
 * @param {(ref: { chainId: string, actionIndex: string }) => import('react').ReactNode} [props.renderDispenser]
 * @param {(ref: { chainId: string, actionIndex: string }, page: { measureRef: (el: HTMLElement | null) => void }) => import('react').ReactNode} [props.renderDispenserPage]
 * @param {{ chainId: string, tick: string, displayName?: string, kind?: string } | null} [props.marketAsset]
 * @param {() => void} [props.onChangeMarket]
 */
export function DispensersList({
    walletId,
    activeAccountId,
    onOpenDispenser,
    onCreateDispenser,
    onBack,
    selectedDispenser = null,
    onSelectDispenser,
    renderDispenser,
    renderDispenserPage,
    marketAsset = null,
    onChangeMarket,
}) {
    const { shell } = useMessaging();
    const source = useWalletSource(walletId);
    const { messaging } = source;
    const variant = screenVariantFor(shell);
    const { offline, recheck } = useNetworkOffline({ walletId });
    const { settings } = useSettings();
    const allowRemoteImages = Boolean(settings)
        && settings.privacy?.metadataFetchEnabled !== false;
    const canSplit = typeof renderDispenser === 'function';
    const [layoutRef, wideContent, measured] = useWideContent(LIST_DETAIL_MIN_WIDTH, canSplit);
    const twoPanel = canSplit && wideContent;
    const detailRoute = typeof renderDispenserPage === 'function' && Boolean(selectedDispenser);
    const listShown = !detailRoute || (measured && twoPanel);
    const marketReadSupported = typeof messaging.getDispensersForToken === 'function';
    const [view, setView] = useState(detailRoute || !marketReadSupported || !marketAsset ? 'mine' : 'all');
    const [marketSide, setMarketSide] = useState('buy');
    const [localPick, setLocalPick] = useState(
        /** @type {{ chainId: string, actionIndex: string } | null} */ (null),
    );

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [addressesError, setAddressesError] = useState(
        /** @type {string | null} */ (null),
    );
    const [dispensersByChain, setDispensersByChain] = useState(
        /** @type {Record<string, { loading: boolean, rows: any[], error: string | null }>} */ ({}),
    );
    const [addressesReload, setAddressesReload] = useState(0);
    const [dispensersReload, setDispensersReload] = useState(0);
    const [marketReload, setMarketReload] = useState(0);
    const [marketState, setMarketState] = useState(
        /** @type {{ key: string, loading: boolean, rows: any[], error: string | null }} */ (
            { key: '', loading: false, rows: [], error: null }
        ),
    );
    // In-page filters: free-text search + network dropdown, mirroring the
    // contacts / messaging toolbars.
    const [query, setQuery] = useState('');
    const [network, setNetwork] = useState('all');
    // Status and Sort live in the title-line filter panel.
    const [statusFilter, setStatusFilter] = useState('all');
    const [sortBy, setSortBy] = useState('newest');
    // Cancel block times of closing dispensers, keyed `chainId:actionIndex`.
    const [cancelTimes, setCancelTimes] = useState(/** @type {Record<string, number>} */ ({}));
    const [nowMs, setNowMs] = useState(() => Date.now());
    // Each chain's protocol time, the clock the close window is judged by,
    // keyed by chainId: one read per chain with a closing row, never per row.
    const [chainClocks, setChainClocks] = useState(
        /** @type {Record<string, null | { chainTime: number, chainTimeReadAtMs: number }>} */ ({}),
    );

    // Lifecycle changes land independently of this route. Refreshing on the
    // standard wallet cadence lets an open row become closing or terminal as
    // soon as the explorer indexes the owner transaction.
    useEffect(() => {
        if (!source.live || offline || !listShown) return undefined;
        return startVisibleInterval(
            () => {
                if (view === 'all') setMarketReload((value) => value + 1);
                else if (addressesByChain) setDispensersReload((value) => value + 1);
            },
            DISPENSER_REFRESH_MS,
        );
    }, [addressesByChain, source.live, offline, listShown, view]);

    useEffect(() => {
        if (!listShown || view !== 'mine') return undefined;
        let cancelled = false;
        setAddressesByChain(null);
        setAddressesError(null);
        messaging.getAddressesByChain(walletId, activeAccountId)
            .then((byChain) => {
                if (cancelled) return;
                setAddressesByChain(byChain || {});
            })
            .catch(() => {
                if (!cancelled) setAddressesError(t(
                    'screen.MyTokens.addressesLoadFailed',
                    undefined,
                    "Couldn't load addresses. Try again.",
                ));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging, activeAccountId, addressesReload, listShown, view]);

    const marketKey = marketAsset?.chainId && marketAsset?.tick
        ? `${marketAsset.chainId}:${String(marketAsset.tick).toUpperCase()}:${marketSide}`
        : '';
    const nativeMarketUnsupported = view === 'all' && marketAsset?.kind === 'native';
    useEffect(() => {
        if (!listShown || view !== 'all' || !marketKey || nativeMarketUnsupported || offline) return undefined;
        let cancelled = false;
        setMarketState({ key: marketKey, loading: true, rows: [], error: null });
        messaging.getDispensersForToken({
            chainId: marketAsset.chainId,
            token: String(marketAsset.tick).toUpperCase(),
        }).then((response) => {
            if (cancelled) return;
            setMarketState({
                key: marketKey,
                loading: false,
                rows: extractRows(response)
                    .filter((row) => (marketSide === 'buy' ? giveAsset(row) : getAsset(row))
                        === String(marketAsset.tick).toUpperCase())
                    .map((row) => ({ ...row, chainId: marketAsset.chainId })),
                error: null,
            });
        }).catch(() => {
            if (!cancelled) {
                setMarketState({
                    key: marketKey,
                    loading: false,
                    rows: [],
                    error: t(
                        'screen.DispensersList.loadMarketFailed',
                        undefined,
                        "Couldn't load market dispensers. Try again.",
                    ),
                });
            }
        });
        return () => { cancelled = true; };
    }, [listShown, view, marketKey, marketSide, nativeMarketUnsupported, offline, marketReload, messaging, marketAsset?.chainId, marketAsset?.tick]);

    // Local labels for this account's dispenser sub-addresses (role=2
    // branch), keyed by address. A dispenser row whose on-chain dispenser
    // address matches one of these shows the wallet's own label.
    const dispenserLabels = useMemo(() => {
        /** @type {Record<string, string>} */
        const map = {};
        if (!addressesByChain) return map;
        for (const list of Object.values(addressesByChain)) {
            for (const a of (list || [])) {
                if (a.role === 'dispenser' && a.address && a.label) map[a.address] = a.label;
            }
        }
        return map;
    }, [addressesByChain]);

    const chainsWithAddresses = useMemo(() => {
        if (!addressesByChain) return [];
        return Object.entries(addressesByChain)
            .filter(([, rows]) => Array.isArray(rows)
                && rows.some((row) => typeof row?.address === 'string' && row.address.length > 0))
            .map(([chainId]) => chainId);
    }, [addressesByChain]);

    // Phase 2: for each chain with addresses, fan out one explorer
    // query per address and merge the results. A per-chain error
    // surfaces inline; other chains keep loading.
    useEffect(() => {
        if (!addressesByChain) return;
        const chains = chainsWithAddresses;
        if (chains.length === 0) return;
        // Offline the reads cannot finish; rows already shown stay, and the
        // dispensers load again when the connection returns.
        if (offline) return;

        setDispensersByChain((previous) => {
            const initial = {};
            for (const cid of chains) {
                initial[cid] = {
                    loading: true,
                    rows: previous[cid]?.rows || [],
                    error: null,
                };
            }
            return initial;
        });

        let cancelled = false;

        for (const cid of chains) {
            const addrs = (addressesByChain[cid] || [])
                .map((a) => a.address)
                .filter((address) => typeof address === 'string' && address.length > 0);
            if (addrs.length === 0) {
                if (!cancelled) {
                    setDispensersByChain((prev) => ({
                        ...prev,
                        [cid]: { loading: false, rows: [], error: null },
                    }));
                }
                continue;
            }

            Promise.all(addrs.map((addr) =>
                messaging.getDispensersForSource({ chainId: cid, address: addr })
                    .then((resp) => ({ addr, rows: extractRows(resp) }))
                    .catch((err) => ({
                        addr,
                        error: userFacingMessage(
                            err,
                            t(
                                'screen.DispensersList.loadDispensersFailed',
                                undefined,
                                'Failed to load dispensers.',
                            ),
                        ),
                    }))
            )).then((results) => {
                if (cancelled) return;
                /** @type {any[]} */
                const merged = [];
                const errs = [];
                for (const r of results) {
                    if (r.error) errs.push(`${short(r.addr)}: ${r.error}`);
                    else merged.push(...r.rows);
                }
                // De-dupe by action_index in case an address appears twice.
                const seen = new Set();
                const uniq = merged.filter((row) => {
                    const key = String(row.action_index ?? row.tx_hash ?? JSON.stringify(row));
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                uniq.sort((a, b) => Number(b.block_index || 0) - Number(a.block_index || 0));
                setDispensersByChain((prev) => ({
                    ...prev,
                    [cid]: {
                        loading: false,
                        rows: uniq,
                        error: errs.length > 0 ? errs.join('; ') : null,
                    },
                }));
                // The list lane carries no cancel time, so a closing row's
                // countdown needs the cancels feed. It is keyed by the cancelling
                // address (the creator or the dispenser address), so it is read
                // once per distinct address of a closing row, never per row, and
                // not at all when nothing is closing.
                const closing = uniq.filter((row) => flowsLib.dispenserLiveState(row).status === 'cancelling');
                if (closing.length === 0 || typeof messaging.getDispenserLifecycle !== 'function') return;
                const cancelAddrs = [...new Set(closing.flatMap((row) => [row.source, row.address]).filter(Boolean))];
                Promise.all(cancelAddrs.map((addr) => messaging
                    .getDispenserLifecycle({ chainId: cid, kind: 'cancels', query: addr, type: 'address' })
                    .then((r) => extractRows(r))
                    .catch(() => [])))
                    .then((lists) => {
                        if (cancelled) return;
                        const cancelRows = lists.flat();
                        const found = {};
                        for (const row of closing) {
                            const ts = dispenserCancelTimestamp(cancelRows, row.action_index);
                            if (ts != null) found[`${cid}:${row.action_index}`] = ts;
                        }
                        if (Object.keys(found).length > 0) setCancelTimes((prev) => ({ ...prev, ...found }));
                    });
            });
        }
        return () => { cancelled = true; };
    }, [addressesByChain, chainsWithAddresses, messaging, dispensersReload, offline]);
    // Re-render once a minute while any closing row shows a countdown, and
    // re-read the protocol time of each chain with one, at most once per
    // CHAIN_TIME_REFRESH_MS. The key is a sorted list so it only changes when
    // the set of chains does.
    const countdownChains = [...new Set(Object.keys(cancelTimes)
        .map((key) => key.slice(0, key.lastIndexOf(':'))))].sort().join(',');
    useEffect(() => {
        if (!countdownChains || !source.live) return undefined;
        let stopped = false;
        let lastReadMs = -Infinity;
        const chains = countdownChains.split(',');
        const tick = () => {
            const now = Date.now();
            setNowMs(now);
            if (now - lastReadMs < CHAIN_TIME_REFRESH_MS) return;
            if (typeof messaging.getChainTipBlockTime !== 'function') return;
            lastReadMs = now;
            for (const chainId of chains) {
                // A failed read keeps the chain's last reading.
                messaging.getChainTipBlockTime({ chainId, withProtocolTime: true })
                    .then((r) => {
                        if (stopped) return;
                        const clock = chainClockFromTipRead(r, Date.now());
                        setChainClocks((prev) => ({ ...prev, [chainId]: clock }));
                    })
                    .catch(() => {});
            }
        };
        tick();
        const stopTimer = startVisibleInterval(tick, 60000);
        return () => { stopped = true; stopTimer(); };
    }, [countdownChains, messaging, source.live]);
    // Flatten every chain's rows into one list, newest first. Each row is
    // annotated with its chainId for the network overlay + detail link.
    const allRows = useMemo(() => {
        /** @type {any[]} */
        const out = [];
        for (const [cid, state] of Object.entries(dispensersByChain)) {
            for (const row of (state.rows || [])) out.push({ ...row, chainId: cid });
        }
        out.sort((a, b) => Number(b.block_index || 0) - Number(a.block_index || 0));
        return out;
    }, [dispensersByChain]);
    const marketRows = marketState.key === marketKey ? marketState.rows : [];
    const rowsForView = view === 'all' ? marketRows : allRows;

    // This list lane serves ORACLE_ADDRESS but no price for a Mode B row, so
    // its price comes from the oracle's own feeds.
    const oracleEntries = useMemo(
        () => source.live && view === 'mine'
            ? rowsForView.map((row) => ({ chainId: row.chainId, row }))
            : [],
        [rowsForView, source.live, view],
    );
    const oracleFeedsFor = useOracleFeeds(messaging, oracleEntries);

    const anyLoading = useMemo(() => {
        const states = Object.values(dispensersByChain);
        if (states.length === 0) return chainsWithAddresses.length > 0;
        return states.some((s) => s.loading);
    }, [dispensersByChain, chainsWithAddresses]);

    const hasLoadErrors = useMemo(
        () => Object.values(dispensersByChain).some((state) => state.error),
        [dispensersByChain],
    );
    const activeLoading = view === 'all'
        ? Boolean(marketKey && !nativeMarketUnsupported
            && (marketState.key !== marketKey || marketState.loading))
        : anyLoading;
    const activeError = view === 'all'
        ? (marketState.key === marketKey ? marketState.error : null)
        : (hasLoadErrors ? t(
            'screen.DispensersList.loadSomeFailed',
            undefined,
            "Couldn't load some dispensers. Try again.",
        ) : null);
    const selectedAsset = String(marketAsset?.tick || '').toUpperCase();

    const visibleRows = useMemo(() => {
        const q = query.trim().toLowerCase();
        return rowsForView.filter((row) => {
            if (view === 'all') {
                const sideAsset = marketSide === 'buy' ? giveAsset(row) : getAsset(row);
                if (sideAsset !== selectedAsset) return false;
            }
            if (network !== 'all' && coinFromChainId(row.chainId) !== network) return false;
            // Status narrows by the lifecycle state the row badge shows.
            if (statusFilter !== 'all' && statusGroup(row) !== statusFilter) return false;
            if (!q) return true;
            const label = row.address ? dispenserLabels[row.address] : undefined;
            return [
                row.give_tick, row.give_coin, row.get_tick, row.get_coin, row.status,
                row.current_status, row.memo, row.address, row.source, label,
                String(row.action_index ?? ''),
            ].some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
        });
    }, [rowsForView, view, marketSide, selectedAsset, query, network, statusFilter, dispenserLabels]);

    // Sort orders the filtered rows (Newest first is the default).
    const sortedRows = useMemo(() => {
        const rows = [...visibleRows];
        const at = (row) => Number(row.block_index || 0);
        if (sortBy === 'oldest') rows.sort((a, b) => at(a) - at(b));
        else if (sortBy === 'token') rows.sort((a, b) => giveAsset(a).localeCompare(giveAsset(b)) || (at(b) - at(a)));
        else rows.sort((a, b) => at(b) - at(a));
        return rows;
    }, [visibleRows, sortBy]);
    const coinFamilies = useMemo(
        () => [...new Set((view === 'all' && marketAsset?.chainId
            ? [marketAsset.chainId]
            : chainsWithAddresses).map((cid) => coinFromChainId(cid)))],
        [chainsWithAddresses, view, marketAsset?.chainId],
    );

    const requestedDispenser = selectedDispenser ?? localPick;
    const shownDispenser = useMemo(() => {
        if (!twoPanel) return null;
        if (requestedDispenser) return requestedDispenser;
        const ready = view === 'all'
            ? marketState.key === marketKey && !marketState.loading
            : Boolean(addressesByChain);
        if (!ready) return null;
        const maySeedDefault = (view === 'all' && marketSide === 'buy')
            || (!marketReadSupported || !marketAsset);
        if (!maySeedDefault || activeLoading) return null;
        const first = sortedRows[0];
        return first ? dispenserRef(first) : null;
    }, [twoPanel, view, marketSide, marketReadSupported, marketAsset, marketState.key, marketState.loading, marketKey, addressesByChain, requestedDispenser, activeLoading, sortedRows]);
    const shownRow = shownDispenser
        ? sortedRows.find((row) => sameDispenser(row, shownDispenser))
        : null;
    const dataPending = view === 'all'
        ? marketState.key !== marketKey || marketState.loading
        : !addressesByChain || anyLoading;
    const showPanel = twoPanel && listShown;
    useEffect(() => {
        if (showPanel && shownDispenser && !requestedDispenser) setLocalPick(shownDispenser);
        if (showPanel && shownDispenser && !sameDispenser(shownDispenser, selectedDispenser)) {
            onSelectDispenser?.(shownDispenser);
        }
    }, [showPanel, shownDispenser, requestedDispenser, selectedDispenser, onSelectDispenser]);
    // A row picked on the wide layout hands focus to the detail's heading, as
    // opening the detail page does on a phone; the first dispenser shown by
    // default takes no focus. The detail may still be loading its code, so
    // the heading is awaited.
    const [focusPick, setFocusPick] = useState(0);
    const pickDispenser = (ref) => {
        setLocalPick(ref);
        setFocusPick((n) => n + 1);
        onSelectDispenser?.(ref);
    };
    useEffect(() => {
        const root = layoutRef.current;
        if (!focusPick || !root) return undefined;
        const heading = () => /** @type {HTMLElement | null} */ (root.querySelector('[data-panel-detail-heading]'));
        const found = heading();
        if (found) {
            found.focus({ preventScroll: true });
            return undefined;
        }
        const observer = new MutationObserver(() => {
            const late = heading();
            if (!late) return;
            observer.disconnect();
            late.focus({ preventScroll: true });
        });
        observer.observe(root, { childList: true, subtree: true });
        return () => observer.disconnect();
    }, [focusPick, layoutRef]);

    // The title bar holds the filter and New dispenser icons. The fixed list
    // header holds the marketplace controls above the scrolling rows.
    // i18n-ignore: developer layout note, not rendered
    const filterMenu = (
        <ListFilterMenu
            query={query}
            onQueryChange={setQuery}
            active={statusFilter !== 'all' || sortBy !== 'newest'}
            label={t('screen.DispenserExplorer.filterDispensers', undefined, 'Filter dispensers')}
            searchPlaceholder={t('routes.addressList.search', undefined, "Search")}
            searchLabel={t('screen.DispensersList.searchDispensers', undefined, 'Search dispensers')}
            chainRegistry={chainRegistry}
            coinFamilies={coinFamilies}
            networkFilter={network}
            onNetworkFilterChange={setNetwork}
        >
            <Select
                label={t('governance.statusFilter.label', undefined, 'Status')}
                help={t(
                    'screen.DispensersList.statusHelp',
                    undefined,
                    'Shows only dispensers in the status you pick, such as open or sold out.',
                )}
                size="md"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
            >
                <Select.Option value="all" icon={<Icon.ListIcon />}>{t('history.filters.allStatuses', undefined, 'All statuses')}</Select.Option>
                <Select.Option value="open" icon={<Icon.PlayIcon />}>{t('governance.statusFilter.open', undefined, 'Open')}</Select.Option>
                <Select.Option value="closing" icon={<Icon.ClockIcon />}>{t('mySwaps.status.cancelling', undefined, 'Closing')}</Select.Option>
                <Select.Option value="soldout" icon={<Icon.CheckIcon />}>{t('screen.DispensersList.soldOut', undefined, 'Sold out')}</Select.Option>
                <Select.Option value="limit" icon={<Icon.MaxIcon />}>{t('screen.DispensersList.limitReached', undefined, 'Limit reached')}</Select.Option>
                <Select.Option value="closed" icon={<Icon.LockIcon />}>{t('governance.statusFilter.closed', undefined, 'Closed')}</Select.Option>
                <Select.Option value="expired" icon={<Icon.HistoryIcon />}>{t('mySwaps.status.expired', undefined, 'Expired')}</Select.Option>
            </Select>
            <Select
                label={t('home.filter.sort', undefined, 'Sort')}
                help={t(
                    'screen.DispensersList.sortHelp',
                    undefined,
                    'The order your dispensers are listed in: newest, oldest, or by token name.',
                )}
                size="md"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
            >
                <Select.Option value="newest" icon={<Icon.HistoryIcon />}>{t('screen.StakingList.newestFirst', undefined, 'Newest first')}</Select.Option>
                <Select.Option value="oldest" icon={<Icon.ClockIcon />}>{t('screen.StakingList.oldestFirst', undefined, 'Oldest first')}</Select.Option>
                <Select.Option value="token" icon={<Icon.TokenIcon />}>{t('screen.StakingList.tokenAToZ', undefined, 'Token A to Z')}</Select.Option>
            </Select>
        </ListFilterMenu>
    );
    const viewToggle = (
        <SegmentedControl
            aria-label={t('screen.DispensersList.views', undefined, 'Dispenser views')}
            value={view}
            onChange={(next) => {
                setView(next);
            }}
            items={[
                { id: 'all', disabled: !marketReadSupported, label: <><Icon.GridIcon aria-hidden="true" /><span>{t('components.listPickerScreen.tabAll', undefined, "All")}</span></> },
                { id: 'mine', label: <><Icon.WalletIcon aria-hidden="true" /><span>{t('routes.dispensersList.myDispensers')}</span></> },
            ]}
        />
    );
    const marketTick = marketAsset?.displayName || marketAsset?.tick || t(
        'screen.DispensersList.assetFallback',
        undefined,
        'an asset',
    );
    const marketCardLabel = marketSide === 'buy'
        ? t('components.giveGet.youGet', undefined, 'You get')
        : t('screen.DispensersList.youPayWith', undefined, 'You pay with');
    const marketCardHelp = marketSide === 'buy'
        ? t('screen.DispensersList.giveAsset', { asset: marketTick }, 'Dispensers that give {asset}')
        : t('screen.DispensersList.takeAsset', { asset: marketTick }, 'Dispensers that take {asset} as payment');
    const marketCardSide = {
        label: marketCardLabel,
        asset: marketAsset,
        assetLabel: t('screen.DispensersList.marketAsset', undefined, 'Market asset'),
        assetPlaceholder: t('send.selectAsset', undefined, 'Select an asset'),
        onOpenAsset: onChangeMarket,
        amount: '',
        onAmountChange: () => {},
        amountLabel: t('screen.DispensersList.marketAmount', undefined, 'Market amount'),
        footNote: marketCardHelp,
    };
    const marketSelector = view === 'all' ? (
        <div className={local.marketChoiceCard} data-market-side={marketSide}>
            <GiveGetQuick
                give={marketCardSide}
                get={marketCardSide}
                singleSide
                onFlip={() => {
                    setMarketSide((current) => current === 'buy' ? 'sell' : 'buy');
                }}
                flipLabel={t('screen.DispensersList.flipTo', {
                    side: marketSide === 'buy'
                        ? t('screen.DispensersList.youPayWith', undefined, 'You pay with')
                        : t('components.giveGet.youGet', undefined, 'You get'),
                    asset: marketTick,
                }, 'Flip to {side} {asset}')}
            />
        </div>
    ) : null;
    const listToolbar = (
        <div className={local.toolbarStack}>
            {viewToggle}
            {marketSelector}
        </div>
    );
    const header = (
        <PageHeader
            onBack={onBack}
            backLabel={t('screen.StakingList.backToHome', undefined, 'Back to home')}
            title={t('addressList.detail.dispensers', undefined, "Dispensers")}
            trailing={(
                <>
                    {filterMenu}
                    {onCreateDispenser ? (
                        <Button
                            variant="secondary"
                            icon={<Icon.PlusIcon />}
                            aria-label={t('screen.DispensersList.newDispenser', undefined, 'New dispenser')}
                            title={t('screen.DispensersList.newDispenser', undefined, 'New dispenser')}
                            onClick={() => onCreateDispenser()}
                        >
                            {null}
                        </Button>
                    ) : null}
                </>
            )}
        />
    );
    const wrap = (body, notices = null) => {
        if (!showPanel) {
            return (
                <Screen variant={variant} header={header}>
                    <div ref={layoutRef} className={listDetailStyles.layoutRoot} data-list-detail="list">
                        <ListPage notices={notices} toolbar={listToolbar}>{body}</ListPage>
                    </div>
                </Screen>
            );
        }
        const detailSkeleton = <div aria-hidden="true"><Skeleton height={190} /></div>;
        const detailEmpty = (
            <EmptyState
                title={t('screen.DispensersList.selectDispenser', undefined, 'Select a dispenser')}
                body={t(
                    'screen.DispensersList.selectDispenserBody',
                    undefined,
                    'Choose a dispenser from the list to see its details.',
                )}
            />
        );
        const detailPlaceholder = dataPending && !offline ? detailSkeleton : detailEmpty;
        return (
            <Screen variant={variant} header={header} bodyClassName={listDetailStyles.twoPanelBody}>
                <ListDetailSplit
                    measureRef={layoutRef}
                    storageKey="dispensers"
                    resizeLabel={t(
                        'screen.DispensersList.resizeList',
                        undefined,
                        'Resize the dispensers list',
                    )}
                    resizeHint={t(
                        'screen.DispensersList.resizeListHint',
                        undefined,
                        'Drag to resize the dispensers list, or press Enter to reset.',
                    )}
                    layoutName="two-panel"
                    listMax={420}
                    listHeader={<ListPage notices={notices} toolbar={listToolbar} />}
                    list={<ListPage>{body}</ListPage>}
                    listLabel={t('addressList.detail.dispensers', undefined, "Dispensers")}
                    detailLabel={shownRow
                        ? t('screen.DispensersList.assetDispenserNumber', {
                            asset: giveAsset(shownRow) || t(
                                'send.asset',
                                undefined,
                                'Asset',
                            ),
                            index: shownRow.action_index,
                        }, '{asset} dispenser #{index}')
                        : shownDispenser ? t('screen.DispensersList.dispenserNumber', {
                            index: shownDispenser.actionIndex,
                        }, 'Dispenser #{index}') : t('routes.manageToken.dispenser', undefined, "Dispenser")}
                    detailBusy={!shownDispenser && dataPending && !offline}
                    detailFallback={detailSkeleton}
                    detail={shownDispenser ? (
                        <Fragment key={`${shownDispenser.chainId}:${shownDispenser.actionIndex}`}>
                            {renderDispenser(shownDispenser)}
                        </Fragment>
                    ) : detailPlaceholder}
                />
            </Screen>
        );
    };

    if (detailRoute && !(measured && twoPanel)) {
        if (!measured) {
            return (
                <Screen variant={variant} header={header}>
                    <div ref={layoutRef} className={listDetailStyles.layoutRoot} data-list-detail="measuring" />
                </Screen>
            );
        }
        return renderDispenserPage(selectedDispenser, { measureRef: layoutRef });
    }

    if (view === 'mine' && addressesError) {
        return wrap(
            null,
            <StatusMessage
                variant="error"
                className={styles.entryDescription}
                recovery={{
                    label: t('common.tryAgain', undefined, "Try Again"),
                    onAction: () => {
                        setAddressesError(null);
                        setAddressesByChain(null);
                        setAddressesReload((value) => value + 1);
                    },
                }}
            >
                {addressesError}
            </StatusMessage>,
        );
    }
    if (view === 'mine' && !addressesByChain) {
        return wrap(
            <div role="status" aria-label={t('screen.DispenserExplorer.loadingDispensers', undefined, 'Loading dispensers')}>
                <Skeleton.List rows={5} />
            </div>,
        );
    }
    if (view === 'mine' && chainsWithAddresses.length === 0) {
        return wrap(
            <EmptyState
                title={t('screen.ContractsList.noSupportedAddress', undefined, 'No supported address')}
                body={t(
                    'screen.DispensersList.noSupportedAddressBody',
                    undefined,
                    'A supported address is required before dispensers can be created or viewed.',
                )}
            />,
        );
    }
    const retryActive = () => {
        if (view === 'all') setMarketReload((value) => value + 1);
        else {
            setDispensersByChain({});
            setDispensersReload((value) => value + 1);
        }
    };
    const notice = activeError && !offline ? (
        <StatusMessage
            variant="error"
            className={styles.entryDescription}
            recovery={{ label: t('common.tryAgain', undefined, "Try Again"), onAction: retryActive }}
        >
            {activeError}
        </StatusMessage>
    ) : null;
    const body = nativeMarketUnsupported ? (
        <EmptyState
            title={t('screen.DispensersList.marketUnavailable', undefined, 'Market unavailable')}
            body={t(
                'screen.DispensersList.marketUnavailableBody',
                undefined,
                "Choose a token market because explorer discovery isn't available for native coin dispensers yet.",
            )}
        />
    ) : !marketAsset && view === 'all' ? (
        <EmptyState
            title={t('screen.DispensersList.noMarketSelected', undefined, 'No market selected')}
            body={t(
                'screen.DispensersList.noMarketSelectedBody',
                undefined,
                'Choose a token to view its dispensers.',
            )}
        />
    ) : offline && rowsForView.length === 0 ? (
        <OfflineEmptyState
            body={view === 'mine'
                ? t(
                    'screen.DispensersList.mineOfflineBody',
                    undefined,
                    'Your dispensers load when the connection returns.',
                )
                : t(
                    'screen.DispensersList.offlineBody',
                    undefined,
                    'Dispensers load when the connection returns.',
                )}
            onRetry={recheck}
        />
    ) : activeLoading && visibleRows.length === 0 ? (
                <div role="status" aria-label={t('screen.DispenserExplorer.loadingDispensers', undefined, 'Loading dispensers')}>
                    <Skeleton.List rows={5} />
                </div>
    ) : activeError && rowsForView.length === 0 ? (
                null
    ) : visibleRows.length === 0 ? (
                rowsForView.length === 0 ? (
                    <EmptyState
                        title={view === 'all' ? t('screen.DispensersList.noSideDispensers', {
                            side: marketSide,
                        }, 'No {side} dispensers') : t(
                            'screen.DispensersList.noDispensersYet',
                            undefined,
                            'No dispensers yet',
                        )}
                        body={view === 'all'
                            ? t('screen.DispensersList.noAssetDispensers', {
                                verb: marketSide === 'buy'
                                    ? t('screen.DispensersList.give', undefined, 'give')
                                    : t('screen.DispensersList.accept', undefined, 'accept'),
                                asset: selectedAsset,
                            }, 'No dispensers {verb} {asset}.')
                            : t(
                                'screen.DispensersList.noDispensersBody',
                                undefined,
                                'A dispenser sells an asset at a fixed price.',
                            )}
                    />
                ) : (
                    <EmptyState
                        title={t(
                            'screen.DispenserExplorer.noMatchingDispensers',
                            undefined,
                            'No matching dispensers',
                        )}
                        body={t(
                            'screen.MyOrdersView.noMatchesBody',
                            undefined,
                            'Change or clear the filter to see more.',
                        )}
                    />
                )
    ) : (
                <ul className={local.list}>
                    {sortedRows.map((row) => (
                        <li
                            className={local.listItem}
                            key={`${row.chainId}:${row.action_index}`}
                            data-selected={showPanel && sameDispenser(row, shownDispenser) ? 'true' : undefined}
                        >
                            {view === 'all' ? (
                                <MarketDispenserRow
                                    row={row}
                                    split={showPanel}
                                    selected={showPanel && sameDispenser(row, shownDispenser)}
                                    onSelect={() => {
                                        const ref = dispenserRef(row);
                                        if (twoPanel) pickDispenser(ref);
                                        else onOpenDispenser(ref.chainId, ref.actionIndex);
                                    }}
                                />
                            ) : (
                                <DispenserRow
                                    row={row}
                                    split={showPanel}
                                    label={row.address ? dispenserLabels[row.address] : undefined}
                                    oracleFeeds={oracleFeedsFor(row.chainId, row)}
                                    cancelTimestamp={cancelTimes[`${row.chainId}:${row.action_index}`]}
                                    nowMs={nowMs}
                                    chainClock={chainClocks[row.chainId] || null}
                                    selected={showPanel && sameDispenser(row, shownDispenser)}
                                    onSelect={() => {
                                        const ref = dispenserRef(row);
                                        if (twoPanel) pickDispenser(ref);
                                        else onOpenDispenser(ref.chainId, ref.actionIndex);
                                    }}
                                    allowRemoteImages={allowRemoteImages}
                                />
                            )}
                        </li>
                    ))}
                </ul>
    );
    return wrap(body, notice);
}

// The Status filter's group for a row, from the lifecycle status its badge shows.
function statusGroup(row) {
    const status = String(flowsLib.dispenserLiveState(row).status || '');
    if (status === 'cancelling') return 'closing';
    if (status === 'empty' || status === 'complete') return 'soldout';
    if (status === 'max_dispenses_reached') return 'limit';
    if (status === 'cancelled' || status === 'closed') return 'closed';
    if (status === 'expired') return 'expired';
    return status === 'open' ? 'open' : 'other';
}

function MarketDispenserRow({ row, onSelect, selected = false, split = false }) {
    const give = giveAsset(row) || '?';
    const get = getAsset(row) || '?';
    const stock = stockForRow(row);
    return (
        <ListRow
            type="button"
            className={local.marketRow}
            data-xc-split-row={split ? '' : undefined}
            onClick={onSelect}
            aria-current={selected ? 'true' : undefined}
            aria-label={t('screen.DispensersList.openDispenser', {
                asset: give,
                index: row.action_index ?? '?',
            }, 'Open {asset} dispenser #{index}')}
            chevron
            leading={<TickerIcon chainId={row.chainId} tick={give} />}
            title={<DispenserRowSummary row={row} stock={stock} give={give} get={get} />}
        />
    );
}

function DispenserRow({ row, label, oracleFeeds, cancelTimestamp, nowMs, chainClock, onSelect, allowRemoteImages, selected = false, split = false }) {
    const chainIconUrl = branding.chainIconSmallUrl(row.chainId);
    const givenImageUrl = isAssetImageSourceAllowed(row.imageUrl, allowRemoteImages)
        ? row.imageUrl
        : null;
    const ownIconUrl = useTokenIcon(row.chainId, row.give_tick, { skip: isInlineImage(givenImageUrl) });
    const tokenImageUrl = ownIconUrl || givenImageUrl;
    // Badge the LIFECYCLE state (open / cancelling / cancelled / expired /
    // complete), not the create action's validity: `row.status` is frozen at
    // 'valid' forever, which dressed every dispenser - cancelled and drained
    // ones included - in the same badge. dispenserLiveState resolves the
    // list lane's `current_status`, demo fixtures' `status`, and falls back
    // to validity against an explorer that predates the lifecycle column.
    const status = String(flowsLib.dispenserLiveState(row).status || '?');
    // A cancelling dispenser is in its close window: say "Closing", with the
    // countdown when the cancel time is known.
    const closeEta = status === 'cancelling' && cancelTimestamp != null
        ? dispenserCloseEta(cancelTimestamp, { nowMs, ...(chainClock || {}) })
        : null;
    const badge = status === 'cancelling'
        ? (closeEta ? t('screen.DispensersList.closingCountdown', {
            countdown: closeEta.shortCountdown,
        }, 'Closing, {countdown}') : t('mySwaps.status.cancelling', undefined, "Closing"))
        : dispenserStatusLabel(status);
    const give = giveAsset(row) || '?';
    const get = getAsset(row) || '?';
    const stock = stockForRow(row);
    return (
        <ListRow
            type="button"
            className={local.row}
            data-xc-split-row={split ? '' : undefined}
            onClick={onSelect}
            aria-current={selected ? 'true' : undefined}
            aria-label={t('screen.DispensersList.openDispenser', {
                asset: row.give_tick || '?',
                index: row.action_index ?? '?',
            }, 'Open {asset} dispenser #{index}')}
            chevron
            leading={<span className={local.iconWrap}>
                {ownIconUrl ? null : <span
                    className={local.iconLetter}
                    style={{ background: tickerColor(row.give_tick || '?'), color: '#FFFFFF' }}
                    aria-hidden="true"
                >
                    {(row.give_tick || '?').slice(0, 1)}
                </span>}
                {tokenImageUrl ? (
                    <img
                        src={tokenImageUrl}
                        alt=""
                        aria-hidden="true"
                        className={local.iconImg}
                        loading="lazy"
                        decoding="async"
                        style={{ position: 'absolute', inset: 0 }}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                ) : null}
                {chainIconUrl ? (
                    <img
                        src={chainIconUrl}
                        alt=""
                        aria-hidden="true"
                        className={local.chainOverlay}
                        loading="lazy"
                        decoding="async"
                    />
                ) : null}
            </span>}
            title={(
                <DispenserRowSummary
                    row={row}
                    stock={stock}
                    give={give}
                    get={get}
                    status={status}
                    badge={badge}
                    badgeTitle={closeEta && !closeEta.pastDue ? t(
                        'screen.DispensersList.earliestClose',
                        { time: new Date(closeEta.closeAtMs).toLocaleString() },
                        'Earliest close {time}',
                    ) : undefined}
                    label={label}
                    oracleFeeds={oracleFeeds}
                />
            )}
        />
    );
}

function DispenserRowSummary({ row, stock, give, get, status, badge, badgeTitle, oracleFeeds }) {
    const mine = status != null;
    const payText = mine ? dispenserFillPriceLabel(row, oracleFeeds) : `${formatNum(row.get_amount)} ${get}`;
    return (
        <span className={local.rowSummary}>
            <span className={local.primaryLine}>
                <strong className={local.rowAmount}>
                    <bdi dir="ltr">{`${formatNum(row.give_amount)} ${give}`}</bdi>
                </strong>
                {mine ? (
                    <span
                        className={`${local.status} ${local[`status_${status}`] || ''}`}
                        title={badgeTitle}
                    >
                        {badge}
                    </span>
                ) : <span className={local.stockCount}>{stock.label}</span>}
            </span>
            <span className={local.secondaryLine}>
                <span className={local.priceText}>
                    <span>{t('screen.DispensersList.forPrice', undefined, 'for ')}</span>
                    <strong><bdi dir="ltr">{payText}</bdi></strong>
                </span>
                {mine ? <span className={local.stockCount}>{stock.label}</span> : null}
            </span>
            <span
                className={local.stockTrack}
                role="progressbar"
                aria-label={t('screen.DispensersList.stock', { asset: give }, '{asset} stock')}
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={stock.percent}
                aria-valuetext={stock.label}
            >
                <span className={local.stockFill} style={{ width: `${stock.percent}%` }} />
            </span>
        </span>
    );
}

function stockForRow(row) {
    return dispenserStock({
        remainingEscrow: flowsLib.dispenserLiveState(row).giveRemaining,
        giveAmount: row.give_amount,
        originalEscrow: row.original_give_escrow ?? row.give_escrow,
        totalDispenses: row.total_dispenses ?? row.dispense_total,
        dispenseCount: row.dispense_count,
    });
}

function giveAsset(row) {
    return String(row?.give_tick || row?.give_coin || '').toUpperCase();
}

function getAsset(row) {
    return String(row?.get_tick || row?.get_coin || '').toUpperCase();
}

function dispenserRef(row) {
    return { chainId: row.chainId, actionIndex: String(row.action_index) };
}

function sameDispenser(a, b) {
    return Boolean(a && b)
        && String(a.chainId) === String(b.chainId)
        && String(a.actionIndex ?? a.action_index) === String(b.actionIndex ?? b.action_index);
}

// Thousands separators on the integer part of a decimal string, exact
// (no float round-trip): '4750' -> '4,750', '0.005' stays '0.005'.
function formatNum(v) {
    if (v == null || v === '') return '?';
    const s = String(v);
    const [int, frac] = s.split('.');
    if (!/^\d+$/.test(int)) return s;
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return frac != null ? `${grouped}.${frac}` : grouped;
}

function extractRows(resp) {
    // Explorer returns { data: [...] } for list queries; be defensive
    // because some wrapper layers unwrap to a bare array.
    // A null or scalar entry is no dispenser; keeping it would throw in the
    // de-dupe and leave the whole chain's list unloaded.
    const rows = Array.isArray(resp) ? resp
        : Array.isArray(resp?.data) ? resp.data
            : Array.isArray(resp?.rows) ? resp.rows : [];
    return rows.filter((row) => row !== null && typeof row === 'object');
}

function short(addr) {
    if (!addr || typeof addr !== 'string') return '?';
    return addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr;
}
