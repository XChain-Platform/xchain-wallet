// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// In-page MessageHost + Vault for the web shell (§9.3.3).
//
// Extension shells dispatch messages across a service-worker boundary
// via chrome.runtime; the web shell runs the whole thing in one
// process. This module owns module-scoped `vault` + `host` so state
// survives component re-renders but is gone on tab close / reload (the
// web key-isolation tradeoff the spec calls out). While the vault is open,
// the page also holds an origin-scoped Web Lock so another tab cannot open
// a stale copy and replace the whole encrypted document on its next write.
//
// Session semantics:
//   - The master key lives in `vault` (in-memory). There is no
//     `chrome.storage.session` equivalent; a page refresh re-locks
//     the wallet, by design.
//   - kdfParams live in `localStorage` via WebMetaBackend so the
//     unlock flow can derive the master key before touching the
//     IndexedDB ciphertext. Running inside the Capacitor shell, both
// stores move behind the native vault plugin instead (S2,
//     storage/backends.js); WebView storage is evictable, and on a
//     shell with `allowBackup=false` that blob is the only copy of the
//     vault that exists.
//
// The `sendMessage(type, request)` function exposes the MessageHost
// under the same envelope shape the extension's popup uses (popup's
// `chromeMessaging.sendMessage` wrapper). Keeps the route-level
// messaging helpers nearly identical across shells.

import { deriveMasterKeyAsync, kdfParamsEqual, makeFreshKdfParams } from '../../core/src/crypto/kdf.js';
import { defaultRegistry } from '../../core/src/registry/index.js';
import { SDKRegistry } from '../../core/src/sdk/SDKRegistry.js';
import { isDevMockAddress, mockDeriveAddress } from '../../core/src/sdk/devMockAddresses.js';
import { devMockSigningError } from '../../core/src/sdk/devMockErrors.js';
import { SignerPool } from '../../core/src/signers/SignerPool.js';
import { Vault } from '../../core/src/storage/Vault.js';
import { VaultConflictError, VaultEvictedError, VaultIncompleteError } from '../../core/src/storage/backend.js';
import { legacySettingsMigrationCtx } from '../../core/src/flows/legacyRates.js';
import { VAULT_SESSION_LOCK_NAME } from '../../core/src/flows/eraseSchedule.js';
import { createFileRefResolver } from '../../core/src/flows/fileRefSource.js';
import { amountRulesFromSdk } from '../../core/src/flows/amountRepresentability.js';
import { PassphraseMismatchError } from '../../core/src/flows/unlockWallet.js';
import { checkEndpoints } from '../../core/src/flows/endpointReachability.js';
import { NotificationService } from '../../core/src/notifications/NotificationService.js';
import { PriceAlertWatcher } from '../../core/src/notifications/PriceAlertWatcher.js';
import * as notificationsIndex from '../../core/src/notifications/index.js';
import { GovernancePollWatcher } from '../../core/src/notifications/GovernancePollWatcher.js';
import { DeadlineWatcher } from '../../core/src/notifications/DeadlineWatcher.js';
import { DispenserEscrowWatcher } from '../../core/src/notifications/DispenserEscrowWatcher.js';
import { CoinpayAutopayWatcher } from '../../core/src/notifications/CoinpayAutopayWatcher.js';
import { syncDeadlineSchedule } from '../../core/src/notifications/scheduledDeadlines.js';
import {
    HOME_BALANCES_PUBLISHED_EVENT,
    startActivityCheckSync,
} from '../../core/src/notifications/activityCheckConfig.js';
import { createLockedAutopay } from '../../core/src/market/autopaySession.js';
import { getActiveAddresses } from '../../core/src/notifications/getActiveAddresses.js';
import { isNativeShell } from '../../core/src/shared/nativeShell.js';
import { createWatchBridge } from '../../core/src/watch/watchBridge.js';
import {
    SOUND_PREVIEW_EVENT,
    withNotificationSound,
} from '../../core/src/notifications/notificationSounds.js';
import {
    getBroadcastTxids,
    markPendingTxIndexed,
    markPendingTxMempoolSeen,
} from '../../core/src/notifications/pendingTxBridge.js';
import { createWebNotifyAdapter } from './notifications/webNotifyAdapter.js';
import { chooseNotifyAdapter } from './notifications/chooseNotifyAdapter.js';
import { installSampleFiatSource } from './devFiatSource.js';
// Cross-package relative path rather than `@xchain-wallet/extension` so
// this module resolves under Node without the pnpm workspace symlink
// (needed for smoke tests) while still bundling cleanly through Vite
// at build time. Candidate for a lower-level package extraction once a
// third shell appears.
import { createBackgroundHost } from '../../extension/src/background/createBackgroundHost.js';
import { createBroadcastQueueEngine } from '../../extension/src/background/broadcastQueueEngine.js';
import { createBroadcastQueueStorage } from '../../extension/src/background/broadcastQueueStorage.js';
import {
    createBroadcastQueueStore,
    refreshBroadcastQueueStore,
    sealBroadcastQueueStore,
} from '../../extension/src/background/broadcastQueueStore.js';
import { hydrateEnvelopeError } from '../../extension/src/background/MessageHost.js';
import { startLabelSyncRestoreTask } from '../../extension/src/background/labelSyncRestoreTasks.js';
import { createVaultKeyring } from '../../extension/src/background/vaultKeyring.js';
// Same reason as the line above: one resolver across shells, so the fresh and
// add restore lanes cannot drift on which pointer schemes they will fetch.
import { resolveBackupPointerContent } from '../../extension/src/background/backupPointerResolver.js';
// Same reason again: one definition of "this install is fresh", so the three
// in-page lanes below raise the same named WalletExistsError the pre-host
// shells raise, and check the storage blob as well as the meta slot. The
// onboarding chain default is shared for the same reason (a second copy drifts).
import {
    assertFreshVault,
    DEFAULT_ACTIVE_CHAIN_IDS,
    handleHardwareWalletBalances,
    hardwareWalletInput,
    hardwareWalletResult,
    seedHardwareSettings,
} from '../../extension/src/background/walletCreate.js';
import { handleAddressUsage } from '../../extension/src/background/addressUsage.js';
import { addHardwareWallet } from '../../core/src/flows/hardwareWallet.js';
import { WALLET_VERSION } from '@xchain-wallet/core/buildInfo.js';
import { isWalletDataWriteType } from '@xchain-wallet/core/shared/utils/broadcastRoutes.js';
import { markWalletDataStale } from '@xchain-wallet/core/shared/utils/walletDataFreshness.js';
import {
    fakeBalanceFor,
    fakeOwnedTokensFor,
    fakeTokenInfoFor,
    fakeDispensersFor,
    fakeDispenserByActionIndex,
    fakeOrdersFor,
    fakeSwapsFor,
    fakeHoldersFor,
    fakeHistoryFor,
    fakeGenesisFor,
    fakeSubassetsFor,
    fakeNativeFiatRates,
} from './devFakeBalances.js';
import {
    createDevMockEventBus,
    seedDefaultFixtures,
    installDevMockConsole,
} from './devMockEvents.js';
import { buildDevMockActionString } from './devMockActionString.js';
import { createDevMockDecoder, encodeDevMockRawData, loadDevMockActionReader } from './devMockDecoder.js';

// The page holds the open vault itself and caches no session key or signing
// password, so a password change only needs the meta slot kdfParams the vault
// key is derived under.
function webVaultKeyring() {
    // Resolved per read, so building a host never touches the meta store.
    // save is for the recovery-phrase reset record beside the kdfParams.
    return createVaultKeyring({
        metaBackend: {
            load: () => createMetaBackend().load(),
            save: (next) => createMetaBackend().save(next),
        },
    });
}

// The SDK amount validators the host settles pre-flight reports with. They sit on
// no SDK index export, so they load by path, on first use, beside the SDK chunk.
async function loadWebAmountRules() {
    const [numeric, amountFormat] = await Promise.all([
        import('xchain-sdk/src/preflight/numeric.js'),
        import('xchain-sdk/src/preflight/checks/amount_format.js'),
    ]);
    return amountRulesFromSdk({ numeric, amountFormat });
}

// §50 / Cluster L FOLLOWUP 4: shell-specific diagnostic env + build
// for the dump handler. Same shape across all three createBackgroundHost
// call sites (create-from-fresh, create-from-existing, unlock).
const webDiagnosticContext = async () => ({
    env: {
        shell: 'web',
        userAgent:
            typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
        platform:
            typeof navigator !== 'undefined' ? navigator.platform : undefined,
    },
    build: {
        walletVersion: WALLET_VERSION,
    },
});
// Which stores this device uses is decided once, in backends.js: IndexedDB +
// localStorage in a browser, the native plugin when the same bundle is running
// inside the Capacitor shell (S2). Every site below asks rather than
// constructing a backend directly, because a mixture - creating into one store
// and reading from the other - presents as "no wallet on this device".
import {
    createStorageBackend,
    createMetaBackend,
    installNativeWipeHook,
    installNativeScreenGuard,
    usingNativeVault,
} from './storage/backends.js';
import { requestPersistentStorage } from './storage/storagePersistence.js';
import { installNativeBiometricProvider } from './storage/nativeBiometricProvider.js';
import { installNativeKdfProvider } from './storage/nativeKdfProvider.js';
import { installNativeQrScanner } from './storage/nativeQrScanner.js';
import { installNativeGuardPersistence } from './storage/nativeGuards.js';
import { installDirectUpdateProvider } from './update/directUpdateProvider.js';
import { resolveSdkFactory } from './sdkFactory.js';
import { deferNonCriticalWork } from './deferNonCriticalWork.js';
import { createInAppApprovals } from '../../core/src/site_request/inAppApprovals.js';
import { createSiteRequestRunner } from './approvalAdapter.js';
import { nativeLinksPlugin, nativeSiteHooks } from './deeplinks/nativeSiteDelivery.js';
import {
    clearEndpointSaveCheck,
    finishEndpointSaveCheck,
    saveBootCspSettings,
    stageEndpointSaveCheck,
    takeEndpointSaveNotice,
} from './bootCsp.js';
import {
    dispatchWatchOpenOnPhone,
    listenWatchOpenOnPhone,
} from './watchOpenOnPhone.js';

const chainRegistry = defaultRegistry();
const inAppApprovals = createInAppApprovals();

function storageIfAvailable(name) {
    try {
        return globalThis[name];
    } catch {
        return null;
    }
}

globalThis.xchainEndpointSaveBridge = {
    stage(input) {
        try {
            if (usingNativeVault()) return false;
            return stageEndpointSaveCheck(input, { storage: storageIfAvailable('localStorage') });
        } catch {
            return false;
        }
    },
    takeNotice(chainId) {
        try {
            if (usingNativeVault()) return null;
            return takeEndpointSaveNotice(chainId, storageIfAvailable('sessionStorage'));
        } catch {
            return null;
        }
    },
    cancel(chainId) {
        return clearEndpointSaveCheck(chainId, storageIfAvailable('localStorage'));
    },
};

export async function reconcilePendingEndpointSave({
    settings,
    storage = storageIfAvailable('localStorage'),
    noticeStorage = storageIfAvailable('sessionStorage'),
    check = (endpoints) => checkEndpoints(endpoints, { fetch: globalThis.fetch }),
    update = (patch) => sendMessage('settings.update', { patch }),
} = {}) {
    if (usingNativeVault()) return { status: 'none' };
    const current = settings ?? await vault?.settings.get();
    return finishEndpointSaveCheck({
        settings: current,
        chain: (chainId) => chainRegistry.get(chainId),
        update,
        check,
        storage,
        noticeStorage,
    });
}

function applyEndpointSettingsUpdate({
    type,
    request,
    settings,
    storage = storageIfAvailable('localStorage'),
    reload = globalThis.location?.reload?.bind(globalThis.location),
} = {}) {
    const patch = request && typeof request === 'object' ? request.patch : null;
    if (type !== 'settings.update'
        || !patch || !Object.prototype.hasOwnProperty.call(patch, 'sdkEndpoints')
        || usingNativeVault()
        || !saveBootCspSettings(settings, storage)
        || typeof reload !== 'function') return false;
    reload();
    return true;
}

/**
 * Token-ticker price source for the price-alert watcher, or null when the
 * core build has no lookup. The price-data setting is read once per poll,
 * before the lookup runs, so a toggle takes effect on the next poll.
 */
function buildTokenPriceSource(vault) {
    const createLookup = notificationsIndex.createTokenPriceLookup;
    if (typeof createLookup !== 'function') return null;
    let priceDataEnabled = true;
    const lookup = createLookup({
        chainRegistry,
        allowCoingeckoFallback: () => priceDataEnabled,
    });
    return async (req) => {
        const flowsNs = await getFlows();
        const settings = await flowsNs.getSettings(vault);
        priceDataEnabled = settings?.privacy?.priceDataEnabled !== false;
        return lookup(req);
    };
}

// Dev-mode SDK stub: fallback when `xchain-sdk` isn't resolvable.
//
// Production builds load the real SDK via `resolveSdkFactory` which
// dynamically imports `xchain-sdk`. This stub exists so Node smoke
// tests (no workspace install) + RC builds pre-SDK-pin can still
// exercise the onboarding / read flows.
//
// `deriveAddress` returns deterministic pseudo-addresses per
// (pubkey, type) so createWallet / importMnemonic persist real vault
// records. Signing / broadcast / WIF-import throw loudly; those
// paths have no non-SDK implementation.
//
// The whole mock is gated on `import.meta.env?.PROD`, which Vite
// statically replaces, so a production build dead-code-eliminates the
// entire implementation and the two `!PROD` blocks below. The gate does
// NOT cover the devFakeBalances.js / devMockEvents.js imports above: they
// are unconditional, and those modules stay out of a production bundle
// only because they have no top-level side effects and Rollup tree-shakes
// them. Adding one to either module ships it; check-no-dev-mock.sh's
// fixture markers are the gate that catches that.
// That is what makes tools/build-reproduce/check-no-dev-mock.sh's grep
// for the mock implementation real evidence: before this gate the mock
// was referenced from live code paths and shipped in every build. The
// `?.` keeps the module importable under raw Node (smoke harness),
// where import.meta.env is undefined and the mock stays available.
// Dev-shell fiat rates use the same isolated source as the style guide.
if (!import.meta.env?.PROD) {
    installSampleFiatSource(fakeNativeFiatRates());
}

