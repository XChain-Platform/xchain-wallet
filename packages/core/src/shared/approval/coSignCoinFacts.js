// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The coin rows of a co-sign request, in the row forms a transaction request
// already has: who is paid, and the network fee.

import { amountLabel } from '@xchain-wallet/core/shared/components/PsbtIntentPanel.jsx';

/**
 * @param {{ coins?: { feeSats?: string|null }|null }|null|undefined} preview
 * @param {object|null|undefined} descriptor
 * @returns {string|null}
 */
export function coSignFeeText(preview, descriptor) {
    return preview?.coins?.feeSats ? amountLabel(preview.coins.feeSats, descriptor) : null;
}

/**
 * One row per output that pays anyone but the agent account.
 *
 * @param {{ coins?: { leaving?: Array<{ index: number, address: string|null, sats: string|null }> }|null }|null|undefined} preview
 * @param {object|null|undefined} descriptor
 * @returns {Array<{ key: string, label: string, value: string, wrap: boolean }>}
 */
export function coSignPaymentFacts(preview, descriptor) {
    return (preview?.coins?.leaving || []).map(({ index, address, sats }) => ({
        key: `cosign-payment-${index}`,
        label: `Pays to ${address || `unidentified script ${index + 1}`}`,
        value: (sats === null ? null : amountLabel(sats, descriptor)) || 'Unknown amount',
        wrap: true,
    }));
}
