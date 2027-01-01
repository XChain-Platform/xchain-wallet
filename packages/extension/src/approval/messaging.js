// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Approval-window messaging helpers. Thin layer over the shared
// `sendMessage` wrapper; each helper documents the host-side message
// type it targets.

import { sendMessage } from '../shared/chromeMessaging.js';
import { checkActivityFirst } from '@xchain-wallet/core/shared/alertCopy.js';
import { interruptedApprovalMessage } from './interruptedMessage.js';
import { injectApprovalAdapter } from '@xchain-wallet/core/shared/approval/index.js';

// A runtime reply that never arrives means the service worker that held the
// parked request stopped; the request is gone just as when the broker no
// longer knows the id.
const LOST_REQUEST_CODES = new Set([
    'RUNTIME_DISCONNECTED',
    'RUNTIME_NO_RESPONSE',
    'RUNTIME_TIMEOUT',
    'RUNTIME_UNAVAILABLE',
]);
const LOST_REQUEST_TEXT = /a listener indicated an asynchronous response|the message port closed before a response was received/i;

function isLostApproval(err) {
    return err?.name === 'ApprovalNotFoundError'
        || LOST_REQUEST_CODES.has(err?.code)
        || LOST_REQUEST_TEXT.test(String(err?.message || err || ''));
}

function normalizeInterruptedApproval(err, maySend = false) {
    if (!isLostApproval(err)) throw err;
    const interrupted = new Error(maySend && err?.name !== 'ApprovalNotFoundError' ? checkActivityFirst() : interruptedApprovalMessage());
    interrupted.name = 'ApprovalInterruptedError';
    throw interrupted;
}

/**
 * List persisted wallets (safe-projected). The approval popup needs
 * this to pick a `walletId` to pass back in sign-result envelopes.
 *
 * @returns {Promise<Array<{ id: string, name: string }>>}
 */
export function listWallets() {
    return /** @type {any} */ (sendMessage('wallet.list'));
}

/**
 * Fetch the parked approval request by id. Thrown errors carry
 * `name: 'ApprovalInterruptedError'` when the broker has no entry for
 * the id, or the runtime connection dropped, because its owning
 * background session ended.
 *
 * @param {string} id
 * @returns {Promise<{ id: string, kind: string, payload: unknown }>}
 */
export function fetchApproval(id) {
    return /** @type {any} */ (sendMessage('approval.fetch', { id })
        .catch(normalizeInterruptedApproval));
}

/**
 * Report the user's decision. `result` must match the shape the
 * relevant bridge handler expects (ConnectApprovalResult for connect,
 * SignApprovalResult for the signing kinds). The broker closes the window
 * after a successful resolve; a stale or missing request rejects.
 *
 * @param {string} id
 * @param {object} result
 * @returns {Promise<{ resolved: boolean }>}
 */
export function resolveApproval(id, result) {
    return sendMessage('approval.resolve', { id, result }).then((response) => {
        if (/** @type {any} */ (response)?.resolved !== true) {
            normalizeInterruptedApproval({ name: 'ApprovalNotFoundError' });
        }
        return /** @type {{ resolved: boolean }} */ (response);
    // Only an approval that signs carries a password, and what it signs may have been sent.
    }).catch((err) => normalizeInterruptedApproval(err, Boolean(/** @type {any} */ (result)?.password)));
}

/**
 * Whether the coins this request needs went out with the wallet's last send
 * and their change is not listed yet.
 *
 * @param {string} id
 * @returns {Promise<{ changePending: boolean }>}
 */
export function changePending(id) {
    return /** @type {any} */ (sendMessage('utxos.changePending', { id }));
}

/**
 * The network fee of this request's transaction, and whether it is far above the
 * wallet's own rate. `feeSats` is null when it cannot be worked out. `paidBefore`
 * names the same payment when it already went out, and `refusal` is the error that
 * kept the transaction from being built.
 *
 * @param {string} id
 * @returns {Promise<{ feeSats: string | null, farAboveRate: boolean, paidBefore: string | null, refusal?: { name: string, message: string, code?: string } }>}
 */
export function networkFee(id) {
    return /** @type {any} */ (sendMessage('approval.networkFee', { id }));
}

/**
 * Single-address balance read. Feeds the §21.2 simulator preview on
 * the SignApproval (signAction) screen. Routes to the same
 * `balances.address` host handler the popup + web shells use.
 *
 * @param {string} chainId
 * @param {string} address
 * @returns {Promise<unknown>}
 */
export function getAddressBalances(chainId, address) {
    return /** @type {any} */ (sendMessage('balances.address', { chainId, address }));
}

/**
 * Fetch normalized token info for a ticker reference (name or `^<id>`). Routes
 * to the same `token.info` host handler the popup uses. The dApp approval
 * screen uses the returned `canonicalTick` to display a readable token name in
 * place of a `^<id>` compaction reference. Takes the same request object as the
 * popup helper of the same name.
 *
 * @param {{ chainId: string, tick: string }} req  tick is a ticker name or `^<id>` reference
 * @returns {Promise<any>}
 */
export function getTokenInfo(req) {
    return /** @type {any} */ (sendMessage('token.info', req));
}