// M1.3: one shared event bus across every per-chain mock SDK instance (the
// factory below is called once per chain), so a developer scripting from the
// console doesn't need to know or care which chain's SDK object currently
// holds the subscription - addresses are unique strings regardless. Seeded
// with a couple of fixtures so the dev shell shows pending activity with no
// scripting required (I-36); the `!PROD` gate matches the mock SDK's own so
// this dead-code-eliminates from production the same way.
let devMockEvents = null;
if (!import.meta.env?.PROD) {
    devMockEvents = createDevMockEventBus();
    seedDefaultFixtures(devMockEvents);
    installDevMockConsole(devMockEvents);
}

// The "on-chain-revealed" public key the dev-mock venue serves for an address
// it has seen. A valid compressed-key SHAPE (33 bytes, 02 prefix) so callers
// that measure or parse it behave as they would on chain; it is not derived
// from anything and nothing can sign with it.
const MOCK_RECIPIENT_PUBKEY = `02${'ab'.repeat(32)}`;

// Base units the dev venue says `address` holds of `tick`, or null when it
// holds no row for it. Tokens come from the `/balances/` ledger; the chain
// native coin is absent from that ledger, so it is read from the same fake
// dataset the `/address/` stub serves.
function devHeldBaseUnits(address, chainId, tick) {
    const want = String(tick).toUpperCase();
    const { native, tokens } = fakeBalanceFor(address, chainId);
    const row = [native, ...tokens].find((t) => t && String(t.tick).toUpperCase() === want);
    return row ? Number(row.quantity ?? 0) : null;
}

function devMockValueIsSet(value) {
    return value !== undefined && value !== null && String(value).trim() !== '';
}

function devMockCreatePollParams(values = {}) {
    const ctx = 'voting.createPollParams';
    if (!devMockValueIsSet(values.tick)) throw new Error(`${ctx}: tick is required`);
    if (!devMockValueIsSet(values.endBlock)) throw new Error(`${ctx}: endBlock is required (a future block)`);

    const sourceOptions = typeof values.options === 'string'
        ? values.options.split(',')
        : values.options;
    if (!Array.isArray(sourceOptions)) {
        throw new Error(`${ctx}: options is required (array of at least two labels)`);
    }
    const options = sourceOptions.map((option) => String(option).trim()).filter(Boolean);
    if (options.length < 2) throw new Error(`${ctx}: options must have at least two non-empty labels`);
    if (options.some((option) => option.includes(','))) {
        throw new Error(`${ctx}: option labels cannot contain a comma`);
    }

    const maxSelections = devMockValueIsSet(values.maxSelections) ? Number(values.maxSelections) : 1;
    if (!Number.isInteger(maxSelections) || maxSelections < 1 || maxSelections > options.length) {
        throw new Error(`${ctx}: maxSelections must be an integer between 1 and the option count (${options.length})`);
    }
    const tallyMode = devMockValueIsSet(values.tallyMode) ? String(values.tallyMode) : 'approval';
    if (!['approval', 'split'].includes(tallyMode)) {
        throw new Error(`${ctx}: tallyMode must be one of approval, split`);
    }
    const weightMode = devMockValueIsSet(values.weightMode) ? String(values.weightMode) : 'balance';
    if (!['balance', 'flat', 'quadratic', 'time_weighted'].includes(weightMode)) {
        throw new Error(`${ctx}: weightMode must be one of balance, flat, quadratic, time_weighted`);
    }
    if (weightMode === 'quadratic' && !(Number(values.minVoteBalance) > 0)) {
        throw new Error(`${ctx}: quadratic weighting requires minVoteBalance > 0`);
    }
    for (const field of ['quorum', 'decideThreshold']) {
        if (devMockValueIsSet(values[field])) {
            const number = Number(values[field]);
            if (!(number > 0 && number <= 1)) throw new Error(`${ctx}: ${field} must be a fraction 0 < x <= 1`);
        }
    }
    if (devMockValueIsSet(values.minVoters)
        && (!Number.isInteger(Number(values.minVoters)) || Number(values.minVoters) < 0)) {
        throw new Error(`${ctx}: minVoters must be a non-negative integer`);
    }

    const params = {
        version: 0,
        tick: String(values.tick).trim(),
        endBlock: String(values.endBlock),
        options: options.join(','),
        maxSelections: String(maxSelections),
        tallyMode,
        weightMode,
    };
    for (const field of [
        'quorum', 'minVoters', 'minVoteBalance', 'decideThreshold', 'question', 'deposit',
    ]) {
        if (devMockValueIsSet(values[field])) params[field] = String(values[field]);
    }
    if (devMockValueIsSet(values.callbackContract)) {
        if (!devMockValueIsSet(values.callbackMethod)) {
            throw new Error(`${ctx}: callbackMethod is required when callbackContract is set (binding poll)`);
        }
        params.callbackContract = String(values.callbackContract);
        params.callbackMethod = String(values.callbackMethod);
        if (devMockValueIsSet(values.callbackParams)) {
            params.callbackParams = Array.isArray(values.callbackParams)
                ? JSON.stringify(values.callbackParams)
                : String(values.callbackParams);
        }
        const callbackOn = devMockValueIsSet(values.callbackOn) ? String(values.callbackOn) : 'pass';
        if (!['pass', 'always'].includes(callbackOn)) {
            throw new Error(`${ctx}: callbackOn must be one of pass, always`);
        }
        params.callbackOn = callbackOn;
        if (devMockValueIsSet(values.gasEscrow)) params.gasEscrow = String(values.gasEscrow);
        if (devMockValueIsSet(values.callbackDelayBlocks)) {
            const delay = Number(values.callbackDelayBlocks);
            if (!Number.isInteger(delay) || delay < 0) {
                throw new Error(`${ctx}: callbackDelayBlocks must be a non-negative integer`);
            }
            params.callbackDelayBlocks = String(delay);
        }
    }
    return params;
}

const createDevMockSdk = import.meta.env?.PROD ? null : (constructorOpts) => {
    // Each per-chain SDK instance carries its own `network` (chainId)
    // so the fake-balance dataset can return chain-appropriate values.
    const chainId = constructorOpts?.network || 'bitcoin-mainnet';

    // dev-mock "PSBT": a marker-prefixed JSON blob (browser-safe, no
    // Buffer) so encoder.createTx, wallet.decomposePsbt, and
    // both decoder action methods round-trip the SAME structure and the
    // confirm-pipeline tamper check stays self-consistent in the dev shell.
    const MOCK_PSBT_MARKER = 'devmockpsbt:';
    const encodeMockPsbt = (obj) => MOCK_PSBT_MARKER + JSON.stringify(obj);
    const decodeMockPsbt = (hex) => {
        if (typeof hex === 'string' && hex.startsWith(MOCK_PSBT_MARKER)) {
            try { return JSON.parse(hex.slice(MOCK_PSBT_MARKER.length)); } catch { /* fall through */ }
        }
        return { inputs: [], outputs: [] };
    };
    const devMockDecoder = createDevMockDecoder(decodeMockPsbt);

    // Read-side stub. Any `get*` method the wallet calls before the
    // real SDK has finished loading (or when the real SDK isn't
    // resolvable at all) returns an empty list / zero-balance shape
    // rather than crashing with "X.getBalances is not a function".
    // `getBalances` is overridden to return the realistic dev dataset
    // so the UI has something to render. Methods that mutate or sign
    // throw loudly; those paths have no non-SDK implementation.
    const readStub = new Proxy({}, {
        get(_target, prop) {
            if (typeof prop !== 'string') return undefined;
            if (prop === 'getBalances') {
                // Return the EXPLORER's `/balances/` wire shape
                // (`{ data: [...] }`), not the pre-shaped `{ native, tokens }`
                // object. D-6 moved normalization into
                // `flows/balances.js#tokensFromBalances`, which reads
                // `balResp.data` and silently yields [] for anything else - so
                // the dev shell rendered "No coins yet" on every wallet, and
                // the command palette had no token rows to search (that
                // spec is what caught it). The mock was simply left behind by
                // that refactor.
                return async (address /* , opts */) => ({
                    data: fakeBalanceFor(address, chainId).tokens.map((t) => ({
                        tick: t.tick,
                        quantity: t.quantity,
                        divisibility: t.divisibility,
                        displayName: t.displayName,
                    })),
                });
            }
            if (prop === 'getAddress') {
                // The other half of D-6: the token ledger omits the chain's
                // native coin, which the flow reads from `/address/` as
                // `balances.confirmed` (a DECIMAL string, converted to sats by
                // `nativeFromAddress`). Without this the dev shell showed
                // "0 BTC available" and a disabled Max on a funded wallet.
                return async (address) => {
                    const { native } = fakeBalanceFor(address, chainId);
                    if (!native) return { address, balances: { confirmed: '0' } };
                    const div = Number(native.divisibility ?? 8);
                    const q = String(native.quantity ?? '0');
                    const padded = q.padStart(div + 1, '0');
                    const whole = padded.slice(0, padded.length - div) || '0';
                    const frac = div > 0 ? padded.slice(padded.length - div) : '';
                    return {
                        address,
                        balances: { confirmed: frac ? `${whole}.${frac}` : whole },
                    };
                };
            }
            if (prop === 'getToken') {
                // Single-token lookup powering useTokenInfo + the chart
                // on ManageToken / TokenDetail. Returns the indexer's
                // wire shape (info / supply / locks / market) when the
                // tick is in the dev dataset.
                return async (tick) => fakeTokenInfoFor(tick, chainId);
            }
            if (prop === 'getTokens') {
                // Only the "tokens owned by this address" lookup gets a
                // populated dev response; the substring-search shape
                // (type === 'token') stays empty so dev ReceivePicker
                // doesn't promise fake results from the platform.
                // type === 'subtoken' feeds ManageToken's Subassets list.
                return async (query, type /* , opts */) => {
                    if (type === 'address') return fakeOwnedTokensFor(chainId);
                    if (type === 'subtoken' && query) return fakeSubassetsFor(query, chainId);
                    return [];
                };
            }
            if (prop === 'getIssues') {
                // Genesis (ISSUE) lookup. Only the token-filtered shape
                // is populated: ManageToken takes the latest row and
                // treats it as the genesis event.
                return async (query, type /* , opts */) => {
                    if (type === 'token' && query) return fakeGenesisFor(query, chainId);
                    return [];
                };
            }
            // ManageToken tab panels: Dispensers / Orders / Swaps /
            // Holders / Activity. Real explorer isn't reachable from
            // this build (explorer.xchain.io is not yet provisioned),
            // so the dev mock returns realistic populated rows for the
            // tick-scoped queries that ManageToken issues. Other shapes
            // (address-scoped, market-scoped) stay empty to avoid
            // promising fake results elsewhere in the UI.
            if (prop === 'getDispensers') {
                return async (query, type /* , opts */) => {
                    if (type === 'token' && query) return fakeDispensersFor(query, chainId);
                    return [];
                };
            }
            if (prop === 'getAction') {
                // The dispenser detail page reads one dispenser by action
                // index; answer for rows the token-scoped list served, and keep
                // the empty answer every other lookup got before.
                return async (actionIndex) => fakeDispenserByActionIndex(actionIndex, chainId) || [];
            }
            if (prop === 'getOrders') {
                return async (query, type /* , opts */) => {
                    if (type === 'token' && query) return fakeOrdersFor(query, chainId);
                    return [];
                };
            }
            if (prop === 'getSwaps') {
                return async (query, type /* , opts */) => {
                    if (type === 'token' && query) return fakeSwapsFor(query, chainId);
                    return [];
                };
            }
            if (prop === 'getHistory') {
                return async (query, type /* , opts */) => {
                    if (type === 'token' && query) return fakeHistoryFor(query, chainId);
                    return [];
                };
            }
            if (prop === 'getHolders') {
                return async (tick /* , opts */) => {
                    if (tick) return fakeHoldersFor(tick, chainId);
                    return [];
                };
            }
            // The wallet history batch reads check the answer's shape, so the
            // generic empty array below reads as an unsupported chain service and
            // History shows its load error. Answer one empty page in each shape.
            if (prop === 'getHistoryBatch') {
                return async (addresses) => ({
                    amount_unit: 'base',
                    addresses: Array.isArray(addresses) ? addresses : [],
                    next_cursor: null,
                    actions: [],
                });
            }
            if (prop === 'getNativeHistoryBatch') {
                return async () => ({ transactions: [], cursor: null, history_from_height: 0 });
            }
            if (prop.startsWith('get')) {
                return async () => [];
            }
            return undefined;
        },
    });
    const sdk = {
        // Agent accounts derive their aggregate address through the SDK, so the
        // dev shell serves a deterministic marker address for the key pair; the
        // real MuSig2 aggregation needs the real xchain-sdk.
        coSigner: {
            deriveMuSig2P2TR(publicKeys) {
                const tail = (publicKeys || []).map((key) => String(key).slice(2, 10)).join('');
                return { address: mockDeriveAddress(chainId, 'p2tr', tail), tweaks: [] };
            },
        },
        voting: {
            createPollParams: devMockCreatePollParams,
        },
        wallet: {
            /**
             * @param {string} publicKeyHex
             * @param {{ type?: string }} [opts]
             */
            deriveAddress(publicKeyHex, opts) {
                // No fallback type: mockDeriveAddress reads the chain
                // descriptor's default, which is p2pkh on dogecoin.
                return mockDeriveAddress(chainId, opts?.type, publicKeyHex);
            },
            signPsbt() { throw devMockSigningError('Dev SDK stub: signing requires the real xchain-sdk'); },
            validateAddress(addr) {
                return {
                    valid: typeof addr === 'string' && addr.length > 0,
                    type: null,
                    network: null,
                    error: null,
                };
            },
            broadcastTx() { return Promise.reject(new Error('Dev SDK stub: broadcast requires the real xchain-sdk')); },
            importWIF() { throw new Error('Dev SDK stub: WIF import requires the real xchain-sdk'); },
            // The confirm pipeline's tamper check decomposes the PSBT
            // host-side. The dev mock builds its "PSBT" as a marker-prefixed
            // JSON blob (encodeMockPsbt below), so decompose just parses it
            // back - self-consistent with encoder.createTx + both decoder
            // action methods.
            decomposePsbt(psbtHex) {
                return decodeMockPsbt(psbtHex);
            },
        },
        // confirm pipeline: createAction + encoder.createTx + preflight +
        // both decoder action methods so the single-encode modal can OPEN,
        // tamper-check, and pre-flight in the dev shell (the real SDK isn't
        // reachable here).
        // Signing still throws by design (see wallet.signPsbt), so Approve fails
        // loudly rather than broadcasting - the confirm-stage flow is what this
        // unblocks, mirroring the real host boundary.
        actions: {
            createAction({ action, params }) {
                const actionString = action === 'BROADCAST'
                    ? [action, params.VERSION ?? '0', params.MESSAGE, params.VALUE, params.FEE, params.MEMO]
                        .filter((field) => field != null && field !== '')
                        .join('|')
                    : buildDevMockActionString(action, params);
                return {
                    actionString,
                    action,
                    version: 0,
                };
            },
        },
        encoder: {
            async createTx({ data, rawData, pubkey, customOutputs, change }) {
                // The host reads the action back as soon as it is built.
                await loadDevMockActionReader();
                const changeAddr = change
                    || mockDeriveAddress(chainId, undefined, pubkey);
                const outputs = [
                    // Inline OP_RETURN action carrier (zero value) - but ONLY
                    // when there is an action.: a plain native-coin
                    // payment carries none, and the real encoder now emits no
                    // nulldata output for it. A mock that kept emitting one
                    // would fail the output-set tamper check (which expects no
                    // carrier) and the confirm modal would never open in the
                    // dev shell - a divergence that says nothing about the
                    // product, which is the worst kind of mock behaviour.
                    ...(data
                        ? [{ address: null, scriptPubKeyHex: '6a00', scriptType: 'unknown', value: 0 }]
                        : []),
                    // Any caller custom outputs (native-fee dest / ADS donation).
                    ...(Array.isArray(customOutputs) ? customOutputs : []).map((o) => ({
                        address: String(o.address), scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: Number(o.value),
                    })),
                    // Change back to the wallet's own (source) address.
                    { address: changeAddr, scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 1000 },
                ];
                return {
                    psbt: encodeMockPsbt({
                        actionString: data,
                        rawData: encodeDevMockRawData(rawData),
                        outputs,
                        inputs: [{ index: 0 }],
                    }),
                    encoding: 'OP_RETURN',
                };
            },
            broadcastTx() { return Promise.reject(new Error('Dev SDK stub: broadcast requires the real xchain-sdk')); },
        },
        decoder: devMockDecoder,
        // Best-effort dev pre-flight: parses a SEND string and flags an
        // insufficient balance against the dev balance dataset so the
        // excess-amount fail->fix flow is exercisable; otherwise passes.
        async preflight(actionString, opts) {
            const findings = [{ code: 'DRYRUN_VALID', severity: 'info', message: 'Dev mock: no on-chain dry-run.', source: 'client', overridable: false }];
            let verdict = 'pass';
            try {
                const parts = String(actionString).split('|'); // SEND|0|TICK|AMOUNT|DEST[|MEMO]
                const tick = parts[2];
                const amount = Number(parts[3]);
                const held = devHeldBaseUnits(opts?.source, chainId, tick);
                // Dev balances are base units (8dp); the SEND amount is display
                // units. Normalize at 8dp (right for the native-coin excess test;
                // a dev approximation for other-decimal tokens).
                const amountBase = amount * 1e8;
                if (held !== null && Number.isFinite(amount) && amountBase > held) {
                    verdict = 'fail';
                    // overridable: TRUE, mirroring the real engine. The SDK
                    // registers BALANCE_INSUFFICIENT as `network` in
                    // preflight/constants.js - the check is only as trustworthy
                    // as the explorer balance it read, so §4.2's censorship
                    // argument covers it. A mock that hard-blocks instead would
                    // make the dev shell render a variant with NO "Sign anyway"
                    // control, and every dev-server spec would learn the wrong
                    // trust model from it.
                    findings.push({ code: 'BALANCE_INSUFFICIENT', severity: 'error', overridable: true, source: 'client', message: `Insufficient ${tick}: you don't have ${amount} ${tick}.`, data: { tick, amount } });
                }
            } catch { /* pass by default */ }
            return { schemaVersion: 1, verdict, restricted: false, checksRun: ['BALANCE_INSUFFICIENT'], findings, unverified: [], quote: null, stateHeight: null, elapsedMs: 0 };
        },
        auth: {
            signMessage() { throw devMockSigningError('Dev SDK stub: message signing requires the real xchain-sdk'); },
            verifyMessage() { return false; },
            generateChallenge() { return ''; },
        },
        // §46: WebSocket surface so the notification watcher can "connect"
        // against the dev mock without a real explorer WS.
        connectWs() { return Promise.resolve(); },
        disconnectWs() {},
        // M1.3: onAddress/onMempoolAction now actually deliver frames, via
        // the shared devMockEvents bus, scriptable from the console (I-36).
        // Everything else on this WS surface stays inert - out of this row.
        onAddress(address, callback) {
            return devMockEvents ? devMockEvents.onAddress(address, callback) : () => {};
        },
        onMempoolAction(address, callback) {
            return devMockEvents ? devMockEvents.onMempoolAction(address, callback) : () => {};
        },
        onOrderMatch() { return () => {}; },
        onDispenser() { return () => {}; },
        onCoinpayRequired() { return () => {}; },
        // getUnconfirmed(address): explorer field names verbatim, served
        // from the fixtures store (I-10). Explicit on `sdk` (not the
        // readStub's generic get*() -> [] fallback) so it can honor a limit
        // and filter by source/destinations rather than always returning [].
        getUnconfirmed(address, opts) {
            return Promise.resolve(devMockEvents ? devMockEvents.getUnconfirmed(address, opts) : []);
        },
        // getPublicKey(address): has the chain ever seen this address SPEND?
        //
        // Explicit here because the readStub's generic `get*() -> []` fallback
        // is actively wrong for this one call. An empty array is not a public
        // key, but it IS truthy, so every caller read it as "found": compose
        // reported "✓ Recipient public key found." for every address ever
        // typed, and the first-contact surface behind the missing-key banner -
        // the plaintext fallback and the "Request encrypted session" handshake -
        // could not be reached in the dev shell at all.
        //
        // The rule mirrors the chain's: a key exists only for an address the
        // wallet itself derived (dev-mock shape, so it has "spent" as far as
        // this venue is concerned). Any real address is one this venue has
        // never seen, which is what first contact means.
        getPublicKey(address) {
            return Promise.resolve(isDevMockAddress(address) ? MOCK_RECIPIENT_PUBKEY : null);
        },
    };
    // Compose: explicit fields (wallet/auth) win; everything else falls
    // through to the read stub so any sdk.getXxx() call resolves to [].
    return new Proxy(sdk, {
        get(target, prop, receiver) {
            if (prop in target) return Reflect.get(target, prop, receiver);
            return Reflect.get(readStub, prop, receiver);
        },
    });
};

