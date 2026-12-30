// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Desktop main-process MessageHost.
//
// §9.3.2: main owns the Vault, the SDK instance, and all signers;
// keys never cross the contextBridge IPC boundary into the renderer.
// This module wires the shared `createBackgroundHost` factory (same
// one the extension service worker uses) against a desktop-specific
// dependency set (file-backed vault, `xchain-sdk` running in the
// Node runtime rather than a service-worker polyfill).
//
// Renderer talks to main via the preload-exposed `sendMessage`;
// every call lands here and returns a `{ ok, result } | { ok, error }`
// envelope, matching the extension shell's wire format so shared
// `core/shared/routes/*` components work unchanged.

// Workspace alias rather than a relative path: Vite, electron-builder and
// the Node-level smoke tests all resolve it the same way.
import { createFileRefResolver } from '@xchain-wallet/core/flows/fileRefSource.js';
import { createBackgroundHost } from '@xchain-wallet/extension/src/background/createBackgroundHost.js';
import { createInAppApprovals } from '@xchain-wallet/core/site_request/inAppApprovals.js';
import { createPickedFileRefKind } from './pickedFileRefKind.js';

const inAppApprovals = createInAppApprovals();

/**
 * @typedef {Object} DesktopHostDeps
 * @property {import('@xchain-wallet/core').storage.Vault} vault
 * @property {import('@xchain-wallet/core').registry.ChainRegistry} chainRegistry
 * @property {import('@xchain-wallet/core').sdk.SDKRegistry} sdkRegistry
 * @property {import('@xchain-wallet/core').signers.SignerPool} [signerPool]  PC-16: pre-unlocked signers so session flows + auto-pay can sign without a per-op password
 * @property {import('@xchain-wallet/extension/src/bridge/Approvals.js').Approvals} [approvals]
 * @property {(settings: object, ctx: { sdkRegistry: object }) => Promise<void>} [onPrivacySettingsChanged]  Desktop-only: re-applies egress routing after a settings.update touching `privacy`
 * @property {ReturnType<typeof import('@xchain-wallet/extension/src/background/broadcastQueueStore.js').createBroadcastQueueStore>} [broadcastQueueStore]  the runtime's one store, shared by every host it builds
 * @property {import('@xchain-wallet/core/shared/utils/envelopeRecoveryMemory.js').EnvelopeRecoveryStorage} [envelopeRecoveryStorage]  where Taproot commit-recovery records are kept
 *
 * @typedef {{ type: string, request?: unknown }} IpcMessage
 * @typedef {import('@xchain-wallet/extension/src/background/MessageHost.js').MessageResponse} IpcResponse   the host's own envelope, so the error's code and THROTTLED hints stay declared across IPC
 */

/**
 * Build the main-process MessageHost. Returns the host plus a
 * `handle(message)` wrapper that IPC registration calls after it has
 * vetted the sender and the envelope. `handle` checks neither, so the
 * registration owns both checks and runs them before dispatching:
 *
 *     const { host, handle } = createDesktopMessageHost({ vault, … });
 *     ipcMain.handle(IPC_CHANNEL, async (event, message, ...extra) => {
 *         if (!isTrustedSender(event)) return FORBIDDEN_SENDER_RESPONSE;
 *         if (extra.length > 0 || !isValidDesktopIpcMessage(message)) return INVALID_RESPONSE;
 *         return handle(message);
 *     });
 *
 * @param {DesktopHostDeps} deps
 * @returns {{ host: import('@xchain-wallet/extension/src/background/MessageHost.js').MessageHost, handle: (message: IpcMessage) => Promise<IpcResponse> }}
 */
export function createDesktopMessageHost(deps) {
    if (!deps?.vault) throw new Error('createDesktopMessageHost: vault is required');
    if (!deps?.chainRegistry) throw new Error('createDesktopMessageHost: chainRegistry is required');
    if (!deps?.sdkRegistry) throw new Error('createDesktopMessageHost: sdkRegistry is required');
    const resolveFileRef = createFileRefResolver({
        kinds: { picked: createPickedFileRefKind() },
    });
    const desktopDeps = new Proxy(deps, {
        get(target, property, receiver) {
            if (property === 'fileBlobs') return null;
            if (property === 'resolveFileRef') return resolveFileRef;
            if (property === 'approvals') return target.approvals ?? inAppApprovals;
            return Reflect.get(target, property, receiver);
        },
    });
    const host = createBackgroundHost(desktopDeps);
    return {
        host,
        async handle(message) {
            return host.handle(message);
        },
    };
}

/**
 * IPC channel name. Single string constant so preload + main agree
 * and renderers never hand-write the channel. Prefixed with
 * `xchain-wallet:` so an accidental message from another library
 * surfaces as an UnknownMessageTypeError instead of silently reaching
 * our handler.
 */
export const IPC_CHANNEL = 'xchain-wallet:message';
