// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
    Button,
    Screen,
    PageHeader,
    IconSelect,
    Skeleton,
    Icon,
    ListPage,
    EmptyState,
    StatusMessage,
    ListRow,
} from '@xchain-wallet/core/ui';
import { registry as registryLib } from '@xchain-wallet/core';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { isDemoWallet } from '../../flows/demoMode.js';
import { synthesizeDemoOwnedTokens } from '../../flows/demoFixtures.js';
import { coinFromChainId } from '../components/BalanceList.jsx';
import { useRecordRevision } from '../hooks/useRecordRevision.js';
import { readActiveAddresses, shownAddresses } from '../utils/activeAddresses.js';
import { ownedTokensAddressKey, readFreshOwnedTokens, writeOwnedTokensCache } from '../utils/ownedTokensCache.js';
import { TickerIcon } from '../components/TickerIcon.jsx';
import { ListFilterMenu } from '../components/ListFilterMenu.jsx';
import {
    LIST_DETAIL_MIN_WIDTH,
    ListDetailSplit,
    listDetailStyles,
    useWideContent,
} from '../components/PanelSplit.jsx';
import { BridgeOriginTick } from './BridgeOriginBadge.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/screens/g10a.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/walletMenu.js';
import '../../i18n/locales/en/screens/pinned23.js';
import styles from './MyTokens.module.css';

const chainRegistry = registryLib.defaultRegistry();
export const MY_TOKENS_PANEL_STORAGE_KEY = 'my-tokens';

/**
 * §40.5: "My Tokens". Lists every token the active address of each chain
 * currently OWNS, never what the wallet's other addresses own. That is not
 * the same set as the tokens it issued: a TRANSFER moves ownership, so a
 * token this address created and handed on drops off the list, and a token
 * someone transferred in shows up here even though it never issued it (D-82,
 * where every string on the page claimed issuance). Hosts the
 * Create-token affordance, and each row drills into TokenDetail, which
 * carries the owner-only actions (Mint, Destroy, Lock supply, …).
 *
 * Data source: messaging.getOwnedTokens({ chainId, address }), wraps
 * xchain-sdk's `getTokens(address, 'address')`, which the explorer
 * filters by `WHERE m.owner_id = ?` - ownership, not issuance.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} [props.accountId]                       active BIP44 account, whose active addresses are queried
 * @param {() => void} props.onBack
 * @param {() => void} props.onIssue                       open token creation
 * @param {(tick: string, chainId: string, row: { divisibility: number | null, locked: boolean }) => void} props.onSelectTick    drill into TokenDetail for a row
 * @param {(row: object) => import('react').ReactNode} [props.renderToken] render the embedded manage-token page on wide content
 */