/**
 * Fetch the persisted Address records for a wallet, grouped by chainId.
 * Used by SignApproval to resolve the signing source address when the
 * dApp request omits it (some dApps just say "sign on Bitcoin" and let
 * the wallet pick the active address).
 *
 * @param {string} walletId
 * @param {string} [accountId]   when supplied, restrict to a single BIP44 account
 * @returns {Promise<Record<string, Array<{ address: string, derivationPath?: string | null }>>>}
 */
export function getAddressesByChain(walletId, accountId) {
    return /** @type {any} */ (sendMessage('addresses.byChain', { walletId, accountId }));
}

/**
 * Read the live settings record (§35). Approval window uses this to
 * gate the §21.3 / §48.4 raw-PSBT viewer behind `developerMode`. Same
 * `settings.get` host handler the popup + web shells call.
 *
 * @returns {Promise<{ developerMode?: boolean }>}
 */
export function getSettings() {
    return /** @type {any} */ (sendMessage('settings.get'));
}

/**
 * Decompose a PSBT into its inputs and outputs (addresses + values)
 * for the §21.2 / §48 intent cross-check on the signPsbt approval
 * screen. Routes to the same `psbt.parse` host handler the in-wallet
 * PSBT sign form uses, so the dApp-bridge approval shows the same
 * decoded destinations/amounts the user would see signing locally,
 * instead of an opaque truncated hex string a malicious dApp could
 * swap for a drain transaction.
 *
 * @param {{ chainId: string, psbtHex: string }} opts
 * @returns {Promise<import('../background/createBackgroundHost.js').ParsedPsbtResult>}
 */
export function parsePsbt(opts) {
    return /** @type {any} */ (sendMessage('psbt.parse', opts));
}

/**
 * Read the protocol fee destination for a decoded PSBT action. The approval
 * surface compares it with the transaction outputs before choosing fee mode.
 *
 * @param {{ chainId: string, actionString: string, source?: string }} opts
 * @returns {Promise<{ feeDestination?: string }>}
 */
export function requoteNativeFee(opts) {
    return /** @type {any} */ (sendMessage('action.requoteNativeFee', opts));
}

/**
 * Run sdk.preflight for a dApp-supplied action, HOST-side (§5.6 slice 4).
 *
 * §4.8: pre-flight is NOT a bridge method - a dApp that could call it directly
 * could binary-search the user's balances. It runs only inside an approval
 * context, one report per request, and the report is rendered in THIS window
 * (the wallet's own UI). The dApp never sees it; it only ever learns approve
 * or reject.
 *
 * This one really is the SDK engine's return, unlike the wallet-side producers
 * PreflightPanel also accepts, so it names the SDK type. The annotation does
 * NOT resolve yet: this package pins `xchain-sdk` at the published 0.12.0
 * tarball, whose index.d.ts declares nothing for pre-flight. The declaration
 * exists in the SDK repo and reaches here on the next release the pin moves to;
 * until then read it as intent, not as a checked binding.
 *
 * @param {{ chainId: string, actionString?: string, actionData?: { action: string, params: object }, source?: string, feeMode?: string, mode?: string }} opts
 * @returns {Promise<import('xchain-sdk').PreflightReport>}
 */
export function preflight(opts) {
    return /** @type {any} */ (sendMessage('action.preflight', opts));
}

/**
 * Describe a dApp-supplied (or co-sign-decoded) action in plain English,
 * HOST-side, via `sdk.decoder.describe` (§3.2).
 *
 * The approval window has no compose step, so it cannot take its intent
 * from `composeActionForConfirm` the way in-wallet forms do - and it was
 * describing attacker-authored params through the wallet's own local
 * describer, which applies none of §3.5's display hardening. This route
 * returns text the SDK has already sanitized (bidi/zero-width neutralized,
 * junk and exponential amounts flagged rather than prettified).
 *
 * @param {{ chainId: string, action: string, version?: number, params?: object, ownAddresses?: string[] }} opts
 * @returns {Promise<{ summary: string, details: Array<{label: string, value: string}>, warnings: string[] }>}
 */
export function describeAction(opts) {
    return /** @type {any} */ (sendMessage('action.describe', opts));
}

/**
 * Build the read-only preview for a co-sign approval (§22 / P4): the decoded
 * action + amount + destinations and whether the request is within the agent
 * account's policy. Routes to the `coSign.parse` host handler
 * (flows.previewCoSignRequest); derives no key and signs nothing.
 *
 * @param {{ accountId: string, psbtHex: string }} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/previewCoSignRequest.js').CoSignPreview>}
 */
export function parseCoSign(opts) {
    return /** @type {any} */ (sendMessage('coSign.parse', opts));
}

const dispenserDestinationMessaging = {
    getDispensersForAddress: (req) => sendMessage('dispensers.forAddress', req),
    getDispenserByActionIndex: (req) => sendMessage('dispensers.byActionIndex', req),
    getListByActionIndex: (req) => sendMessage('lists.byActionIndex', req),
    oracleFeeds: (req) => sendMessage('oracle.feeds', req),
};

injectApprovalAdapter({
    listWallets,
    fetchApproval,
    resolveApproval,
    changePending,
    networkFee,
    getAddressBalances,
    getTokenInfo,
    getAddressesByChain,
    getSettings,
    parsePsbt,
    requoteNativeFee,
    preflight,
    describeAction,
    parseCoSign,
    getFeeSchedule: (req) => sendMessage('sdk.getFeeSchedule', req),
    getDispenserDestinationMessaging: () => dispenserDestinationMessaging,
});
