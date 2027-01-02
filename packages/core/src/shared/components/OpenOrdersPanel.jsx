// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// OpenOrdersPanel (§41.3.5): per-market user open orders + cancel.
//
// Lists the user's open orders on this market (filtered by any
// address in the wallet on `chainId`), each row with a Cancel button
// that routes through the owner-action confirmation lane against the
// order's source address. The shared confirm screen previews and dry-runs
// the composed transaction before either software or hardware signs it.
//
// Fetch cadence: polled every 5s on-screen, paused on hidden tab.
// Reuses the AirdropForm / OrderbookPanel visibility-gated pattern.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, AddressText, StatusMessage, Switch } from '@xchain-wallet/core/ui';
import { registry as registryLib } from '@xchain-wallet/core';
import { isNativeTick, nativeTickKey } from '../../registry/coinTicker.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useBalancesHidden } from '../hooks/useBalancesHidden.js';
import { ActionConfirmScreen } from './ActionConfirmScreen.jsx';
import { ResultScreen } from './ResultScreen.jsx';
import { MobileAutopayNotice } from './MobileAutopayNotice.jsx';
import { useOwnerActionLane } from '../hooks/useOwnerActionLane.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useNativeFee } from '../hooks/useNativeFee.js';
import { isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { readFailureMessage } from '../utils/readFailureMessage.js';
import { compareAmounts } from '../../market/orderMath.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import {
    divideDecimalStrings,
    subtractDecimalStrings,
} from '../utils/amountFormat.js';
import { historyTimestamp, normalizeMarketHistoryRowExact } from '../../market/history_rows.js';
import { rowMatchesQuery } from '../utils/marketRowSearch.js';
import { fillStateOf } from '../utils/orderView.js';
import { readCancelWaitsForPayments } from '../utils/orderPayments.js';
import { useReportLoadFailure } from './pageLoadFailures.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/market.js';
import '../../i18n/locales/en/screens/g01c.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/g10c.js';

// 30 s: BTC blocks are 10 min apart, so orders change at most once per block.
const POLL_INTERVAL_MS = 30_000;
const chainRegistry = registryLib.defaultRegistry();
const ORDER_GRID_COLUMNS = 'minmax(3rem, 0.6fr) repeat(3, minmax(5.5rem, 1fr)) minmax(4.75rem, auto)';
const NUMERIC_CELL_STYLE = {
    minWidth: 0,
    textAlign: 'right',
    fontVariantNumeric: 'tabular-nums',
    overflowWrap: 'anywhere',
};

/**
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} props.chainId
 * @param {string} props.tick1
 * @param {string} props.tick2
 * @param {'all' | 'open' | 'filled'} [props.status]   the Market page's My Orders tab (operator
 *   2026-11-13): one list of the user's open orders and filled trades on this market, newest
 *   first, narrowed to this status. Bare there: no heading and no error of its own (G91), since
 *   the page names a failed load once. Left out, the panel lists open orders under its heading.
 * @param {string} [props.query]   the Market page's search, narrowing by price, amount or transaction
 */
