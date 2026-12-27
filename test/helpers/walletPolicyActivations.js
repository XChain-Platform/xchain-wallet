// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

export const WALLET_POLICY_ACTIVATION_CASES = Object.freeze([
    ['bitcoin-mainnet', 982_200],
    ['litecoin-mainnet', 3_238_700],
    ['dogecoin-mainnet', 6_519_700],
    ['bitcoin-testnet', 168_720],
    ['litecoin-testnet', 5_175_540],
    ['dogecoin-testnet', 68_215_100],
]);

export const EXPECTED_WALLET_POLICY_ACTIVATION_HEIGHTS = Object.freeze(Object.fromEntries(
    WALLET_POLICY_ACTIVATION_CASES,
));

const TICKERS = Object.freeze({ bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' });

export const walletPolicyTicker = (chainId) => TICKERS[chainId.split('-')[0]];