export const __createDevMockSdkForTests = createDevMockSdk;

// Pre-resolution placeholder for PRODUCTION builds, where
// the dev mock is compiled out. Any SDK call that lands before the real
// factory swaps in (or after it failed to load) throws loudly instead of
// serving fabricated data. Callable-and-traversable so both
// `sdk.getBalances(...)` and `sdk.wallet.deriveAddress(...)` shapes hit
// the throw rather than a confusing "not a function".
function makeLoadingSdkSurface() {
    const thrower = () => {
        throw new Error(
            '[xchain-wallet/web] xchain-sdk is not loaded yet (or failed to '
            + 'load); refusing to serve data. See sdkResolved.',
        );
    };
    return new Proxy(thrower, {
        get(_target, prop) {
            // Not a thenable: `await sdk` must not recurse into the proxy.
            if (prop === 'then') return undefined;
            return makeLoadingSdkSurface();
        },
        apply() { return thrower(); },
    });
}
const createLoadingSdk = () => makeLoadingSdkSurface();

// Build the SDKRegistry against a boot-time-resolved factory. Starts
// with the dev mock (dev builds) or a throwing placeholder (production,
// where the mock is DCE-d out) so the module is usable synchronously;
// the real factory swaps in once the dynamic import settles. A lazy
// swap like this is safe because `SDKRegistry._instances` caches per
// chain, so early-bind calls (onboarding) get the boot factory and
// post-resolution calls (Send) get the real SDK. For a clean production
// run users should onboard AFTER the swap; the `sdkResolved` promise
// below gives callers a handle on that.
let sdkRegistry = new SDKRegistry({
    chainRegistry,
    sdkFactory: createDevMockSdk ?? createLoadingSdk,
});

export const sdkResolved = resolveSdkFactory({ devMockFactory: createDevMockSdk })
    .then((result) => {
        sdkRegistry = new SDKRegistry({
            chainRegistry,
            sdkFactory: result.factory,
        });
        return result.source;
    })
    .catch((err) => {
        // Never swallow the production refusal. sdkFactory.js throws
        // precisely so a shipped wallet cannot silently run without the real
        // SDK; discarding that here (the old `.catch(() => 'dev-mock')`) left
        // the registry on the mock with no symptom.
        //
        // The dev branch that returned 'dev-mock' here is gone too.
        // resolveSdkFactory now picks its venue up front and only rejects when
        // the venue it was TOLD to use could not be built - asking for the real
        // SDK and quietly getting fake balances instead is the exact failure
        // this item was raised for. Log loudly and re-throw in every build; the
        // registry stays on its boot factory (the dev mock in a dev build, the
        // throwing placeholder in production, where the mock does not exist).
        console.error('[xchain-wallet/web] SDK resolution failed:', err);
        throw err;
    });

// Every path that binds a signer pool and a host awaits this first. Those
// two capture the `sdkRegistry` VALUE at bind time, so a wallet unlocked
// before the real factory swapped in kept the boot placeholder for the
// whole session: on a slow link a quick password after the network-switch
// reload beat the 1.9 MB SDK chunk, and every derive, balance and
// notification call then failed with "xchain-sdk is not loaded yet" until
// the user locked and unlocked again. A failed load is NOT swallowed here:
// the registry stays on the placeholder, which throws per call by design,
// and `sdkResolved` itself still rejects for anyone who reads it.
async function sdkBound() {
    try {
        await sdkResolved;
    } catch (_err) {
        /* already logged by sdkResolved's own catch */
    }
}

/** Default active chains for onboarding (shared, see the walletCreate import). */
export { DEFAULT_ACTIVE_CHAIN_IDS };

let host = null;
let vault = null;
let signerPool = null;
// One broadcast-queue store for every host this page builds, so a host a lock
// dropped mid-broadcast cannot write a stale queue over the next one's save.
// A lock keeps it; a wipe seals it before core removes the stored key, so a
// broadcast that resolves after the removal writes nothing back.
let broadcastQueueStore = null;

class WebBroadcastClaims extends Set {
    constructor(iterable, onEmpty) {
        super(iterable);
        this.onEmpty = onEmpty;
    }

    delete(claim) {
        const removed = super.delete(claim);
        if (removed && this.size === 0) this.onEmpty();
        return removed;
    }

    clear() {
        const hadClaims = this.size > 0;
        super.clear();
        if (hadClaims) this.onEmpty();
    }
}

// Signing routes hand their flow a hook that queues the signed bytes when the
// broadcast fails, so the lease has to outlive that network call the way the
// queue routes' own claims make it outlive theirs.
const QUEUE_WRITING_ROUTE = /^(action\.|wallet\.publishLabels$|broadcast\.queue\.enqueue$|broadcast\.signedTx$|messaging\.handshake(\.hw)?$|tx\.replace$|multisigSign\.finalize$|bridge\.(signAction|parallel)$)/;
export const __queueWritingRouteForTests = QUEUE_WRITING_ROUTE;
let routeClaimSeq = 0;

async function runRouteHoldingLease(store, type, run) {
    const claims = typeof type === 'string' && QUEUE_WRITING_ROUTE.test(type) ? store?.inFlight : null;
    // A NUL prefix cannot equal the walletId:entryId claims the queue routes check.
    const claim = claims ? `\u0000route:${++routeClaimSeq}` : null;
    if (claim) claims.add(claim);
    try {
        return await run();
    } finally {
        if (claim) claims.delete(claim);
    }
}

/** Build the page's queue store on first use, when the page's storage is known. */
function sharedBroadcastQueueStore() {
    if (!broadcastQueueStore) {
        broadcastQueueStore = createBroadcastQueueStore({ storage: createBroadcastQueueStorage() });
        broadcastQueueStore.inFlight = new WebBroadcastClaims(
            broadcastQueueStore.inFlight,
            () => webVaultLeaseCoordinator.finishDeferredRelease(),
        );
    }
    return broadcastQueueStore;
}

/**
 * End the page's queue store for a wallet wipe and give the next host a fresh one.
 * Never throws: a failed seal must not fail the wipe, which removes the key itself.
 *
 * @returns {Promise<void>}
 */
