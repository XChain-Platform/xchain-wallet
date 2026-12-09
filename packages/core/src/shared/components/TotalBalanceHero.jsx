// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useId, useMemo, useState } from 'react';
import { Button, Icon } from '@xchain-wallet/core/ui';
import { BalanceHeroMenu } from './BalanceHeroMenu.jsx';
import { sumFiatValue } from './BalanceList.jsx';
import { IdentityAvatar } from './WalletIdentity.jsx';
import { useSettings } from '../hooks/useSettings.js';
import { useBalancesHidden } from '../hooks/useBalancesHidden.js';
import { useBalanceUnit } from '../hooks/useBalanceUnit.js';
import { usePortfolioChartVisible } from '../hooks/usePortfolioChartVisible.js';
import { useWalletSource } from '../hooks/useDemoGuard.jsx';
import styles from './TotalBalanceHero.module.css';
import {
    formatFiatAmount as formatFiatValue,
    formatFiatAmountForSpeech,
} from '../utils/fiatAmountFormat.js';
import { percentChangeDisplay } from '../utils/percentFormat.js';
import { isMainnetChainId } from '../utils/mainnetChain.js';
import { readWalletTile, tileRadius, WALLET_TILE_EVENT, walletTileText } from '../utils/walletTile.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/balances.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/screens/g02b.js';

/**
 * Hero block at the top of Home: total fiat value across every
 * priced row (coins + tokens + NFTs). Honours the active network
 * filter so flipping to BTC shows only BTC-side wealth.
 *
 * Its controls sit in one "Balance actions" menu at every width (the
 * same BalanceHeroMenu a token's balance hero uses): hide the chart,
 * hide the balance for shoulder-surfing moments, then the Home-only
 * rows below.
 *
 * @param {object} props
 * @param {Array<any>} props.rows                rows from `buildBalanceRows`, already filtered
 * @param {string | null} [props.walletId]       the wallet whose data source supplies prices
 * @param {'all' | string} props.networkFilter
 * @param {() => void} [props.onRefresh]          refreshes balances and any expired prices.
 * @param {boolean} [props.refreshing]            whether a manual refresh is running.
 * @param {() => void} [props.onCommandPalette]  when provided, adds a search row that opens the §33 command palette. The extension popup passes it (no AppHeader/LeftNav to host a trigger there); web + desktop leave it unset.
 * @param {() => void} [props.onLockWallet]      when provided, adds a lock row. Same reason: the popup and side panel have no header, so without it the only ways to lock were a shortcut and the palette.
 */
