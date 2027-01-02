// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useMemo } from 'react';
import {
    customFeeEstimate,
    customFeeRefusal,
    customFeeReviewStop,
    displayRateToSettingsCustom,
    estimateNativeSendFeeTiers,
} from '../../flows/feeEstimate.js';
import { defaultRegistry } from '../../registry/index.js';
import { useFeeChoice } from './useFeeChoice.js';

const chainRegistry = defaultRegistry();

/**
 * The network fee of a form that shows no fee choice: the one saved for the
 * chain in Settings.
 *
 * @param {string | null | undefined} chainId
 * @returns {{ feePick: import('../../flows/savedFeeChoice.js').FeeChoice, feeEstimate: any,
 *   feePerKbOpts: { feePerKb?: number }, feeRefusal: string | null }}
 *   `feeRefusal` says why a saved custom rate can't be used, for the form's own error line
 */
export function useSavedNetworkFee(chainId) {
    const [feePick] = useFeeChoice(chainId);
    return useMemo(() => {
        const tiers = chainId ? estimateNativeSendFeeTiers({ chainId, chainRegistry }) : null;
        const custom = feePick.mode === 'custom';
        const feeEstimate = custom
            ? customFeeEstimate({ chainId, chainRegistry, rate: Number(feePick.customRate) || 0 })
            : tiers?.[feePick.mode] ?? null;
        const priced = feeEstimate?.unit && Number(feeEstimate.rateValue) > 0;
        const stop = customFeeReviewStop({ feePick, tiers, estimate: feeEstimate });
        return {
            feePick,
            feeEstimate,
            feePerKbOpts: priced
                ? { feePerKb: displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue) }
                : {},
            feeRefusal: stop ? stop.formError ?? customFeeRefusal({ feePick, tiers }) : null,
        };
    }, [chainId, feePick]);
}
