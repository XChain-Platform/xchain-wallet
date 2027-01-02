// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The starting fee choice of every form that lets the user pick a fee: the
// strategy and custom rate saved for the chain under Settings, Network Fees.
// Forms read it through shared/hooks/useFeeChoice.js.

import { resolveFeeConfig } from '../schemas/settings.js';
import { resolveFeeUnit, settingsCustomToDisplayRate } from './feeEstimate.js';

export const FEE_SPEEDS = Object.freeze(['low', 'normal', 'fast']);

/**
 * @typedef {{ mode: 'low' | 'normal' | 'fast' | 'custom', customRate?: number }} FeeChoice
 */

/**
 * The saved choice for one chain. A chain with nothing saved, and settings
 * that could not be read, follow the chain's own default. A saved rate is
 * returned as it stands, in or out of the chain's range, so the fee field
 * names the problem instead of another rate taking its place.
 *
 * @param {object} args
 * @param {{ fees?: Record<string, { strategy?: string | null, customSatsPerKb?: number | null }> } | null | undefined} args.settings
 * @param {string | null | undefined} args.chainId
 * @param {{ get: (id: string) => any }} args.chainRegistry
 * @returns {FeeChoice}
 */
export function savedFeeChoice({ settings, chainId, chainRegistry }) {
    const descriptor = chainId ? chainRegistry.get(chainId) : null;
    const saved = resolveFeeConfig(chainId ? settings?.fees?.[chainId] : null, descriptor);
    if (saved.strategy === 'custom' && Number.isFinite(saved.customSatsPerKb)) {
        return {
            mode: 'custom',
            customRate: settingsCustomToDisplayRate(resolveFeeUnit(descriptor), saved.customSatsPerKb),
        };
    }
    return { mode: /** @type {any} */ (FEE_SPEEDS.includes(saved.strategy) ? saved.strategy : 'normal') };
}

/**
 * A choice another screen or a payment request handed over, or null when it
 * names no fee.
 *
 * @param {any} choice
 * @returns {FeeChoice | null}
 */
export function carriedFeeChoice(choice) {
    if (!choice) return null;
    if (FEE_SPEEDS.includes(choice.mode)) return { mode: choice.mode };
    return choice.mode === 'custom' ? { mode: 'custom', customRate: Number(choice.customRate) || 0 } : null;
}