export function TotalBalanceHero({ walletName = '', rangeChange = null, rows, walletId, networkFilter, onRefresh, refreshing = false, onCommandPalette, onOpenSettings, onLockWallet, nativePriceMap, onUnitChange }) {
    const labelId = useId();
    const [, setWalletTileVersion] = useState(0);
    const source = useWalletSource(walletId);
    const { messaging } = source;
    const rowsWithChain = (rows || []).filter((row) => typeof row?.chainId === 'string' && row.chainId);
    // A source that prices test coins treats those holdings as portfolio data.
    const testCoinsOnly = !source.pricesTestCoins
        && rowsWithChain.length > 0
        && rowsWithChain.every((row) => !isMainnetChainId(row.chainId));
    const { total } = useMemo(() => sumFiatValue(rows), [rows]);
    const { settings } = useSettings();
    const fiatCurrency = String(settings?.fiatCurrency || 'USD').toUpperCase();
    const fiatLocale = settings?.language || 'en-US';
    const [hidden, toggleHidden] = useBalancesHidden();
    const [chartVisible, toggleChartVisible] = usePortfolioChartVisible();
    const [coinPrimary, toggleCoinPrimary] = useBalanceUnit('home');
    useEffect(() => {
        const handleWalletTile = (event) => {
            if (!event.detail?.walletId || event.detail.walletId === walletId) {
                setWalletTileVersion((version) => version + 1);
            }
        };
        window.addEventListener(WALLET_TILE_EVENT, handleWalletTile);
        return () => window.removeEventListener(WALLET_TILE_EVENT, handleWalletTile);
    }, [walletId]);
    const walletTile = readWalletTile(walletId);

    // Fetch 24h change for every native chain that has a row in the
    // balance list. Tokens without a published 24h delta are treated as
    // unchanged in the total; the figure still reads as "what's moved
    // in the last 24 hours" rather than a misleading whole-portfolio
    // weighted average. Skipped when the user has price data disabled
    // (the messaging route returns `{ disabled: true }`).
    const nativeChainIds = useMemo(() => {
        const set = new Set();
        for (const r of rows || []) {
            if (r?.kind === 'native' && (source.pricesTestCoins || isMainnetChainId(r.chainId))) {
                set.add(r.chainId);
            }
        }
        return Array.from(set);
    }, [rows, source.pricesTestCoins]);
    const nativeChainKey = nativeChainIds.join(',');

    const [priceMap, setPriceMap] = useState(/** @type {Record<string, any>} */ ({}));
    useEffect(() => {
        if (nativePriceMap !== undefined) return undefined;
        if (typeof messaging?.getNativePricesRequest !== 'function' || nativeChainIds.length === 0) {
            setPriceMap({});
            return undefined;
        }
        let cancelled = false;
        messaging.getNativePricesRequest({ chainIds: nativeChainIds, fiatCurrency })
            .then((result) => {
                if (cancelled) return;
                if (result?.disabled) { setPriceMap({}); return; }
                setPriceMap(result?.prices || {});
            })
            .catch(() => { if (!cancelled) setPriceMap({}); });
        return () => { cancelled = true; };
    }, [messaging, nativeChainKey, fiatCurrency, nativePriceMap]); // eslint-disable-line react-hooks/exhaustive-deps
    const effectivePriceMap = nativePriceMap ?? priceMap;

    // Compute 24h delta: for each native row with a known change pct,
    // back-derive the 24h-ago fiat value and accumulate the difference.
    // Non-native rows + native rows without 24h data are treated as
    // unchanged.
    const change24h = useMemo(() => {
        let total24hAgo = 0;
        let hasAny = false;
        for (const r of rows || []) {
            const cur = fiatValueOf(r);
            if (cur == null) continue;
            const pct = r.kind === 'native' && r.chainId
                ? effectivePriceMap[r.chainId]?.change24hPct
                : null;
            if (typeof pct === 'number' && Number.isFinite(pct)) {
                hasAny = true;
                total24hAgo += cur / (1 + pct / 100);
            } else {
                total24hAgo += cur;
            }
        }
        if (!hasAny || total24hAgo <= 0) return null;
        const delta = Number(total) - total24hAgo;
        const pct = (delta / total24hAgo) * 100;
        return { delta, pct };
    }, [rows, effectivePriceMap, total]);

    const hasChange = !hidden
        && change24h
        && Number.isFinite(change24h.delta)
        && Number.isFinite(change24h.pct);
    const changeDisplay = hasChange ? percentChangeDisplay(change24h.pct) : null;
    // A holding without a price adds nothing to the total and no status
    // text: a price simply shows when one exists.
    // The summary row stays while the balance is hidden (its figures masked),
    // so hiding the balance never changes the card's height. The card carries
    // no last-updated time; Settings, About shows when balances last loaded.
    const showMeta = hidden || Boolean(rangeChange) || hasChange;
    // A row whose balance read failed carries no number, so the headline
    // cannot sum it as zero: with nothing else priced the total is unknown,
    // and beside priced rows it is a floor, the way the row itself says.
    const unreadRows = (rows || []).filter((row) => row?.unavailable === 'all' || row?.unavailable === 'partial');
    const balanceUnread = unreadRows.length > 0 && Number(total) === 0;
    const balanceIsFloor = unreadRows.length > 0 && !balanceUnread;
    // The swap row shows the total in a coin instead of fiat: the filtered
    // network's coin, or BTC across every network, priced from the same
    // native price map as the change line. Without that price it stays off.
    const unitRow = (rows || []).find((row) => row?.kind === 'native' && typeof row.chainId === 'string'
        && (networkFilter !== 'all' || row.chainId.startsWith('bitcoin-'))) || null;
    const unitTick = unitRow ? String(unitRow.tick || '').toUpperCase() : '';
    const unitPrice = unitRow ? Number(effectivePriceMap[unitRow.chainId]?.priceFiat) : NaN;
    const canShowInCoin = !testCoinsOnly && !balanceUnread
        && Boolean(unitTick) && Number.isFinite(unitPrice) && unitPrice > 0;
    const showInCoin = coinPrimary && canShowInCoin;
    // The chart behind the card draws in the same unit (each point divided by
    // the coin's price at that point), so the card says which unit it shows.
    const unitChainId = showInCoin ? unitRow.chainId : '';
    useEffect(() => {
        if (typeof onUnitChange !== 'function') return;
        onUnitChange(unitChainId ? { tick: unitTick, chainId: unitChainId, price: unitPrice } : null);
    }, [onUnitChange, unitChainId, unitTick, unitPrice]);
    const coinAmount = showInCoin
        ? new Intl.NumberFormat(fiatLocale, { maximumFractionDigits: 8 }).format(Number(total) / unitPrice)
        : null;
    const balanceAmount = showInCoin
        ? coinAmount
        : testCoinsOnly
        ? t('screen.TotalBalanceHero.testCoinsHaveNoValue', undefined, 'Test coins have no value')
        : balanceUnread
            ? t('send.balance.unknown', undefined, 'Balance unavailable')
            : formatFiatAmount(total, fiatCurrency, fiatLocale, true);
    const balanceDisplay = balanceIsFloor && !testCoinsOnly && !balanceUnread
        ? t('screen.TotalBalanceHero.atLeastAmount', { amount: balanceAmount }, 'At least {amount}')
        : balanceAmount;
    const speechAmount = showInCoin
        ? `${coinAmount} ${unitTick}`
        : testCoinsOnly
        ? t('screen.TotalBalanceHero.testCoinsHaveNoValue', undefined, 'Test coins have no value')
        : balanceUnread
            ? t('send.balance.unknown', undefined, 'Balance unavailable')
            : formatFiatAmountForSpeech(total, fiatCurrency, fiatLocale);
    const balanceSpeech = balanceIsFloor && !testCoinsOnly && !balanceUnread
        ? t('screen.TotalBalanceHero.atLeastAmount', { amount: speechAmount }, 'At least {amount}')
        : speechAmount;
    const balanceIsMessage = testCoinsOnly || balanceUnread;
    // The hero's own toggles, the same rows a token's balance hero offers;
    // a checked row means the chart or the balance is on screen.
    const heroMenuItems = [
        // Privacy first, the unit swap last, the same order on every hero.
        {
            id: 'privacy', label: hidden ? t('components.totalBalanceHero.showBalance') : t('components.totalBalanceHero.hideBalance'), Icon: hidden ? Icon.EyeOffIcon : Icon.EyeIcon, onSelect: toggleHidden, checked: !hidden,
        },
        !testCoinsOnly ? {
            id: 'swap',
            label: showInCoin
                ? t('components.totalBalanceHero.showWalletValue', { unit: fiatCurrency })
                : t('components.totalBalanceHero.showWalletBalance', { unit: unitTick || 'BTC' }),
            Icon: Icon.SwapIcon,
            onSelect: toggleCoinPrimary,
            disabled: !canShowInCoin,
        } : null,
    ].filter(Boolean);
    // Home-only rows. A shell with no header or nav passes the settings,
    // search and lock handlers, so the menu is where those live there.
    const homeMenuItems = [
        typeof onRefresh === 'function' ? {
            id: 'refresh',
            label: refreshing ? t('components.totalBalanceHero.refreshingPortfolio') : t('components.totalBalanceHero.refreshPortfolio'),
            Icon: Icon.RefreshIcon,
            onSelect: onRefresh,
            disabled: refreshing,
            className: refreshing ? styles.refreshing : '',
        } : null,
        typeof onOpenSettings === 'function' ? {
            id: 'settings', label: t('components.totalBalanceHero.openSettings'), Icon: Icon.GearIcon, onSelect: onOpenSettings,
        } : null,
        typeof onCommandPalette === 'function' ? {
            id: 'search', label: t('components.leftNav.openCommandPalette'), Icon: Icon.SearchIcon, onSelect: onCommandPalette, keyShortcuts: 'Meta+K Control+K',
        } : null,
        typeof onLockWallet === 'function' ? {
            id: 'lock', label: t('home.lockWallet'), Icon: Icon.LockIcon, onSelect: onLockWallet,
        } : null,
    ].filter(Boolean);

    return (
        // Home's rows hold only the ACTIVE address on each chain (Home.jsx), so
        // "Total balance" read as the whole wallet while the wallet's other
        // addresses went uncounted (xchain-wallet#57). The label says what the
        // figure is.
        <section className={styles.hero} aria-labelledby={labelId}>
            <div className={`${styles.row} ${styles.rowWithActions}`}>
                {/* A network filter never adds the network's name here (U12);
                    the filter button's dot says a filter is on. */}
                <span id={walletName ? undefined : labelId} className={walletName ? `${styles.label} ${styles.walletLabel}` : styles.label}>
                    {walletName ? (
                        <>
                            <span
                                className={styles.walletLabelIcon}
                                aria-hidden="true"
                                style={{ '--xc-avatar-shape': tileRadius(walletTile.shape) }}
                            >
                                <IdentityAvatar
                                    name={walletName}
                                    text={walletTileText(walletName)}
                                    seed={walletId}
                                    context="header"
                                    variant="asset"
                                    tone={walletTile.colour}
                                    src={walletTile.image || null}
                                />
                            </span>
                            <span className={styles.walletLabelCopy}>
                                <span id={labelId} className={styles.walletLabelText}>{walletName}</span>
                                <span className={styles.modeCaption}>
                                    {showInCoin
                                        ? t('components.totalBalanceHero.walletBalance')
                                        : t('components.totalBalanceHero.walletValue')}
                                </span>
                            </span>
                        </>
                    ) : t('components.totalBalanceHero.activeAddressBalance')}
                </span>
                <div
                    className={`${styles.amount} ${balanceIsMessage ? styles.amountMessage : ''}`}
                    aria-label={hidden ? t('balances.balanceHidden') : balanceSpeech}
                >
                    {hidden ? (
                        <span className={styles.hidden}>•••••</span>
                    ) : (
                        <>
                            <span className={styles.amountValue}>
                                {balanceDisplay}
                            </span>
                            {!testCoinsOnly ? <span className={styles.amountCode}>{showInCoin ? unitTick : fiatCurrency}</span> : null}
                        </>
                    )}
                </div>
                {/* The hero toggles (show in BTC, chart, balance) sit in the card
                    as buttons; the rest stay in the actions menu. */}
                <div className={`${styles.actions} ${styles.inlineActions}`}>
                    {heroMenuItems.map(({ id, label: itemLabel, Icon: ItemIcon, onSelect, disabled, checked, className: itemClass }) => (
                        <Button
                            key={id}
                            type="button"
                            className={`${styles.eye} ${itemClass || ''}`}
                            onClick={onSelect}
                            disabled={disabled}
                            aria-label={itemLabel}
                            aria-pressed={typeof checked === 'boolean' ? (checked ? 'true' : 'false') : undefined}
                            title={itemLabel}
                            icon={<ItemIcon />}
                        >
                            {null}
                        </Button>
                    ))}
                    {homeMenuItems.some((item) => item.id !== 'refresh') ? <BalanceHeroMenu items={[]} extraItems={homeMenuItems.filter((item) => item.id !== 'refresh')} /> : null}
                </div>
            </div>
            {showMeta ? (
                <div className={styles.meta} role="group" aria-label={t('components.totalBalanceHero.balanceSummary')}>
                    <span className={styles.metaLeft}>
                        {!hidden && rangeChange ? (
                            <span className={rangeChange.direction === 'positive' ? styles.changePositive : rangeChange.direction === 'negative' ? styles.changeNegative : styles.changeNeutral}>
                                {rangeChangeText(rangeChange, { showInCoin, unitPrice, unitTick, locale: fiatLocale })}
                            </span>
                        ) : hidden && !testCoinsOnly ? (
                            <span className={`${styles.hidden} ${styles.hiddenChange}`} aria-label={t('balances.balanceHidden')}>••••</span>
                        ) : hasChange && !testCoinsOnly ? (
                            <span
                                className={
                                    changeDisplay.direction === 'positive' ? styles.changePositive
                                        : changeDisplay.direction === 'negative' ? styles.changeNegative
                                        : styles.changeNeutral
                                }
                                aria-label={t('components.totalBalanceHero.24HourChange', { label: changeDisplay.label, formatFiatAmountForSpeechValue: formatFiatAmountForSpeech(Math.abs(change24h.delta), fiatCurrency, fiatLocale) })}
                            >
                                {changeDisplay.direction === 'positive' ? '▲' : changeDisplay.direction === 'negative' ? '▼' : '-'}{' '}
                                {formatFiatAmount(Math.abs(change24h.delta), fiatCurrency, fiatLocale)}{' '}
                                ({changeDisplay.text}{t('components.totalBalanceHero.24h')}
                            </span>
                        ) : null}
                    </span>
                </div>
            ) : null}
        </section>
    );
}

/**
 * The balance card's change pill text. The chart reports the
 * selected range's change in fiat; with a coin as the card's unit, the
 * amount is that fiat change at the coin's current price. Home's card and
 * the coin and token card both print it through here.
 *
 * @param {{ text: string | null, delta: number | null, arrow: string, pctText: string }} rangeChange
 * @param {{ showInCoin: boolean, unitPrice: number, unitTick: string, locale: string }} unit
 */
export function rangeChangeText(rangeChange, { showInCoin, unitPrice, unitTick, locale }) {
    // A chart drawn in the coin already measured its change in it.
    if (rangeChange.inCoin) return rangeChange.text || '…';
    return rangeChange.text && showInCoin && Number.isFinite(rangeChange.delta)
        ? `${rangeChange.arrow} ${new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(rangeChange.delta / unitPrice)} ${unitTick}${rangeChange.pctText ? ` (${rangeChange.pctText})` : ''}`
        : (rangeChange.text || '…');
}

// Per-row fiat value used by the 24h-change accumulator. Mirrors the
// internal `fiatValue` helper in BalanceList.jsx but returns null when
// the row has no price so the change calculation can treat it as a
// no-data slot.
function fiatValueOf(row) {
    if (!row) return null;
    const exact = sumFiatValue([row]).total;
    return Number(exact);
}

// Format the numeric portion of the total balance in the wallet's preferred
// fiat and locale. The main total has a separate ISO suffix, so it can omit a
// formatter "symbol" that is itself the code without affecting change lines.
function formatFiatAmount(value, currency, locale, omitCodeSymbol = false) {
    if (value === null || value === undefined) return '-';
    return formatFiatValue(value, currency, locale, { omitCodeSymbol });
}
