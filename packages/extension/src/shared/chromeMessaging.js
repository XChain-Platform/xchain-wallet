// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Shared `chrome.runtime.sendMessage` wrapper used by every extension
// page (popup, approval window). Mirrors the MessageHost response
// envelope: resolves with `result`, rejects with an Error whose `name`
// matches the background-side error class and whose `code` /
// `retryAfterMs` / `burst` / `windowMs` survive the hop (the rebuild is
// MessageHost's own `hydrateEnvelopeError`, so every shell that unwraps the
// envelope keeps the same fields rather than whichever one was patched last).
//
// Kept here (not in `src/popup/` or `src/approval/`) so both entries
// can import the same implementation without depending on each other.
//
// This is also where the extension drops stale tick metadata. The
// flows run in the service worker, a different JS realm from the page holding
// the `useTokenInfo` cache, so `submitAction`'s own invalidation never reaches
// it. Every `action.*` route that resolves here invalidates the ticks its
// request named, which is the same set `submitAction` would have dropped.

import { checkActivityFirst } from '@xchain-wallet/core/shared/alertCopy.js';
import { invalidateTokenInfoForAction } from '@xchain-wallet/core/shared/utils/tokenInfoCache.js';
import { isWalletDataWriteType } from '@xchain-wallet/core/shared/utils/broadcastRoutes.js';
import { markWalletDataStale } from '@xchain-wallet/core/shared/utils/walletDataFreshness.js';
import { hydrateEnvelopeError } from '../background/MessageHost.js';
import { createSurfaceStateBroadcaster } from './surfaceStateSync.js';

let surfaceStateEvents;

function publishSettingsChange(settings) {
    surfaceStateEvents ??= createSurfaceStateBroadcaster();
    void surfaceStateEvents.publish('settings', { settings });
}

export const RUNTIME_MESSAGE_TIMEOUT_MS = 4_000;
export const BACKGROUND_INTERRUPTED_MESSAGE =
    'The wallet background restarted before this request finished. Please review and try again.';
export const RUNTIME_REQUEST_TIMEOUT_MS = 60_000;

const TIMED_SHELL_REQUESTS = new Set([
    'account.list',
    'addresses.byChain',
    'addresses.byWallet',
    'balances.wallet',
    'broadcast.queue.list',
    'contacts.list',
    'reachability.check',
    'session.autolock',
    'settings.get',
    'sites.list',
    'wallet.list',
    'wallet.lock',
    'wallet.setActive',
]);

function defaultTimeoutMs(type) {
    return TIMED_SHELL_REQUESTS.has(type) ? RUNTIME_REQUEST_TIMEOUT_MS : 0;
}

// A dropped port or an empty reply means the worker restarted mid-request; a
// timeout or a missing runtime keeps its own message, since neither is a restart.
const INTERRUPTED_CODES = new Set(['RUNTIME_DISCONNECTED', 'RUNTIME_NO_RESPONSE']);

function runtimeTransportError(message, code) {
    const error = new Error(INTERRUPTED_CODES.has(code) ? BACKGROUND_INTERRUPTED_MESSAGE : message);
    error.name = 'RuntimeConnectionError';
    error.code = code;
    return error;
}

/**
 * @param {string} type
 * @param {unknown} [request]
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<unknown>}
 */
