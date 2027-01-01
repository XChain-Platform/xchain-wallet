// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EmptyState, Icon, IconSelect, ListPage, Notice, PageHeader, Screen, SectionHeader, Skeleton } from '@xchain-wallet/core/ui';
import { ListFilterMenu } from '../components/ListFilterMenu.jsx';
import { registry as registryLib, flows as flowsLib } from '@xchain-wallet/core';
import {
    BalanceList,
    buildBalanceRows,
    buildNativeRow,
    buildPlatformTokenRow,
    sortByChainThenAsset,
    coinFromChainId,
} from '../components/BalanceList.jsx';
import { BalancesUncheckedState, useBalancesUnchecked } from '../components/BalancesUncheckedState.jsx';
import { bridgeDisplayTick } from './BridgeTick.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { readActiveAddresses } from '../utils/activeAddresses.js';
import { loadBalancesByChain } from '../utils/chainBalanceLoader.js';
import { balancesOfShown } from '../utils/displayBalances.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { useSettings } from '../hooks/useSettings.js';
import {
    pinnedTokensForWallet,
    pinnedTokensPatchForWallet,
    resolveSmallBalanceFiat,
} from '../../schemas/settings.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/airdrop.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/screens/g09.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/screens/g15.js';
import '../../i18n/locales/en/screens/pinned22.js';
import '../../i18n/locales/en/send.js';
import styles from './TokenPicker.module.css';

const PLATFORM_QUERY_MIN_CHARS = 3;
const PLATFORM_QUERY_DEBOUNCE_MS = 350;

const chainRegistry = registryLib.defaultRegistry();

// Rows show the chain only as an icon overlay, and every chain lists the same
// tickers, so the row's accessible name says which chain (without the network
// kind) the asset is on.
function tokenSelectionLabel(row) {
    const chain = chainRegistry.get(row.chainId)?.displayName;
    const chainContext = chain
        ? t('screen.TokenPicker.onChain', { chain }, ' on {chain}')
        : '';
    return t(
        'screen.TokenPicker.selectAsset',
        { asset: row.displayName || row.tick, chain: chainContext },
        'Select {asset}{chain}',
    );
}

function slowChainMessage(chain) {
    return t('screen.pinned22.slowChain', { chain }, "{chain} isn't responding. Its assets appear when it answers.");
}

function withoutRenderedChainLabels(rows) {
    return rows.map((row) => ({ ...row, chainDisplayName: '', networkKind: '' }));
}

function hasSpendableBalance(row) {
    if (row?.unavailable) return true;
    try {
        return BigInt(row?.quantity || 0) > 0n;
    } catch {
        return false;
    }
}

// A bridged copy is stored origin-rooted ('BTC.PEPECASH') and must not be
// listed by its wire name, which reads as a subasset of a token called BTC.
// Only the label moves: the row's own `tick`, which a selection hands back and
// the search still matches, is untouched.
function withBridgeName(row) {
    const { label, origin } = bridgeDisplayTick(row.tick, coinFromChainId(row.chainId));
    return origin ? { ...row, displayName: `${label} (from ${origin})` } : row;
}

// The first three names of tokens another address holds, then how many more.
function namesOf(rows) {
    const names = [...new Set(rows.map((row) => withBridgeName(row).displayName || row.tick))];
    const more = names.length > 3 ? ` +${names.length - 3}` : '';
    return `${names.slice(0, 3).join(', ')}${more}`;
}

// A plain decimal ("1234.5") as the atomic digits and places a balance row
// carries, or null for anything that is not a non-negative decimal.
function decimalToAtomic(value) {
    const text = String(value ?? '').trim();
    if (!/^\d+(\.\d+)?$/.test(text)) return null;
    const [whole, frac = ''] = text.split('.');
    const digits = `${whole}${frac}`.replace(/^0+(?=\d)/, '');
    return { quantity: digits, divisibility: frac.length };
}

// One row of a caller's explicit list. A row with its own quantity (what a
// contract holds) shows that amount; a row without one shows the wallet's own
// balance of the token, or 0 when the wallet holds none.
function explicitPickerRow(entry, walletRow, balanceReadFailed) {
    if (!entry || typeof entry.chainId !== 'string' || typeof entry.tick !== 'string' || !entry.tick) return null;
    const meta = { displayName: entry.displayName || entry.tick, imageUrl: null };
    if (entry.quantity == null) {
        if (walletRow) return walletRow;
        const row = buildPlatformTokenRow(entry.chainId, entry.tick, meta, chainRegistry);
        if (!row) return null;
        return balanceReadFailed
            ? { ...row, divisibility: 0, unavailable: 'all' }
            : { ...row, divisibility: 0 };
    }
    const row = buildPlatformTokenRow(entry.chainId, entry.tick, meta, chainRegistry);
    if (!row) return null;
    const atomic = decimalToAtomic(entry.quantity);
    return atomic ? { ...row, ...atomic } : { ...row, divisibility: 0, unavailable: 'all' };
}

