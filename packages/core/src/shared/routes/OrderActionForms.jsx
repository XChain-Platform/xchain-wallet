// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The body of the edit-order and cancel-order routes (EditOrderForm.jsx and
// CancelOrderForm.jsx): Order detail's Edit and Cancel open them like every
// other action form has its own route (contract-withdraw, stake-form,
// list-transfer). Each route is given the order by chain and
// action index, reads it with the same fixed reads Order detail makes
// (loadOrderDetail), and draws the standard Edit Order or Cancel Order form
// pre-filled from it. A broadcast cancel leaves the session's Cancelling mark,
// so Order detail and My Orders show it at once when Back returns there. A
// cancel that waits for the order's payments shows the line Order detail
// shows, not the form.

import { useEffect, useRef, useState } from 'react';
import { EmptyState, FormPage, PageHeader, Screen, StatusMessage } from '@xchain-wallet/core/ui';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/screens/g10c.js';
import '../../i18n/locales/en/screens/pinned21.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useMissedOrderPayment } from '../hooks/useMissedOrderPayment.js';
import { markOrderCancelBroadcast } from '../utils/orderCancelMarks.js';
import { cancelWaitsForPayments } from '../utils/orderPayments.js';
import { deriveStatus } from '../utils/orderView.js';
import { loadOrderDetail } from './OrderDetail.jsx';
import { OrderActionPanel } from './OrderActionPanel.jsx';

/**
 * @param {object} props
 * @param {'edit' | 'cancel'} props.type
 * @param {string} props.walletId
 * @param {string} [props.accountId]
 * @param {string} props.chainId
 * @param {string} props.actionIndex
 * @param {() => void} props.onBack
 * @param {() => void} [props.onDone]   after the result; defaults to Back
 */
export function OrderActionRoute({ type, walletId, accountId, chainId, actionIndex, onBack, onDone = onBack }) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    const [data, setData] = useState(/** @type {{ item: any, chainAddresses: any[] } | undefined} */ (undefined));

    useEffect(() => {
        let cancelled = false;
        setData(undefined);
        loadOrderDetail(messaging, { walletId, accountId, chainId, actionIndex })
            .catch(() => ({ item: null, chainAddresses: [] }))
            .then((result) => { if (!cancelled) setData(result); });
        return () => { cancelled = true; };
    }, [messaging, walletId, accountId, chainId, actionIndex]);

    const loaded = data?.item ?? null;
    const canCancel = type === 'cancel' && Boolean(loaded?.owner)
        && deriveStatus(loaded, loaded.cancelledKeys, Math.floor(Date.now() / 1000)) === 'open';
    const payments = useMissedOrderPayment(messaging, loaded, canCancel);
    // A form already on screen stays there: its submit checks again, and its result has to show.
    const shownFor = useRef(/** @type {string | null} */ (null));

    const title = type === 'edit'
        ? t('components.placeOrderPanel.editOrder', {}, 'Edit Order')
        : t('components.openOrdersPanel.cancelOrder2', {}, 'Cancel Order');
    const label = type === 'edit'
        ? t('screen.OrderActionForms.editOrderLabel', {}, 'Edit order')
        : t('screen.OrderActionForms.cancelOrderLabel', {}, 'Cancel order');
    const page = (status, body = null) => (
        <Screen variant={variant} header={<PageHeader onBack={onBack} title={title} />}>
            <FormPage as="div" label={label} status={status}>{body}</FormPage>
        </Screen>
    );

    if (data === undefined) {
        return page(<StatusMessage variant="status">{t('screen.OrderActionForms.loadingOrder', {}, 'Loading order…')}</StatusMessage>);
    }
    const item = data.item;
    // A failed read shows the plain not-found state, as Order detail does:
    // the reachability banner reports network trouble once (G91).
    if (!item) {
        return page(null, (
            <EmptyState
                title={t('screen.OrderActionForms.orderNotFoundTitle', {}, 'Order not found')}
                body={t('screen.OrderActionForms.orderNotFoundBody', {}, 'It may not be indexed yet.')}
            />
        ));
    }
    // Only the address that placed the order can sign its edit or cancel.
    if (!item.owner) {
        return page(
            <StatusMessage variant="error">
                {t(
                    'screen.pinned21.order.notOwned',
                    undefined,
                    "This order was placed by an address that isn't in this wallet, so this wallet can't change it.",
                )}
            </StatusMessage>,
        );
    }
    if (canCancel && shownFor.current !== item.key && cancelWaitsForPayments(item, payments)) {
        return page(
            <StatusMessage variant="info" testId="order-cancel-waits">
                {t('screen.OrderActionPanel.cancelWaits', {}, 'You can cancel once the open payments are settled.')}
            </StatusMessage>,
        );
    }
    shownFor.current = item.key;
    return (
        <OrderActionPanel
            type={type}
            item={item}
            chainAddresses={data.chainAddresses}
            variant={variant}
            walletId={walletId}
            messaging={messaging}
            paymentsOwed={payments.owed !== false}
            onDone={onDone}
            onCancelBroadcast={() => markOrderCancelBroadcast(messaging, item.key)}
            onBack={onBack}
        />
    );
}
