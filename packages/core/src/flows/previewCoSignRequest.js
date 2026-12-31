// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// previewCoSignRequest (§22, P4 passive co-signer, "always prompt" transport).
//
// READ-ONLY: builds the decision preview an inbound co-sign request shows the
// user before they approve. It decodes the action FROM the PSBT (never trusts
// the caller) and runs a dry-run policy check, but derives NO key, signs
// NOTHING, and records NO budget. The actual sign happens only after the user
// approves, via passiveCoSignForAccount.
//
// The wallet's co-signer model is "always prompt": the stored policy is a
// safety net (an out-of-policy request is flagged, and the co-signer would
// refuse it anyway), while the human is the final gate. The preview gives the
// approval screen everything it needs: which agent account, the decoded
// action + amount + destinations, and whether it is within policy.

import { buildAccountWindowStore } from '../cosigner/vaultWindowPersistence.js';
import { WINDOW_HISTORY_PENDING, historyReadyAt } from '../cosigner/windowCoverage.js';
import { evaluateAllowedTicks, nativeTickForChain, sdkValueUnreadable } from '../cosigner/allowedTicks.js';
import { policyForSdk } from '../cosigner/sdkPolicy.js';
import { CoSignerAccountNotFoundError } from './passiveCoSignForAccount.js';
import { readableCoSignAction, shownCoSignParams, withCoSignCoins } from './coSignCoinFlow.js';

/**
 * @typedef {Object} CoSignPreview
 * @property {{ id: string, name: string, chainId: string, aggregateAddress: string, enabled: boolean }} account
 * @property {boolean} decodeOk                 false when the PSBT action could not be decoded
 * @property {string|null} decodeReason         decode failure code when decodeOk is false
 * @property {string|null} action               decoded ACTION name (when decodeOk)
 * @property {Object|null} params               decoded action params (when decodeOk)
 * @property {string|undefined} amount
 * @property {string|undefined} tick
 * @property {string[]} destinations
 * @property {boolean} policyOk                 whether the stored policy would allow it
 * @property {string|null} policyReason         violation code when policyOk is false
 * @property {number|null} [windowReadyAt]      epoch-ms approvals start again, set with policyReason WINDOW_HISTORY_PENDING
 * @property {boolean} needsConfirmation        policy flagged it above the confirm threshold
 * @property {string[]} clockWarnings           spending-window clock anomalies noticed at load; empty when none
 * @property {string|null} [actionString]       the decoded action string (when decodeOk)
 * @property {import('./coSignCoinFlow.js').CoSignCoins|null} [coins]  the coin the transaction moves
 */

/**
 * @param {object} opts
 * @param {import('../storage/Vault.js').Vault} opts.vault
 * @param {import('../sdk/SDKRegistry.js').SDKRegistry} opts.sdkRegistry
 * @param {string} opts.accountId
 * @param {import('./passiveCoSign.js').PassiveCoSignRequest} opts.request
 * @param {number | (() => number)} [opts.now]  injectable clock (ms) for the spending window
 * @returns {Promise<CoSignPreview>}
 */
