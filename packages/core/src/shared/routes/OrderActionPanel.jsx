// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Cancel (ORDER v1) and Edit (ORDER v2) for one of the wallet's open orders:
// the Edit Order and Cancel Order forms. The layout is the shared Form
// Standard frame (TradeOwnerActionForm); this file holds what is the
// order's own: its signing flows, copy, checks and fresh re-reads, unchanged
// from when the form lived in MyOrdersView. The edit-order and cancel-order
// routes (OrderActionForms.jsx) and the Order detail page's in-place
// fallback both render it.

import { useMemo } from 'react';
import { Icon } from '@xchain-wallet/core/ui';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/actionWarnings.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g10c.js';
import '../../i18n/locales/en/screens/pinned19.js';
import { deriveStatus, extractRows, fillStateOf, sideAmountText } from '../utils/orderView.js';
import { readCancelWaitsForPayments } from '../utils/orderPayments.js';
import { TradeOwnerActionForm } from './TradeOwnerActionForm.jsx';

const isCanonicalActionIndex = (value, { allowZero = false } = {}) => (
    allowZero ? /^(?:0|[1-9]\d*)$/ : /^[1-9]\d*$/
).test(String(value ?? '').trim());

const refreshFailed = () => t('screen.OrderActionPanel.refreshOrderError', {}, "Couldn't refresh this order. Try again.");

