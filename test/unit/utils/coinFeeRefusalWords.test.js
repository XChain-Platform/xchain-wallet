// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// Screens that always pay the protocol fee in coin must not call coin the only
// way to pay once the chain's servers take XCHAIN too.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NativeFeeForfeitError, nativeFeeErrorMessage } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import {
    clearFeeScheduleCache, readFeeSchedule,
} from '../../../packages/core/src/shared/utils/feeScheduleCache.js';
import { recordedContractBlockLimitMessage, submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { setLocale } from '../../../packages/core/src/i18n/index.js';

const COIN_CHAINS = [['litecoin-mainnet', 'LTC'], ['dogecoin-mainnet', 'DOGE']];
const LOCALES = ['ar', 'es', 'ja', 'ko', 'pt-BR', 'ru', 'zh-CN'];
const ONLY_WAY = /only way/i;
const refusals = [
    new NativeFeeForfeitError({ reason: 'dust', quote: { requiredFeeNative: '0.00000002' } }),
    new NativeFeeForfeitError({ reason: 'unsupported', quote: { supported: false } }),
    ...['EXECUTE', 'XEXEC'].map((sub) => new NativeFeeForfeitError({ reason: 'unsupported', quote: {
        supported: false, action: 'BATCH', deniedSubAction: sub,
        error: `native fee quote not supported for BATCH with a ${sub} sub-command`,
    } })),
];
const learn = (chainId, extra) => readFeeSchedule(async () => ({ gasSchedule: {}, ...extra }), chainId);

beforeEach(() => clearFeeScheduleCache());
afterEach(async () => { await setLocale('en'); });

describe.each(COIN_CHAINS)('a refused coin fee on %s', (chainId, coinTicker) => {
    const said = () => refusals.map((err) => submitFailureMessage(err, { chainId, coinTicker, mandatory: true }));

    it('keeps its words when the servers say nothing', async () => {
        const unread = said();
        expect(unread.every((text) => ONLY_WAY.test(text))).toBe(true);
        await learn(chainId, {});
        expect(said()).toEqual(unread);
    });

    it('stops calling coin the only way once the servers take XCHAIN, and names no switch', async () => {
        await learn(chainId, { xchainFeeAccepted: true });
        for (const text of said()) {
            expect(text).not.toMatch(ONLY_WAY);
            expect(text).not.toMatch(/Untick/);
            expect(text).toContain(coinTicker);
        }
    });

    it('sends nobody to a mint of XCHAIN, which this chain does not have', () => {
        const text = nativeFeeErrorMessage(refusals[0], { coinTicker, chainId: chainId.replace('mainnet', 'testnet') });
        expect(text).toContain(`Untick "Pay protocol fee in ${coinTicker}"`);
        expect(text).not.toMatch(/\bmint\b/i);
    });

    it.each(LOCALES)('has its own sentences in %s', async (locale) => {
        const words = () => refusals.map((err) => nativeFeeErrorMessage(err, { coinTicker, mandatory: true, xchainAccepted: true }));
        const english = words();
        await setLocale(locale);
        const translated = words();
        expect(new Set([...english, ...translated]).size).toBe(refusals.length * 2);
    });
});

describe('a contract call the block had no room for', () => {
    const recorded = (raw) => recordedContractBlockLimitMessage({
        action: 'EXECUTE', chainId: 'litecoin-mainnet', blockIndex: 100, raw: { status: 'invalid: BLOCK_LIMIT', ...raw },
    }, { coinTicker: 'LTC' });

    it('says no XCHAIN was charged when the recorded fee was XCHAIN', () => {
        expect(recorded({ fee_payment_mode: 2 })).toContain('No XCHAIN was charged');
    });

    it('keeps saying the coin fee is spent without a recorded mode', () => {
        expect(recorded({})).toContain('contract fee you paid in LTC');
    });
});
