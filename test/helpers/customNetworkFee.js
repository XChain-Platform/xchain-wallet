// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { fireEvent, screen } from '@testing-library/react';

import { customFeeEstimate } from '../../packages/core/src/flows/feeEstimate.js';
import { defaultRegistry } from '../../packages/core/src/registry/index.js';

// Speed and Fees has one custom fee editor, the fee rate: sliding to Custom
// opens it, and the typed rate reaches the form as is. The fee it costs is
// plain text on the Network fee line.

const NETWORK_FEE_EDITOR = /^Custom fee rate/;

/**
 * The exact network fee a custom rate prices to on a chain, in coin units,
 * at the size the wallet's fee estimates assume.
 *
 * @param {number | string} rate in the chain's displayed unit (sat/vB, DOGE/kB)
 * @param {string} [chainId]
 * @returns {string}
 */
export function feeForRate(rate, chainId = 'bitcoin-mainnet') {
    const estimate = customFeeEstimate({ chainId, chainRegistry: defaultRegistry(), rate });
    if (!estimate) throw new Error(`no custom fee for rate ${rate} on ${chainId}`);
    return estimate.coinAmount;
}

// Label queries, not role queries: they reach the fee controls whether or not
// the test opened the Speed and Fees section, and they never wait, so a test
// on fake timers can use them.
const TEXT_INPUT = 'input[type="text"]';

/** The open fee rate editor. */
export function networkFeeEditor(queries = screen) {
    return queries.getByLabelText(NETWORK_FEE_EDITOR, { selector: TEXT_INPUT });
}

/** The fee rate editor, or null while it is closed. */
export function queryNetworkFeeEditor(queries = screen) {
    return queries.queryByLabelText(NETWORK_FEE_EDITOR, { selector: TEXT_INPUT });
}

/**
 * The fee rate editor, opened with its Edit control when it is
 * closed (after a remount, or once a valid rate was blurred).
 */
export function openNetworkFeeEditor(queries = screen) {
    const open = queryNetworkFeeEditor(queries);
    if (open) return open;
    fireEvent.click(queries.getByLabelText(/^Edit fee rate/, { selector: 'button' }));
    return networkFeeEditor(queries);
}

/**
 * Slide the Speed and Fees slider to Custom, which opens the fee rate
 * editor, and return it.
 */
export async function slideToCustomFee(queries = screen) {
    const sliderQuery = ['Network fee', { selector: 'input[type="range"]' }];
    // Waits only when the tiers have not drawn the slider yet.
    const slider = queries.queryByLabelText(...sliderQuery) ?? await queries.findByLabelText(...sliderQuery);
    fireEvent.change(slider, { target: { value: String(slider.max || 3) } });
    return networkFeeEditor(queries);
}

/**
 * Slide to Custom and type a rate into the one editor, as is.
 *
 * @param {string} rate in the chain's displayed unit (sat/vB, DOGE/kB)
 * @param {{ queries?: object }} [opts]
 */
export async function typeCustomRate(rate, { queries = screen } = {}) {
    const editor = await slideToCustomFee(queries);
    fireEvent.change(editor, { target: { value: String(rate) } });
    return editor;
}