export async function sealPageBroadcastQueue() {
    // A wallet wipe ends locked auto pay before anything else: its vault is
    // the one being erased.
    try { await lockedAutopay.end('wallet-wipe'); } catch (_err) { /* the wipe goes on */ }
    const sealed = broadcastQueueStore;
    broadcastQueueStore = null;
    if (!sealed) return;
    try {
        await sealBroadcastQueueStore(sealed);
    } catch (_err) {
        // Only the sealed store's writers were at stake; the wipe removes the key.
    }
}

/**
 * Publish the wipe hook a plain browser page needs for the seal. The native
 * shell's hook carries the seal itself, and a hook another shell published stays.
 *
 * @returns {boolean} whether this call published the hook
 */
function installPageWipeSeal() {
    const g = /** @type {any} */ (globalThis);
    if (g.xchainWalletBridge?.wipeStorage) return false;
    g.xchainWalletBridge = {
        ...(g.xchainWalletBridge || {}),
        wipeStorage: async () => {
            await sealPageBroadcastQueue();
            return { ok: true };
        },
    };
    return true;
}
let notificationService = null;
// A saved endpoint override drops the chain's SDK instance; the watcher
// rebinds its socket to the new one.
async function refreshNotificationSockets() {
    await notificationService?.refresh();
}
let priceAlertWatcher = null;
let governancePollWatcher = null;
let coinpayAutopayWatcher = null;
let deadlineWatcher = null;
let dispenserEscrowWatcher = null;
let priceOracleInstance = null;
let cancelNotificationStart = null;

// Last read `settings.notifications.desktop`, kept for the web notify adapter,
// whose send point is synchronous. The notification service re-reads settings
// before every delivery, so the value is fresh when the adapter runs.
let desktopNotificationsSetting;
const getDesktopNotificationsSetting = () => desktopNotificationsSetting;
function rememberDesktopNotificationsSetting(settings) {
    desktopNotificationsSetting = settings?.notifications?.desktop;
    return settings;
}

const createShellNotifyAdapter = () => chooseNotifyAdapter({
    createWeb: () => createWebNotifyAdapter({
        getDesktopSetting: getDesktopNotificationsSetting,
    }),
});

let nativeHomeState = {};
if (isNativeShell(globalThis)) {
    const bridge = createWatchBridge();
    listenWatchOpenOnPhone(globalThis, ({ kind, id }) => {
        if (kind === 'request') {
            notificationService?._handleDeliveryAction({ id, action: 'openOnPhone' });
        }
    });
    globalThis.addEventListener?.(HOME_BALANCES_PUBLISHED_EVENT, (event) => {
        nativeHomeState = event?.detail || {};
    });
    void Promise.all([
        import('../../core/src/watch/watchHost.js'),
        import('../../core/src/watch/watchIntents.js'),
    ]).then(([{ clearPendingRequest, resendWatchArtwork, startWatchHost }, { createWatchIntents }]) => {
        void startWatchHost({ bridge });
        const intents = createWatchIntents({
            getRows: () => nativeHomeState.rows || [],
            getDetailOptions: () => nativeHomeState,
            getTokenInfo: ({ chainId, tick }) => sdkRegistry.get(chainId)?.getTokenInfo(tick),
            sendDetail: (detail) => bridge.sendDetail(detail),
            refresh: () => {
                globalThis.dispatchEvent?.(new CustomEvent(HOME_BALANCES_PUBLISHED_EVENT, { detail: nativeHomeState }));
                resendWatchArtwork();
            },
            // The watch app reports in each time it opens; it may hold no icons yet.
            onWatchState: () => resendWatchArtwork(),
            markRead: (id) => {
                clearPendingRequest(id);
                return sendMessage('alertInbox.markRead', { id });
            },
            openOnPhone: (route) => dispatchWatchOpenOnPhone(globalThis, route),
        });
        bridge.onIntent(intents.handle);
    });
    startActivityCheckSync({ target: globalThis, readState: () => nativeHomeState });
}

// PC-16 Phase B: auto pay keeps paying armed orders after a lock, for as long
// as this tab stays open. The session lives in this page's memory only and is
// reachable through nothing but the status and Stop exports below. While it
// runs it holds the page's vault lease (another tab cannot open the vault and
// race its writes); every end except an unlock gives the lease back.
const lockedAutopay = createLockedAutopay({
    shellKind: 'web',
    notify: createShellNotifyAdapter(),
    logger: console,
    onEnded: (reason) => {
        if (reason !== 'unlock' && !vault) void releaseWebVaultLease();
    },
});
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    // Closing or navigating away ends it; nothing survives the page.
    window.addEventListener('pagehide', () => { void lockedAutopay.end('page-closed'); });
}

/**
 * Locked screen: how many orders auto pay is covering and up to how much.
 * Plain data only.
 *
 * @returns {{ active: boolean, orders?: number, caps?: Array<{ chainId: string, ticker: string, amount: string }> }}
 */
export function getLockedAutopayStatus() {
    return lockedAutopay.status();
}

/** Locked screen Stop: ends locked auto pay. Needs no password. */
export async function stopLockedAutopay() {
    await lockedAutopay.end('stopped');
    return lockedAutopay.status();
}

// Core owns the name: the due-erase gate (flows/eraseSchedule.js) checks the same lease.
const WEB_VAULT_LOCK_NAME = VAULT_SESSION_LOCK_NAME;

function createWebVaultLeaseCoordinator({ getLockManager, getQueueStore, isNativeVault, isBrowserRuntime }) {
    /** @type {{ release: () => Promise<void> } | null} */
    let lease = null;
    /** @type {Promise<{ release: () => Promise<void> } | null> | null} */
    let acquisition = null;
    /** @type {{ release: () => Promise<void> } | null} */
    let deferredRelease = null;
    /** @type {Promise<void> | null} */
    let releaseCompletion = null;

    function beginRelease(heldLease) {
        if (releaseCompletion) return releaseCompletion;
        // Fence the store before another tab can take the key; the next
        // lease's reload lifts it.
        const store = getQueueStore();
        if (store) store.dormant = true;
        const completion = heldLease.release();
        releaseCompletion = completion;
        void completion.then(
            () => { if (releaseCompletion === completion) releaseCompletion = null; },
            () => { if (releaseCompletion === completion) releaseCompletion = null; },
        );
        return completion;
    }

    function finishDeferredRelease() {
        const heldLease = deferredRelease;
        if (!heldLease || heldLease !== lease) return releaseCompletion ?? Promise.resolve();
        deferredRelease = null;
        const completion = beginRelease(heldLease);
        void completion.catch(() => {});
        return completion;
    }

    async function acquire() {
        const lockManager = getLockManager();
        if (!lockManager || typeof lockManager.request !== 'function') {
            if (!isBrowserRuntime() || isNativeVault()) return null;
            throw new VaultCoordinationUnavailableError();
        }
        if (isNativeVault()) return null;
        if (releaseCompletion) {
            try { await releaseCompletion; } catch (_err) { /* acquisition retries below */ }
        }
        if (lease) {
            if (deferredRelease === lease) deferredRelease = null;
            return null;
        }
        if (acquisition) {
            const acquired = await acquisition;
            if (!acquired) throw new VaultInUseError();
            return null;
        }

        let resolveHold;
        const hold = new Promise((resolve) => { resolveHold = resolve; });
        let requestCompletion = null;
        acquisition = new Promise((resolve, reject) => {
            try {
                const request = lockManager.request(
                    WEB_VAULT_LOCK_NAME,
                    { mode: 'exclusive', ifAvailable: true },
                    async (lock) => {
                        if (!lock) {
                            resolve(null);
                            return;
                        }
                        let released = false;
                        const acquiredLease = {
                            release() {
                                if (!released) {
                                    released = true;
                                    resolveHold();
                                }
                                return requestCompletion ?? Promise.resolve();
                            },
                        };
                        lease = acquiredLease;
                        resolve(acquiredLease);
                        try {
                            await hold;
                        } finally {
                            if (lease === acquiredLease) lease = null;
                        }
                    },
                );
                requestCompletion = Promise.resolve(request);
                requestCompletion.catch(reject);
            } catch (err) {
                reject(err);
            }
        });

        try {
            const acquiredLease = await acquisition;
            if (!acquiredLease) throw new VaultInUseError();
            await refreshBroadcastQueueStore(getQueueStore());
            return acquiredLease;
        } finally {
            acquisition = null;
        }
    }

    async function release(heldLease = lease) {
        if (!heldLease || lease !== heldLease) return;
        if (getQueueStore()?.inFlight?.size > 0) {
            deferredRelease = heldLease;
            return;
        }
        if (deferredRelease === heldLease) deferredRelease = null;
        await beginRelease(heldLease);
    }

    return {
        acquire,
        release,
        finishDeferredRelease,
        whenReleased: () => releaseCompletion ?? Promise.resolve(),
        state: () => ({
            hasLease: lease !== null,
            releaseDeferred: deferredRelease !== null,
        }),
    };
}

const webVaultLeaseCoordinator = createWebVaultLeaseCoordinator({
    getLockManager: () => globalThis.navigator?.locks,
    getQueueStore: () => broadcastQueueStore,
    isNativeVault: () => usingNativeVault(),
    isBrowserRuntime: () => typeof globalThis.window !== 'undefined' && Boolean(globalThis.indexedDB),
});

// Seen-state key for the governance-poll watcher (localStorage): notify-once
// bookkeeping only (chain → open-poll ids already announced), no secrets.
const GOV_POLL_SEEN_KEY = 'xchain.governancePolls.seen';
// Same for the PC-45 deadline watcher (chain -> announced kind:actionIndex).
const DEADLINE_SEEN_KEY = 'xchain.deadlines.seen';
// PC-46: chain -> announced `actionIndex:bucket` keys.
const DISPENSER_ESCROW_SEEN_KEY = 'xchain.dispenserEscrow.seen';

// §46: queue the live notification watchers once a vault + host exist. The
// idle boundary gives the home transition a paint before the initial price and
// history reads. Lock cancels work that has not started.
function startNotifications() {
    if (notificationService || cancelNotificationStart || !vault) return;
    const scheduledVault = vault;
    cancelNotificationStart = deferNonCriticalWork(() => {
        cancelNotificationStart = null;
        if (!vault || vault !== scheduledVault || notificationService) return;
        startNotificationsNow();
    });
}

