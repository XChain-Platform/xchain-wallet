// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Whether a payment of one open order was missed, and whether one is still
// owed, for the page that shows the order (rules in utils/orderPayments.js).
// The shell's payments scan already holds the rows of every address it read
// whole. The order's matches are read once, only when those rows can't answer
// alone, and one address outside that scan is read once, only for an order
// with nothing left to match. A failed read leaves the answer not known.

import { useEffect, useState } from 'react';
import {
    NO_PAYMENTS, mayAwaitPayments, needsOrderMatches, orderMatchesQuery, orderPaymentAddress, orderPaymentsOf,
    knownPaymentStates, orderSidePayments,
} from '../utils/orderPayments.js';
import { paymentsKey, useSharedCoinpayObligations } from './useCoinpayObligations.js';

// One read per key; the answer counts only for the key it was read for.
function useKeyedRead(key, read) {
    const [answer, setAnswer] = useState(/** @type {{ key: string, value: any } | null} */ (null));
    useEffect(() => {
        if (!key) return undefined;
        let cancelled = false;
        Promise.resolve().then(read).then((value) => {
            if (!cancelled) setAnswer({ key, value });
        }, () => {});
        return () => { cancelled = true; };
        // The key names everything the read depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return key && answer?.key === key ? answer.value : null;
}

/**
 * @param {any} messaging
 * @param {{ chainId: string, key: string, owner: { address: string } | null, row: any, fill: any } | null} item
 * @param {boolean} open   the order is this wallet's own and still open
 * @returns {import('../utils/orderPayments.js').OrderPayments}
 */
export function useMissedOrderPayment(messaging, item, open) {
    // No wallet id: read the shell's own scan where there is one, start none.
    const { payments: scanned } = useSharedCoinpayObligations(null);
    const address = open && item ? orderPaymentAddress(item) : null;
    const place = address ? paymentsKey(item.chainId, address) : null;

    const outside = place && scanned && !scanned[place] && mayAwaitPayments(item);
    const read = useKeyedRead(
        outside && typeof messaging?.getCoinpayObligationsForAddress === 'function' ? `${item.key}|${place}` : null,
        () => messaging.getCoinpayObligationsForAddress({ chainId: item.chainId, address })
            .then((reply) => knownPaymentStates(reply, address)),
    );
    const payments = place ? orderSidePayments(item, scanned?.[place] || read) : null;

    const matches = useKeyedRead(
        place && payments && needsOrderMatches(item, payments) && typeof messaging?.getOrderLifecycle === 'function'
            ? JSON.stringify([item.key, place, item.fill, Object.entries(payments.states).filter(([, state]) => state !== 'paid')])
            : null,
        () => messaging.getOrderLifecycle(orderMatchesQuery(item)),
    );
    return address ? orderPaymentsOf(item, payments, matches) : NO_PAYMENTS;
}