export function OpenOrdersPanel({ walletId, chainId, tick1, tick2, status, query = '' }) {
    const unified = status === 'all' || status === 'open' || status === 'filled';
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId);
    const variant = screenVariantFor(shell);
    const [balancesHidden] = useBalancesHidden();
    const [addresses, setAddresses] = useState(/** @type {any[]} */ ([]));
    const [orders, setOrders] = useState(/** @type {any[]} */ ([]));
    const [addressesLoading, setAddressesLoading] = useState(true);
    const [ordersLoading, setOrdersLoading] = useState(true);
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    const [addressRetryKey, setAddressRetryKey] = useState(0);
    const [ordersRetryKey, setOrdersRetryKey] = useState(0);
    const [confirmOrder, setConfirmOrder] = useState(/** @type {any | null} */ (null));
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [watcherResult, setWatcherResult] = useState(/** @type {any | null} */ (null));
    const [queuedResult, setQueuedResult] = useState(/** @type {any | null} */ (null));
    const mountedRef = useRef(false);
    const autopayRequestRef = useRef(0);
    const panelVersionRef = useRef(0);

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    useEffect(() => {
        panelVersionRef.current += 1;
        setConfirmOrder(null);
        setSubmitting(false);
        setSubmitError(null);
        setWatcherResult(null);
    }, [walletId, chainId, tick1, tick2]);

    useEffect(() => {
        setAddresses([]);
        setOrders([]);
    }, [walletId, chainId]);

    useEffect(() => {
        setOrders([]);
    }, [chainId, tick1, tick2]);

    useEffect(() => {
        let cancelled = false;
        setAddressesLoading(true);
        setOrdersLoading(true);
        setLoadError(null);
        messaging.getAddressesByChain(walletId)
            .then((byChain) => {
                if (cancelled) return;
                if (!byChain || typeof byChain !== 'object' || Array.isArray(byChain)) {
                    throw new Error(t('screen.OpenOrdersPanel.getAddressesMalformed', {}, 'getAddressesByChain: malformed response'));
                }
                const nextAddresses = byChain[chainId] || [];
                if (!Array.isArray(nextAddresses)) {
                    throw new Error(t('screen.OpenOrdersPanel.getAddressesMalformed', {}, 'getAddressesByChain: malformed response'));
                }
                setAddresses(nextAddresses);
                setAddressesLoading(false);
            })
            .catch((err) => {
                if (cancelled) return;
                setLoadError(readFailureMessage(err, t('screen.OpenOrdersPanel.loadOpenOrders', {}, 'load your open orders')));
                setAddressesLoading(false);
                setOrdersLoading(false);
            });
        return () => { cancelled = true; };
    }, [messaging, walletId, chainId, addressRetryKey]);

    // PC-16: auto-pay consent records for this wallet+chain, keyed by the
    // order's action index (resolved from the placement txid host-side).
    // The per-market open-order rows are the interim revocation surface
    // until the PC-17 My Orders view ships.
    const [autopayByIndex, setAutopayByIndex] = useState(
        /** @type {Map<string, any>} */ (new Map()),
    );
    const loadAutopay = useCallback(async () => {
        const requestId = ++autopayRequestRef.current;
        if (mountedRef.current) setAutopayByIndex(new Map());
        if (typeof messaging.listAutopayOrders !== 'function') return;
        try {
            if (typeof messaging.resolveAutopayIndexes === 'function') {
                await messaging.resolveAutopayIndexes({ walletId }).catch(() => {});
            }
            const records = await messaging.listAutopayOrders({ walletId, chainId });
            const map = new Map();
            for (const r of records || []) {
                if (r?.orderActionIndex != null) map.set(String(r.orderActionIndex), r);
            }
            if (mountedRef.current && requestId === autopayRequestRef.current) {
                setAutopayByIndex(map);
            }
        } catch { /* toggle simply not shown */ }
    }, [messaging, walletId, chainId]);
    useEffect(() => {
        loadAutopay();
        return () => { autopayRequestRef.current += 1; };
    }, [loadAutopay]);

    async function handleAutopayToggle(record) {
        const panelVersion = panelVersionRef.current;
        try {
            await messaging.setAutopayEnabled({ id: record.id, enabled: record.autopay !== true });
            if (!mountedRef.current || panelVersion !== panelVersionRef.current) return;
            await loadAutopay();
        } catch (err) {
            if (mountedRef.current && panelVersion === panelVersionRef.current) {
                setLoadError(readFailureMessage(err, t('screen.OpenOrdersPanel.changeAutoPay', {}, 'change auto pay for this order')));
            }
        }
    }

    useEffect(() => {
        if (addressesLoading) return undefined;
        if (addresses.length === 0) {
            setOrders([]);
            setOrdersLoading(false);
            return undefined;
        }
        let cancelled = false;
        let requestId = 0;
        setOrdersLoading(true);
        setLoadError(null);
        const tick = async () => {
            if (cancelled) return;
            if (typeof document !== 'undefined'
                && document.visibilityState === 'hidden') return;
            const currentRequest = ++requestId;
            try {
                const results = await Promise.all(addresses.map((addr) =>
                    messaging.getMarketOrders({
                        chainId, tick1, tick2, address: addr.address,
                    }).then((resp) => ({ addr, rows: extractRows(resp) }))
                ));
                if (cancelled || currentRequest !== requestId) return;
                const flat = [];
                for (const { addr, rows } of results) {
                    for (const row of rows) flat.push({ ...row, __owner: addr });
                }
                setOrders(flat);
                setLoadError(null);
                setOrdersLoading(false);
            } catch (err) {
                if (!cancelled && currentRequest === requestId) {
                    setLoadError(readFailureMessage(err, t('screen.OpenOrdersPanel.loadOpenOrders', {}, 'load your open orders')));
                    setOrdersLoading(false);
                }
            }
        };
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') tick();
        const stopPollInterval = startVisibleInterval(tick, POLL_INTERVAL_MS);
        return () => { cancelled = true; stopPollInterval(); };
    }, [messaging, chainId, tick1, tick2, addresses, addressesLoading, ordersRetryKey]);

    // The unified list's filled trades: the user's own fills on this market,
    // read once per address after the addresses load, as the Filled list was.
    const [fills, setFills] = useState(/** @type {any[]} */ ([]));
    const [fillsLoading, setFillsLoading] = useState(unified);
    // Its own error, so the open-order poll's next good read never clears it.
    const [fillsError, setFillsError] = useState(/** @type {string | null} */ (null));
    useEffect(() => {
        setFills([]);
        setFillsError(null);
        if (!unified) return undefined;
        if (addressesLoading) {
            setFillsLoading(true);
            return undefined;
        }
        if (addresses.length === 0) {
            setFillsLoading(false);
            return undefined;
        }
        let cancelled = false;
        setFillsLoading(true);
        Promise.all(addresses.map((addr) => messaging.getMarketHistory({
            chainId, tick1, tick2, address: addr.address,
        }).then((resp) => ({ addr, rows: extractHistoryRows(resp), error: null }))
            .catch((error) => ({ addr, rows: [], error }))))
            .then((results) => {
                if (cancelled) return;
                const successes = results.filter(({ error }) => !error);
                if (successes.length === 0) {
                    setFillsError(readFailureMessage(results[0].error, t('screen.OpenOrdersPanel.loadOrders', {}, 'load your orders')));
                } else {
                    const flat = [];
                    for (const { addr, rows: addrRows } of successes) {
                        for (const row of addrRows) flat.push({ ...row, __owner: addr });
                    }
                    setFills(flat);
                }
                setFillsLoading(false);
            });
        return () => { cancelled = true; };
    }, [unified, messaging, chainId, tick1, tick2, addresses, addressesLoading, ordersRetryKey]);

    const openRows = useMemo(() => {
        return orders.map((o) => summarizeOrder(o, tick1, tick2)).filter(Boolean);
    }, [orders, tick1, tick2]);
    const allRows = useMemo(() => {
        if (!unified) return openRows;
        const filledRows = fills.map((row) => summarizeFill(row, tick1, tick2)).filter(Boolean);
        // Newest first. An open order with no time of its own is live now.
        const timeOf = (r) => (r.timestamp == null ? Number.POSITIVE_INFINITY : r.timestamp);
        return [...openRows, ...filledRows].sort((a, b) => timeOf(b) - timeOf(a));
    }, [unified, openRows, fills, tick1, tick2]);
    const rows = useMemo(() => allRows.filter((r) => {
        if (status === 'open' && r.kind === 'filled') return false;
        if (status === 'filled' && r.kind !== 'filled') return false;
        return rowMatchesQuery(query, [r.price, r.size, r.txHash, r.actionIndex]);
    }), [allRows, status, query]);
    // On the Market page the page names a failed load once, with one Try Again.
    const listError = loadError || (unified ? fillsError : null);
    const pageShowsError = useReportLoadFailure(
        t('screen.OpenOrdersPanel.yourOrders', {}, 'your orders'),
        unified && Boolean(listError),
    );
    const showOwnError = Boolean(listError) && !(unified && pageShowsError);
    const listLoading = addressesLoading || ordersLoading || (unified && fillsLoading);

    const confirmOwner = confirmOrder?.__owner || null;
    const signerReady = useSignerReady(walletId);
    const nativeFee = useNativeFee(chainId, { messaging, chainId });
    const cancelLane = useOwnerActionLane({
        messaging,
        walletId,
        chainId,
        owner: confirmOwner,
        software: 'cancelOrder',
        hardware: 'cancelOrderHw',
    });

    async function handleCancel(event) {
        event.preventDefault();
        if (!confirmOrder || submitting || cancelLane.composing) return;
        // A demo wallet never composes; the press answers with the refusal.
        if (demoGuard.blocked) { demoGuard.refuse(); return; }
        setSubmitting(true);
        setSubmitError(null);
        const panelVersion = panelVersionRef.current;
        const orderActionIndex = String(confirmOrder.action_index);
        try {
            // The list row carries no payment figures, so on a market against the coin a
            // cancel reads its order fresh first. A trade between tokens has no payments.
            if (tradesCoin(chainId, tick1, tick2) && typeof messaging.getOrderDetail === 'function') {
                const stop = await readCancelStop(messaging, { chainId, owner: confirmOwner, actionIndex: orderActionIndex });
                if (!mountedRef.current || panelVersion !== panelVersionRef.current) return;
                if (stop) {
                    setSubmitError(stop);
                    return;
                }
            }
            const result = await cancelLane.run({
                actionData: {
                    action: 'ORDER',
                    params: { VERSION: '1', ORDER_ACTION_INDEX: orderActionIndex },
                },
                encoderOpts: nativeFee.flag === undefined ? {} : { payFeeInNativeCoin: nativeFee.flag },
                submitExtra: { orderActionIndex },
            });
            if (!mountedRef.current || panelVersion !== panelVersionRef.current) return;
            if (cancelLane.isWatcherMode) {
                setWatcherResult(result);
                return;
            }
            // Signed but held in the broadcast queue: the order is still open on
            // the network, and a second cancel would sign a duplicate.
            if (result?.queued) {
                setQueuedResult(result);
                return;
            }
            setConfirmOrder(null);
            setOrders((prev) => prev.filter((o) => o.action_index !== confirmOrder.action_index));
        } catch (err) {
            if (mountedRef.current && panelVersion === panelVersionRef.current
                && !isUserRejection(err)) {
                setSubmitError(err?.name === 'InvalidPasswordError'
                    ? t('composeMessage.incorrectPassword', {}, 'Incorrect password.')
                    : submitFailureMessage(err, {
                        chainId,
                        mandatory: nativeFee.mandatory,
                        fallback: err?.message || t('screen.DispenserDetail.cancelFailed', {}, 'Cancel failed.'),
                    }));
            }
        } finally {
            if (mountedRef.current && panelVersion === panelVersionRef.current) {
                setSubmitting(false);
            }
        }
    }

    if (cancelLane.open) {
        const descriptor = chainRegistry.get(chainId);
        return (
            <ActionConfirmScreen
                {...cancelLane.confirmProps}
                summary={{
                    verb: t('components.openOrdersPanel.cancelOrder2'),
                    chainId,
                    direction: 'none',
                    address: confirmOwner?.address,
                }}
                screenVariant={variant}
                chainLabel={descriptor?.displayName || chainId}
                signerReady={signerReady}
            />
        );
    }

    if (queuedResult) {
        return (
            <ResultScreen
                state="signed-not-broadcast"
                what={t('components.openOrdersPanel.orderCancellation')}
                unsaved={queuedResult.unsaved}
                onDone={() => {
                    setQueuedResult(null);
                    setConfirmOrder(null);
                }}
            />
        );
    }

    if (watcherResult) {
        return (
            <ResultScreen
                state="unsigned"
                result={watcherResult}
                onBuildAnother={() => setWatcherResult(null)}
                onDone={() => {
                    setWatcherResult(null);
                    setConfirmOrder(null);
                }}
            />
        );
    }

    return (
        <section
            aria-label={unified ? t('market.myOrders') : t('components.openOrdersPanel.openOrders')}
            aria-busy={listLoading || undefined}
            style={{
                border: 'var(--xc-card-border)',
                background: 'var(--xc-card-bg)',
                borderRadius: 'var(--xc-card-radius)',
                padding: 'var(--xc-card-pad)',
            }}
        >
            {unified ? null : (
                <p style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>{t('components.openOrdersPanel.openOrders')}</p>
            )}
            {listLoading ? (
                <StatusMessage variant="status">{t('components.openOrdersPanel.loadingOpenOrders')}</StatusMessage>
            ) : null}
            {showOwnError ? (
                <StatusMessage
                    variant="error"
                    recovery={{
                        label: t('common.tryAgain'),
                        onAction: () => {
                            if (addresses.length === 0) {
                                setAddressRetryKey((key) => key + 1);
                            } else {
                                setOrdersRetryKey((key) => key + 1);
                            }
                        },
                    }}
                >
                    {listError}
                </StatusMessage>
            ) : null}
            {!listError && !listLoading && rows.length === 0 ? (
                <p style={{
                    margin: 'var(--xc-space-3) 0',
                    color: 'var(--xc-text-muted)',
                    fontSize: 'var(--xc-text-sm)',
                    textAlign: 'center',
                }}>
                    {!unified ? t('components.openOrdersPanel.noOpenOrdersOnThis')
                        : allRows.length > 0 && query.trim() ? t('market.filter.noMatches')
                        : status === 'open' ? t('components.openOrdersPanel.noOpenOrdersOnThis')
                        : status === 'filled' ? t('components.tradeHistoryPanel.noTradesOnThisMarket')
                        : t('market.filter.noOrders')}
                </p>
            ) : null}
            {rows.length > 0 ? (
                <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: ORDER_GRID_COLUMNS,
                        gap: '0.25rem',
                        minWidth: '28rem',
                        padding: '0 0.25rem 0.25rem',
                        color: 'var(--xc-text-muted)',
                        fontSize: '0.75rem',
                    }}>
                        <span>{t('components.placeOrderPanel.side')}</span>
                        <span style={NUMERIC_CELL_STYLE}>{t('components.placeOrderPanel.price')}</span>
                        <span style={NUMERIC_CELL_STYLE}>{t('components.openOrdersPanel.size')}{tick1})</span>
                        <span style={NUMERIC_CELL_STYLE}>{unified ? t('market.filter.orderStatus') : t('components.openOrdersPanel.filled')}</span>
                        <span style={{ textAlign: 'right' }}>{t('actionDetail.title')}</span>
                    </div>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, minWidth: '28rem' }}>
                        {rows.map((r, index) => (r.kind === 'filled' ? (
                            <li
                                key={`fill-${r.key}-${r.raw.__owner?.address ?? 'owner'}-${index}`}
                                data-order-status="filled"
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: ORDER_GRID_COLUMNS,
                                    gap: '0.25rem',
                                    padding: '0.25rem',
                                    fontSize: '0.8rem',
                                    alignItems: 'center',
                                }}
                            >
                                <span style={{
                                    color: r.side === 'buy' ? 'var(--xc-success)' : 'var(--xc-danger-fg)',
                                    fontWeight: 600,
                                }}>
                                    {r.side === 'buy' ? t('components.placeOrderPanel.buy') : t('components.placeOrderPanel.sell')}
                                </span>
                                <span style={NUMERIC_CELL_STYLE}>{balancesHidden ? '•••••' : r.price}</span>
                                <span style={NUMERIC_CELL_STYLE}>{balancesHidden ? '•••••' : r.size}</span>
                                <span style={NUMERIC_CELL_STYLE}>{t('components.openOrdersPanel.filled')}</span>
                                <span />
                            </li>
                        ) : (
                            <li
                                key={`${r.actionIndex}-${r.raw.__owner?.id ?? r.raw.__owner?.address ?? 'owner'}-${index}`}
                                data-order-status={unified ? 'open' : undefined}
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: ORDER_GRID_COLUMNS,
                                    gap: '0.25rem',
                                    padding: '0.25rem',
                                    fontSize: '0.8rem',
                                    alignItems: 'center',
                                }}
                            >
                                <span style={{
                                    color: r.side === 'buy' ? 'var(--xc-success)' : 'var(--xc-danger-fg)',
                                    fontWeight: 600,
                                }}>
                                    {r.side === 'buy' ? t('components.placeOrderPanel.buy') : t('components.placeOrderPanel.sell')}
                                </span>
                                <span style={NUMERIC_CELL_STYLE}>{balancesHidden ? '•••••' : r.price}</span>
                                <span style={NUMERIC_CELL_STYLE}>{balancesHidden ? '•••••' : r.size}</span>
                                <span style={NUMERIC_CELL_STYLE}>
                                    {r.filled > 0
                                        ? (balancesHidden ? t('components.openOrdersPanel.filled2') : t('components.openOrdersPanel.filled3', { filled: r.filled, size: r.size }))
                                        : <span style={{ color: 'var(--xc-fg-muted)' }}>{t('components.openOrdersPanel.open')}</span>}
                                </span>
                                <Button
                                    variant="danger"
                                    size="sm"
                                    onClick={() => {
                                        setConfirmOrder(r.raw);
                                        setSubmitError(null);
                                    }}
                                    disabled={submitting}
                                >
                                    {t('common.cancel')}
                                </Button>
                                {(() => {
                                    const consent = autopayByIndex.get(String(r.actionIndex));
                                    if (!consent) return null;
                                    const on = consent.autopay === true;
                                    return (
                                        <div style={{
                                            gridColumn: '1 / -1',
                                            fontSize: '0.7rem',
                                            color: 'var(--xc-text-muted)',
                                        }}>
                                            <Switch
                                                label={t('components.openOrdersPanel.coinpayAutoPay', { autoPayState: on ? 'on' : 'off' })}
                                                help={t('components.openOrdersPanel.autoPayHelp')}
                                                checked={on}
                                                onChange={() => handleAutopayToggle(consent)}
                                            />
                                            <MobileAutopayNotice />
                                        </div>
                                    );
                                })()}
                            </li>
                        )))}
                    </ul>
                </div>
            ) : null}
            {confirmOrder ? (
                <form
                    onSubmit={handleCancel}
                    noValidate
                    style={{
                        marginTop: '0.5rem',
                        padding: 'var(--xc-card-pad)',
                        border: 'var(--xc-card-border)',
                        background: 'var(--xc-card-bg)',
                        borderRadius: 'var(--xc-card-radius)',
                    }}
                >
                    <p style={{ margin: '0 0 0.25rem', fontSize: '0.85rem', fontWeight: 600 }}>
                        {t('components.openOrdersPanel.cancelOrder')}{String(confirmOrder.action_index)}?
                        {confirmOwner ? <> {t('components.openOrdersPanel.from')} <AddressText address={confirmOwner.address} /></> : null}
                    </p>
                    <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem' }}>
                        {t('components.openOrdersPanel.thisSubmitsACancellationTransaction')}
                    </p>
                    {demoGuard.note}
                    {demoGuard.dialog}
                    {submitError ? (
                        <StatusMessage variant="error">{submitError}</StatusMessage>
                    ) : null}
                    <div style={{ display: 'flex', gap: '0.25rem', marginTop: '0.5rem' }}>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmOrder(null)}
                            disabled={submitting}
                        >
                            {t('common.back')}
                        </Button>
                        <Button
                            type="submit"
                            variant="danger"
                            size="sm"
                            loading={submitting || cancelLane.composing}
                            disabled={submitting || cancelLane.composing}
                        >
                            {t('components.openOrdersPanel.cancelOrder2')}
                        </Button>
                    </div>
                </form>
            ) : null}
        </section>
    );
}