// `getFlows` is hoisted below, so every watcher can resolve it lazily here.
function startNotificationsNow() {
    // One sound-aware adapter for every producer below (§6 M4.1): core
    // resolves the sound per delivery from settings.sounds, the adapter plays
    // it on the in-app path. The adapter is stateless, so sharing one is safe.
    const delivery = createShellNotifyAdapter();
    const notify = Object.assign(withNotificationSound(
        delivery,
        async () => {
            const flowsNs = await getFlows();
            return rememberDesktopNotificationsSetting(await flowsNs.getSettings(vault));
        },
    ), {
        cancel: delivery.cancel,
        onAction: delivery.onAction,
        schedule: delivery.schedule,
    });
    notificationService = new NotificationService({
        getActiveAddresses: async () => {
            const flowsNs = await getFlows();
            const settings = await flowsNs.getSettings(vault);
            return getActiveAddresses(vault, chainRegistry, {
                activeNetwork: settings.activeNetwork,
            });
        },
        getSdkForChain: (chainId) => sdkRegistry.get(chainId),
        getSettings: async () => {
            const flowsNs = await getFlows();
            return flowsNs.getSettings(vault);
        },
        notify,
        getPendingTxids: () => getBroadcastTxids(vault),
        onTxConfirmed: (txid) => markPendingTxIndexed(vault, txid),
        onMempoolSeen: (txid) => markPendingTxMempoolSeen(vault, txid),
        logger: console,
    });
    notificationService.start().catch((err) => {
        console.error('[xchain] notification watcher start failed:', err);
    });

    // §46 price-alert poll watcher: same lifecycle, same notify adapter.
    if (!priceAlertWatcher && typeof globalThis.fetch === 'function') {
        const getTokenPrices = buildTokenPriceSource(vault);
        priceAlertWatcher = new PriceAlertWatcher({
            ...(getTokenPrices ? { getTokenPrices } : {}),
            getNativePrices: async ({ chainIds, fiatCurrency }) => {
                if (!priceOracleInstance) {
                    const flowsNs = await getFlows();
                    priceOracleInstance = flowsNs.createPriceOracle({ fetch: globalThis.fetch, allowLowPrices: true });
                }
                return priceOracleInstance.getNativePrices({ chainIds, fiatCurrency });
            },
            listArmedAlerts: () => vault.priceAlerts.list(),
            getSettings: async () => {
                const flowsNs = await getFlows();
                return flowsNs.getSettings(vault);
            },
            notify,
            markTriggered: async (id, terms) => {
                const flowsNs = await getFlows();
                return flowsNs.markAlertTriggered({ vault, id, terms });
            },
            logger: console,
        });
        priceAlertWatcher.start();
    }

    // §46 governance-poll watcher: notifies when a new VOTE poll opens over a
    // held token (binding polls flagged). Same lifecycle, same notify adapter;
    // seen-state persists in localStorage so a reload doesn't re-baseline.
    if (!governancePollWatcher) {
        governancePollWatcher = new GovernancePollWatcher({
            getActiveAddresses: async () => {
                const flowsNs = await getFlows();
                const settings = await flowsNs.getSettings(vault);
                return getActiveAddresses(vault, chainRegistry, {
                    activeNetwork: settings.activeNetwork,
                });
            },
            getSdkForChain: (chainId) => sdkRegistry.get(chainId),
            getSettings: async () => {
                const flowsNs = await getFlows();
                return flowsNs.getSettings(vault);
            },
            notify,
            loadSeen: () => {
                try { return JSON.parse(globalThis.localStorage?.getItem(GOV_POLL_SEEN_KEY) || 'null'); }
                catch (_err) { return null; }
            },
            saveSeen: (seen) => {
                try { globalThis.localStorage?.setItem(GOV_POLL_SEEN_KEY, JSON.stringify(seen)); }
                catch (_err) { /* quota/private-mode: fall back to in-session only */ }
            },
            logger: console,
        });
        governancePollWatcher.start();
    }

    // PC-45: deadline watcher. COINPAY obligations (PC-15) and unstake
    // cooldowns (PC-47) own their own timers; this deep-links to them.
    if (!deadlineWatcher) {
        const deadlineIds = (seen) => new Set(Object.entries(seen || {}).flatMap(
            ([chainId, keys]) => (Array.isArray(keys)
                ? keys.map((key) => `deadline:${chainId}:${key}`)
                : []),
        ));
        let knownDeadlineIds = new Set();
        const deadlineNotify = async (payload) => {
            const data = payload?.data || {};
            if (!isNativeShell(globalThis) || payload?.kind !== 'deadline') return notify(payload);
            const expirationMs = Number(data.expiration) * 1000;
            await syncDeadlineSchedule([{
                ...payload,
                key: `${data.chainId}:${data.kind}:${data.actionIndex}`,
                deadlineMs: Number.isFinite(expirationMs) ? expirationMs : Date.now() + 60_000,
            }], { notify });
            return true;
        };
        deadlineWatcher = new DeadlineWatcher({
            getActiveAddresses: async () => {
                const flowsNs = await getFlows();
                const settings = await flowsNs.getSettings(vault);
                return getActiveAddresses(vault, chainRegistry, {
                    activeNetwork: settings.activeNetwork,
                });
            },
            getSdkForChain: (chainId) => sdkRegistry.get(chainId),
            getSettings: async () => {
                const flowsNs = await getFlows();
                return flowsNs.getSettings(vault);
            },
            coinForChain: (chainId) => chainRegistry.get(chainId)?.coin || null,
            notify: deadlineNotify,
            loadSeen: () => {
                try {
                    const seen = JSON.parse(globalThis.localStorage?.getItem(DEADLINE_SEEN_KEY) || 'null');
                    knownDeadlineIds = deadlineIds(seen);
                    return seen;
                }
                catch (_err) { return null; }
            },
            saveSeen: async (seen) => {
                const nextIds = deadlineIds(seen);
                if (isNativeShell(globalThis) && typeof notify.cancel === 'function') {
                    await Promise.all(Array.from(knownDeadlineIds)
                        .filter((id) => !nextIds.has(id))
                        .map((id) => notify.cancel(id)));
                }
                knownDeadlineIds = nextIds;
                try { globalThis.localStorage?.setItem(DEADLINE_SEEN_KEY, JSON.stringify(seen)); }
                catch (_err) { /* quota/private-mode: fall back to in-session only */ }
            },
            logger: console,
        });
        deadlineWatcher.start();
    }

    // PC-46: low-escrow alert. Auto-refill stays deferred (no per-event
    // consent); this deep-links to PC-19's refill stage instead.
    if (!dispenserEscrowWatcher) {
        dispenserEscrowWatcher = new DispenserEscrowWatcher({
            getActiveAddresses: async () => {
                const flowsNs = await getFlows();
                const settings = await flowsNs.getSettings(vault);
                return getActiveAddresses(vault, chainRegistry, {
                    activeNetwork: settings.activeNetwork,
                });
            },
            getSdkForChain: (chainId) => sdkRegistry.get(chainId),
            getSettings: async () => {
                const flowsNs = await getFlows();
                return flowsNs.getSettings(vault);
            },
            notify,
            loadSeen: () => {
                try { return JSON.parse(globalThis.localStorage?.getItem(DISPENSER_ESCROW_SEEN_KEY) || 'null'); }
                catch (_err) { return null; }
            },
            saveSeen: (seen) => {
                try { globalThis.localStorage?.setItem(DISPENSER_ESCROW_SEEN_KEY, JSON.stringify(seen)); }
                catch (_err) { /* quota/private-mode: fall back to in-session only */ }
            },
            logger: console,
        });
        dispenserEscrowWatcher.start();
    }

    // PC-16 CoinPay auto-pay engine. Web caveat (stated in the order
    // form's one-time acknowledgment): it only runs while this tab is
    // open. The payer lease in the vault keeps two tabs from paying the
    // same match twice.
    if (!coinpayAutopayWatcher && host) {
        coinpayAutopayWatcher = new CoinpayAutopayWatcher({
            vault,
            sdkRegistry,
            chainRegistry,
            getSigner: (walletId) => (signerPool ? signerPool.get(walletId) : null),
            getSettings: async () => {
                const flowsNs = await getFlows();
                return flowsNs.getSettings(vault);
            },
            reservationLedger: host.reservationLedger,
            notify,
            shellKind: 'web',
            // Shared with the locked session so a lock or unlock hands the
            // payer lease over instead of waiting it out.
            instanceId: lockedAutopay.instanceId,
            logger: console,
        });
        coinpayAutopayWatcher.seedAttempted?.(lockedAutopay.takeHandoff());
        coinpayAutopayWatcher.start();
        coinpayAutopayWatcher.refresh().catch(() => { /* WS triggers are best-effort */ });
    }
}

function stopNotifications() {
    if (cancelNotificationStart) {
        cancelNotificationStart();
        cancelNotificationStart = null;
    }
    if (notificationService) {
        try { notificationService.stop(); } catch (_err) { /* best-effort */ }
        notificationService = null;
    }
    if (priceAlertWatcher) {
        try { priceAlertWatcher.stop(); } catch (_err) { /* best-effort */ }
        priceAlertWatcher = null;
    }
    if (governancePollWatcher) {
        try { governancePollWatcher.stop(); } catch (_err) { /* best-effort */ }
        governancePollWatcher = null;
    }
    if (deadlineWatcher) {
        try { deadlineWatcher.stop(); } catch (_err) { /* best-effort */ }
        deadlineWatcher = null;
    }
    if (dispenserEscrowWatcher) {
        try { dispenserEscrowWatcher.stop(); } catch (_err) { /* best-effort */ }
        dispenserEscrowWatcher = null;
    }
    if (coinpayAutopayWatcher) {
        try { coinpayAutopayWatcher.stop(); } catch (_err) { /* best-effort */ }
        coinpayAutopayWatcher = null;
    }
}

/**
 * Classify the current wallet-session state. Matches the extension's
 * `session.status` response shape so route code can be shared verbatim.
 *
 * @returns {Promise<{ hasWallet: boolean, hasSession: boolean, state: 'no-wallet' | 'locked' | 'unlocked' }>}
 */
export async function getSessionStatus() {
    // Boot hook for the native shells (S2). This is the first thing
    // the app awaits, and it runs again on every refresh, which is what keeps
    // the biometric enrollment flag honest after the user enrolls, disables,
    // or re-registers a fingerprint in system settings. No-op in a browser.
    try {
        // First, so the unlock and onboarding derivations run natively.
        installNativeKdfProvider();
        // The iPhone WebView cannot read QR codes; its shell scans natively.
        installNativeQrScanner();
        if (!installNativeWipeHook({ afterWipe: sealPageBroadcastQueue })) installPageWipeSeal();
        installNativeScreenGuard();
        await installNativeBiometricProvider();
        // SSC-7, and the await is load-bearing rather than tidy: the lockout
        // ladder, the duress passphrase and the panic freeze are all read
        // SYNCHRONOUSLY by the Locked screen, so mounting before this
        // resolves answers "no lockout, no duress, no freeze" - the
        // permissive answer to all three.
        await installNativeGuardPersistence();
        // §6 / D4. Asks the native shell which lane installed this
        // build and installs the update-notice provider ONLY for a direct
        // APK. A browser, the extension, the desktop app, an iOS build and a
        // Play install all answer "not this lane" and get no provider, which
        // is what keeps an in-app update prompt out of every store build.
        await installDirectUpdateProvider();
    } catch (_err) {
        // A provider that cannot install must not stop the wallet from
        // opening: the password form is the path that always works.
    }
    // Browser only: ask for the persistent storage bucket so the vault is
    // not best-effort data the browser may evict. Not awaited: Firefox
    // answers with a prompt, and the session status must not wait on it.
    try {
        if (!usingNativeVault()) void requestPersistentStorage();
    } catch (_err) {
        // A native shell whose plugin never registered throws here; the
        // storage backend below raises the same VaultUnavailableError on
        // purpose, so nothing is lost by ignoring it at this point.
    }
    const storage = createStorageBackend();
    // A throw here is deliberate and must NOT be caught into a default. On a
    // native shell `load()` distinguishes "no wallet" from "locked keystore"
    // and "unreadable blob"; App.jsx renders the rejection as an error state,
    // which is the whole point. Swallowing it would report no-wallet and
    // offer to create one over the top of the vault that is still there.
    const blob = await storage.load();
    if (blob === null && !usingNativeVault()) {
        // The browser split: the blob lives in IndexedDB, the kdfParams meta
        // in localStorage, and only the create/import lanes write them (blob
        // first, meta second), so meta with no blob is never a half-finished
        // create. It means a wallet was set up on this origin and the
        // IndexedDB side has since been removed from outside the app (an
        // eviction, a clear-on-exit, a cleaner). Reported 2026-09-16 by two
        // users as "it asked for my recovery phrase again": the silent
        // no-wallet answer put them on the create screen with no hint that
        // the browser, not the wallet, had done it. Throwing here routes them
        // to the VaultUnavailable screen for `evicted` instead.
        let meta = null;
        try {
            meta = /** @type {any} */ (await createMetaBackend().load());
        } catch (_err) {
            // Unreadable meta says nothing either way; fall through to the
            // factual no-wallet answer rather than inventing an eviction.
        }
        if (meta && meta.kdfParams) throw new VaultEvictedError();
    }
    if (blob === null && usingNativeVault()) {
        // On a phone the blob and the meta both live in the shell's vault,
        // which only the wallet writes, and the wipe clears them one call at
        // a time. Meta left behind with no blob is that wipe stopped part
        // way: onboarding would refuse every create and import over it, so
        // the incomplete-wallet screen offers the reset that finishes it.
        if (await createMetaBackend().load()) throw new VaultIncompleteError();
    }
    const hasWallet = blob !== null;
    const hasSession = host !== null;
    return {
        hasWallet,
        hasSession,
        state: !hasWallet ? 'no-wallet' : hasSession ? 'unlocked' : 'locked',
    };
}

export class InvalidPasswordError extends Error {
    constructor() {
        super('Incorrect password.');
        this.name = 'InvalidPasswordError';
    }
}

export class NoVaultError extends Error {
    constructor() {
        super('No wallet exists to unlock.');
        this.name = 'NoVaultError';
    }
}

export class VaultInUseError extends Error {
    constructor() {
        super('This wallet is already open in another tab. Lock or close that tab, then try again.');
        this.name = 'VaultInUseError';
    }
}

export class VaultCoordinationUnavailableError extends Error {
    constructor() {
        super('This browser cannot safely coordinate wallet writes across tabs. Update the browser and try again.');
        this.name = 'VaultCoordinationUnavailableError';
    }
}

/**
 * Claim the browser vault for the lifetime of the unlocked session.
 * Returns the newly acquired lease, or null when this page already owns it
 * or when running outside a browser. Native shells have only one WebView and
 * use their native vault backend, so they do not need a browser lease.
 *
 * @returns {Promise<{ release: () => Promise<void> } | null>}
 */
async function acquireWebVaultLease() {
    return webVaultLeaseCoordinator.acquire();
}

/** @param {{ release: () => Promise<void> } | null} [lease] */
async function releaseWebVaultLease(lease) {
    await webVaultLeaseCoordinator.release(lease);
}

export const __webVaultLeaseHarnessForTests = {
    acquire: acquireWebVaultLease,
    release: releaseWebVaultLease,
    queueStore: sharedBroadcastQueueStore,
    state: webVaultLeaseCoordinator.state,
};

export function __createWebVaultMultiTabHarnessForTests() {
    const copy = (value) => JSON.parse(JSON.stringify(value));
    let stored = { queues: {}, settlements: [] };
    let lockHeld = false;
    const lockManager = {
        async request(name, _options, callback) {
            if (lockHeld) return callback(null);
            lockHeld = true;
            try {
                return await callback({ name });
            } finally {
                lockHeld = false;
            }
        },
    };

    function createTab() {
        let cachedSettlements = [];
        const storage = {
            async load() {
                const snapshot = copy(stored);
                cachedSettlements = snapshot.settlements;
                return snapshot.queues;
            },
            async loadSettlements() {
                return copy(cachedSettlements);
            },
            async save(queues) {
                stored = { queues: copy(queues), settlements: copy(cachedSettlements) };
            },
            async saveSettlements(settlements) {
                cachedSettlements = copy(settlements);
                stored = { queues: copy(stored.queues), settlements: copy(cachedSettlements) };
            },
            async clear() {
                cachedSettlements = [];
                stored = { queues: {}, settlements: [] };
            },
        };
        const store = createBroadcastQueueStore({ storage, prunedLedger: null });
        let coordinator;
        store.inFlight = new WebBroadcastClaims(
            store.inFlight,
            () => coordinator.finishDeferredRelease(),
        );
        const queue = createBroadcastQueueEngine({
            store,
            importedAddressIdsFor: async () => new Set(),
            discardQueuedBroadcast: async () => {},
        });
        coordinator = createWebVaultLeaseCoordinator({
            getLockManager: () => lockManager,
            getQueueStore: () => store,
            isNativeVault: () => false,
            isBrowserRuntime: () => true,
        });
        let activeLease = null;
        return {
            async acquire() {
                activeLease = await coordinator.acquire();
                await queue.ensureQueueLoaded();
            },
            async release() {
                await coordinator.release(activeLease);
                activeLease = null;
            },
            async enqueue(walletId, entry) {
                await queue.ensureQueueLoaded();
                const queued = queue.pushQueueEntry(walletId, entry);
                await queue.persistQueue();
                return copy(queued);
            },
            async discard(walletId, entryId) {
                await queue.ensureQueueLoaded();
                const entries = queue.getQueue(walletId);
                const index = entries.findIndex((entry) => entry.id === entryId);
                if (index >= 0) entries.splice(index, 1);
                await queue.persistQueue();
            },
            async list(walletId) {
                await queue.ensureQueueLoaded();
                return copy(queue.getQueue(walletId));
            },
            beginBroadcast(claim) {
                store.inFlight.add(claim);
            },
            async finishBroadcast(claim) {
                store.inFlight.delete(claim);
                await coordinator.whenReleased();
            },
            failureHook: (walletId) => queue.enqueueOnBroadcastFailure(walletId),
            recordOwed(walletId, pendingTxId) {
                queue.recordOwedSettlement(walletId, pendingTxId, 'patch', { status: 'broadcast' });
            },
            dispatch: (type, run) => runRouteHoldingLease(store, type, run),
            whenReleased: () => coordinator.whenReleased(),
            state: coordinator.state,
            bootedAt: () => store.bootedAt,
            restoreFromVault: (vaultArg, chainRegistryArg, walletId) => (
                queue.restoreQueueFromVault(vaultArg, chainRegistryArg, walletId)
            ),
        };
    }

    return {
        createTab,
        seed(queues, settlements = []) {
            stored = { queues: copy(queues), settlements: copy(settlements) };
        },
        stored: () => copy(stored),
    };
}