export async function previewCoSignRequest({ vault, sdkRegistry, accountId, request, now } = {}) {
    if (!vault || !vault.coSignerAccounts) throw new Error('previewCoSignRequest: vault is required');
    if (!sdkRegistry || typeof sdkRegistry.get !== 'function') {
        throw new Error('previewCoSignRequest: sdkRegistry is required');
    }
    if (typeof accountId !== 'string' || accountId.length === 0) {
        throw new Error('previewCoSignRequest: accountId is required');
    }
    if (!request || typeof request.psbt !== 'string' || request.psbt.length === 0) {
        throw new Error('previewCoSignRequest: request.psbt (hex) is required');
    }

    const account = await vault.coSignerAccounts.get(accountId);
    if (!account) throw new CoSignerAccountNotFoundError(accountId);

    const sdk = sdkRegistry.get(account.chainId);
    if (!sdk || !sdk.coSigner
        || typeof sdk.coSigner.decodeActionFromPsbt !== 'function'
        || typeof sdk.coSigner.evaluatePolicy !== 'function') {
        throw new Error('previewCoSignRequest: SDK with sdk.coSigner decode + policy is required');
    }

    const accountSummary = {
        id: account.id,
        name: account.name,
        chainId: account.chainId,
        aggregateAddress: account.aggregateAddress,
        enabled: account.enabled !== false,
    };

    const network = sdk.wallet && typeof sdk.wallet.getBitcoinNetwork === 'function'
        ? sdk.wallet.getBitcoinNetwork()
        : null;

    // 1. Decode the action FROM the PSBT (authority is the PSBT, not the caller).
    const decoded = readableCoSignAction(
        sdk.coSigner.decodeActionFromPsbt(request.psbt, { network: network || undefined }),
    );
    const withCoins = (preview) => withCoSignCoins(preview, { sdk, psbt: request.psbt, account, decoded });
    if (!decoded || !decoded.ok) {
        return {
            account: accountSummary,
            decodeOk: false,
            decodeReason: (decoded && decoded.reason) || 'DECODE_FAILED',
            action: null,
            params: null,
            amount: undefined,
            tick: undefined,
            destinations: [],
            policyOk: false,
            policyReason: 'UNDECODABLE',
            needsConfirmation: false,
            clockWarnings: [],
        };
    }

    // 2. Dry-run the policy against the current spending-window snapshot
    //    (read-only: load the window but never record).
    let windowUsage;
    let clockWarnings = [];
    let windowReadyAt = null;
    const clock = Number.isFinite(now) ? () => now : now;
    const windowStore = buildAccountWindowStore({ vault, account, now: clock });
    if (windowStore) {
        try {
            await windowStore.load();
            windowUsage = windowStore.snapshot();
            if (typeof windowStore.clockWarnings === 'function') clockWarnings = windowStore.clockWarnings();
        } catch (err) {
            // A window still filling is a wait, not a fault. The other rules are
            // still checked against no usage, so a request they refuse says so
            // instead of promising it can be approved later.
            windowReadyAt = historyReadyAt(err);
            if (windowReadyAt === null) throw err;
            windowUsage = { count: 0, perTick: Object.create(null) };
        }
    }
    // The decoded VERSION rides along: without it the evaluator cannot tell
    // whether an amount cap can bind this exact format (G2), and the preview
    // would show "allowed" for an action the daemon then refuses.
    const verdict = sdk.coSigner.evaluatePolicy(
        policyForSdk(account.policy),
        { action: decoded.action, version: decoded.version, params: decoded.params },
        windowUsage,
    );

    const evalu = verdict.evaluation || {};
    // The SDK evaluator has no allowed-tokens rule; the wallet applies it next,
    // so the approval screen refuses what the signing decision would refuse.
    // Both read a ^<id> only through the policy's saved tickIds; no explorer.
    const tokenVerdict = verdict.ok === true
        ? evaluateAllowedTicks(
            account.policy,
            { action: decoded.action, version: decoded.version, params: decoded.params },
            { nativeTick: nativeTickForChain(account.chainId), valueUnreadable: sdkValueUnreadable(sdk) },
        )
        : null;
    if (tokenVerdict && !tokenVerdict.ok) {
        return withCoins({
            account: accountSummary,
            decodeOk: true,
            decodeReason: null,
            action: decoded.action,
            params: shownCoSignParams(decoded),
            amount: evalu.amount,
            tick: tokenVerdict.violation.details.tick ?? evalu.tick,
            destinations: Array.isArray(evalu.destinations) ? evalu.destinations : [],
            policyOk: false,
            policyReason: tokenVerdict.violation.code,
            needsConfirmation: false,
        });
    }
    const waiting = verdict.ok === true && windowReadyAt !== null;
    return withCoins({
        account: accountSummary,
        decodeOk: true,
        decodeReason: null,
        action: decoded.action,
        params: shownCoSignParams(decoded),
        amount: evalu.amount,
        tick: evalu.tick,
        destinations: Array.isArray(evalu.destinations) ? evalu.destinations : [],
        policyOk: verdict.ok === true && !waiting,
        policyReason: waiting
            ? WINDOW_HISTORY_PENDING
            : verdict.ok ? null : (verdict.violation && verdict.violation.code) || 'POLICY_DENIED',
        windowReadyAt: waiting ? windowReadyAt : null,
        needsConfirmation: Boolean(evalu.needsConfirmation),
        clockWarnings,
    });
}