/**
 * TokenPicker: the single "pick a coin or token" screen shared by the
 * Send and Receive quick-actions (and the markets coin/token picker).
 * Renders a flat scrollable balance list with an inline filter toolbar
 * (free-text search + an All / Coins / Tokens segmented control) docked
 * above it. Selecting a row hands {chainId, tick} to the host.
 *
 * `purpose` is the only behavioural switch:
 *   - `'send'`    : lists only spendable balances the wallet holds.
 *   - `'receive'` : also surfaces every active chain (receive is meaningful
 *                   before an address has a balance) and runs
 *                   the cross-chain "On the platform" token discovery so
 *                   the user can receive a token they have never held.
 *
 * Header title / icon / back-label and the filter props follow the
 * parent-vs-local pattern: when the shell passes controlled filter props
 * the picker stays in sync with the global filter; otherwise it owns its
 * own state. Hidden tokens (§27.4 / G073) are excluded; pinned tokens
 * (§27.3 / G072) sort to the top.
 *
 * Balances are those of one address per chain, never a total: the form's own
 * `from` address on its chain, the active address on every other. Tokens only
 * another address holds are not listed; one sentence says where they are.
 *
 * `rows` is how a form whose eligible tokens are not the wallet's balances
 * (a contract's holdings on Withdraw, the tokens this wallet owns on Bind)
 * still opens this one picker: the list is exactly those rows, under the same
 * header, filter and row style, with no spendable-balance or small-balance
 * trimming and no platform search, unless `searchPlatform` asks for it.
 *
 * @param {Array<{ chainId: string, tick: string, quantity?: string | null, displayName?: string }> | null} [props.rows]
 *   the only tokens the caller accepts; null while the caller loads them.
 *   `quantity` is a plain decimal shown as the row's balance; without it the
 *   row shows the wallet's own balance of that token.
 * @param {string} [props.emptyTitle]  explicit rows only: the empty list's title
 * @param {string} [props.emptyBody]   explicit rows only: the empty list's body
 * @param {boolean} [props.searchPlatform]  explicit rows only: the rows list
 *   first and a typed search also finds any token on the platform, on
 *   `chainIdFilter` (or the rows' own chains), in an "On the platform"
 *   section; for a form that accepts every token (an oracle prices any one)
 *
 * @param {object} props
 * @param {'send' | 'receive'} [props.purpose]  defaults to 'receive'
 * @param {string} props.walletId
 * @param {string} [props.accountId]
 * @param {{ chainId?: string | null, address?: string | null }} [props.from] the form's From address; without it the active address counts
 * @param {string} [props.networkFilter]
 * @param {string} [props.chainIdFilter] exact chain to show within a coin-family filter
 * @param {(coin: string) => void} [props.onNetworkFilterChange]
 * @param {string} [props.tokenQuery]
 * @param {(query: string) => void} [props.onTokenQueryChange]
 * @param {'all' | 'coins' | 'tokens'} [props.kindFilter]
 * @param {(kind: 'all' | 'coins' | 'tokens') => void} [props.onKindFilterChange]
 * @param {boolean} [props.kindLocked]  hide the kind segments because the
 * Caller's action only accepts one kind (BET escrows tokens, so the
 *   native coin is not a legal wager and must not be offered)
 * @param {string} [props.title]
 * @param {string} [props.backLabel]
 * @param {() => void} [props.onBack]
 * @param {import('react').ElementType} [props.listPageComponent]
 * @param {boolean} [props.embedded] render the picker body without its own Screen
 * @param {HTMLElement | null} [props.filterHost] portal target for the embedded picker's filter
 * @param {string | null} [props.selectedKey] current `chainId:tick` in a wide list-detail view
 * @param {boolean} [props.splitRows] render the embedded results as wide split rows
 * @param {(sel: { chainId: string, tick: string, kind?: string, displayName?: string, imageUrl?: string | null }) => void} [props.onFirstOption]
 * @param {(sel: { chainId: string, tick: string, kind?: string, displayName?: string, imageUrl?: string | null }) => void} props.onSelect
 */