export function MyTokens({ walletId, accountId, onBack, onIssue, onSelectTick, renderToken }) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    const canSplit = typeof renderToken === 'function';
    const [layoutRef, wideContent] = useWideContent(LIST_DETAIL_MIN_WIDTH, canSplit);
    const twoPanel = canSplit && wideContent;
    const [selectedTokenKey, setSelectedTokenKey] = useState(null);

    const [addressLoad, setAddressLoad] = useState(
        /** @type {{ scope: string, byChain: Record<string, Array<{ address: string }>> } | null} */ (null),
    );
    const [tokenLoad, setTokenLoad] = useState(
        /** @type {{ source: object, rows: Array<{ chainId: string, tick: string, totalSupply: string | null, maxSupply: string | null, description: string | null, locked: boolean, divisibility: number | null, ownerAddress: string }> } | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    const [tokensError, setTokensError] = useState(/** @type {string | null} */ (null));
    const [addressesReload, setAddressesReload] = useState(0);
    const [tokensReload, setTokensReload] = useState(0);
    const addressRevision = useRecordRevision('addresses');
    // Both reads name what they were made for, so no render, not even the
    // first one after a switch, shows the list of another address.
    const scope = JSON.stringify([walletId, accountId ?? null, addressesReload, addressRevision]);
    // The one address each chain is asked about, or null until it is known.
    const addressesByChain = addressLoad?.scope === scope ? addressLoad.byChain : null;
    const tokens = addressesByChain && tokenLoad?.source === addressesByChain ? tokenLoad.rows : null;
    // Try again reads past a fresh saved list; an open or a remount does not.
    const lastTokensReloadRef = useRef(tokensReload);
    const [query, setQuery] = useState('');
    // "Holding" narrows ownership to tokens whose supply the wallet still
    // holds; row.youOwn is a balance check, not an ownership check.
    const [mode, setMode] = useState(
        /** @type {'all' | 'holding' | 'locked' | 'unlocked'} */ ('all'),
    );
    // 'all' or a coin family (bitcoin, litecoin, dogecoin), as on Home.
    const [networkFilter, setNetworkFilter] = useState('all');

    useEffect(() => {
        let cancelled = false;
        setLoadError(null);
        setTokensError(null);
        if (typeof messaging?.getAddressesByChain !== 'function') {
            setLoadError(t('screen.MyTokens.addressListingUnavailable', {}, "Address listing isn't available in this shell."));
            return undefined;
        }
        Promise.all([
            messaging.getAddressesByChain(walletId, accountId),
            readActiveAddresses(messaging, walletId, accountId),
        ])
            .then(([byChain, active]) => {
                if (cancelled) return;
                const shown = shownAddresses(byChain, active);
                setAddressLoad({
                    scope,
                    byChain: Object.fromEntries(Object.keys(byChain || {}).map((chainId) => (
                        [chainId, shown[chainId] ? [shown[chainId]] : []]
                    ))),
                });
            })
            .catch(() => {
                if (!cancelled) setLoadError(t('screen.MyTokens.addressesLoadFailed', {}, "Couldn't load addresses. Try again."));
            });
        return () => { cancelled = true; };
    }, [walletId, accountId, messaging, scope]);

    useEffect(() => {
        if (!addressesByChain) return undefined;
        const setTokens = (rows) => setTokenLoad({ source: addressesByChain, rows });
        setTokenLoad(null);
        setTokensError(null);
        // A demo wallet's addresses never go to an explorer (issue #82), so its
        // issued tokens come from the fixtures.
        if (isDemoWallet(walletId)) {
            const owned = [];
            for (const [chainId, addrs] of Object.entries(addressesByChain)) {
                const ownerAddress = Array.isArray(addrs) && typeof addrs[0]?.address === 'string' ? addrs[0].address : '';
                for (const row of synthesizeDemoOwnedTokens(chainId)) owned.push({ ...row, chainId, ownerAddress });
            }
            setTokens(owned);
            return undefined;
        }
        if (typeof messaging?.getOwnedTokens !== 'function') {
            setTokensError(t('screen.MyTokens.ownershipLookupUnavailable', {}, "Token ownership lookup isn't available in this shell."));
            setTokens([]);
            return undefined;
        }
        const addressKey = ownedTokensAddressKey(addressesByChain);
        const retry = lastTokensReloadRef.current !== tokensReload;
        lastTokensReloadRef.current = tokensReload;
        const saved = retry ? null : readFreshOwnedTokens(walletId, addressKey);
        if (saved) {
            setTokens(saved);
            return undefined;
        }
        const requestedAt = Date.now();
        let cancelled = false;
        const calls = [];
        for (const [chainId, addrs] of Object.entries(addressesByChain)) {
            if (!Array.isArray(addrs)) continue;
            for (const a of addrs) {
                const address = typeof a?.address === 'string' ? a.address : null;
                if (!address) continue;
                calls.push(
                    messaging.getOwnedTokens({ chainId, address })
                        .then((rows) => ({
                            failed: false,
                            rows: (Array.isArray(rows) ? rows : []).map((r) => ({
                                ...r,
                                chainId,
                                ownerAddress: address,
                            })),
                        }))
                        .catch(() => ({ failed: true, rows: [] })),
                );
            }
        }
        if (calls.length === 0) {
            setTokens([]);
            return undefined;
        }
        Promise.all(calls).then((batches) => {
            if (cancelled) return;
            const seen = new Set();
            const merged = [];
            const failedCount = batches.filter((batch) => batch.failed).length;
            for (const batch of batches) {
                for (const row of batch.rows) {
                    const key = `${row.chainId}:${row.tick}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    merged.push(row);
                }
            }
            merged.sort((a, b) => {
                const ax = coinFromChainId(a.chainId);
                const bx = coinFromChainId(b.chainId);
                return ax.localeCompare(bx) || a.tick.localeCompare(b.tick);
            });
            if (failedCount > 0) {
                setTokensError(failedCount === batches.length
                    ? t('screen.pinned23.ownedTokensLoadFailed', undefined, "Couldn't load your owned tokens. Try again.")
                    : t('screen.MyTokens.partialLoadFailed', {}, "Some owned token lists couldn't be loaded. Results may be incomplete."));
            } else {
                writeOwnedTokensCache(walletId, addressKey, merged, requestedAt);
            }
            setTokens(merged);
        });
        return () => { cancelled = true; };
    }, [walletId, addressesByChain, messaging, tokensReload]);

    const filteredTokens = useMemo(() => {
        if (!tokens) return null;
        const q = query.trim().toLowerCase();
        return tokens.filter((row) => {
            if (networkFilter !== 'all' && coinFromChainId(row.chainId) !== networkFilter) return false;
            if (mode === 'holding' && !row.youOwn) return false;
            if (mode === 'locked' && row.locked !== true) return false;
            if (mode === 'unlocked' && row.locked !== false) return false;
            if (!q) return true;
            return (
                row.tick.toLowerCase().includes(q)
                || (row.description || '').toLowerCase().includes(q)
            );
        });
    }, [tokens, query, mode, networkFilter]);
    // The networks the wallet has addresses on, for Home's network picker in
    // the filter panel (G04: search, then network, then the page's pickers).
    const coinFamilies = useMemo(
        () => [...new Set(Object.keys(addressesByChain || {}).map((chainId) => coinFromChainId(chainId)).filter(Boolean))],
        [addressesByChain],
    );

    const isLoading = tokens === null && loadError === null;
    const isEmpty = tokens !== null && tokens.length === 0 && tokensError === null;
    const isFilteredEmpty = tokens !== null && tokens.length > 0
        && filteredTokens !== null && filteredTokens.length === 0;
    const shownToken = filteredTokens?.find(
        (row) => `${row.chainId}:${row.tick}` === selectedTokenKey,
    ) || filteredTokens?.[0] || null;

    const openToken = (row) => {
        if (twoPanel) {
            setSelectedTokenKey(`${row.chainId}:${row.tick}`);
            return;
        }
        onSelectTick(row.tick, row.chainId, row);
    };

    const header = (
        <PageHeader
            onBack={onBack}
            backLabel={t('screen.StakingList.backToHome', {}, 'Back to home')}
            title={t('components.leftNav.myTokens', {}, 'My Tokens')}
            trailing={(
                <>
                {/* The standard filter (search, then network, then type) on the
                    title line, left of Create token. */}
                <ListFilterMenu
                    query={query}
                    onQueryChange={setQuery}
                    chainRegistry={chainRegistry}
                    coinFamilies={coinFamilies}
                    networkFilter={networkFilter}
                    onNetworkFilterChange={setNetworkFilter}
                    active={mode !== 'all'}
                    label={t('settings.display.filterTokens', {}, 'Filter tokens')}
                    searchPlaceholder={t('home.filter.searchTokens', {}, 'Search tokens…')}
                    searchLabel={t('screen.MyTokens.searchLabel', {}, 'Search your tokens by ticker or description')}
                >
                    <IconSelect
                        size="md"
                        aria-label={t('screen.MyTokens.filterByType', {}, 'Filter tokens by type')}
                        value={mode}
                        onChange={(value) => setMode(
                            /** @type {'all' | 'holding' | 'locked' | 'unlocked'} */ (value),
                        )}
                        options={[
                            { value: 'all', label: t('screen.MyTokens.allTokens', {}, 'All tokens'), icon: <Icon.TokenListIcon /> },
                            { value: 'holding', label: t('screen.MyTokens.holding', {}, 'Holding'), icon: <Icon.CoinsIcon /> },
                            { value: 'locked', label: t('routes.manageToken.locked', {}, 'Locked'), icon: <Icon.LockIcon /> },
                            { value: 'unlocked', label: t('screen.MyTokens.unlocked', {}, 'Unlocked'), icon: <Icon.UnlockIcon /> },
                        ]}
                    />
                </ListFilterMenu>
                <Button
                    variant="ghost"
                    size="sm"
                    icon={<Icon.PlusIcon />}
                    onClick={onIssue}
                    aria-label={t('screen.MyTokens.createToken', {}, 'Create Token')}
                    title={t('screen.MyTokens.createToken', {}, 'Create Token')}
                />
                </>
            )}
        />
    );

    const listPage = (
        <ListPage className={styles.page} notices={loadError || tokensError ? (
                <>
                    {loadError ? (
                        <StatusMessage
                            variant="error"
                            recovery={{
                                label: t('common.tryAgain', {}, 'Try Again'),
                                onAction: () => setAddressesReload((value) => value + 1),
                            }}
                        >
                            {loadError}
                        </StatusMessage>
                    ) : null}
                    {tokensError ? (
                        <StatusMessage
                            variant="error"
                            recovery={{
                                label: t('common.tryAgain', {}, 'Try Again'),
                                onAction: () => setTokensReload((value) => value + 1),
                            }}
                        >
                            {tokensError}
                        </StatusMessage>
                    ) : null}
                </>
            ) : null}>

                {isLoading ? (
                    <div className={styles.loading} role="status" aria-label={t('screen.MyTokens.loading', {}, 'Loading owned tokens')}>
                        <Skeleton.List rows={3} />
                    </div>
                ) : null}

                {isEmpty ? (
                    <EmptyState
                        title={t('screen.MyTokens.emptyTitle', {}, 'No owned tokens yet')}
                        body={t('screen.MyTokens.emptyBody', {}, 'Tokens owned by the active address appear here.')}
                        actionLabel={t('screen.MyTokens.createToken', {}, 'Create Token')}
                        actionIcon={<Icon.PlusIcon />}
                        onAction={onIssue}
                    />
                ) : null}

                {isFilteredEmpty ? (
                    <EmptyState
                        title={t('history.empty.noMatchesTitle', {}, 'No results for these filters')}
                        body={t('screen.MyTokens.noResultsBody', {}, 'Reset the filters to see all tokens.')}
                        actionLabel={t('history.empty.clearFilters', {}, 'Reset Filters')}
                        actionIcon={<Icon.RefreshIcon />}
                        onAction={() => {
                            setQuery('');
                            setMode('all'); // i18n-ignore: internal filter identifier
                            setNetworkFilter('all'); // i18n-ignore: internal filter identifier
                        }}
                    />
                ) : null}

                {filteredTokens && filteredTokens.length > 0 ? (
                    /* Safari needs an explicit list role because this class removes list styling. */
                    <ul className={styles.list} role="list" data-xc-split-list={twoPanel ? '' : undefined}>
                        {filteredTokens.map((row) => (
                            <li key={`${row.chainId}:${row.tick}`}>
                                <ListRow
                                    onClick={() => openToken(row)}
                                    data-xc-split-row={twoPanel ? '' : undefined}
                                    aria-current={twoPanel && row === shownToken ? 'true' : undefined}
                                    aria-label={t('screen.MyTokens.openTokenDetails', { tick: row.tick }, 'Open {tick} token details')}
                                    leading={<span className={styles.rowChain} aria-hidden="true">
                                        <TickerIcon chainId={row.chainId} tick={row.tick} size={40} imageUrl={row.imageUrl || null} />
                                    </span>}
                                    title={(
                                        <span className={styles.rowTick}>
                                            {/* A bridged copy reads as its bare
                                                name plus an origin badge; the
                                                rooted wire name is on hover. */}
                                            <span className={styles.rowTickName} title={row.tick}>
                                                <BridgeOriginTick
                                                    tick={row.tick}
                                                    localCoin={coinFromChainId(row.chainId)}
                                                />
                                            </span>
                                            <span
                                                className={styles.supplyStatus}
                                                role="img"
                                                aria-label={row.locked
                                                    ? t('screen.MyTokens.supplyLocked', {}, 'Supply locked')
                                                    : t('screen.MyTokens.supplyUnlocked', {}, 'Supply unlocked')}
                                                title={row.locked
                                                    ? t('screen.MyTokens.supplyLocked', {}, 'Supply locked')
                                                    : t('screen.MyTokens.supplyUnlocked', {}, 'Supply unlocked')}
                                            >
                                                {row.locked ? <Icon.LockIcon /> : <Icon.UnlockIcon />}
                                            </span>
                                        </span>
                                    )}
                                    subtitle={row.description ? (
                                        <span className={styles.rowDescription}>
                                            {row.description}
                                        </span>
                                    ) : undefined}
                                    chevron
                                />
                            </li>
                        ))}
                    </ul>
                ) : null}
        </ListPage>
    );

    const detailKey = shownToken ? `${shownToken.chainId}:${shownToken.tick}` : 'loading';
    const detailFallback = (
        <div className={styles.loading} aria-hidden="true">
            <Skeleton height={190} />
        </div>
    );

    return (
        <Screen
            variant={variant}
            header={header}
            bodyClassName={twoPanel ? listDetailStyles.twoPanelBody : undefined}
        >
            {twoPanel ? (
                <ListDetailSplit
                    measureRef={layoutRef}
                    storageKey={MY_TOKENS_PANEL_STORAGE_KEY}
                    resizeLabel={t('screen.MyTokens.resizeLabel', {}, 'Resize the token list')}
                    resizeHint={t('screen.MyTokens.resizeHint', {}, 'Drag, use Left and Right, or press Enter to reset.')}
                    layoutName="my-tokens-two-panel"
                    list={listPage}
                    listLabel={t('walletMenu.row.myTokens', {}, 'My tokens')}
                    detail={shownToken ? (
                        <Fragment key={detailKey}>{renderToken(shownToken)}</Fragment>
                    ) : detailFallback}
                    detailLabel={shownToken
                        ? t('screen.MyTokens.tokenManagementForTicker', { ticker: shownToken.tick }, '{ticker} token management')
                        : t('screen.MyTokens.tokenManagement', {}, 'Token management')}
                    detailBusy={!shownToken}
                    detailFallback={detailFallback}
                />
            ) : (
                <div ref={layoutRef} className={listDetailStyles.layoutRoot} data-list-detail="my-tokens-list">
                    {listPage}
                </div>
            )}
        </Screen>
    );
}
