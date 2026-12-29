// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

export function measureXchainFeeShortfall(feeQuote, preflight) {
    const required = feeQuote?.xchainFee == null ? Number.NaN : Number(feeQuote.xchainFee);
    if (feeQuote?.valid !== true || !Number.isFinite(required) || required <= 0) {
        throw new Error(`the venue did not return a valid positive XCHAIN fee: ${JSON.stringify(feeQuote)}`);
    }

    const status = String(preflight?.status || '');
    if (preflight?.valid !== false || !/insufficient funds \(FEE\)/i.test(status)) {
        throw new Error(`the pre-flight was not refused for insufficient funds (FEE): ${JSON.stringify(preflight)}`);
    }

    const balance = preflight?.feeTokenBalance == null
        ? Number.NaN
        : Number(preflight.feeTokenBalance);
    if (!Number.isFinite(balance)) {
        throw new Error(`the venue did not return the XCHAIN balance: ${JSON.stringify(preflight)}`);
    }
    if (required <= balance) {
        throw new Error(`the quoted XCHAIN fee ${required} does not exceed the balance ${balance}`);
    }

    return { required, balance, shortfall: required - balance };
}