/** @type {import('./TradeOwnerActionForm.jsx').TradeOwnerActionKind} */
export const ORDER_KIND = {
    action: 'ORDER',
    indexParam: 'ORDER_ACTION_INDEX',
    noun: t('screen.CreateOrderForm.order', {}, 'Order'),
    lowerNoun: t('screen.CreateOrderForm.orderLower', {}, 'order'),
    software: { cancel: 'cancelOrder', edit: 'editOrder' },
    hardware: { cancel: 'cancelOrderHw', edit: 'editOrderHw' },
    icon: Icon.MarketIcon,
    indexLabel: t('screen.CreateOrderForm.order', {}, 'Order'),
    // Grouped for display ("250,000 PEPE"), full precision kept.
    sideText: (row, side) => sideAmountText(row[`${side}_tick`], row[`${side}_coin`], row[`${side}_amount`], row[`${side}_ownership`]),
    confirmVerb: (type) => (type === 'cancel'
        ? t('components.openOrdersPanel.cancelOrder2')
        : t('components.placeOrderPanel.editOrder')),
    help: {
        network: t('screen.OrderActionPanel.networkHelp', {}, 'The network this order lives on. Its change is sent and its fee paid on this network.'),
        from: t('screen.OrderActionPanel.fromHelp', {}, 'The address that placed this order. Only it can edit or cancel the order, and it pays the network fee.'),
        expiration: t('screen.OrderActionPanel.expirationHelp', {}, 'The date and time this order stops matching. Leave it blank to keep the current expiration; changing it re-charges the expiration fee.'),
        allow: t('screen.OrderActionPanel.allowListHelp', {}, 'Only addresses on this list can match the order. Pick a list you own; a field you leave alone keeps the current list.'),
        block: t('screen.OrderActionPanel.blockListHelp', {}, "Addresses on this list can't match the order. Pick a list you own; a field you leave alone keeps the current list."),
    },
    resultCopy: {
        cancel: t('screen.OrderActionPanel.cancelResultCopy', {}, 'The order will close and any escrow returns to you once the cancel confirms.'),
        edit: t('screen.OrderActionPanel.editResultCopy', {}, 'The order update will take effect once it confirms.'),
    },
    resultWhat: {
        cancel: t('screen.OrderActionPanel.orderCancel', {}, 'order cancel'),
        edit: t('screen.OrderActionPanel.orderEdit', {}, 'order edit'),
    },
    confirmChainLabel: 'none',
    validate({ isCancel, actionIndex, editParams, editHasChange, allowListIdx, blockListIdx }) {
        if (!isCanonicalActionIndex(actionIndex)) {
            return t('screen.OrderActionPanel.orderIdInvalidError', {}, 'Order ID must be a positive whole number.');
        }
        if (isCancel) return null;
        if (!editHasChange) {
            return t('screen.OrderActionPanel.noChangesError', {}, 'Change at least one field (expiration, allow-list, or block-list).');
        }
        if (editParams.EXPIRATION && Number(editParams.EXPIRATION) <= Math.floor(Date.now() / 1000)) {
            return t('screen.CreateOrderForm.expirationInvalid', {}, 'Expiration must be a future date and time.');
        }
        if (allowListIdx && !isCanonicalActionIndex(allowListIdx, { allowZero: true })) {
            return t('screen.OrderActionPanel.allowListIdInvalidError', {}, 'Allow-list ID must be a whole number.');
        }
        if (blockListIdx && !isCanonicalActionIndex(blockListIdx, { allowZero: true })) {
            return t('screen.OrderActionPanel.blockListIdInvalidError', {}, 'Block-list ID must be a whole number.');
        }
        return null;
    },
    // Every read is fresh, so none returns the page's own answer.
    async recheck({ messaging, isCancel, item, owner, actionIndex }) {
        const { chainId } = item;
        let { fill } = item;
        let freshCancelledKeys = item.cancelledKeys || new Set();
        if (typeof messaging?.getOrderCancelsForAddress === 'function') {
            let response;
            try {
                response = await messaging.getOrderCancelsForAddress({ chainId, address: owner.address, fresh: true });
            } catch {
                return refreshFailed();
            }
            freshCancelledKeys = new Set();
            for (const cancel of extractRows(response)) {
                if (String(cancel.source) === owner.address && String(cancel.status || 'valid') === 'valid') {
                    freshCancelledKeys.add(`${chainId}:${cancel.order_action_index}`);
                }
            }
        }
        if (typeof messaging?.getOrderDetail === 'function') {
            let freshDetail;
            try {
                freshDetail = await messaging.getOrderDetail({ chainId, actionIndex, fresh: true });
            } catch {
                return refreshFailed();
            }
            const freshFill = fillStateOf(freshDetail);
            if (freshFill) {
                fill = freshFill;
                const status = deriveStatus({ ...item, fill: freshFill }, freshCancelledKeys, Math.floor(Date.now() / 1000));
                if (status !== 'open') return t('screen.OrderActionPanel.orderNotOpenError', undefined, "This order isn't open. Refresh My orders and try again.");
            }
        }
        if (freshCancelledKeys.has(item.key)) return t('screen.OrderActionPanel.orderNotOpenError', undefined, "This order isn't open. Refresh My orders and try again.");
        if (!isCancel) return null;
        try {
            return await readCancelWaitsForPayments(messaging, { ...item, fill })
                ? t('screen.OrderActionPanel.cancelWaits', {}, 'You can cancel once the open payments are settled.')
                : null;
        } catch {
            return refreshFailed();
        }
    },
    // cancelOrder takes the memo as `memo`, editOrder as params.MEMO; a blank
    // memo adds neither, so the request is what it was before the Memo field.
    submitExtra: ({ isCancel, actionIndex, editParams, memo }) => (isCancel
        ? { orderActionIndex: actionIndex, ...(memo ? { memo } : {}) }
        : { orderActionIndex: actionIndex, params: memo ? { ...editParams, MEMO: memo } : editParams }),
    failFallback: (_err, isCancel) => (isCancel
        ? t('screen.OrderActionPanel.cancelOrderError', undefined, "Couldn't cancel the order. Try again.")
        : t('screen.OrderActionPanel.editOrderError', undefined, "Couldn't edit the order. Try again.")),
};

/**
 * Cancel (ORDER v1) or Edit (ORDER v2) an open order, signed from its owner
 * address. The form is the input step; signing happens on the shared confirm
 * page with its network pre-flight, or, in watcher mode, the form builds an
 * unsigned transaction.
 *
 * @param {object} props
 * @param {'cancel' | 'edit'} props.type
 * @param {any} props.item               the order as loadOrderDetail returns it
 * @param {any[]} props.chainAddresses
 * @param {string} props.variant
 * @param {string} props.walletId
 * @param {any} props.messaging
 * @param {boolean} [props.paymentsOwed]   a payment of the order is, or may be, still owed
 * @param {() => void} props.onDone
 * @param {() => void} [props.onCancelBroadcast]
 * @param {() => void} props.onBack
 */
export function OrderActionPanel({ paymentsOwed = false, ...props }) {
    // The result names no moment while a payment is open.
    const kind = useMemo(() => (paymentsOwed ? {
        ...ORDER_KIND,
        resultCopy: {
            ...ORDER_KIND.resultCopy,
            cancel: t('actionWarnings.orderCancel.closes', {}, 'Any escrowed side returns to you.'),
        },
    } : ORDER_KIND), [paymentsOwed]);
    return <TradeOwnerActionForm kind={kind} {...props} />;
}
