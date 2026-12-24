// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useState } from 'react';
import { useMessaging } from '../useMessaging.js';
import { useChainIdsWithAction } from './useSupportedChains.js';

// Chains that can stake, asked of the live registry (every chain whose
// descriptor advertises STAKE), the same question the Staking page asks when
// it lists stakes. Multisig and co-signer accounts are still Bitcoin only and
// keep useBtcAddressesPresent.

/**
 * Returns true once the wallet has at least one address on a chain that
 * supports staking (any network of it). Returns `null` while loading so
 * callers can hide the surface until the answer is known.
 *
 * @param {string | null} walletId
 * @returns {boolean | null}
 */
export function useStakeAddressesPresent(walletId) {
    const { messaging } = useMessaging();
    const stakeChainIds = useChainIdsWithAction('STAKE');
    const [present, setPresent] = useState(/** @type {boolean | null} */ (null));

    useEffect(() => {
        if (!walletId) {
            setPresent(null);
            return;
        }
        let cancelled = false;
        messaging.getAddressesByChain(walletId)
            .then((byChain) => {
                if (cancelled) return;
                const has = stakeChainIds.some((cid) => {
                    const rows = byChain && byChain[cid];
                    return Array.isArray(rows) && rows.length > 0;
                });
                setPresent(has);
            })
            .catch(() => {
                if (!cancelled) setPresent(false);
            });
        return () => { cancelled = true; };
    }, [walletId, messaging, stakeChainIds]);

    return present;
}