// A network whose coin is not known counts as trading it.
function tradesCoin(chainId, tick1, tick2) {
    const descriptor = chainRegistry.get(chainId);
    return !nativeTickKey(descriptor) || isNativeTick(tick1, descriptor) || isNativeTick(tick2, descriptor);
}

// Why a cancel can't go ahead yet, as the sentence to show, or null when it can.
async function readCancelStop(messaging, { chainId, owner, actionIndex }) {
    try {
        const detail = await messaging.getOrderDetail({ chainId, actionIndex, fresh: true });
        const row = [detail?.data ?? detail].flat()[0];
        const waits = Boolean(row?.state) && await readCancelWaitsForPayments(messaging, {
            chainId, owner, row: { ...row, action_index: actionIndex }, fill: fillStateOf(row),
        });
        return waits ? t('screen.OrderActionPanel.cancelWaits', {}, 'You can cancel once the open payments are settled.') : null;
    } catch {
        return t('screen.OrderActionPanel.refreshOrderError', {}, "Couldn't refresh this order. Try again.");
    }
}

function summarizeOrder(o, tick1, tick2) {
    if (!o || typeof o !== 'object') return null;
    const lifecycle = String(o.current_status ?? o.state?.status ?? '').toLowerCase();
    if (lifecycle && lifecycle !== 'open') return null;
    const expiration = Number(o.state?.expiration ?? o.expiration);
    if (Number.isFinite(expiration) && expiration > 0
        && expiration < 10_000_000_000 && expiration <= Math.floor(Date.now() / 1000)) return null;
    const remaining = o.state?.give_remaining ?? o.give_remaining ?? o.giveRemaining;
    if (remaining != null && compareAmounts(String(remaining), '0') !== 1) return null;
    const summarySide = String(o.type || '').toLowerCase();
    const summaryPrice = String(o.price ?? '').trim();
    const summarySize = String(o.amount ?? '').trim();
    if (['buy', 'sell'].includes(summarySide)
        && compareAmounts(summaryPrice, '0') === 1
        && compareAmounts(summarySize, '0') === 1) {
        return {
            ...openRowMeta(o),
            actionIndex: String(o.action_index),
            side: summarySide,
            price: summaryPrice,
            size: summarySize,
            filled: null,
            raw: o,
        };
    }
    const giveTick = o.give_tick || o.giveTick;
    const getTick = o.get_tick || o.getTick;
    const giveAmt = String(o.give_amount ?? o.giveAmount ?? '');
    const getAmt = String(o.get_amount ?? o.getAmount ?? '');
    const giveRemaining = String(o.give_remaining ?? o.giveRemaining ?? giveAmt);
    if (compareAmounts(giveAmt, '0') !== 1) return null;
    if (compareAmounts(getAmt, '0') !== 1) return null;
    let side; let price; let size; let filled;
    if (giveTick === tick1 && getTick === tick2) {
        side = 'sell';
        price = divideDecimalStrings(getAmt, giveAmt, 18);
        size = giveAmt;
        filled = subtractDecimalStrings(giveAmt, giveRemaining) ?? '0';
    } else if (giveTick === tick2 && getTick === tick1) {
        side = 'buy';
        price = divideDecimalStrings(giveAmt, getAmt, 18);
        size = getAmt;
        const getRemaining = String(o.get_remaining ?? o.getRemaining ?? getAmt);
        filled = subtractDecimalStrings(getAmt, getRemaining) ?? '0';
    } else {
        return null;
    }
    return {
        ...openRowMeta(o),
        actionIndex: String(o.action_index),
        side,
        price,
        size,
        filled,
        raw: o,
    };
}