export function TokenPicker({
    purpose = 'receive',
    walletId,
    accountId,
    from,
    networkFilter: networkFilterProp,
    chainIdFilter,
    onNetworkFilterChange: onNetworkFilterChangeProp,
    tokenQuery: tokenQueryProp,
    onTokenQueryChange: onTokenQueryChangeProp,
    kindFilter: kindFilterProp,
    onKindFilterChange: onKindFilterChangeProp,
    kindLocked = false,
    title,
    backLabel,
    onBack,
    listPageComponent: ListPageComponent = ListPage,
    rows: explicitRows,
    emptyTitle: explicitEmptyTitle,
    emptyBody: explicitEmptyBody,
    searchPlatform = false,
    embedded = false,
    filterHost = null,
    selectedKey = null,
    splitRows = false,
    onFirstOption,
    onSelect,
}) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    const explicit = explicitRows !== undefined;
    const isReceive = !explicit && purpose === 'receive';
    // A caller's explicit list that also searches every token on the platform.
    const explicitSearch = explicit && searchPlatform === true;
    // Explicit rows read the wallet's balances only for rows that carry no
    // quantity of their own.
    const needsWalletBalances = !explicit
        || (Array.isArray(explicitRows) && explicitRows.some((entry) => entry?.quantity == null));
    const { settings } = useSettings();
    const allowRemoteImages = Boolean(settings)
        && settings.privacy?.metadataFetchEnabled !== false;

    const [hiddenTokens, setHiddenTokens] = useState(/** @type {string[]} */ ([]));
    const [pinnedTokens, setPinnedTokens] = useState(/** @type {string[]} */ ([]));
    const [balanceReload, setBalanceReload] = useState(0);
    const { unchecked: balancesUnchecked, recheck: recheckBalances } = useBalancesUnchecked();
    const [balanceLoad, setBalanceLoad] = useState({
        walletId: null,
        accountId: null,
        isReceive: null,
        reload: null,
        balances: null,
        addressesByChain: null,
        activeByChain: null,
        error: null,
        slowChainIds: [],
        pendingCount: 0,
    });
    const balanceLoadMatches = balanceLoad.walletId === walletId
        && balanceLoad.accountId === accountId
        && balanceLoad.isReceive === isReceive
        && balanceLoad.reload === balanceReload;
    const balances = balanceLoadMatches ? balanceLoad.balances : null;
    const addressesByChain = balanceLoadMatches ? balanceLoad.addressesByChain : null;
    const activeByChain = balanceLoadMatches ? balanceLoad.activeByChain : null;
    const fromChainId = from?.chainId || null;
    const fromAddress = from?.address || null;
    // An explicit list names its own tokens, so its rows keep the wallet's whole balance.
    const shownBalances = useMemo(() => (explicit || !balances ? balances : balancesOfShown(balances, {
        ...activeByChain,
        ...(fromChainId && fromAddress ? { [fromChainId]: { address: fromAddress } } : {}),
    })), [explicit, balances, activeByChain, fromChainId, fromAddress]);
    const loadError = balanceLoadMatches ? balanceLoad.error : null;
    const slowChainIds = balanceLoadMatches ? balanceLoad.slowChainIds : [];
    const pendingChainCount = balanceLoadMatches ? balanceLoad.pendingCount : 0;

    const [networkFilterLocal, setNetworkFilterLocal] = useState('all');
    const networkFilter = networkFilterProp ?? networkFilterLocal;
    const setNetworkFilter = onNetworkFilterChangeProp ?? setNetworkFilterLocal;

    const [tokenQueryLocal, setTokenQueryLocal] = useState('');
    const tokenQuery = tokenQueryProp ?? tokenQueryLocal;
    const setTokenQuery = onTokenQueryChangeProp ?? setTokenQueryLocal;

    const [kindFilterLocal, setKindFilterLocal] = useState(/** @type {'all' | 'coins' | 'tokens'} */ ('all'));
    const kindFilter = kindFilterProp ?? kindFilterLocal;
    const setKindFilter = onKindFilterChangeProp ?? setKindFilterLocal;
    const [rovingOption, setRovingOption] = useState(null);

    useEffect(() => {
        let cancelled = false;
        if (typeof messaging?.getSettings !== 'function') return undefined;
        setPinnedTokens([]);
        messaging.getSettings()
            .then((s) => {
                if (cancelled) return;
                const hides = Array.isArray(s?.hiddenTokens)
                    ? s.hiddenTokens.filter((k) => typeof k === 'string')
                    : [];
                const pins = pinnedTokensForWallet(s, walletId)
                    .filter((k) => typeof k === 'string');
                setHiddenTokens(hides);
                setPinnedTokens(pins);
            })
            .catch(() => { /* empty hide/pin lists are fine defaults */ });
        return () => { cancelled = true; };
    }, [messaging, walletId]);

    useEffect(() => {
        if (!walletId || !needsWalletBalances) return undefined;
        let cancelled = false;
        let pendingLoad = {
            walletId,
            accountId,
            isReceive,
            reload: balanceReload,
            balances: null,
            addressesByChain: null,
            activeByChain: null,
            error: null,
            slowChainIds: [],
            pendingCount: 0,
        };
        setBalanceLoad(pendingLoad);
        (async () => {
            try {
                // Read before any balance, so no total is ever listed.
                if (!explicit) {
                    const active = await readActiveAddresses(messaging, walletId, accountId);
                    if (cancelled) return;
                    pendingLoad = { ...pendingLoad, activeByChain: active };
                    setBalanceLoad(pendingLoad);
                }
                // Receive needs addresses-by-chain too: it surfaces every
                // chain the wallet has an address on (even zero-balance) and
                // drives the platform token search. Send only needs balances.
                const canByChain = typeof messaging.getAddressesByChain === 'function';
                const isDemo = flowsLib.isDemoWallet(walletId);
                let b;
                let byChain = null;
                if (isDemo && canByChain) {
                    // Demo balances are synthesized from the address map for
                    // both purposes; only Receive keeps the map around.
                    byChain = await messaging.getAddressesByChain(walletId, accountId);
                    b = flowsLib.synthesizeDemoBalances(byChain);
                } else if (canByChain && typeof messaging.getWalletBalances === 'function') {
                    // Each chain is read on its own, so a chain whose explorer
                    // never answers holds back only itself: every other chain
                    // lists the moment it replies.
                    byChain = await messaging.getAddressesByChain(walletId, accountId);
                    const chainIds = Object.keys(byChain || {});
                    if (cancelled) return;
                    if (chainIds.length === 0) {
                        setBalanceLoad({ ...pendingLoad, balances: {}, addressesByChain: isReceive ? byChain : null });
                        return;
                    }
                    setBalanceLoad((prev) => ({ ...prev, pendingCount: chainIds.length }));
                    const patch = (fn) => setBalanceLoad((prev) => (
                        prev.walletId === walletId && prev.accountId === accountId
                            && prev.isReceive === isReceive && prev.reload === balanceReload
                            ? fn(prev) : prev));
                    await loadBalancesByChain({
                        messaging, walletId, accountId, chainIds,
                        isCancelled: () => cancelled,
                        onChain: (chainId, entries) => {
                            patch((prev) => ({
                                ...prev,
                                balances: { ...(prev.balances || {}), [chainId]: entries },
                                addressesByChain: isReceive ? byChain : null,
                                slowChainIds: prev.slowChainIds.filter((id) => id !== chainId),
                                pendingCount: Math.max(0, prev.pendingCount - 1),
                            }));
                        },
                        onSlow: (chainId) => patch((prev) => ({
                            ...prev,
                            balances: prev.balances || {},
                            addressesByChain: isReceive ? byChain : null,
                            slowChainIds: prev.slowChainIds.includes(chainId)
                                ? prev.slowChainIds : [...prev.slowChainIds, chainId],
                        })),
                        onError: (chainId, err) => {
                            // A chain that fails keeps the chains that answered on
                            // screen and offers one retry for the whole read.
                            patch((prev) => ({
                                ...prev,
                                error: prev.error || userFacingMessage(err, t(
                                    'screen.TokenPicker.loadBalancesFailed',
                                    undefined,
                                    'Failed to load balances.',
                                )),
                                slowChainIds: prev.slowChainIds.filter((id) => id !== chainId),
                                pendingCount: Math.max(0, prev.pendingCount - 1),
                            }));
                        },
                    });
                    if (!cancelled) {
                        patch((prev) => ({
                            ...prev,
                            balances: prev.balances || {},
                            addressesByChain: isReceive ? byChain : null,
                        }));
                    }
                    return;
                } else {
                    const byChainPromise = (isReceive && canByChain)
                        ? messaging.getAddressesByChain(walletId, accountId)
                        : Promise.resolve(null);
                    const [nextByChain, walletBalances] = await Promise.all([
                        byChainPromise,
                        messaging.getWalletBalances(walletId, accountId),
                    ]);
                    byChain = nextByChain;
                    b = walletBalances;
                }
                if (!cancelled) {
                    setBalanceLoad({
                        ...pendingLoad,
                        balances: b,
                        addressesByChain: isReceive ? byChain : null,
                    });
                }
            } catch (err) {
                if (!cancelled) {
                    setBalanceLoad({
                        ...pendingLoad,
                        error: userFacingMessage(err, t(
                            'screen.TokenPicker.loadBalancesFailed',
                            undefined,
                            'Failed to load balances.',
                        )),
                    });
                }
            }
        })();
        return () => { cancelled = true; };
    }, [walletId, accountId, messaging, isReceive, explicit, balanceReload, needsWalletBalances]);

    const receiveChainKey = isReceive && addressesByChain
        ? flowsLib.offerableChainIds({
            occupied: Object.keys(addressesByChain),
            settings,
            chainRegistry,
        }).join('|')
        : '';

    const allRows = useMemo(() => {
        if (explicit) {
            if (!Array.isArray(explicitRows)) return [];
            const walletRows = new Map();
            if (needsWalletBalances) {
                for (const row of buildBalanceRows(shownBalances, chainRegistry)) {
                    walletRows.set(`${row.chainId}:${row.tick}`, row);
                }
            }
            const seen = new Set();
            const out = [];
            for (const entry of explicitRows) {
                const row = explicitPickerRow(
                    entry,
                    walletRows.get(`${entry?.chainId}:${entry?.tick}`),
                    Boolean(loadError),
                );
                const key = row ? `${row.chainId}:${row.tick}` : null;
                if (!row || seen.has(key)) continue;
                seen.add(key);
                out.push(row);
            }
            return out;
        }
        const rowsFromBalances = buildBalanceRows(shownBalances, chainRegistry);
        // Ensure every active chain contributes a native Receive row, even
        // before its first address exists or it has a balance.
        if (!isReceive || !addressesByChain) return rowsFromBalances;
        const seenChains = new Set();
        for (const r of rowsFromBalances) {
            if (r.kind === 'native') seenChains.add(r.chainId);
        }
        const synthesized = [];
        const receiveChainIds = receiveChainKey.split('|').filter(Boolean);
        for (const chainId of receiveChainIds) {
            if (seenChains.has(chainId)) continue;
            const row = buildNativeRow(chainId, chainRegistry);
            if (row) synthesized.push(row);
        }
        return synthesized.length > 0 ? [...rowsFromBalances, ...synthesized] : rowsFromBalances;
    }, [shownBalances, addressesByChain, isReceive, explicit, explicitRows, needsWalletBalances, loadError, receiveChainKey]);

    const coinFamilies = useMemo(() => {
        const seen = new Set();
        for (const r of allRows) {
            const coin = coinFromChainId(r.chainId);
            if (coin) seen.add(coin);
        }
        const ordered = ['bitcoin', 'litecoin', 'dogecoin'].filter((c) => seen.has(c));
        for (const c of seen) if (!ordered.includes(c)) ordered.push(c);
        return ordered;
    }, [allRows]);

    const tokenQueryTrim = tokenQuery.trim().toLowerCase();
    const matchesFilters = useCallback((r) => {
        if (chainIdFilter && r.chainId !== chainIdFilter) return false;
        if (networkFilter !== 'all' && coinFromChainId(r.chainId) !== networkFilter) return false;
        if (kindFilter === 'coins' && r.kind !== 'native') return false;
        if (kindFilter === 'tokens' && r.kind === 'native') return false;
        if (!tokenQueryTrim) return true;
        const tick = String(r.tick || '').toLowerCase();
        const name = String(r.displayName || '').toLowerCase();
        // The chain id is matched only when the query is a chain:tick pair, so "bitcoin" does not match every row on the bitcoin chain.
        const assetId = tokenQueryTrim.includes(':') ? `${r.chainId || ''}:${r.tick || ''}`.toLowerCase() : '';
        return tick.includes(tokenQueryTrim)
            || name.includes(tokenQueryTrim)
            || (assetId !== '' && assetId.includes(tokenQueryTrim));
    }, [networkFilter, chainIdFilter, kindFilter, tokenQueryTrim]);
    const rows = useMemo(() => {
        // A caller's explicit rows are the eligible set as given, zero included.
        const eligible = (isReceive || explicit)
            ? allRows
            : allRows.filter(hasSpendableBalance);
        const sorted = sortByChainThenAsset(eligible.filter(matchesFilters).map(withBridgeName));
        return isReceive
            ? [
                ...sorted.filter(hasSpendableBalance),
                ...sorted.filter((row) => !hasSpendableBalance(row)),
            ]
            : sorted;
    }, [allRows, isReceive, explicit, matchesFilters]);

    const hiddenSet = useMemo(() => new Set(hiddenTokens), [hiddenTokens]);
    const pinnedSet = useMemo(() => new Set(pinnedTokens), [pinnedTokens]);
    const handleTogglePin = useCallback((key, nextPinned) => {
        if (typeof key !== 'string' || !key) return;
        setPinnedTokens((previous) => {
            const nextSet = new Set(previous);
            if (nextPinned) nextSet.add(key);
            else nextSet.delete(key);
            const next = Array.from(nextSet);
            if (typeof messaging?.updateSettings === 'function') {
                messaging.updateSettings(
                    pinnedTokensPatchForWallet(walletId, next),
                ).catch(() => {});
            }
            return next;
        });
    }, [messaging, walletId]);

    // Search every active chain for partial Receive queries and surface unseen
    // tokens under "On the platform". Server-side `LIKE '%query%'`, debounced,
    // with a per-component cache keyed by `${chainId}::${query}`.
    const [platformResults, setPlatformResults] = useState(/** @type {any[]} */ ([]));
    const [platformBusy, setPlatformBusy] = useState(false);
    const [platformError, setPlatformError] = useState(/** @type {string | null} */ (null));
    const [platformReload, setPlatformReload] = useState(0);
    const platformCacheRef = useRef(/** @type {Map<string, any>} */ (new Map()));

    const localKeySet = useMemo(() => {
        const s = new Set();
        for (const r of allRows) s.add(`${r.chainId}:${r.tick}`);
        return s;
    }, [allRows]);

    // Build the platform-search key from every active Receive chain or from an
    // explicit picker's chain filter and row chains.
    const platformChainKey = useMemo(() => {
        if (isReceive) return addressesByChain ? receiveChainKey : null;
        if (!explicitSearch) return null;
        if (chainIdFilter) return chainIdFilter;
        const chains = new Set((Array.isArray(explicitRows) ? explicitRows : [])
            .map((entry) => entry?.chainId)
            .filter((chainId) => typeof chainId === 'string' && chainId));
        return chains.size ? [...chains].join('|') : null;
    }, [isReceive, addressesByChain, receiveChainKey, explicitSearch, chainIdFilter, explicitRows]);

    useEffect(() => {
        const query = tokenQuery.trim().toUpperCase();
        // A form that accepts any token searches from the first letter, since
        // a ticker may be one character long and otherwise could not be found.
        if (!platformChainKey
            || !query
            || query.length < (explicitSearch ? 1 : PLATFORM_QUERY_MIN_CHARS)
            || kindFilter === 'coins'
            || typeof messaging?.searchTokens !== 'function'
        ) {
            setPlatformResults([]);
            setPlatformBusy(false);
            setPlatformError(null);
            return undefined;
        }
        let cancelled = false;
        setPlatformResults([]);
        setPlatformBusy(true);
        setPlatformError(null);
        const handle = setTimeout(async () => {
            const chainIds = platformChainKey.split('|').filter((chainId) => (
                (!chainIdFilter || chainId === chainIdFilter)
                && (networkFilter === 'all' || coinFromChainId(chainId) === networkFilter)
            ));
            const cache = platformCacheRef.current;
            try {
                const lookups = await Promise.all(chainIds.map(async (chainId) => {
                    const cacheKey = `${chainId}::${query}`;
                    if (cache.has(cacheKey)) return { chainId, hits: cache.get(cacheKey) };
                    try {
                        const hits = await messaging.searchTokens({ chainId, query, limit: 50 });
                        const normalized = Array.isArray(hits) ? hits : [];
                        cache.set(cacheKey, normalized);
                        return { chainId, hits: normalized, failed: false };
                    } catch {
                        return { chainId, hits: [], failed: true };
                    }
                }));
                if (cancelled) return;
                const found = [];
                for (const { chainId, hits } of lookups) {
                    for (const hit of hits) {
                        if (!hit || !hit.tick) continue;
                        if (localKeySet.has(`${chainId}:${hit.tick}`)) continue;
                        const row = buildPlatformTokenRow(chainId, hit.tick, null, chainRegistry);
                        if (row) found.push(row);
                    }
                }
                setPlatformResults(sortByChainThenAsset(found));
                if (lookups.some(({ failed }) => failed)) {
                    setPlatformError(t('screen.pinned22.platformTokenSearchFailed', undefined, "Couldn't search all platform tokens. Try again."));
                }
            } finally {
                if (!cancelled) setPlatformBusy(false);
            }
        }, PLATFORM_QUERY_DEBOUNCE_MS);
        return () => {
            cancelled = true;
            clearTimeout(handle);
        };
    }, [platformChainKey, explicitSearch, tokenQuery, kindFilter, networkFilter, chainIdFilter, messaging, localKeySet, platformReload]);

    const everyRow = useMemo(() => (explicit ? [] : buildBalanceRows(balances, chainRegistry)), [explicit, balances]);
    // What only another address holds, out of the balances already read. A
    // Receive list takes any token, so it says this only when a search finds none.
    const elsewhere = useMemo(() => {
        if (isReceive && (!tokenQueryTrim || platformBusy)) return [];
        const listed = new Set([
            ...(isReceive ? allRows : allRows.filter(hasSpendableBalance)),
            ...platformResults,
        ].map((r) => `${r.chainId}:${r.tick}`));
        return everyRow.filter((r) => (
            hasSpendableBalance({ quantity: r.quantity })
            && matchesFilters(r)
            && !listed.has(`${r.chainId}:${r.tick}`)
            && !hiddenSet.has(`${r.chainId}:${r.tick}`)
        ));
    }, [everyRow, isReceive, tokenQueryTrim, platformBusy, platformResults, allRows, matchesFilters, hiddenSet]);
    const inFrom = elsewhere.filter((r) => r.chainId === fromChainId);
    const notInFrom = elsewhere.filter((r) => r.chainId !== fromChainId);
    const elsewhereHint = [
        inFrom.length > 0 ? t('screen.TokenPicker.heldElsewhereFrom', { tokens: namesOf(inFrom) }, 'Another address in this wallet holds {tokens}. Choose that address in From.') : '',
        notInFrom.length > 0 ? t('screen.TokenPicker.heldElsewhereActive', { tokens: namesOf(notInFrom) }, 'Another address in this wallet holds {tokens}. Set that address active to use it here.') : '',
    ].filter(Boolean).join(' ');

    const resetFilters = () => {
        setTokenQuery('');
        setNetworkFilter('all');
        if (!kindLocked) setKindFilter('all');
    };
    const filtersActive = Boolean(tokenQuery.trim())
        || networkFilter !== 'all'
        || (!kindLocked && kindFilter !== 'all');

    const visibleOptionRows = rows.filter((row) => !hiddenSet.has(`${row.chainId}:${row.tick}`));
    const hiddenOptionRows = rows.filter((row) => hiddenSet.has(`${row.chainId}:${row.tick}`));
    const sortedOptionRows = pinnedSet.size > 0
        ? [
            ...visibleOptionRows.filter((row) => pinnedSet.has(`${row.chainId}:${row.tick}`)),
            ...visibleOptionRows.filter((row) => !pinnedSet.has(`${row.chainId}:${row.tick}`)),
        ]
        : visibleOptionRows;
    const optionRows = [
        ...sortedOptionRows,
        ...hiddenOptionRows,
        ...platformResults,
    ];
    const renderedRows = useMemo(() => withoutRenderedChainLabels(rows), [rows]);
    const renderedPlatformResults = useMemo(
        () => withoutRenderedChainLabels(platformResults),
        [platformResults],
    );
    const optionKeys = optionRows.map((row) => `${row.chainId}:${row.tick}`);
    const firstOption = optionRows[0] || null;
    const optionTabStop = rovingOption && optionKeys.includes(rovingOption)
        ? rovingOption
        : optionKeys[0];

    const handlePickerKeyDown = (e) => {
        if (e.key === 'Escape' && typeof onBack === 'function') {
            e.preventDefault();
            onBack();
            return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const current = e.target.closest?.('[data-balance-option]');
        if (!current) return;
        const options = Array.from(e.currentTarget.querySelectorAll('[data-balance-option]'));
        const index = options.indexOf(current);
        let next = null;
        if (e.key === 'ArrowDown') next = (index + 1) % options.length;
        if (e.key === 'ArrowUp') next = (index - 1 + options.length) % options.length;
        if (e.key === 'Home') next = 0;
        if (e.key === 'End') next = options.length - 1;
        if (next === null || next === index) return;
        e.preventDefault();
        setRovingOption(options[next].dataset.balanceOption);
        options[next].focus();
    };

    const handlePickerFocus = (e) => {
        const option = e.target.closest?.('[data-balance-option]');
        if (option) setRovingOption(option.dataset.balanceOption);
    };

    const handleSelect = (tok) => onSelect?.({
        chainId: tok.chainId,
        tick: tok.tick,
        kind: tok.kind,
        displayName: tok.displayName,
        imageUrl: tok.imageUrl,
    });
    const resultsRef = useRef(/** @type {HTMLDivElement | null} */ (null));
    const handleSearchKeyDown = (event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return;
        const results = Array.from(resultsRef.current?.querySelectorAll('button[aria-label^="Select "]') || []);
        const result = event.key === 'ArrowUp' ? results.at(-1) : results[0];
        if (!result) return;
        event.preventDefault();
        if (event.key === 'Enter') result.click();
        else result.focus();
    };

    // An explicit list is always tokens, so its own title says Token.
    const headerTitle = title ?? (explicit
        ? t('airdrop.picker.selectToken', undefined, 'Select Token')
        : (isReceive
            ? t('home.receive', undefined, 'Receive')
            : t('send.title', undefined, 'Send')));
    const headerBackLabel = backLabel ?? t(
        'screen.StakingList.backToHome',
        undefined,
        'Back to home',
    );
    // Balances still arriving from chains that have not answered or gone slow.
    const waitingOnChains = pendingChainCount > 0 && allRows.length === 0 && slowChainIds.length < pendingChainCount;
    // Explicit rows list once the caller has them and, where a row shows the
    // wallet's own balance, once every answering chain has replied.
    const listReady = explicit
        ? Array.isArray(explicitRows) && (
            !needsWalletBalances
            || Boolean(loadError)
            || (balances !== null && pendingChainCount <= slowChainIds.length))
        : Boolean(balances) && !waitingOnChains;
    const showSkeleton = explicit
        ? !listReady
        : (balances === null || waitingOnChains) && !loadError;

    useEffect(() => {
        if (!listReady || typeof onFirstOption !== 'function' || !firstOption) return;
        handleFirstOption(onFirstOption, firstOption);
    }, [listReady, onFirstOption, firstOption]);

    const filterMenu = (
        <ListFilterMenu
            query={tokenQuery}
            onQueryChange={setTokenQuery}
            active={!kindLocked && Boolean(kindFilter) && kindFilter !== 'all'}
            label={t('screen.TokenPicker.filter', undefined, 'Filter coins and tokens')}
            searchPlaceholder={t('screen.MarketActivity.searchCoinsOrTokensPlaceholder', undefined, 'Search coins or tokens…')}
            searchLabel={t('screen.MarketActivity.searchCoinsOrTokens', undefined, 'Search coins or tokens')}
            // Home's network picker, from the shared filter.
            chainRegistry={chainRegistry}
            coinFamilies={coinFamilies}
            networkFilter={networkFilter}
            onNetworkFilterChange={setNetworkFilter}
            // Enter picks the top row and the arrows move into the list (xchain-wallet#57).
            onSearchKeyDown={handleSearchKeyDown}
            resultsId={(explicit ? listReady : balances !== null) ? 'xc-token-picker-results' : undefined}
        >
            {/* A pinned kindFilter is a protocol constraint, so no kind choice is offered. */}
            {kindLocked ? null : (
                <IconSelect
                    size="md"
                    aria-label={t('screen.MarketActivity.assetKind', undefined, 'Asset kind')}
                    value={kindFilter || 'all'}
                    onChange={(value) => setKindFilter(value)}
                    options={[
                        { value: 'all', label: t('screen.MarketActivity.labelCoinsAndTokens', undefined, 'Coins and tokens'), icon: <Icon.TokenListIcon /> },
                        { value: 'coins', label: t('home.tabs.coins', undefined, 'Coins'), icon: <Icon.CoinsIcon /> },
                        { value: 'tokens', label: t('home.tabs.tokens', undefined, 'Tokens'), icon: <Icon.TokenIcon /> },
                    ]}
                />
            )}
        </ListFilterMenu>
    );
    const header = (
        <PageHeader
            nested
            onBack={onBack}
            backLabel={headerBackLabel}
            title={headerTitle}
            // The standard filter on the title line holds the search,
            // the network and the coin or token choice; the list fills the page.
            trailing={filterMenu}
        />
    );

    // D-152. A token-ledger read that failed degrades to an EMPTY token list
    // (flows/balances.js `fetchAddressShape`), which is indistinguishable from
    // holding nothing - so "Nothing matches X" was being printed with equal
    // confidence over a token the address was holding. Where the read is known
    // to be incomplete, say so instead of asserting an absence.
    const partialRead = useMemo(() => {
        if (!shownBalances || typeof shownBalances !== 'object') return false;
        for (const entries of Object.values(shownBalances)) {
            if (!Array.isArray(entries)) continue;
            for (const entry of entries) {
                if (entry?.error) return true;
                if (Array.isArray(entry?.balances?.unavailable)
                    && entry.balances.unavailable.includes('tokens')) return true;
            }
        }
        return false;
    }, [shownBalances]);

    // The caller's list itself is empty, so no filter could bring a row back:
    // say the caller's words and offer no reset.
    const explicitEmpty = explicit && allRows.length === 0;
    const emptyTitle = explicitEmpty
        ? (explicitEmptyTitle || t('screen.TokenPicker.noTokensTitle', undefined, 'No tokens to choose'))
        : partialRead
        ? t('screen.TokenPicker.incompleteBalanceTitle', undefined, 'Incomplete balance data')
        : tokenQueryTrim
            ? t('screen.TokenPicker.noMatchesTitle', undefined, 'No matching balances')
            : elsewhereHint
            ? t('screen.TokenPicker.noTokensTitle', undefined, 'No tokens to choose')
            : (networkFilter === 'all'
                ? (isReceive
                    ? t('screen.TokenPicker.noReceiveBalancesTitle', undefined, 'No balances to receive against yet')
                    : t('send.empty.title', undefined, 'Nothing to send yet'))
                : t('screen.TokenPicker.noNetworkBalancesTitle', undefined, 'No balances on this network'));
    const emptyBody = explicitEmpty
        ? (explicitEmptyBody || t('screen.TokenPicker.explicitEmptyBody', undefined, 'Tokens this form can use appear here.'))
        : partialRead
        ? t('screen.TokenPicker.incompleteBalanceBody', undefined, "Some token balances couldn't be read, so this list may be incomplete.")
        : elsewhereHint
        ? undefined
        : tokenQueryTrim
        ? t('screen.TokenPicker.noMatchesBody', { query: tokenQuery.trim() }, 'No balances match "{query}".')
        : (networkFilter === 'all'
            ? (isReceive
                ? t('screen.TokenPicker.receiveEmptyBody', undefined, 'Choose a network to display a fresh receive address for it.')
                : t('screen.TokenPicker.sendEmptyBody', undefined, 'Sendable coin and token balances appear here after funds are received.'))
            : t('screen.TokenPicker.networkEmptyBody', undefined, 'Balances on this network appear here after this wallet receives funds.'));

    const body = (
        // No toolbar above the list; its controls live in the filter.
        <ListPageComponent toolbar={null} onKeyDown={handlePickerKeyDown} onFocus={handlePickerFocus}>
            {loadError ? (
                <Notice
                    tone="danger"
                    action={{ label: t('common.tryAgain', undefined, 'Try Again'), onAction: () => setBalanceReload((value) => value + 1) }}
                >
                    {loadError}
                </Notice>
            ) : null}
            {slowChainIds.map((chainId) => (
                <Notice key={chainId} variant="warning">
                    {slowChainMessage(chainRegistry.get(chainId)?.displayName || chainId)}
                </Notice>
            ))}
            {showSkeleton ? (
                <div role="status" aria-label={t('home.loadingBalances', undefined, 'Loading balances')}>
                    <Skeleton.List rows={5} />
                </div>
            ) : null}
            {listReady ? (
                <div id="xc-token-picker-results" ref={resultsRef} role="group" aria-label={t('screen.MarketActivity.labelCoinsAndTokens', undefined, 'Coins and tokens')}>
                    {rows.length > 0 ? (
                        <BalanceList
                            rows={renderedRows}
                            onSelectToken={handleSelect}
                            getRowActionLabel={tokenSelectionLabel}
                            hiddenKeys={hiddenSet}
                            pinnedKeys={pinnedSet}
                            // A plain list to pick from; pinning stays on Home.
                            onTogglePin={undefined}
                            // An explicit list is the eligible set; none of it folds away as dust.
                            hideSmallBalances={!explicit && settings?.privacy?.hideSmallBalances === true}
                            smallBalanceFiat={resolveSmallBalanceFiat(settings)}
                            allowRemoteImages={allowRemoteImages}
                            selectedKey={selectedKey}
                            splitRows={splitRows}
                            getRowTabIndex={(row) => (
                                `${row.chainId}:${row.tick}` === optionTabStop ? 0 : -1
                            )}
                        />
                    ) : loadError ? (
                        // A failed read with nothing listed is already said by the
                        // error notice above, with its own Try again.
                        null
                    ) : (!explicit && platformResults.length === 0 && !platformBusy && !platformError && balancesUnchecked && !tokenQueryTrim) ? (
                        // An empty list while balances could not be checked is
                        // not proof of an empty wallet: say that once instead.
                        <BalancesUncheckedState
                            plain={false}
                            onRetry={() => {
                                recheckBalances();
                                setBalanceReload((value) => value + 1);
                            }}
                        />
                    ) : (platformResults.length === 0 && !platformBusy && !platformError) ? (
                        <EmptyState
                            title={emptyTitle}
                            body={emptyBody}
                            actionLabel={filtersActive && !explicitEmpty ? t('history.empty.clearFilters', undefined, 'Reset Filters') : undefined}
                            actionIcon={<Icon.RefreshIcon />}
                            onAction={filtersActive && !explicitEmpty ? resetFilters : undefined}
                        />
                    ) : null}
                    {elsewhereHint ? <div className={styles.elsewhere}><Notice variant="info">{elsewhereHint}</Notice></div> : null}
                    {(platformResults.length > 0 || platformBusy || platformError) ? (
                        <div className={styles.platformSection}>
                            <SectionHeader title={t('screen.TokenPicker.onPlatform', undefined, 'On the platform')} />
                            {platformBusy && platformResults.length === 0 ? (
                                <div role="status" aria-label={t('screen.TokenPicker.searchingPlatform', undefined, 'Searching platform')}>
                                    <Skeleton.List rows={1} />
                                </div>
                            ) : null}
                            {platformError ? (
                                <Notice
                                    tone="danger"
                                    action={{ label: t('common.tryAgain', undefined, 'Try Again'), onAction: () => setPlatformReload((value) => value + 1) }}
                                >
                                    {platformError}
                                </Notice>
                            ) : null}
                            {platformResults.length > 0 ? (
                                <BalanceList
                                    rows={renderedPlatformResults}
                                    onSelectToken={handleSelect}
                                    getRowActionLabel={tokenSelectionLabel}
                                    allowRemoteImages={allowRemoteImages}
                                    selectedKey={selectedKey}
                                    splitRows={splitRows}
                                    getRowTabIndex={(row) => (
                                        `${row.chainId}:${row.tick}` === optionTabStop ? 0 : -1
                                    )}
                                />
                            ) : null}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </ListPageComponent>
    );

    if (embedded) {
        return (
            <>
                {filterHost ? createPortal(filterMenu, filterHost) : null}
                {body}
            </>
        );
    }

    return (
        <Screen variant={variant} header={header}>
            {body}
        </Screen>
    );
}

function handleFirstOption(onFirstOption, row) {
    onFirstOption({
        chainId: row.chainId,
        tick: row.tick,
        kind: row.kind,
        displayName: row.displayName,
        imageUrl: row.imageUrl,
    });
}
