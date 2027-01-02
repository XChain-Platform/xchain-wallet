// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Approval-window React root. The Router dispatches by the parked
// request's `kind` to either ConnectApproval (no password needed) or
// SignApproval (password-gated; handles signMessage / signPsbt /
// signAction / signIn).

import { createRoot } from 'react-dom/client';
import { flows, i18n, registry } from '@xchain-wallet/core';
import { logConsole } from '@xchain-wallet/core/shared/utils/logConsole.js';
import { startTokenIcons } from '@xchain-wallet/core/shared/tokenIcons.js';
import '@xchain-wallet/core/ui/tokens.css';
import { Router } from './Router.jsx';
import { getSettings } from './messaging.js';
import { initPanicModePersistence } from '../background/panicModeStorage.js';
import { RUNTIME_MESSAGE_TIMEOUT_MS, sendMessage } from '../shared/chromeMessaging.js';
import { installExtensionWipeHook } from '../storage/wipeHook.js';

logConsole.attach();

// Publish the shell wipe hook on every extension page entry, not only the
// ones that render a wipe today: a page that gains a wipe escape later must
// not be the one that silently fails open again.
installExtensionWipeHook();

// §26.5 panic-mode freeze. Share the freeze state with the background worker
// via chrome.storage.local, and ask the worker for any freeze it holds that
// storage refused, so this window never claims it can sign while the worker
// is frozen.
void initPanicModePersistence(flows, {
    notifyWorker: (type, request) => sendMessage(type, request, { timeoutMs: RUNTIME_MESSAGE_TIMEOUT_MS }),
});

// §9.7 / G007: refresh chain descriptors from the hub's signed public
// registry snapshot, mirroring web/src/main.jsx and popup/main.jsx. The
// approval window is its own MV3 realm with its own defaultRegistry(), so
// the service worker's sync never reaches ConnectApproval / SignApproval;
// without this the approval UI rendered bundled descriptors for chains the
// bridge had already advertised from the synced set. Fail-closed: the
// signature must verify against the pinned federation key or nothing
// changes. Never blocks boot.
try {
    registry.syncChainRegistryFromHub({ registry: registry.defaultRegistry() })
        .then((r) => {
            if (!r.ok) console.info('[xchain] approval chain-registry sync skipped:', r.reason);
        })
        .catch(() => { /* soft enhancement; bundled descriptors keep serving */ });
} catch { /* never block approval boot */ }

const container = document.getElementById('xchain-approval-root');
if (!container) {
    throw new Error('approval: #xchain-approval-root missing; check approval.html');
}
startTokenIcons(sendMessage);
const root = createRoot(container);
const renderRouter = () => root.render(<Router />);

// The settings record supplies this standalone realm with custom chains and
// the chosen language. The approval window sits outside MessagingProvider,
// so it hydrates both directly. A locked vault or read failure leaves bundled
// descriptors and the default locale serving. Never blocks boot.
try {
    getSettings()
        .then(async (s) => {
            registry.hydrateCustomChainsFromSettings(registry.defaultRegistry(), s);
            if (i18n.availableLocales().includes(s?.language)) {
                await i18n.setLocale(s.language);
                renderRouter();
            }
        })
        .catch(() => { /* locked vault or read failure; bundled descriptors keep serving */ });
} catch { /* never block approval boot */ }

renderRouter();