// An open order's place in the newest-first list and its transaction id for the search.
function openRowMeta(o) {
    const tx = o.tx_hash ?? o.txid ?? o.txHash ?? null;
    return {
        kind: 'open',
        timestamp: historyTimestamp(o),
        txHash: tx == null ? null : String(tx),
    };
}

function extractRows(resp) {
    if (Array.isArray(resp)) return resp;
    if (Array.isArray(resp.data)) return resp.data;
    if (Array.isArray(resp.orders)) return resp.orders;
    throw new Error(t('screen.OpenOrdersPanel.getMarketOrdersMalformed', {}, 'getMarketOrders: malformed response'));
}

/** One of the user's fills on this market, as a row of the unified My Orders list. */
function summarizeFill(row, tick1, tick2) {
    const parsed = normalizeMarketHistoryRowExact(row, tick1, tick2);
    if (!parsed) return null;
    return {
        kind: 'filled',
        actionIndex: parsed.actionIndex == null ? null : String(parsed.actionIndex),
        side: parsed.side,
        price: String(parsed.price),
        size: String(parsed.amount),
        timestamp: Number.isFinite(parsed.timestamp) ? parsed.timestamp : null,
        txHash: parsed.txHash ? String(parsed.txHash) : null,
        key: String(parsed.actionIndex ?? parsed.txHash ?? `${parsed.timestamp}-${parsed.price}-${parsed.amount}`),
        raw: row,
    };
}

function extractHistoryRows(resp) {
    if (!resp) return [];
    if (Array.isArray(resp)) return resp;
    if (Array.isArray(resp.data)) return resp.data;
    if (Array.isArray(resp.rows)) return resp.rows;
    if (Array.isArray(resp.history)) return resp.history;
    return [];
}