/**
 * Undo what a failed create / import / restore put into module state, and
 * close the vault it built: Vault keeps its own copy of the master key, and
 * only `close()` zeros it.
 *
 * @param {{ openedVault: any, ownPool: any, ownHost: any }} owned
 */
function tearDownFailedOnboarding({ openedVault, ownPool, ownHost }) {
    if (ownHost && host === ownHost) {
        stopNotifications();
        host = null;
    }
    if (ownPool && signerPool === ownPool) {
        try { ownPool.lockAll(); } catch (_lockErr) { /* best-effort */ }
        signerPool = null;
    }
    if (!openedVault) return;
    if (vault === openedVault) vault = null;
    try { openedVault.close(); } catch (_closeErr) { /* best-effort */ }
}

/**
 * Remove the encrypted blob and kdfParams a failed create / import / restore
 * left behind. These lanes write the blob once, at their commit, and the
 * kdfParams right after it; a refused kdfParams save (or any failure once the
 * blob is down) leaves a blob with no kdfParams, and a native save that
 * reports failure after landing leaves kdfParams with no blob. Either way
 * unlock answers "no wallet" and every onboarding lane answers "a wallet
 * already exists", so the half-written wallet could neither be opened nor
 * replaced. The caller passes the backends only after `assertFreshVault`
 * proved the device held neither, so this never discards a wallet that was
 * there before. A clear that fails too is left for the original error to
 * report.
 *
 * @param {{ clear: () => Promise<void> } | null} ownStorage
 * @param {{ clear?: () => Promise<void> }} meta
 * @param {unknown} err  A conflict means another create on this page stored its
 *   vault first, so the stored blob is that wallet and stays.
 */
async function discardPartialVault(ownStorage, meta, err) {
    if (!ownStorage) return;
    if (err instanceof VaultConflictError) return;
    for (const backend of [ownStorage, meta]) {
        try {
            if (typeof backend?.clear === 'function') await backend.clear();
        } catch (_clearErr) {
            // The failure being reported is the first one.
        }
    }
}

/**
 * Create a fresh BIP39 wallet. Generates kdfParams, derives the master
 * key from `password`, opens a blank Vault, runs the core `createWallet`
 * flow, persists kdfParams to the meta slot, and leaves the host live
 * so the app transitions to `unlocked` on the next `getSessionStatus`.
 *
 * @param {{ password: string, name?: string, strengthBits?: 128 | 160 | 192 | 224 | 256, bip39Passphrase?: string, activeChainIds?: string[] }} req
 * @returns {Promise<{ mnemonic: string, walletName: string }>}
 */
export async function createWalletLocal(req) {
    const password = req?.password;
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('wallet.create: password is required');
    }
    const {
        name = 'Main Wallet',
        strengthBits = 128,
        bip39Passphrase = '',
        activeChainIds = DEFAULT_ACTIVE_CHAIN_IDS,
        walletMode,
    } = req;

    const meta = createMetaBackend();
    // A new vault ends any locked auto pay session on the old one.
    await lockedAutopay.end('wallet-switch');
    const lease = await acquireWebVaultLease();
    let masterKey = null;
    let sessionStarted = false;
    // What THIS call put into module state, so a failure tears down only that.
    let openedVault = null;
    let ownPool = null;
    let ownHost = null;
    // The blob backend this call may have written to; set once the vault is known empty.
    let ownStorage = null;
    try {
        await assertFreshVault({ metaBackend: meta, storageBackend: createStorageBackend() });
        const kdfParams = makeFreshKdfParams();
        masterKey = await deriveMasterKeyAsync(password, kdfParams);
        const storage = createStorageBackend();
        ownStorage = storage;
        // Writes stay in memory until the commit below: a reload, crash or closed
        // tab part-way through leaves nothing on the device instead of a blob
        // with no kdf params that no screen can open or replace.
        const v = new Vault({ backend: storage, masterKey, autoSave: false, settingsMigrationCtx: legacySettingsMigrationCtx() });
        openedVault = v;
        await v.open();  // blank document
        const flowsNs = await getFlows();
        const result = await flowsNs.createWallet({
            password,
            vault: v,
            chainRegistry,
            sdkRegistry,
            activeChainIds,
            name,
            strengthBits,
            bip39Passphrase,
            kdfParams,
            // Same password, same params: the wallet seal reuses the vault
            // key instead of paying a second Argon2id round.
            masterKey,
            walletMode,
        });
        vault = v;
        await sdkBound();
        signerPool = new SignerPool();
        ownPool = signerPool;
        await signerPool.populate({
            vault,
            password,
            bip39Passphrase,
            chainRegistry,
            sdkRegistry,
            masterKey,
            masterKeyKdfParams: kdfParams,
        });
        host = createBackgroundHost({
            vault,
            chainRegistry,
            sdkRegistry,
            signerPool,
            approvals: inAppApprovals,
            fileBlobs: null,
            resolveFileRef: createFileRefResolver(),
            getDiagnosticContext: webDiagnosticContext,
            broadcastQueueStore: sharedBroadcastQueueStore(),
            vaultKeyring: webVaultKeyring(),
            loadAmountRules: loadWebAmountRules,
            onSdkEndpointsChanged: refreshNotificationSockets,
        });
        ownHost = host;
        startNotifications();
        // Commit: one blob write, then the kdf params that make it openable.
        await v.save();
        v.setAutoSave(true);
        await meta.save({ kdfParams });
        sessionStarted = true;
        startWebPhraseRecoveryReconcile(v, meta, masterKey, password);
        return { mnemonic: result.mnemonic, walletName: result.wallet.name };
    } catch (err) {
        if (!sessionStarted) {
            tearDownFailedOnboarding({ openedVault, ownPool, ownHost });
            await discardPartialVault(ownStorage, meta, err);
        }
        throw err;
    } finally {
        if (masterKey) masterKey.fill(0);
        if (lease && !sessionStarted) await releaseWebVaultLease(lease);
    }
}

/**
 * Import a pre-existing mnemonic or a single WIF private key. Same persistence
 * path as `createWalletLocal`: fresh kdfParams, open vault, run the matching
 * core import flow, save meta.
 *
 * @param {{ password: string, mnemonic?: string, wif?: string, chainId?: string, name?: string, bip39Passphrase?: string, activeChainIds?: string[] }} req
 * @returns {Promise<{ format: 'bip39' | 'freewallet-bip39' | 'counterwallet-legacy' | 'wif-only', walletName: string, walletId: string, labelSyncToken: string | null }>}
 */
export async function importMnemonicLocal(req) {
    const password = req?.password;
    const mnemonic = req?.mnemonic;
    const wif = req?.wif;
    const importingWif = typeof wif === 'string' && wif.trim().length > 0;
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('wallet.import: password is required');
    }
    if (!importingWif && (typeof mnemonic !== 'string' || mnemonic.trim().length === 0)) {
        throw new Error('wallet.import: recovery phrase or WIF private key is required');
    }
    const {
        name = 'Imported Wallet',
        bip39Passphrase = '',
        activeChainIds = DEFAULT_ACTIVE_CHAIN_IDS,
        origin,
        format,
        chainId,
        addressType,
        activeNetwork,
        walletMode,
    } = req;
    if (importingWif && (typeof chainId !== 'string' || chainId.length === 0)) {
        throw new Error('wallet.import: chainId is required for a WIF private key');
    }

    const meta = createMetaBackend();

    // Reject an unusable phrase BEFORE deriving the master key. Argon2id
    // is synchronous and pegs the main thread for seconds, and the vault
    // open behind it costs more still - so a single typo on the recovery
    // screen used to freeze the UI before it could say "that phrase is
    // not valid". The format check is microseconds and importMnemonic
    // re-validates anyway, so this is a fast path, not a second gate.
    const flowsNs = await getFlows();
    if (!importingWif && !flowsNs.detectMnemonicFormat(flowsNs.normalizeMnemonic(mnemonic))) {
        throw new Error(
            'That recovery phrase is not valid. Check for typos, missing words, or a phrase from a different wallet.',
        );
    }

    // A new vault ends any locked auto pay session on the old one.
    await lockedAutopay.end('wallet-switch');
    const lease = await acquireWebVaultLease();
    let masterKey = null;
    let sessionStarted = false;
    // What THIS call put into module state, so a failure tears down only that.
    let openedVault = null;
    let ownPool = null;
    let ownHost = null;
    // The blob backend this call may have written to; set once the vault is known empty.
    let ownStorage = null;
    try {
        await assertFreshVault({ metaBackend: meta, storageBackend: createStorageBackend() });
        const kdfParams = makeFreshKdfParams();
        masterKey = await deriveMasterKeyAsync(password, kdfParams);
        const storage = createStorageBackend();
        ownStorage = storage;
        // Writes stay in memory until the commit below: a reload, crash or closed
        // tab part-way through leaves nothing on the device instead of a blob
        // with no kdf params that no screen can open or replace.
        const v = new Vault({ backend: storage, masterKey, autoSave: false, settingsMigrationCtx: legacySettingsMigrationCtx() });
        openedVault = v;
        await v.open();
        await sdkBound();
        const result = importingWif
            ? await flowsNs.importSingleWif({
                password,
                wif: wif.trim(),
                chainId,
                addressType,
                vault: v,
                chainRegistry,
                sdkRegistry,
                name,
                kdfParams,
                walletMode,
            })
            : await flowsNs.importMnemonic({
                password,
                mnemonic,
                vault: v,
                chainRegistry,
                sdkRegistry,
                activeChainIds,
                name,
                bip39Passphrase,
                origin,
                // The caller's pin, so a phrase both wordlists accept is not read as the other format.
                format,
                kdfParams,
                // Same password, same params: the wallet seal reuses the vault
                // key instead of paying a second Argon2id round.
                masterKey,
                // The network the caller asked to land on (demo mode asks for
                // mainnet). Undefined keeps the flow's own inference from the
                // first chain id.
                activeNetwork,
                walletMode,
            });
        vault = v;
        await sdkBound();
        signerPool = new SignerPool();
        ownPool = signerPool;
        await signerPool.populate({
            vault,
            password,
            bip39Passphrase,
            chainRegistry,
            sdkRegistry,
            masterKey,
            masterKeyKdfParams: kdfParams,
        });
        host = createBackgroundHost({
            vault,
            chainRegistry,
            sdkRegistry,
            signerPool,
            approvals: inAppApprovals,
            fileBlobs: null,
            resolveFileRef: createFileRefResolver(),
            getDiagnosticContext: webDiagnosticContext,
            broadcastQueueStore: sharedBroadcastQueueStore(),
            vaultKeyring: webVaultKeyring(),
            loadAmountRules: loadWebAmountRules,
            onSdkEndpointsChanged: refreshNotificationSockets,
        });
        ownHost = host;
        startNotifications();
        // Commit: one blob write, then the kdf params that make it openable.
        await v.save();
        v.setAutoSave(true);
        await meta.save({ kdfParams });
        sessionStarted = true;
        startWebPhraseRecoveryReconcile(v, meta, masterKey, password);
        // §19.5.2 restore half: bring back the labels + contacts this seed
        // published earlier. Runs after sdkBound() so the explorer endpoints
        // are resolved, and after the wallet is fully persisted so a dead
        // explorer can only cost the restore, never the import.
        const labelSyncToken = importingWif || origin === 'created'
            ? null
            : startLabelSyncRestoreTask({
                walletId: result.wallet.id,
                run: () => restoreLabelSyncBestEffort({
                    flowsNs,
                    vault: v,
                    walletId: result.wallet.id,
                    password,
                    bip39Passphrase,
                    chainIds: typeof flowsNs.labelSyncSearchChainIds === 'function'
                        ? flowsNs.labelSyncSearchChainIds(chainRegistry, activeChainIds)
                        : activeChainIds,
                }),
            });
        // `walletId` rides along because the fresh-install caller may need to
        // keep working with the wallet it just made: the pairing lane
        // imports the shared phrase here and then asks the host to derive that
        // wallet's pairing payload, which is addressed BY id. Without it the
        // lane imported the phrase and then dead-ended on "the shell returned
        // no wallet id" - a hard stop after the wallet already existed.
        return {
            format: result.format ?? result.wallet.format,
            walletName: result.wallet.name,
            walletId: result.wallet.id,
            labelSyncToken,
        };
    } catch (err) {
        if (!sessionStarted) {
            tearDownFailedOnboarding({ openedVault, ownPool, ownHost });
            await discardPartialVault(ownStorage, meta, err);
        }
        throw err;
    } finally {
        if (masterKey) masterKey.fill(0);
        if (lease && !sessionStarted) await releaseWebVaultLease(lease);
    }
}

