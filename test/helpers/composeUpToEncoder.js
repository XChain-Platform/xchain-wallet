// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { vi } from 'vitest';

/** A composeActionForConfirm that prices and builds for real, and stands in for the encoder's reply. */
export function composeUpToEncoder(real, applyNativeFeePreflight, seen) {
    return async (opts) => {
        try {
            return await real(opts);
        } catch (err) {
            if (err.message !== 'built') throw err;
            const { quote } = await applyNativeFeePreflight({
                sdk: opts.sdkRegistry.get(opts.chainId), actionData: opts.actionData,
                encoderOpts: opts.encoderOpts, source: opts.source,
            });
            seen.quote = quote;
            return {
                psbt: 'checked', encoding: 'OP_RETURN', actionString: 'DEPLOY|x',
                version: opts.actionData.params.VERSION, quote, deferredFeeOutput: null, deferredOutputs: [],
                revealOpts: null, revealPsbt: null, envelope: null, adsPlan: { canSubmit: false },
                compression: null, tamperVerified: true, releaseEncoderInputs: vi.fn(async () => {}),
            };
        }
    };
}
