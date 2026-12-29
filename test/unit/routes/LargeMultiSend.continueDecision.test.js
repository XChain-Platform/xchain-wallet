// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
    largeMultiSendContinueDecision,
    largeMultiSendEstimateTimeout,
} from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';
import largeMultiSendEnglish from '../../../packages/core/src/i18n/locales/en/screens/largeMultiSend.js';

const STATES = ['loading', 'failed', 'ready'];
const ASYNC_FIELDS = ['settings', 'quote', 'estimate'];
const FAILURE_PRIORITY = ['estimate', 'fee', 'settings', 'quote'];
const MESSAGE_KEYS = {
    settings: {
        loading: 'screen.LargeMultiSend.settingsLoading',
        failed: 'screen.LargeMultiSend.settingsUnavailable',
    },
    quote: {
        loading: 'screen.LargeMultiSend.feeQuoteLoading',
        failed: 'screen.LargeMultiSend.feeQuoteUnavailable',
    },
    estimate: {
        loading: 'screen.LargeMultiSend.estimateLoading',
        failed: 'screen.LargeMultiSend.estimateUnavailable',
    },
    fee: {
        loading: 'screen.LargeMultiSend.estimateLoading',
        failed: 'screen.LargeMultiSend.feeRateInvalid',
    },
};
const WORDS = {
    settingsLoading: 'The fee settings are still loading. Wait for them before continuing.',
    settingsUnavailable: 'The fee settings couldn’t be read. Try again.',
    feeQuoteLoading: 'The network fee is still loading. Wait for it before continuing.',
    feeQuoteUnavailable: 'The network fee couldn’t be read. The lowest fee is used, so this may take longer.',
    estimateLoading: 'The estimate is still loading. Wait for it before continuing.',
    estimateUnavailable: 'The estimate couldn’t be loaded. Try again.',
    feeRateInvalid: 'Choose a valid network fee',
};

function expectedDecision(state) {
    const failed = FAILURE_PRIORITY.find((field) => state[field] === 'failed');
    const loading = [...ASYNC_FIELDS, 'fee'].find((field) => state[field] === 'loading');
    const retry = ASYNC_FIELDS.filter((field) => state[field] === 'failed');
    const action = state.estimate === 'failed' || state.settings === 'failed'
        ? 'retry'
        : state.fee === 'failed'
            ? 'fix'
            : loading ? 'wait' : 'confirm';
    return {
        action,
        reason: failed
            ? MESSAGE_KEYS[failed].failed.replace('screen.LargeMultiSend.', '')
            : loading ? MESSAGE_KEYS[loading].loading.replace('screen.LargeMultiSend.', '') : null,
        retry,
    };
}

describe('largeMultiSendContinueDecision', () => {
    it('adds one second per two thousand rows to the estimate limit', () => {
        expect(largeMultiSendEstimateTimeout(0)).toBe(30_000);
        expect(largeMultiSendEstimateTimeout(1)).toBe(31_000);
        expect(largeMultiSendEstimateTimeout(2_000)).toBe(31_000);
        expect(largeMultiSendEstimateTimeout(2_001)).toBe(32_000);
        expect(largeMultiSendEstimateTimeout(200_000)).toBe(130_000);
    });

    it('covers every settings, quote, estimate and fee state combination', () => {
        let checked = 0;
        for (const settings of STATES) {
            for (const quote of STATES) {
                for (const estimate of STATES) {
                    for (const fee of STATES) {
                        const state = { settings, quote, estimate, fee };
                        const decision = largeMultiSendContinueDecision(state);
                        expect(decision, JSON.stringify(state)).toEqual(expectedDecision(state));
                        if (decision.reason) {
                            expect(largeMultiSendEnglish[`screen.LargeMultiSend.${decision.reason}`])
                                .toBe(WORDS[decision.reason]);
                        }
                        expect(decision.action === 'confirm' || decision.reason).toBeTruthy();
                        checked += 1;
                    }
                }
            }
        }
        expect(checked).toBe(81);
    });
});