/**
 * Run the §19.5.2 restore without letting it fail the import around it.
 * The flow already swallows explorer errors per chain; this guard covers
 * the rest (a vault write refused, a wallet record the flow cannot open)
 * and turns it into a `null` result the import screen reads as "nothing
 * restored" rather than "the import failed".
 *
 * @param {{ flowsNs: any, vault: any, walletId: string, password: string, bip39Passphrase: string, chainIds: string[] }} opts
 */
async function restoreLabelSyncBestEffort({
    flowsNs, vault: v, walletId, password, bip39Passphrase, chainIds,
}) {
    if (typeof flowsNs?.restoreLabelSyncAfterImport !== 'function') return null;
    try {
        return await flowsNs.restoreLabelSyncAfterImport({
            vault: v,
            walletId,
            password,
            bip39Passphrase,
            chainIds,
            sdkRegistry,
        });
    } catch (err) {
        console.error('[xchain-wallet/web] label-sync restore skipped:', err);
        return null;
    }
}

/**
 * Restore an encrypted §19.4 backup onto a FRESH install.
 *
 * Web twin of the extension/desktop pre-host `wallet.importBackup.fresh`.
 * `importBackupRequest` goes through the in-page host, and on a device with no
 * wallet there is no host yet - so the restore lane had nothing to talk to.
 * This creates the vault under the new device password first, then runs the
 * same core merge.
 *
 * Three secrets, three different things: `password` is what this
 * browser will unlock with from now on, `backupPassword` opens the file, and
 * `walletPassword` opens the backed-up wallet's own seal. The user may pick a
 * genuinely new `password` because `importBackupFile` re-keys the restored
 * seal onto it.
 *
 * `writes` and `skipped` are `importBackupFile`'s per-COLLECTION records, not
 * totals: the same `ImportBackupFileResult` shape core returns.
 *
 * @param {{ password: string, backupPassword: string, walletPassword: string, fileContent?: string, pointer?: object }} req
 * @returns {Promise<{ walletId: string, walletName?: string, writes?: { wallets: number, accounts: number, addresses: number, contacts: number, connectedSites: number, pendingTxs: number, settings: boolean }, skipped?: { wallets: number, accounts: number, addresses: number, contacts: number, connectedSites: number, pendingTxs: number, settings: boolean }, rekeyed: boolean }>}
 *   The same five fields `handleWalletImportBackup` resolves on the other two
 *   shells, so a screen rendering the per-record merge counts reads one shape
 *   everywhere.
 */
export async function importBackupLocal(req) {
    const password = req?.password;
    const backupPassword = req?.backupPassword;
    const walletPassword = req?.walletPassword;
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('wallet.importBackup: password is required (the password this device will unlock with)');
    }
    if (typeof backupPassword !== 'string' || backupPassword.length === 0) {
        throw new Error('wallet.importBackup: backupPassword is required (it opens the backup file)');
    }
    if (typeof walletPassword !== 'string' || walletPassword.length === 0) {
        throw new Error("wallet.importBackup: walletPassword is required (it opens the backed-up wallet's seed)");
    }
    const hasContent = typeof req.fileContent === 'string' && req.fileContent.trim().length > 0;
    const hasPointer = req.pointer != null;
    if (!hasContent && !hasPointer) {
        throw new Error('wallet.importBackup: fileContent or pointer is required');
    }

    const meta = createMetaBackend();
    // A new vault ends any locked auto pay session on the old one.
    await lockedAutopay.end('wallet-switch');
    const lease = await acquireWebVaultLease();
    let masterKey = null;
    // This call's own copy of the key the restored wallet is now sealed under.
    let deviceKey = null;
    let deviceKdfParams = null;
    let sessionStarted = false;
    // What THIS call put into module state, so a failure tears down only that.
    let openedVault = null;
    let ownPool = null;
    let ownHost = null;
    // The blob backend this call may have written to; set once the vault is known empty.
    let ownStorage = null;
    try {
        await assertFreshVault({ metaBackend: meta, storageBackend: createStorageBackend() });
        const flowsNs = await getFlows();
        const kdfParams = makeFreshKdfParams();
        masterKey = await deriveMasterKeyAsync(password, kdfParams);
        const storage = createStorageBackend();
        ownStorage = storage;
        // Writes stay in memory until the commit below: a reload, crash or closed
        // tab part-way through leaves nothing on the device instead of a blob
        // with no kdf params that no screen can open or replace.
        const v = new Vault({ backend: storage, masterKey, autoSave: false, settingsMigrationCtx: legacySettingsMigrationCtx() });
        openedVault = v;
        await v.open();
        const common = {
            vault: v,
            password: backupPassword,
            walletPassword,
            devicePassword: password,
            mode: 'fresh',
            chainRegistry,
            // Core zeroes the lent buffer when this returns, so keep a copy;
            // the finally below zeroes it whether or not the restore succeeds.
            onDeviceKey: (key, params) => {
                if (deviceKey) deviceKey.fill(0);
                deviceKey = key.slice();
                deviceKdfParams = params;
            },
        };
        // Nothing is persisted or unlocked until the merge has actually
        // succeeded: a wrong wallet password leaves the install fresh and
        // retryable rather than half-onboarded.
        const result = hasPointer
            ? await flowsNs.restoreFromBackupPointer({
                ...common,
                pointer: req.pointer,
                resolveBackupContent: resolveBackupPointerContent,
            })
            : await flowsNs.importBackupFile({ ...common, fileContent: req.fileContent });
        vault = v;
        await sdkBound();
        signerPool = new SignerPool();
        ownPool = signerPool;
        // The restored seal now opens under `password`, which is exactly why
        // the re-key had to happen first: populate would otherwise skip the
        // wallet silently and the user would meet it at their first spend.
        await signerPool.populate({
            vault,
            password,
            chainRegistry,
            sdkRegistry,
            // The re-key's own key: same password, same params as the restored
            // seal, so the wallet skips a second Argon2id round. The vault key
            // serves only when nothing was re-sealed (no key material to pool).
            masterKey: deviceKey ?? masterKey,
            masterKeyKdfParams: deviceKey ? deviceKdfParams : kdfParams,
        });
        host = createBackgroundHost({
            vault,
            chainRegistry,
            sdkRegistry,
            signerPool,
            approvals: inAppApprovals,
            fileBlobs: null,
            resolveFileRef: createFileRefResolver(),
            getDiagnosticContext: webDiagnosticContext,
            broadcastQueueStore: sharedBroadcastQueueStore(),
            vaultKeyring: webVaultKeyring(),
            loadAmountRules: loadWebAmountRules,
            onSdkEndpointsChanged: refreshNotificationSockets,
        });
        ownHost = host;
        startNotifications();
        // Commit: one blob write, then the kdf params that make it openable.
        await v.save();
        v.setAutoSave(true);
        await meta.save({ kdfParams });
        sessionStarted = true;
        // The restored wallet was re-sealed under its own fresh params; its key
        // is already in hand, so the record needs no second derivation.
        startWebPhraseRecoveryReconcile(v, meta, masterKey, password,
            deviceKey && result.walletId ? new Map([[result.walletId, deviceKey]]) : undefined);
        return {
            walletId: result.walletId,
            walletName: result.payload?.wallet?.name,
            writes: result.writes,
            skipped: result.skipped,
            rekeyed: result.rekeyed,
        };
    } catch (err) {
        if (!sessionStarted) {
            tearDownFailedOnboarding({ openedVault, ownPool, ownHost });
            await discardPartialVault(ownStorage, meta, err);
        }
        throw err;
    } finally {
        if (masterKey) masterKey.fill(0);
        if (deviceKey) deviceKey.fill(0);
        if (lease && !sessionStarted) await releaseWebVaultLease(lease);
    }
}

/**
 * Fresh install whose first wallet is a hardware wallet. Web twin of the
 * extension/desktop pre-host `wallet.create.hardware`: the same persistence
 * path as `createWalletLocal`, with `addHardwareWallet` in place of the seed
 * flow. Nothing is pooled (the keys stay on the device); the pool is still
 * built so a software wallet added later in the current session can join it.
 *
 * @param {{ password: string, name?: string, device: object, accounts: object[] }} req
 * @returns {Promise<{ walletId: string, walletName: string, signer: object | null, accounts: object[], addresses: object[] }>}
 */
export async function createHardwareWalletLocal(req) {
    const password = req?.password;
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('wallet.create.hardware: password is required');
    }
    const input = hardwareWalletInput(req);
    const meta = createMetaBackend();
    // A new vault ends any locked auto pay session on the old one.
    await lockedAutopay.end('wallet-switch');
    const lease = await acquireWebVaultLease();
    let masterKey = null;
    let sessionStarted = false;
    // What THIS call put into module state, so a failure tears down only that.
    let openedVault = null;
    let ownPool = null;
    let ownHost = null;
    // The blob backend this call may have written to; set once the vault is known empty.
    let ownStorage = null;
    try {
        await assertFreshVault({ metaBackend: meta, storageBackend: createStorageBackend() });
        const kdfParams = makeFreshKdfParams();
        masterKey = await deriveMasterKeyAsync(password, kdfParams);
        const storage = createStorageBackend();
        ownStorage = storage;
        // Writes stay in memory until the commit below, as createWalletLocal.
        const v = new Vault({ backend: storage, masterKey, autoSave: false, settingsMigrationCtx: legacySettingsMigrationCtx() });
        openedVault = v;
        await v.open();
        await seedHardwareSettings(v, chainRegistry, input.accounts);
        const result = await addHardwareWallet({ ...input, vault: v, chainRegistry });
        vault = v;
        await sdkBound();
        signerPool = new SignerPool();
        ownPool = signerPool;
        host = createBackgroundHost({
            vault,
            chainRegistry,
            sdkRegistry,
            signerPool,
            approvals: inAppApprovals,
            getDiagnosticContext: webDiagnosticContext,
            broadcastQueueStore: sharedBroadcastQueueStore(),
            vaultKeyring: webVaultKeyring(),
            loadAmountRules: loadWebAmountRules,
            onSdkEndpointsChanged: refreshNotificationSockets,
        });
        ownHost = host;
        startNotifications();
        // Commit: one blob write, then the kdf params that make it openable.
        await v.save();
        v.setAutoSave(true);
        await meta.save({ kdfParams });
        sessionStarted = true;
        startWebPhraseRecoveryReconcile(v, meta, masterKey, password);
        return hardwareWalletResult(result);
    } catch (err) {
        if (!sessionStarted) {
            tearDownFailedOnboarding({ openedVault, ownPool, ownHost });
            await discardPartialVault(ownStorage, meta, err);
        }
        throw err;
    } finally {
        if (masterKey) masterKey.fill(0);
        if (lease && !sessionStarted) await releaseWebVaultLease(lease);
    }
}

/**
 * `wallet.hardware.balances` for the web shell, with or without an open
 * vault: the connect flow's accounts step runs before the vault exists on a
 * fresh install. Same reader as the extension/desktop pre-host lane; an open
 * vault's settings keep the price-data switch.
 *
 * @param {{ items: Array<{ chainId: string, address: string }> }} req
 */
export async function hardwareBalancesLocal(req) {
    await sdkBound();
    return handleHardwareWalletBalances(req, {
        chainRegistry,
        sdkRegistry,
        readSettings: () => (vault ? vault.settings.get() : null),
    });
}

/**
 * `wallet.addresses.usage` for the web shell, with or without an open vault.
 *
 * @param {{ items: Array<{ chainId: string, address: string }> }} req
 */
export async function addressUsageLocal(req) {
    await sdkBound();
    return handleAddressUsage(req, { sdkRegistry });
}

/** Lazy-load the flows namespace so tests that don't touch onboarding
 * don't pay the cost of pulling every flow + BIP39 wordlist at module
 * init. */
let _flowsCache = null;
async function getFlows() {
    if (_flowsCache) return _flowsCache;
    const mod = await import('@xchain-wallet/core');
    _flowsCache = mod.flows;
    return _flowsCache;
}

// Meta with no blob, named the way getSessionStatus names it: evicted by the
// browser on the web lane, an incomplete install on a native shell.
function missingBlobError() {
    return usingNativeVault() ? new VaultIncompleteError() : new VaultEvictedError();
}

/**
 * Derive the master key from `password`, open the encrypted vault,
 * and build the MessageHost in-page.
 *
 * @param {{ password: string, bip39Passphrase?: string }} req   `bip39Passphrase` is the
 *   §15.6 25th word; supplied, it unlocks every passphrase-enabled wallet into the pool
 *   and is checked against each one's stored addresses (a wrong one is refused, not
 *   silently accepted as a different seed)
 * @returns {Promise<{ unlocked: true, passphraseCaptureNeeded: Array<{ id: string, name: string }>, poolUnavailable?: true }>}
 *   `passphraseCaptureNeeded` lists the legacy wallets the password opened but that hold no
 *   stored passphrase yet; the unlock screen asks for each one's 25th word once and sends it
 *   to `wallet.passphrase.capture` (§3.4). `poolUnavailable` is set when the signer pool
 *   failed to populate, so that empty list means "unknown", not "nothing to capture"
 */