function sendMessageOnce(type, request, timeoutMs) {
    return new Promise((resolve, reject) => {
        const runtime = globalThis.chrome?.runtime;
        if (!runtime?.sendMessage) {
            reject(runtimeTransportError(
                'chrome.runtime.sendMessage unavailable',
                'RUNTIME_UNAVAILABLE',
            ));
            return;
        }

        let settled = false;
        const settle = (callback, value) => {
            if (settled) return;
            settled = true;
            if (timeout) clearTimeout(timeout);
            callback(value);
        };
        const timeout = timeoutMs > 0
            ? setTimeout(() => {
                settle(
                    reject,
                    runtimeTransportError(
                        `background did not respond to "${type}"`,
                        'RUNTIME_TIMEOUT',
                    ),
                );
            }, timeoutMs)
            : null;

        const handleResponse = (response) => {
            const lastErr = runtime.lastError;
            if (lastErr) {
                settle(
                    reject,
                    runtimeTransportError(
                        lastErr.message || 'runtime connection failed',
                        'RUNTIME_DISCONNECTED',
                    ),
                );
                return;
            }
            if (!response || typeof response !== 'object') {
                settle(
                    reject,
                    runtimeTransportError(
                        `no response for "${type}"`,
                        'RUNTIME_NO_RESPONSE',
                    ),
                );
                return;
            }
            if (response.ok) {
                if (typeof type === 'string' && type.startsWith('action.')) {
                    const req = /** @type {any} */ (request);
                    invalidateTokenInfoForAction(req?.chainId, req);
                }
                // A broadcast or an address write changed this wallet's reads; saved ones are stale.
                if (isWalletDataWriteType(type)) markWalletDataStale();
                if (type === 'settings.update' && response.result
                    && typeof response.result === 'object') {
                    publishSettingsChange(response.result);
                }
                settle(resolve, response.result);
                return;
            }
            settle(reject, hydrateEnvelopeError(response.error));
        };

        try {
            runtime.sendMessage({ type, request }, handleResponse);
        } catch (error) {
            settle(
                reject,
                runtimeTransportError(
                    error?.message || 'runtime connection failed',
                    'RUNTIME_DISCONNECTED',
                ),
            );
        }
    });
}

// Reads that change nothing, so repeating one after a dropped port is safe. A
// worker that woke for the popup's first requests has no listener until its
// host finishes building, and Chrome answers those requests with a closed
// port; the same happens while a host is torn down and rebuilt. A write is
// never repeated here: the worker may have finished it before the port closed.
const REPEATABLE_READS = new Set([
    'account.list',
    'addresses.byChain',
    'addresses.byWallet',
    'balances.wallet',
    'broadcast.queue.list',
    'contacts.list',
    'reachability.check',
    'send.lockedOutcomes.list',
    'session.autolock',
    'settings.get',
    'sites.list',
    'wallet.list',
]);

// Name the requests that surely send nothing; after any other, known or not, the
// worker may have sent before it stopped, so the user must check before repeating it.
const SENDS_NOTHING = new RegExp('^(?:(?:actions|address|addresses|alertInbox|balances|bet|broadcasts|chain|coinpays|contacts|contracts|delegations|deposits'
    + '|dispensers|dispenses|executions|gatedContent|governance|history|holders|indexer|links|lists|markets|mempool|multisig|oracle|orders|pendingTxs|priceAlert'
    + '|prices|projects|psbt|receive|rewardClaims|rewards|sdk|session|settings|sites|sleep|stakes|swaps|sweep|token|tokens|utxos|validators|watchlist|withdrawals)\\..+'
    + '|action\\.(?:(?:.+\\.)?(?:composeForConfirm|psbt)|describe|inputLiveness|preflight|quote.+|requoteNativeFee|release.+|reserve)|largeMultiSend\\.(?:estimate|list)'
    + '|auth\\.(?:signMessage|signPsbt(?:\\.hw)?|signWatcherBundle|verifyMessage)|wallet\\.(?:changePassword|create|import.*|lock|remove|rename|setActive|unlock|verifyVaultPassword))$');
export const mayHaveSent = (type) => !REPEATABLE_READS.has(type) && !SENDS_NOTHING.test(type);

export const READ_RETRY_DELAYS_MS = Object.freeze([150, 400, 900]);

/**
 * @param {string} type
 * @param {unknown} [request]
 * @param {{ timeoutMs?: number, retryDelays?: readonly number[] }} [options]
 * @returns {Promise<unknown>}
 */
export function sendMessage(type, request, {
    timeoutMs = defaultTimeoutMs(type),
    retryDelays = READ_RETRY_DELAYS_MS,
} = {}) {
    return sendWithRepeats(type, request, timeoutMs, REPEATABLE_READS.has(type) ? retryDelays : []);
}

async function sendWithRepeats(type, request, timeoutMs, delays) {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await sendMessageOnce(type, request, timeoutMs);
        } catch (error) {
            const dropped = INTERRUPTED_CODES.has(/** @type {any} */ (error)?.code);
            if (dropped && mayHaveSent(type)) Object.assign(error, { message: checkActivityFirst(), userFacing: true });
            if (!dropped || attempt >= delays.length) throw error;
            await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
    }
}