export async function unlockWalletLocal(req) {
    const password = req?.password;
    if (typeof password !== 'string' || password.length === 0) {
        throw new Error('wallet.unlock: password is required');
    }
    const bip39Passphrase = typeof req?.bip39Passphrase === 'string' ? req.bip39Passphrase : '';
    const meta = /** @type {any} */ (await createMetaBackend().load());
    if (!meta || !meta.kdfParams) {
        throw new NoVaultError();
    }
    // Meta with no blob opens with nothing to decrypt, so any password would
    // pass. Refused before locked auto pay ends or the lease is taken, with
    // the error the status reader gives the same state.
    if (!(await createStorageBackend().load())) throw missingBlobError();

    // NO host-side pre-KDF throttle on this lane, by omission of a store
    // rather than by an in-page equivalent. The extension and desktop pass
    // `unlockThrottleStore` into `handleWalletUnlock`, which refuses a
    // locked-out attempt before Argon2id runs; this shell has none, so the §26
    // ladder here is the Locked screen's own (core `lockoutTracking`, persisted
    // on the native shells by `installNativeGuardPersistence`). That gate is
    // UI-level: a caller reaching this function directly is not counted, and
    // every attempt costs a full KDF.
    //
    // PC-16 Phase B: an unlock ends locked auto pay first, so its vault is
    // closed before this one opens. The session held the page's lease, which
    // this unlock now inherits (acquire answers null for an owned lease).
    const autopayEnded = await lockedAutopay.end('unlock');
    const lease = await acquireWebVaultLease();
    let masterKey = null;
    let sessionStarted = false;
    // What THIS call put into module state, so a failure tears down only that.
    let openedVault = null;
    let ownPool = null;
    let ownHost = null;
    try {
        masterKey = await deriveMasterKeyAsync(password, meta.kdfParams);
        const storage = createStorageBackend();
        const v = new Vault({ backend: storage, masterKey, settingsMigrationCtx: legacySettingsMigrationCtx() });
        try {
            // Required again here: the blob can go during the derive.
            await v.open({ requireExisting: true });
        } catch (err) {
            if (isAeadAuthFailure(err)) throw new InvalidPasswordError();
            if (/** @type {any} */ (err)?.name === 'VaultIncompleteError') throw missingBlobError();
            throw err;
        }
        vault = v;
        openedVault = v;

        // Populate the SignerPool while the password is in scope so
        // subsequent HD-derive ops (account.create, receive.getAddress
        // for software signers) reuse pre-unlocked signers without
        // re-prompting. Pool is cleared in lockWalletLocal.
        await sdkBound();
        signerPool = new SignerPool();
        ownPool = signerPool;
        // Best-effort, as in the shared handleWalletUnlock: a populate
        // failure must not block an unlock whose password was right. The
        // pool keeps whatever it did unlock, the per-op password prompt
        // covers the rest, and the reply says `poolUnavailable` so an empty
        // capture list is not read as "nothing to capture".
        let pooled = null;
        try {
            pooled = await signerPool.populate({
                vault,
                password,
                bip39Passphrase,
                chainRegistry,
                sdkRegistry,
                // A wallet sealed under the vault's own params (the onboarding
                // wallet) opens with this key instead of a second Argon2id
                // round; the pool never keeps it, and the finally below zeroes it.
                masterKey,
                masterKeyKdfParams: meta.kdfParams,
            });
        } catch (_err) { /* best-effort, see above */ }
        // A typed 25th word that reproduced NONE of the passphrase wallets'
        // addresses is a mistype, and the honest answer is to stay on the
        // unlock screen with the field marked, not to open a session whose
        // signer silently owns different coins. The password itself was
        // right, so nothing counts against the lockout. When at least one
        // passphrase wallet matched, the unlock stands and the others sit
        // out until the next unlock, exactly as if no passphrase was typed.
        if (bip39Passphrase && pooled
            && pooled.passphraseMismatch.length > 0 && pooled.passphraseMatched.length === 0) {
            throw new PassphraseMismatchError(pooled.passphraseMismatchNames);
        }
        // Legacy passphrase wallets the password opened but that hold no
        // stored 25th word yet. The pool reports them as two parallel arrays;
        // zip them here so the caller cannot pair the wrong name with the
        // wrong wallet.
        const passphraseCaptureNeeded = pooled
            ? pooled.passphraseCaptureNeeded.map((id, i) => ({
                id,
                name: pooled.passphraseCaptureNames[i] || '',
            }))
            : [];

        host = createBackgroundHost({
            vault,
            chainRegistry,
            sdkRegistry,
            signerPool,
            approvals: inAppApprovals,
            fileBlobs: null,
            resolveFileRef: createFileRefResolver(),
            getDiagnosticContext: webDiagnosticContext,
            broadcastQueueStore: sharedBroadcastQueueStore(),
            vaultKeyring: webVaultKeyring(),
            loadAmountRules: loadWebAmountRules,
            onSdkEndpointsChanged: refreshNotificationSockets,
        });
        ownHost = host;
        startNotifications();
        sessionStarted = true;
        void reconcilePendingEndpointSave().catch(() => {});
        // Backfill or refresh the recovery-phrase reset record off the reply path.
        startWebPhraseRecoveryReconcile(v, createMetaBackend(), masterKey, password);
        return pooled
            ? { unlocked: true, passphraseCaptureNeeded }
            : { unlocked: true, passphraseCaptureNeeded, poolUnavailable: true };
    } catch (err) {
        // Any throw after the vault opened: close what this call opened, so
        // the page never reports "locked" over a vault that is still open.
        if (openedVault && !sessionStarted) {
            if (ownHost && host === ownHost) {
                stopNotifications();
                host = null;
            }
            if (ownPool && signerPool === ownPool) {
                try { ownPool.lockAll(); } catch (_lockErr) { /* best-effort */ }
                signerPool = null;
            }
            if (vault === openedVault) {
                try { openedVault.close(); } catch (_closeErr) { /* best-effort */ }
                vault = null;
            }
        }
        throw err;
    } finally {
        if (masterKey) masterKey.fill(0);
        if (lease && !sessionStarted) await releaseWebVaultLease(lease);
        // A failed unlock after locked auto pay ended leaves nothing open.
        else if (autopayEnded && !sessionStarted && !vault) await releaseWebVaultLease();
    }
}

/**
 * Write the recovery-phrase reset record for the vault this call committed or
 * opened, off the reply path (operator ruling 2026-11-16). The page keeps that
 * vault open, so the reconcile reads it directly; it writes only the meta slot.
 * The key is copied before this returns; a lock that closes the vault meanwhile,
 * or any other failure, leaves the backfill to the next unlock.
 *
 * @param {import('@xchain-wallet/core').storage.Vault} liveVault
 * @param {{ load: () => Promise<any>, save: (m: any) => Promise<void> }} metaBackend
 * @param {Uint8Array} masterKey
 * @param {string} password
 * @param {Map<string, Uint8Array>} [knownWalletKeys]   wallet seal keys already derived; copied here
 */
function startWebPhraseRecoveryReconcile(liveVault, metaBackend, masterKey, password, knownWalletKeys) {
    if (!(masterKey instanceof Uint8Array) || !liveVault) return;
    const key = new Uint8Array(masterKey);
    const known = new Map([...(knownWalletKeys ?? new Map())].map(([id, k]) => [id, new Uint8Array(k)]));
    // Yield a macrotask first so the reply that started this paints before
    // the backfill's phrase derivation takes the page thread.
    lastPhraseRecoveryJob = new Promise((resolve) => { setTimeout(resolve, 0); })
        .then(() => getFlows())
        .then((flowsNs) => flowsNs.reconcilePhraseRecoveryInMeta({
            metaBackend,
            vault: liveVault,
            vaultKey: key,
            password,
            knownWalletKeys: known,
        }))
        .catch((err) => console.warn('[xchain] phrase recovery not written:', /** @type {any} */ (err)?.name || err))
        .finally(() => {
            key.fill(0);
            for (const k of known.values()) k.fill(0);
        });
}

/** The most recent off-path recovery-record job; settles, never rejects. */
let lastPhraseRecoveryJob = Promise.resolve();

/** Test seam: wait for the off-path recovery-record write to land. */
export function __phraseRecoveryJobForTests() {
    return lastPhraseRecoveryJob;
}

/**
 * Forgot Password: which ways back this device offers, with the vault closed.
 * @returns {Promise<{ hasWallet: boolean, phraseReset: boolean }>}
 */
export async function recoveryStatusLocal() {
    const meta = await createMetaBackend().load();
    const flowsNs = await getFlows();
    return { hasWallet: Boolean(meta?.kdfParams), phraseReset: flowsNs.phraseResetAvailable(meta) };
}

/**
 * Reset the unlock password with one wallet's recovery phrase, erasing
 * nothing, then unlock with the new password through `unlockWalletLocal`.
 * The reset holds the page's vault lease, like every write to a closed vault.
 *
 * @param {{ phrase: string, newPassword: string }} req
 */
export async function resetPasswordWithPhraseLocal(req) {
    const flowsNs = await getFlows();
    const phrase = req?.phrase;
    const newPassword = req?.newPassword;
    if (typeof phrase !== 'string' || phrase.trim().length === 0) {
        throw new flowsNs.RecoveryPhraseMismatchError();
    }
    if (vault) throw new Error('wallet.recovery.resetWithPhrase: the wallet is already unlocked');
    const metaBackend = createMetaBackend();
    const meta = /** @type {any} */ (await metaBackend.load());
    if (!meta || !meta.kdfParams) throw new NoVaultError();
    // A reset opens the vault, so locked auto pay ends first, as an unlock does.
    await lockedAutopay.end('unlock');
    const lease = await acquireWebVaultLease();
    let result;
    try {
        result = await flowsNs.resetPasswordWithRecoveryPhrase({
            storageBackend: createStorageBackend(),
            meta,
            phrase,
            newPassword,
            settingsMigrationCtx: legacySettingsMigrationCtx(),
        });
        try {
            const latest = /** @type {any} */ (await metaBackend.load());
            if (latest && kdfParamsEqual(latest.kdfParams, meta.kdfParams)) {
                await metaBackend.save(flowsNs.withPhraseRecovery(latest, result.meta.phraseRecovery ?? null));
            }
        } catch (err) {
            // The blob is sealed under the new password; the unlock below rebuilds the record.
            console.warn('[xchain] phrase reset: recovery record not refreshed:', /** @type {any} */ (err)?.name || err);
        }
    } finally {
        if (lease) await releaseWebVaultLease(lease);
    }
    const reply = await unlockWalletLocal({ password: newPassword });
    return { ...reply, passwordReset: true, skippedWalletIds: result.skippedWalletIds };
}

/**
 * Prove a backup file would restore, touching no vault. Forgot Password erases
 * only after this resolves.
 *
 * @param {{ fileContent: string, password: string, walletPassword?: string }} req
 */
export async function verifyBackupForRestoreLocal(req) {
    const flowsNs = await getFlows();
    const meta = await createMetaBackend().load();
    return flowsNs.verifyBackupFileForRestore({
        fileContent: req?.fileContent,
        password: req?.password,
        walletPassword: req?.walletPassword,
        currentWalletIds: flowsNs.vaultWalletIds(meta),
    });
}

/**
 * Close the vault + drop the host. Matches the extension's
 * `wallet.lock` behaviour.
 *
 * PC-16 Phase B: when an armed auto pay order has GIVE left, the locked
 * session takes the vault (and keeps the page's lease) just before the pool
 * is zeroed, and keeps paying while this tab is open. The host still goes:
 * every manual route answers "wallet is locked".
 *
 * @returns {Promise<{ locked: true }>}
 */
export async function lockWalletLocal() {
    let keptForAutopay = false;
    if (vault && signerPool) {
        keptForAutopay = await lockedAutopay.lock({
            vault,
            signerPool,
            chainRegistry,
            sdkRegistry,
            reservationLedger: host?.reservationLedger,
            watcher: coinpayAutopayWatcher,
        });
    }
    stopNotifications();
    if (signerPool) {
        try { signerPool.lockAll(); } catch (_err) { /* best-effort */ }
    }
    signerPool = null;
    if (vault && !lockedAutopay.holdsVault(vault)) {
        try { vault.close(); } catch (_err) { /* best-effort */ }
    }
    vault = null;
    host = null;
    if (!keptForAutopay && !lockedAutopay.isActive()) await releaseWebVaultLease();
    return { locked: true };
}

/**
 * Envelope-returning host dispatcher. Matches the `sendMessage` shape
 * used by the extension's popup so route code is swap-compatible.
 *
 * @param {string} type
 * @param {unknown} [request]
 * @returns {Promise<unknown>}
 */
export async function sendMessage(type, request) {
    if (!host) {
        throw Object.assign(new Error('wallet is locked'), { name: 'VaultClosedError' });
    }
    const active = host;
    const response = await runRouteHoldingLease(broadcastQueueStore, type, () => active.handle({ type, request }));
    if (response.ok) {
        // A broadcast or an address write changed this wallet's reads; saved ones are stale.
        if (isWalletDataWriteType(type)) markWalletDataStale();
        applyEndpointSettingsUpdate({ type, request, settings: response.result });
        return response.result;
    }
    // Keeps `code` and the THROTTLED hints the envelope now carries; rebuilding
    // with name+message alone dropped them.
    throw hydrateEnvelopeError(response.error);
}

/**
 * @param {Record<string, unknown>} request
 * @param {object} [hooks]
 */
export function runSiteRequest(request, hooks) {
    return createSiteRequestRunner({
        send: sendMessage,
        approvals: inAppApprovals,
        chainRegistry,
        ...nativeSiteHooks(nativeLinksPlugin(), request),
    }).run(request, hooks);
}

// Settings preview for event sounds (§6 M4.1): the shared section dispatches
// SOUND_PREVIEW_EVENT and this shell, the one with the delivery seam, plays
// the palette sound through its adapter with no live event and no toast.
// Needs no vault, so it works while locked. Desktop and the extension have
// no listener (ruling I-34b) and the section hides Preview there.
const previewAdapter = createWebNotifyAdapter();
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener(SOUND_PREVIEW_EVENT, (e) => {
        const soundId = e && e.detail && e.detail.soundId;
        if (typeof soundId === 'string') previewAdapter.playSound(soundId);
    });
}

/** Test hook: expose module state without touching real IDB/localStorage. */
export function __resetForTests() {
    stopNotifications();
    vault = null;
    host = null;
    broadcastQueueStore = null;
    void releaseWebVaultLease();
}

/** Test hook: install a host without opening a persisted vault. */
export function __setHostForTests(nextHost) {
    host = nextHost;
}

// Only a GCM tag mismatch is a wrong password. Matching error TEXT instead
// turned any backend message containing "auth" (or "tag" inside a word such
// as "staging") into an invalid-password error; core's aead now types the
// tag mismatch, so storage and format faults surface as themselves.
function isAeadAuthFailure(err) {
    return /** @type {any} */ (err)?.name === 'AeadAuthError';
}
