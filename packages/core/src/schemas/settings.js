// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Settings record (§11.3.7). Global per-wallet user preferences.
// Stored SPARSE (§35.10): only deltas from the release defaults persist
// (deflateSettings / inflateSettings); per-chain preference fields hold
// null for "follow the release default" and resolve against the chain
// descriptor (resolveFeeConfig, §36.6).

import {
    check,
    isArray,
    isBoolean,
    isNonEmptyString,
    isNonNegativeInteger,
    isOneOf,
    isPlainObject,
    isString,
    result,
} from './validate.js';
import { WALLET_MODES, WALLET_MODE_DEFAULT } from './wallet.js';
import { validateTheme } from '../theme/format/validateTheme.js';
import {
    AUTOLOCK_MINUTES_DEFAULT,
    AUTOLOCK_MINUTES_MAX,
    AUTOLOCK_MINUTES_MIN,
    AUTOLOCK_NEVER,
    CLIPBOARD_AUTO_CLEAR_DEFAULT,
    CLIPBOARD_AUTO_CLEAR_MAX,
    NETWORK_DEFAULT,
} from './settingsStartup.js';

export {
    AUTOLOCK_MINUTES_DEFAULT,
    AUTOLOCK_MINUTES_MAX,
    AUTOLOCK_MINUTES_MIN,
    AUTOLOCK_NEVER,
    CLIPBOARD_AUTO_CLEAR_DEFAULT,
    CLIPBOARD_AUTO_CLEAR_MAX,
    NETWORK_DEFAULT,
};

export const CURRENT_VERSION = 5;

export const THEMES = /** @type {const} */ (['system', 'light', 'dark']);
export const FEE_STRATEGIES = /** @type {const} */ (['low', 'normal', 'fast', 'custom']);
export const REDUCED_MOTION_MODES = /** @type {const} */ (['auto', 'always', 'never']);
export const BACKUP_REMINDER_CADENCES = /** @type {const} */ (['off', 'monthly', 'quarterly']);
// The old coin-unit small-balance choices. Records that hold one still
// validate, but nothing judges a row by them any more: the fiat amount below
// replaced them (operator ruling 2026-11-14).
export const SMALL_BALANCE_THRESHOLDS = /** @type {const} */ (['dust', '0.0001', '0.01', '1']);
export const SMALL_BALANCE_THRESHOLD_DEFAULT = 'dust';
// Hide small balances (operator ruling 2026-11-14): a row folds away when its
// value in the display currency is under this amount. A record with no amount
// (every record written before the ruling, whatever coin-unit choice it held)
// reads as the default, so the old setting migrates on first read.
export const SMALL_BALANCE_FIAT_DEFAULT = '1';
export const SMALL_BALANCE_FIAT_MAX = '1000000';

/** Whether `value` is a stored small-balance amount: positive, at most two decimals. */
export function isSmallBalanceFiat(value) {
    if (typeof value !== 'string' || !/^\d{1,7}(\.\d{1,2})?$/.test(value)) return false;
    if (/^0\d/.test(value)) return false;
    const n = Number(value);
    return n > 0 && n <= Number(SMALL_BALANCE_FIAT_MAX);
}

/**
 * The small-balance amount in the display currency: the stored one, or the
 * default when none is stored or it is not a valid amount.
 * @param {any} settings
 * @returns {string}
 */
export function resolveSmallBalanceFiat(settings) {
    const v = settings?.smallBalanceFiat;
    return isSmallBalanceFiat(v) ? v : SMALL_BALANCE_FIAT_DEFAULT;
}

export const NUMBER_FORMATS = /** @type {const} */ (['full', 'trim', 'plain']);
export const NUMBER_FORMAT_DEFAULT = 'full';

export const WATCH_TOKEN_MODES = /** @type {const} */ (['home', 'pinned']);
export const WATCH_START_MODES = /** @type {const} */ (['fiat', 'units']);
export const WATCH_DEFAULTS = Object.freeze({
    enabled: true,
    tokenMode: 'home',
    startIn: 'fiat',
    showTotal: false,
    backgroundActivityCheck: true,
});

export function resolveWatchSettings(settings) {
    const stored = isPlainObject(settings?.watch) ? settings.watch : {};
    return {
        ...WATCH_DEFAULTS,
        ...stored,
        backgroundActivityCheck: settings?.privacy?.torRouting === true
            ? false
            : stored.backgroundActivityCheck ?? WATCH_DEFAULTS.backgroundActivityCheck,
    };
}

// §20: wallet mode lives on each wallet record (schemas/wallet.js). Re-exported
// for the validator below, which accepts the legacy app-wide key that only the
// wallet v3 -> v4 migration reads.
export { WALLET_MODES, WALLET_MODE_DEFAULT };

// Active network filter: only chains on this network are visible AND
// queried. A user with `activeChainIds` carrying both mainnet and
// testnet chains who has `activeNetwork: 'mainnet'` set will see only
// mainnet balances / history, and the wallet will not fan out any
// network requests to the testnet chains. Switching networks is a
// dev-oriented operation buried in Settings; everyday users stay on
// mainnet. Cross-network operations (LINK / SWAP spanning networks)
// are structurally impossible while the filter is on. That's a
// clarification, not a regression, since cross-mainnet-testnet bridges
// don't exist anyway.
export const NETWORKS = /** @type {const} */ (['mainnet', 'testnet', 'regtest']);

// Automatic donations (§36, operator ruling 2026-11-14): ONE wallet-wide
// queue kept in fiat. Every mainnet transaction the wallet sends, on any chain,
// adds `perTransaction` to `queued`; once `queued` reaches `sendAt`, the next
// mainnet send that can cover it carries the whole queue as one donation
// output, converted to that chain's coin at the current price, to the chosen
// recipient's address for that network. Testnet and regtest sends neither add
// nor pay. Amounts are plain decimal strings in `currency` so the arithmetic
// never crosses a float; '0' per transaction is off.
export const ADS_DEFAULT_PER_TRANSACTION = '0.05';
export const ADS_DEFAULT_SEND_AT = '5';
export const ADS_RECIPIENTS = /** @type {const} */ (['protocol', 'community', 'explorer']);
export const ADS_DEFAULT_RECIPIENT = 'protocol';
// The page's preset choices; any other value inside the bounds is a Custom one.
export const ADS_PER_TRANSACTION_OPTIONS = Object.freeze(['0', '0.01', '0.05', '0.1', '0.25']);
export const ADS_SEND_AT_OPTIONS = Object.freeze(['5', '10', '25', '50', '100']);
// Custom bounds, in the queue's currency: a per-transaction amount above the
// largest sensible tip, or a send-at so high the queue never pays, is a typo.
export const ADS_PER_TRANSACTION_MAX = '10';
export const ADS_SEND_AT_MIN = '1';
export const ADS_SEND_AT_MAX = '10000';

const FIAT_INPUT_RE = /^\d+(\.\d{1,2})?$/;
const DECIMAL_RE = /^\d+(\.\d+)?$/;

// Exact compare of two plain decimal strings (null on a malformed side). The
// schema keeps its own copy so it imports nothing from the UI helpers.
function compareDecimals(a, b) {
    if (!DECIMAL_RE.test(String(a)) || !DECIMAL_RE.test(String(b))) return null;
    const [ai, af = ''] = String(a).split('.');
    const [bi, bf = ''] = String(b).split('.');
    const scale = Math.max(af.length, bf.length);
    const x = BigInt(ai + af.padEnd(scale, '0'));
    const y = BigInt(bi + bf.padEnd(scale, '0'));
    return x === y ? 0 : x < y ? -1 : 1;
}

/** A per-transaction amount the page may store: 0 (off) up to the cap, two decimals at most. */
export function isAdsPerTransaction(v) {
    return typeof v === 'string' && FIAT_INPUT_RE.test(v) && compareDecimals(v, ADS_PER_TRANSACTION_MAX) <= 0;
}

/** A send-at threshold the page may store: inside the bounds, two decimals at most. */
export function isAdsSendAt(v) {
    return typeof v === 'string'
        && FIAT_INPUT_RE.test(v)
        && compareDecimals(v, ADS_SEND_AT_MIN) >= 0
        && compareDecimals(v, ADS_SEND_AT_MAX) <= 0;
}

/** @returns {AdsSettings} */
export function createDefaultAdsSettings(currency = 'USD') {
    return {
        perTransaction: ADS_DEFAULT_PER_TRANSACTION,
        sendAt: ADS_DEFAULT_SEND_AT,
        recipient: ADS_DEFAULT_RECIPIENT,
        currency: typeof currency === 'string' && currency ? currency : 'USD',
        queued: '0',
        donated: '0',
        donationCount: 0,
    };
}

/**
 * Resolve a per-chain fee entry's effective preferences the same way:
 * stored null/absent fields follow the descriptor's `feeStrategy`
 * defaults; a stored value is an explicit user override. A stored
 * rbfByDefault is honored only where the descriptor declares
 * `rbfSupported: true`: a chain declaring false, and an entry with no
 * descriptor at all, always resolve to false (less capability is the
 * harmless direction, the same reading the fee-bump flow takes).
 *
 * @param {{ strategy?: string | null, customSatsPerKb?: number | null, rbfByDefault?: boolean | null } | null | undefined} entry
 * @param {{ feeStrategy?: { defaultStrategy: string, rbfSupported: boolean } } | null | undefined} descriptor
 * @returns {{ strategy: string, customSatsPerKb: number | null, rbfByDefault: boolean }}
 */
export function resolveFeeConfig(entry, descriptor) {
    const rbfSupported = descriptor?.feeStrategy?.rbfSupported;
    return {
        strategy: entry?.strategy ?? descriptor?.feeStrategy?.defaultStrategy ?? 'normal',
        customSatsPerKb: entry?.customSatsPerKb ?? null,
        // Cap a stored true at the chain's declared capability (no RBF on a chain that cannot replace or is unknown)
        rbfByDefault: rbfSupported === true ? (entry?.rbfByDefault ?? true) : false,
    };
}

// Pre-flight privacy control (§4.8): two-state. 'full' (default) runs both
// tiers; 'local' runs Tier-2 local checks only (zero network). There is no
// 'off' state - local checks cost zero privacy and zero network, so 'off'
// would only discard free protection.
export const PREFLIGHT_PRIVACY_MODES = /** @type {const} */ (['full', 'local']);
export const PREFLIGHT_PRIVACY_DEFAULT = 'full';

/**
 * Resolve the pre-flight privacy mode with its code default.
 * @param {import('./settings.js').Settings | null | undefined} settings
 * @returns {'full' | 'local'}
 */
export function resolvePreflightPrivacy(settings) {
    const v = settings && settings.preflightPrivacy;
    return v === 'local' || v === 'full' ? v : PREFLIGHT_PRIVACY_DEFAULT;
}

// §17.7.1 / G028: clipboard auto-clear bounds. 0 disables auto-clear.
//
// DORMANT (operator ruling a, 2026-08-11). ViewPrivateKey
// was the only reader and a later change made key material uncopyable, so the
// Settings Privacy control that wrote this value was removed rather than
// left standing as a promise nothing kept. The field and these bounds
// stay: stored settings already carry the key, so deleting it would be a
// migration with no user-visible gain, and a copy path that earns the
// protection back can read it again without a schema bump. Nothing in
// the app reads `privacy.clipboardAutoClearSeconds` today.
export const CLIPBOARD_AUTO_CLEAR_MIN = 0;

// §26: auto-lock idle timeout, in minutes. The Settings Safety panel
// offers 1 / 5 / 15 / 30 / 60 / 240 and "Never", where "Never" is the
// sentinel 0. Anything above the ceiling is a hand-edited record, not a
// choice the UI can produce. useAutoLockPolicy is the single reader.

// Undo-send grace window, in seconds, 0 (no hold) to 30. validateSettings
// only checks for a non-negative integer, so a hand-edited 600 validates;
// resolveUndoSendSeconds is the reader-side bound.
export const UNDO_SEND_SECONDS_MIN = 0;
export const UNDO_SEND_SECONDS_MAX = 30;
export const UNDO_SEND_SECONDS_DEFAULT = 5;

/**
 * Stored `grace.undoSendSeconds` clamped to at most UNDO_SEND_SECONDS_MAX,
 * or the default when settings, `grace` or the field is absent, non-finite,
 * negative, fractional or not a number.
 * @param {any} settings
 * @returns {number}
 */
export function resolveUndoSendSeconds(settings) {
    const v = settings?.grace?.undoSendSeconds;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < UNDO_SEND_SECONDS_MIN) {
        return UNDO_SEND_SECONDS_DEFAULT;
    }
    return Math.min(v, UNDO_SEND_SECONDS_MAX);
}

/**
 * Effective undo-send hold in seconds: 0 unless `grace.undoSendEnabled` is
 * exactly `true`, otherwise resolveUndoSendSeconds(settings).
 * @param {any} settings
 * @returns {number}
 */
export function resolveUndoSendWindowSeconds(settings) {
    if (settings?.grace?.undoSendEnabled !== true) return 0;
    return resolveUndoSendSeconds(settings);
}

// New-recipient test send (operator ruling 2026-11-14): the threshold is an
// amount in the display currency, '0' is Off, and the send form converts it
// to the chain's units at check time with the wallet's price. The legacy
// `grace.testSendThresholdSats` is kept only so older records still validate;
// nothing reads it after the v4 -> v5 migration.
export const TEST_SEND_FIAT_OFF = '0';
export const TEST_SEND_FIAT_PRESETS = Object.freeze(['100', '1000', '10000', '100000']);
export const TEST_SEND_FIAT_DEFAULT = '1000';
// A custom amount: a whole or two-decimal amount, positive, at most a billion.
export const TEST_SEND_FIAT_MAX = '1000000000';

/** Whether `value` is a stored test-send fiat threshold ('0' or a plain amount). */
export function isTestSendFiat(value) {
    if (typeof value !== 'string' || !/^\d{1,10}(\.\d{1,2})?$/.test(value)) return false;
    if (/^0\d/.test(value)) return false;
    return Number(value) <= Number(TEST_SEND_FIAT_MAX);
}

/**
 * The test-send threshold in the display currency, or null when it is Off
 * (or not a valid amount, which reads as Off).
 * @param {any} settings
 * @returns {string | null}
 */
export function resolveTestSendFiat(settings) {
    const v = settings?.grace?.testSendThresholdFiat;
    if (!isTestSendFiat(v) || Number(v) <= 0) return null;
    return v;
}

/**
 * Lookalike address warnings (operator ruling 2026-11-14): on unless the
 * person turned the switch off.
 * @param {any} settings
 * @returns {boolean}
 */
export function lookalikeWarningsEnabled(settings) {
    return settings?.grace?.lookalikeWarnings !== false;
}

/**
 * @typedef {Object} SdkEndpoint
 * @property {string} explorerUrl
 * @property {string} encoderUrl
 * @property {string} hubUrl
 * @property {boolean} custom
 */

/**
 * @typedef {Object} FeeSettings
 * @property {typeof FEE_STRATEGIES[number] | null} strategy   null/absent = follow the descriptor's defaultStrategy (§35.10)
 * @property {number | null} customSatsPerKb
 * @property {boolean | null} rbfByDefault                     null/absent = follow the descriptor's rbfSupported (§35.10)
 */

/**
 * @typedef {Object} AdsSettings
 * @property {string} perTransaction   fiat added to the queue by every send; '0' = donations off
 * @property {string} sendAt           fiat queue total that makes the next affordable send carry it
 * @property {typeof ADS_RECIPIENTS[number]} recipient   whose address receives it (the registry's DONATE1, DONATE2, EXPLORER)
 * @property {string} currency         the currency code every amount here is kept in
 * @property {string} queued           fiat waiting to be donated
 * @property {string} donated          fiat donated so far
 * @property {number} donationCount    donations sent so far
 * @property {Record<string, string[]>} [bookedKeys]   idempotence keys for resumable broadcast flows
 * @property {{ id: string, fiat: string, currency: string, chainId: string, pendingTxId: string|null, at: number, review?: true }} [reserved]   present only while one pending send (or one open confirm screen, `review`) carries the payout; no other send carries it until that one settles or is released
 */

/**
 * @typedef {Object} Settings
 * @property {5} schemaVersion
 * @property {typeof THEMES[number]} theme
 * @property {string} [colorTheme] v5-tolerant. The selected bundled or imported color theme id; absent reads as xchain.
 * @property {object[]} [importedThemes] v5-tolerant. Valid token-only theme records imported by the user; absent reads as an empty list.
 * @property {typeof REDUCED_MOTION_MODES[number]} reducedMotion        v2: `auto` follows the OS `prefers-reduced-motion`; `always` forces reduce; `never` ignores the OS preference
 * @property {number} autolockMinutes
 * @property {string} fiatCurrency
 * @property {string} language
 * @property {Record<string, SdkEndpoint>} sdkEndpoints
 * @property {Record<string, FeeSettings>} fees
 * @property {{ torRouting: boolean, changeAddressRotation: boolean, hideSmallBalances: boolean, blurOnBlur: boolean, labelsSurviveRestore: boolean, clipboardAutoClearSeconds?: number, hapticsEnabled?: boolean, alwaysRequireHwExplicitConfirm?: boolean, priceDataEnabled?: boolean, metadataFetchEnabled?: boolean }} privacy   v2: adds blurOnBlur (window-unfocus blur of sensitive data), labelsSurviveRestore (§19.5.2 on-chain label sync opt-in); clipboardAutoClearSeconds is optional v2-tolerant (0-600 inclusive, 0 = never clear, default 60, §17.7.1 / G028); hapticsEnabled is v2-tolerant (defaults true when absent, set false to suppress every `useHaptic` pulse alongside the OS-level reduced-motion preference, Cluster P FOLLOWUP 1); alwaysRequireHwExplicitConfirm is v2-tolerant (defaults false; when true the HW sign-screen cross-check confirm is required on every sign regardless of the risk classifier, Cluster N FOLLOWUP 3); formDraftTtlMs is v2-tolerant (defaults to 24h, allowed values are FORM_DRAFT_TTL_OPTIONS, Cluster P FOLLOWUP 6); priceDataEnabled is v2-tolerant (defaults true; when false the price oracle is disabled and the TokenDetail stats strip / chart hide for native coins, sends a request to a third-party API revealing wallet activity, hence the opt-out).
 * @property {AdsSettings} ads   v4: one wallet-wide fiat queue (replaces v3's per-chain sats queues)
 * @property {{ txConfirmations: boolean, incomingReceipts: boolean, dispenserFills: boolean, orderFills: boolean, priceAlerts: boolean, messages?: boolean, governancePolls?: boolean, deadlines?: boolean, dispenserEscrow?: boolean, incomingPending?: boolean }} notifications   v2: adds messages (v2-tolerant, defaults true; notify when a watched address receives a MESSAGE action) and governancePolls (v2-tolerant, defaults true; notify when a new VOTE poll opens over a held token, binding polls flagged); incomingPending is v2-tolerant, defaults true; notify when a watched address has an INCOMING payment sitting in the mempool, before it confirms
 * @property {boolean} developerMode
 * @property {boolean} learnMode
 * @property {{ undoSendSeconds: number, undoSendEnabled?: boolean, testSendThresholdSats: number|string, testSendThresholdFiat?: string, lookalikeWarnings?: boolean }} grace                       v2: adds testSendThresholdSats (large-amount confirmation gate; 0 = disabled); v5: testSendThresholdFiat replaces it (display currency, '0' = Off) and lookalikeWarnings (absent = on)
 * @property {{ enabled: boolean }} panicMode                                                                v2: duress-mode toggle; full §26.5 wiring lands later, the schema slot ships now so the Safety panel can flip it
 * @property {typeof BACKUP_REMINDER_CADENCES[number]} backupReminders                                       v2: backup-reminder cadence
 * @property {string[]} [pinnedTokens]                                                                       v2-tolerant: list of `chainId:tick` keys the user pinned to the top of the balance list (§27.3 / G072)
 * @property {string[]} [watchedTokens]                                                                      v2-tolerant: list of `chainId:tick` keys the user added to the balance list even when the wallet holds none
 * @property {Record<string, string[]>} [pinnedTokensByWallet]                                               v3-tolerant: wallet-scoped pinned token lists keyed by wallet id
 * @property {string[]} [hiddenTokens]                                                                       v2-tolerant: list of `chainId:tick` keys the user hid (collapsed into the Hidden section at the bottom of each tab) (§27.4 / G073)
 * @property {boolean} [hideUnknownTokens]                                                                   v3-tolerant: collapse held tokens without metadata or an explicit user relationship into the Hidden section
 * @property {boolean} [showPinAffordance]                                                                   v2-tolerant: when true, balance rows render a per-row star button to pin/unpin the token. Default false to keep the row UI clean; users who want quick pin access flip it in Settings > Display.
 * @property {boolean} [showHideAffordance]                                                                  v2-tolerant: when true, balance rows render a per-row hide affordance. Default false; the Settings > Display unhide list still works regardless.
 * @property {typeof SMALL_BALANCE_THRESHOLDS[number]} [smallBalanceThreshold]                               v3-tolerant: the old coin-unit small-balance threshold. Still validates so older records load; nothing reads it since smallBalanceFiat replaced it.
 * @property {string} [smallBalanceFiat]                                                                     v5-tolerant: with privacy.hideSmallBalances on, a Home row worth less than this amount in the display currency folds away (operator ruling 2026-11-14). Absent reads as SMALL_BALANCE_FIAT_DEFAULT ('1').
 * @property {typeof NUMBER_FORMATS[number]} [numberFormat]                                                  v3-tolerant: balance amount presentation. `full` preserves asset precision, `trim` removes insignificant trailing zeros, and `plain` also omits digit grouping.
 * @property {{ bindings?: Record<string, string> }} [keyboard]                                              v2-tolerant: §34.1 keyboard-shortcut overrides. `bindings` maps a shortcut id from keyboard/shortcuts.js to a binding string ('mod+k' / '?' / 'g h'); unknown ids and invalid strings are ignored at resolve time (resolveBindings), so a stale override can't break dispatch.
 * @property {boolean} [verifyProofs]                                                                      v2-tolerant: when true (default), the wallet cryptographically verifies token balances + actions against quorum-signed SPV checkpoints and badges each row. Set false to skip the extra proof traffic. Seam for a future pinned validator set / trusted checkpoint.
 * @property {boolean} [showVariantBadge]                                                                    v2-tolerant (web shell only). When true AND developerMode is on, the floating dev variant switcher (small / full / sidebar / extension preview) renders. Default false, so production never shows it.
 * @property {boolean} [autoApproveLocalhost]                                                                v2-tolerant: when developerMode is also on, bridge.connect from localhost / 127.0.0.1 / [::1] origins skips the approval prompt (§48.6 / G151). Auto-sign is a separate opt-in (autoSignLocalhostMs).
 * @property {number} [autoSignLocalhostMs]                                                                  v2-tolerant: Developer-Mode localhost auto-sign timeout in ms (Cluster Q FOLLOWUP 3). Absent / 0 = off (default). Positive value = for that long after a real sign approval, further sign requests from a localhost dApp reuse the session-cached password instead of prompting. Allowed values are AUTO_SIGN_LOCALHOST_OPTIONS (off / 5 min / 1 hour). Only ever consulted when developerMode is also on; the password lives in service-worker memory only and never persists.
 * @property {string[]} [blockedOrigins]                                                                     v2-tolerant: user-managed origin blocklist (§12 / G009). bridge.connect + the four sign methods reject with BLOCKED_BY_USER for matching origins. Stored as URL.origin strings or wildcard patterns (`*.example.com`, Cluster S FOLLOWUP 3).
 * @property {Array<{ at: number, action: 'add' | 'remove', entry: string, evictedSiteIds?: string[] }>} [blocklistAuditLog]   v2-tolerant: ring-buffer of recent blocklist mutations (Cluster S FOLLOWUP 4). Capped at 50 entries.
 * @property {{ burst?: number, windowMs?: number }} [signThrottle]                                          v2-tolerant: per-origin sign-request token-bucket limits (§12 / G012 / Cluster S FOLLOWUP 1). `burst` is positive integer max requests per window; `windowMs` is window length in ms (positive integer). Either field may be omitted to fall back to SIGN_THROTTLE_DEFAULT_BURST / SIGN_THROTTLE_DEFAULT_WINDOW_MS.
 * @property {typeof WALLET_MODES[number]} [walletMode]                                                      LEGACY, read only by the wallet v3 -> v4 migration (schemas/migrations.js), which copies it onto every wallet record. Wallet mode is a per-wallet field now; nothing writes this key and no reader may branch on it. It has no default, so the sparse store keeps a stored value until every wallet has migrated.
 * @property {{ walletMode: 'watcher' | 'signer', label: string, keySetId: string, keys: object[], sharedChainIds: string[], pairedAt: string } | null} [partnerPairing] v2-tolerant: §20.5. The verified other half of a watcher/signer pair, holding that partner's account-level PUBLIC key set (never any seed or private key). Written only by `flows.pairPartner` after `verifyPartnerPairing` proves both halves derive from one recovery phrase. null / absent = unpaired, which is the only valid state for a `full` wallet.
 * @property {typeof NETWORKS[number]} [activeNetwork]                                                     v2-tolerant: `mainnet` (default) / `testnet` / `regtest`. Filters every visible chain AND every data fetch to chains on this network; a wallet with mainnet + testnet chains active under the hood shows only the mainnet ones while `activeNetwork === 'mainnet'`. Switching is a Settings > Network operation. Cross-network features are disabled while the filter is on.
 * @property {Partial<Record<typeof NETWORKS[number], string>>} [lastUsedChain]                             v2-tolerant: the chainId the user last worked on, one slot per network so a testnet choice never becomes the mainnet default. Written when an address is made active and when an action form submits; read by the action forms as their opening chain when the caller names none (shared/chainSelection.js).
 * @property {object[]} [customChains]                                                                       v2-tolerant: user-added ChainDescriptor records (§9.7 / Cluster Q FOLLOWUP 2). Persisted across SW restarts so `chainRegistry.addCustom` re-seeds on boot. Per-descriptor validation runs in the `chainRegistry.addCustomChain` host route (`addCustomChain` in flows/customChains.js) via `validateChainDescriptor`; the schema check here only enforces that the field is an array of plain objects so a corrupt persisted blob can't crash the settings read.
 * @property {boolean} [showFiatInHistory] v2-tolerant. When true, the History route shows a fiat equivalent alongside each row's native-coin amount (using `fiatCurrency` + the live price lookup). Default false. Fiat is only ever computed for native-coin amounts; token amounts have no valid coin rate and never show one, regardless of this flag.
 * @property {{ enabled: boolean, start: string, end: string }} [quietHours] v2-tolerant. Do-not-disturb window for notification delivery. `start`/`end` are 'HH:MM' 24h local-time strings (e.g. '22:00'/'08:00'); an end before start wraps past midnight. `enabled` defaults false. Read by the §46 NotificationService/PriceAlertWatcher delivery choke points, not by the settings toggles themselves - a suppressed notification is silently dropped, not queued.
 * @property {{ enabled: boolean, perKind: Record<string, string> }} [sounds] v2-tolerant. Event sounds (spec §6 M4.2). TOP-LEVEL, never nested under the notification flags: the sparse merge is one level deep, so nesting would freeze the whole flag block on the first picker change. `enabled` is the master switch and defaults FALSE (ruling I-35a: audio is opt-in, no surprise noise on upgrade). `perKind` maps a notification family key (the `SOUND_FAMILIES` keys, which are the notification flag names) to a palette sound id or the sentinel 'none' (that family muted while the master stays on); a family absent from the map plays its palette default, and an id the palette no longer knows resolves to that default at read time (`pickedSoundForFamily`) rather than failing validation, so a palette rename can never make a stored record unreadable.
 * @property {{ enabled: boolean, tokenMode: 'home' | 'pinned', startIn: 'fiat' | 'units', showTotal: boolean, backgroundActivityCheck: boolean }} [watch] watch display and background activity preferences; absent legacy records resolve through WATCH_DEFAULTS
 */

// Form-draft retention (surfaced in Settings > Privacy, Cluster P FU 6).
// Values are durations in ms; 0 means "off" (no drafts persisted at all).
// Only the four spec-listed values are accepted; any other input fails
// validation. Off/24h/7d/1h covers the common postures (paranoid, default,
// long-running send composition, brief).
export const FORM_DRAFT_TTL_OFF = 0;
export const FORM_DRAFT_TTL_1H = 60 * 60 * 1000;
export const FORM_DRAFT_TTL_24H = 24 * 60 * 60 * 1000;
export const FORM_DRAFT_TTL_7D = 7 * 24 * 60 * 60 * 1000;
export const FORM_DRAFT_TTL_DEFAULT = FORM_DRAFT_TTL_24H;
export const FORM_DRAFT_TTL_OPTIONS = Object.freeze([
    FORM_DRAFT_TTL_OFF,
    FORM_DRAFT_TTL_1H,
    FORM_DRAFT_TTL_24H,
    FORM_DRAFT_TTL_7D,
]);

// Developer-Mode localhost auto-sign timeout (Cluster Q FOLLOWUP 3), surfaced
// in Settings > Privacy. The value is how long a password captured by a real
// sign approval stays reusable for further localhost sign requests. `off`
// disables the feature entirely (the default): no password is ever cached.
// Only the three spec-listed postures are accepted; any other value fails
// validation so a corrupt blob can't widen the window.
export const AUTO_SIGN_LOCALHOST_OFF = 0;
export const AUTO_SIGN_LOCALHOST_5M = 5 * 60 * 1000;
export const AUTO_SIGN_LOCALHOST_10M = 10 * 60 * 1000;
export const AUTO_SIGN_LOCALHOST_1H = 60 * 60 * 1000;
// 10 minutes was added beside 5 minutes and 1 hour; every value stored before
// stays valid and the ceiling stays 1 hour, so no migration is needed.
export const AUTO_SIGN_LOCALHOST_OPTIONS = Object.freeze([
    AUTO_SIGN_LOCALHOST_OFF,
    AUTO_SIGN_LOCALHOST_5M,
    AUTO_SIGN_LOCALHOST_10M,
    AUTO_SIGN_LOCALHOST_1H,
]);

// Sign-throttle limits, surfaced in Settings (Cluster S FOLLOWUP 1).
// Bounds are wide enough that the user can effectively disable throttling
// (very large burst, large window) while still preventing nonsense values.
export const SIGN_THROTTLE_BURST_MIN = 1;
export const SIGN_THROTTLE_BURST_MAX = 1000;
export const SIGN_THROTTLE_WINDOW_MS_MIN = 1_000;
export const SIGN_THROTTLE_WINDOW_MS_MAX = 24 * 60 * 60 * 1000;

// Quiet hours: 'HH:MM' 24h local-time strings only. Kept narrow
// (no seconds, no timezone) since the UI is a plain <input type="time">.
export const QUIET_HOURS_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const QUIET_HOURS_DEFAULT = Object.freeze({ enabled: false, start: '22:00', end: '08:00' });

export function pinnedTokensForWallet(settings, walletId) {
    const legacy = Array.isArray(settings?.pinnedTokens) ? settings.pinnedTokens : [];
    if (typeof walletId !== 'string' || !walletId) return legacy;
    const scoped = settings?.pinnedTokensByWallet;
    if (!scoped || typeof scoped !== 'object' || Array.isArray(scoped)) return legacy;
    if (Object.prototype.hasOwnProperty.call(scoped, walletId)) {
        return Array.isArray(scoped[walletId]) ? scoped[walletId] : [];
    }
    return Object.keys(scoped).length === 0 ? legacy : [];
}

export function pinnedTokensPatchForWallet(walletId, pinnedTokens) {
    const next = Array.isArray(pinnedTokens) ? pinnedTokens : [];
    if (typeof walletId !== 'string' || !walletId) return { pinnedTokens: next };
    return {
        pinnedTokens: next,
        pinnedTokensByWallet: { [walletId]: next },
    };
}

/** @returns {Settings} */
export function createDefaultSettings() {
    return {
        schemaVersion: CURRENT_VERSION,
        theme: 'system',
        colorTheme: 'xchain',
        importedThemes: [],
        reducedMotion: 'auto',
        autolockMinutes: AUTOLOCK_MINUTES_DEFAULT,
        fiatCurrency: 'USD',
        language: 'en',
        sdkEndpoints: {},
        fees: {},
        privacy: {
            torRouting: false,
            changeAddressRotation: false,
            hideSmallBalances: false,
            blurOnBlur: false,
            labelsSurviveRestore: false,
            clipboardAutoClearSeconds: CLIPBOARD_AUTO_CLEAR_DEFAULT,
            hapticsEnabled: true,
            alwaysRequireHwExplicitConfirm: false,
            formDraftTtlMs: FORM_DRAFT_TTL_DEFAULT,
            priceDataEnabled: true,
            metadataFetchEnabled: true,
        },
        ads: createDefaultAdsSettings('USD'),
        notifications: {
            txConfirmations: true,
            incomingReceipts: true,
            dispenserFills: true,
            orderFills: true,
            priceAlerts: false,
            messages: true,
            governancePolls: true,
            deadlines: true,
            dispenserEscrow: true,
            incomingPending: true,
        },
        developerMode: false,
        learnMode: false,
        grace: {
            undoSendSeconds: 5,
            undoSendEnabled: false,
            testSendThresholdSats: 0,
            // v5: the threshold in the display currency; '0' is Off.
            testSendThresholdFiat: TEST_SEND_FIAT_OFF,
        },
        panicMode: {
            enabled: false,
        },
        backupReminders: 'off',
        pinnedTokens: [],
        watchedTokens: [],
        pinnedTokensByWallet: {},
        hiddenTokens: [],
        hideUnknownTokens: false,
        showPinAffordance: false,
        showHideAffordance: false,
        smallBalanceThreshold: SMALL_BALANCE_THRESHOLD_DEFAULT,
        smallBalanceFiat: SMALL_BALANCE_FIAT_DEFAULT,
        numberFormat: NUMBER_FORMAT_DEFAULT,
        showFiatInHistory: false,
        quietHours: { ...QUIET_HOURS_DEFAULT },
        verifyProofs: true,
        keyboard: { bindings: {} },
        showVariantBadge: false,
        partnerPairing: null,
        activeNetwork: NETWORK_DEFAULT,
        lastUsedChain: {},
        watch: { ...WATCH_DEFAULTS },
        // Event sounds (§6 M4.2). Silent out of the box; every family's
        // sound comes from the palette default until the user picks one,
        // so an empty `perKind` is the fully-configured state, not a gap.
        sounds: { enabled: false, perKind: {} },
    };
}

const isSdkEndpoint = (v) =>
    isPlainObject(v) &&
    isString(v.explorerUrl) &&
    isString(v.encoderUrl) &&
    isString(v.hubUrl) &&
    isBoolean(v.custom);

// Preference fields are nullable in v3: null/absent = follow the
// release default (resolved via resolveFeeConfig against the chain
// descriptor). Only user overrides store a value.
const isFeeSettings = (v) =>
    isPlainObject(v) &&
    (v.strategy == null || isOneOf(v.strategy, FEE_STRATEGIES)) &&
    (v.customSatsPerKb == null || isNonNegativeInteger(v.customSatsPerKb)) &&
    (v.rbfByDefault == null || isBoolean(v.rbfByDefault));

const isAdsSettings = (v) =>
    isPlainObject(v) &&
    isAdsPerTransaction(v.perTransaction) &&
    isAdsSendAt(v.sendAt) &&
    isOneOf(v.recipient, ADS_RECIPIENTS) &&
    isNonEmptyString(v.currency) &&
    typeof v.queued === 'string' && DECIMAL_RE.test(v.queued) &&
    typeof v.donated === 'string' && DECIMAL_RE.test(v.donated) &&
    isNonNegativeInteger(v.donationCount) &&
    (v.bookedKeys == null || (
        isPlainObject(v.bookedKeys)
        && Object.values(v.bookedKeys).every((keys) => (
            isArray(keys) && keys.every(isNonEmptyString)
        ))
    )) &&
    (v.reserved == null || isAdsReservationShape(v.reserved));

// The claim one pending send holds on the due queue (flows/ads.js
// reserveAdsPayout); absent while none is held.
const isAdsReservationShape = (r) =>
    isPlainObject(r) &&
    isNonEmptyString(r.id) &&
    typeof r.fiat === 'string' && DECIMAL_RE.test(r.fiat) &&
    isNonEmptyString(r.currency) &&
    isNonEmptyString(r.chainId) &&
    (r.pendingTxId == null || isNonEmptyString(r.pendingTxId)) &&
    Number.isFinite(r.at) && r.at >= 0 &&
    (r.review === undefined || r.review === true);

const isRecordOf = (v, predicate) => {
    if (!isPlainObject(v)) return false;
    for (const [k, val] of Object.entries(v)) {
        if (!isNonEmptyString(k)) return false;
        if (!predicate(val)) return false;
    }
    return true;
};

export function validateSettings(record) {
    const errors = [];
    if (!check(errors, 'settings', isPlainObject(record), 'must be an object'))
        return result(errors);
    const r = /** @type {Settings} */ (record);
    check(errors, 'schemaVersion', r.schemaVersion === CURRENT_VERSION, `must be ${CURRENT_VERSION}`);
    check(errors, 'theme', isOneOf(r.theme, THEMES), `must be one of ${THEMES.join(', ')}`);
    if (r.colorTheme !== undefined) {
        check(errors, 'colorTheme', isNonEmptyString(r.colorTheme), 'must be a non-empty string when present');
    }
    if (r.importedThemes !== undefined) {
        check(
            errors,
            'importedThemes',
            isArray(r.importedThemes)
                && r.importedThemes.every((theme) => validateTheme(theme).ok)
                && new Set(r.importedThemes.map((theme) => theme.id)).size === r.importedThemes.length,
            'must be an array of valid themes with unique ids when present',
        );
    }
    check(errors, 'reducedMotion', isOneOf(r.reducedMotion, REDUCED_MOTION_MODES), `must be one of ${REDUCED_MOTION_MODES.join(', ')}`);
    check(errors, 'autolockMinutes', isNonNegativeInteger(r.autolockMinutes), 'must be a non-negative integer');
    check(errors, 'fiatCurrency', isNonEmptyString(r.fiatCurrency), 'must be a non-empty string');
    check(errors, 'language', isNonEmptyString(r.language), 'must be a non-empty string');
    check(errors, 'sdkEndpoints', isRecordOf(r.sdkEndpoints, isSdkEndpoint), 'malformed');
    check(errors, 'fees', isRecordOf(r.fees, isFeeSettings), 'malformed');

    check(
        errors,
        'privacy',
        isPlainObject(r.privacy) &&
            isBoolean(r.privacy.torRouting) &&
            isBoolean(r.privacy.changeAddressRotation) &&
            isBoolean(r.privacy.hideSmallBalances) &&
            isBoolean(r.privacy.blurOnBlur) &&
            isBoolean(r.privacy.labelsSurviveRestore) &&
            // clipboardAutoClearSeconds is v2-tolerant: missing is fine
            // (older records default to 60s at read time); when present,
            // require an integer in [0, 600].
            (r.privacy.clipboardAutoClearSeconds === undefined
                || (Number.isInteger(r.privacy.clipboardAutoClearSeconds)
                    && r.privacy.clipboardAutoClearSeconds >= CLIPBOARD_AUTO_CLEAR_MIN
                    && r.privacy.clipboardAutoClearSeconds <= CLIPBOARD_AUTO_CLEAR_MAX))
            // hapticsEnabled is v2-tolerant: missing → default true at
            // read time; when present, require boolean.
            && (r.privacy.hapticsEnabled === undefined
                || isBoolean(r.privacy.hapticsEnabled))
            // alwaysRequireHwExplicitConfirm is v2-tolerant: missing →
            // default false; when present, require boolean.
            && (r.privacy.alwaysRequireHwExplicitConfirm === undefined
                || isBoolean(r.privacy.alwaysRequireHwExplicitConfirm))
            // priceDataEnabled is v2-tolerant: missing → default true;
            // when present, require boolean.
            && (r.privacy.priceDataEnabled === undefined
                || isBoolean(r.privacy.priceDataEnabled))
            // metadataFetchEnabled is v2-tolerant: missing → default true;
            // when present, require boolean. Gates the §27.6 TIS fetch
            // path in `tokenInfoFor`.
            && (r.privacy.metadataFetchEnabled === undefined
                || isBoolean(r.privacy.metadataFetchEnabled))
            // formDraftTtlMs is v2-tolerant: missing → default 24h;
            // when present, must be one of the allowed values (Off /
            // 1h / 24h / 7d).
            && (r.privacy.formDraftTtlMs === undefined
                || (Number.isFinite(r.privacy.formDraftTtlMs)
                    && FORM_DRAFT_TTL_OPTIONS.includes(r.privacy.formDraftTtlMs))),
        'malformed',
    );

    check(errors, 'ads', isAdsSettings(r.ads), 'malformed');

    check(
        errors,
        'notifications',
        isPlainObject(r.notifications) &&
            isBoolean(r.notifications.txConfirmations) &&
            isBoolean(r.notifications.incomingReceipts) &&
            isBoolean(r.notifications.dispenserFills) &&
            isBoolean(r.notifications.orderFills) &&
            isBoolean(r.notifications.priceAlerts) &&
            // v2-tolerant: pre-v2 records predate the messages flag.
            (r.notifications.messages == null || isBoolean(r.notifications.messages)) &&
            // v2-tolerant: older records predate the governancePolls flag.
            (r.notifications.governancePolls == null || isBoolean(r.notifications.governancePolls)) &&
            // v2-tolerant: older records predate the deadlines flag (PC-45).
            (r.notifications.deadlines == null || isBoolean(r.notifications.deadlines)) &&
            // v2-tolerant: older records predate the dispenserEscrow flag (PC-46).
            (r.notifications.dispenserEscrow == null || isBoolean(r.notifications.dispenserEscrow)) &&
            // v2-tolerant: older records predate the incomingPending flag (M3.2).
            (r.notifications.incomingPending == null || isBoolean(r.notifications.incomingPending)) &&
            // Optional: the Desktop notifications switch. Absent means "follow the granted permission".
            (r.notifications.desktop == null || isBoolean(r.notifications.desktop)),
        'malformed',
    );

    check(errors, 'developerMode', isBoolean(r.developerMode), 'must be a boolean');
    check(errors, 'learnMode', isBoolean(r.learnMode), 'must be a boolean');
    check(
        errors,
        'grace',
        isPlainObject(r.grace)
            && isNonNegativeInteger(r.grace.undoSendSeconds)
            && (r.grace.undoSendEnabled === undefined || isBoolean(r.grace.undoSendEnabled))
            && (isNonNegativeInteger(r.grace.testSendThresholdSats)
                || (typeof r.grace.testSendThresholdSats === 'string'
                    && /^\d+$/.test(r.grace.testSendThresholdSats)))
            && (r.grace.testSendThresholdFiat === undefined || isTestSendFiat(r.grace.testSendThresholdFiat))
            && (r.grace.lookalikeWarnings === undefined || isBoolean(r.grace.lookalikeWarnings)),
        'malformed',
    );
    check(
        errors,
        'panicMode',
        isPlainObject(r.panicMode) && isBoolean(r.panicMode.enabled),
        'malformed',
    );
    check(
        errors,
        'backupReminders',
        isOneOf(r.backupReminders, BACKUP_REMINDER_CADENCES),
        `must be one of ${BACKUP_REMINDER_CADENCES.join(', ')}`,
    );
    if (r.pinnedTokens !== undefined) {
        check(
            errors,
            'pinnedTokens',
            Array.isArray(r.pinnedTokens) && r.pinnedTokens.every(isString),
            'must be an array of strings (chainId:tick keys)',
        );
    }
    if (r.watchedTokens !== undefined) {
        check(
            errors,
            'watchedTokens',
            Array.isArray(r.watchedTokens) && r.watchedTokens.every(isString),
            'must be an array of strings (chainId:tick keys)',
        );
    }
    if (r.pinnedTokensByWallet !== undefined) {
        check(
            errors,
            'pinnedTokensByWallet',
            isRecordOf(r.pinnedTokensByWallet, (pins) => Array.isArray(pins) && pins.every(isString)),
            'must map wallet ids to arrays of chainId:tick keys',
        );
    }
    if (r.hiddenTokens !== undefined) {
        check(
            errors,
            'hiddenTokens',
            Array.isArray(r.hiddenTokens) && r.hiddenTokens.every(isString),
            'must be an array of strings (chainId:tick keys)',
        );
    }
    if (r.hideUnknownTokens !== undefined) {
        check(
            errors,
            'hideUnknownTokens',
            isBoolean(r.hideUnknownTokens),
            'must be a boolean when present',
        );
    }
    if (r.showPinAffordance !== undefined) {
        check(
            errors,
            'showPinAffordance',
            isBoolean(r.showPinAffordance),
            'must be a boolean when present',
        );
    }
    if (r.showHideAffordance !== undefined) {
        check(
            errors,
            'showHideAffordance',
            isBoolean(r.showHideAffordance),
            'must be a boolean when present',
        );
    }
    if (r.smallBalanceThreshold !== undefined) {
        check(
            errors,
            'smallBalanceThreshold',
            isOneOf(r.smallBalanceThreshold, SMALL_BALANCE_THRESHOLDS),
            `must be one of ${SMALL_BALANCE_THRESHOLDS.join(', ')}`,
        );
    }
    if (r.smallBalanceFiat !== undefined) {
        check(
            errors,
            'smallBalanceFiat',
            isSmallBalanceFiat(r.smallBalanceFiat),
            `must be a positive amount with at most two decimals, up to ${SMALL_BALANCE_FIAT_MAX}`,
        );
    }
    if (r.numberFormat !== undefined) {
        check(
            errors,
            'numberFormat',
            isOneOf(r.numberFormat, NUMBER_FORMATS),
            `must be one of ${NUMBER_FORMATS.join(', ')}`,
        );
    }
    if (r.verifyProofs !== undefined) {
        check(
            errors,
            'verifyProofs',
            isBoolean(r.verifyProofs),
            'must be a boolean when present',
        );
    }
    if (r.keyboard !== undefined) {
        check(
            errors,
            'keyboard',
            isPlainObject(r.keyboard)
                && (r.keyboard.bindings === undefined
                    || (isPlainObject(r.keyboard.bindings)
                        && Object.values(r.keyboard.bindings).every(isString))),
            'must be { bindings?: Record<shortcutId, bindingString> } when present',
        );
    }
    if (r.autoApproveLocalhost !== undefined) {
        check(
            errors,
            'autoApproveLocalhost',
            isBoolean(r.autoApproveLocalhost),
            'must be a boolean when present',
        );
    }
    if (r.showVariantBadge !== undefined) {
        check(
            errors,
            'showVariantBadge',
            isBoolean(r.showVariantBadge),
            'must be a boolean when present',
        );
    }
    if (r.autoSignLocalhostMs !== undefined) {
        check(
            errors,
            'autoSignLocalhostMs',
            AUTO_SIGN_LOCALHOST_OPTIONS.includes(r.autoSignLocalhostMs),
            'must be one of the allowed auto-sign timeouts (off / 5 min / 1 hour)',
        );
    }
    if (r.blockedOrigins !== undefined) {
        check(
            errors,
            'blockedOrigins',
            Array.isArray(r.blockedOrigins) && r.blockedOrigins.every(isString),
            'must be an array of origin strings',
        );
    }
    // slice 5: `confirmModalSlices` is GONE. The confirm pipeline is
    // unconditional, so the field is neither read nor validated. An existing
    // vault may still carry it; the validator checks named fields rather than
    // rejecting unknown ones, so a leftover key is inert.
    // v2-tolerant (§4.8): pre-flight privacy mode.
    if (r.preflightPrivacy !== undefined) {
        check(
            errors,
            'preflightPrivacy',
            isOneOf(r.preflightPrivacy, PREFLIGHT_PRIVACY_MODES),
            `must be one of ${PREFLIGHT_PRIVACY_MODES.join(', ')}`,
        );
    }
    if (r.blocklistAuditLog !== undefined) {
        check(
            errors,
            'blocklistAuditLog',
            Array.isArray(r.blocklistAuditLog)
                && r.blocklistAuditLog.every((entry) =>
                    isPlainObject(entry)
                    && Number.isFinite(entry.at)
                    && (entry.action === 'add' || entry.action === 'remove')
                    && isNonEmptyString(entry.entry)
                    && (entry.evictedSiteIds === undefined
                        || (Array.isArray(entry.evictedSiteIds)
                            && entry.evictedSiteIds.every(isString)))),
            'must be an array of audit-entry objects',
        );
    }
    if (r.signThrottle !== undefined) {
        check(
            errors,
            'signThrottle',
            isPlainObject(r.signThrottle)
                // Both fields v2-tolerant individually; undefined falls
                // back to the default at read time.
                && (r.signThrottle.burst === undefined
                    || (Number.isInteger(r.signThrottle.burst)
                        && r.signThrottle.burst >= SIGN_THROTTLE_BURST_MIN
                        && r.signThrottle.burst <= SIGN_THROTTLE_BURST_MAX))
                && (r.signThrottle.windowMs === undefined
                    || (Number.isInteger(r.signThrottle.windowMs)
                        && r.signThrottle.windowMs >= SIGN_THROTTLE_WINDOW_MS_MIN
                        && r.signThrottle.windowMs <= SIGN_THROTTLE_WINDOW_MS_MAX)),
            'malformed',
        );
    }
    if (r.walletMode !== undefined) {
        check(
            errors,
            'walletMode',
            isOneOf(r.walletMode, WALLET_MODES),
            `must be one of ${WALLET_MODES.join(', ')}`,
        );
    }
    // §20.5: the verified watcher<->signer partner record.
    // Shape-checked only (no re-derivation of keyIds): `pairPartner` is the
    // sole writer and it validates the payload cryptographically before the
    // record ever reaches here. The point of this check is that a corrupt
    // persisted blob can't crash the settings read.
    if (r.partnerPairing !== undefined && r.partnerPairing !== null) {
        const pp = /** @type {any} */ (r.partnerPairing);
        check(
            errors,
            'partnerPairing',
            isPlainObject(pp)
                && (pp.walletMode === 'watcher' || pp.walletMode === 'signer')
                && isString(pp.label)
                && isNonEmptyString(pp.keySetId)
                && Array.isArray(pp.keys)
                && pp.keys.length > 0
                && pp.keys.every((k) =>
                    isPlainObject(k)
                    && isNonEmptyString(k.chainId)
                    && isNonEmptyString(k.path)
                    && isNonEmptyString(k.publicKey)
                    && isNonEmptyString(k.chainCode)
                    && isNonEmptyString(k.keyId))
                && (pp.sharedChainIds === undefined
                    || (Array.isArray(pp.sharedChainIds) && pp.sharedChainIds.every(isString)))
                && isNonEmptyString(pp.pairedAt),
            'must be null or a verified partner-pairing record',
        );
    }
    if (r.activeNetwork !== undefined) {
        check(
            errors,
            'activeNetwork',
            isOneOf(r.activeNetwork, NETWORKS),
            `must be one of ${NETWORKS.join(', ')}`,
        );
    }
    // One chainId per network. Only the key set is checked: a chain the
    // registry has since dropped must not make the record unreadable, and
    // the readers fall back on their own when the slot points nowhere.
    if (r.lastUsedChain !== undefined) {
        check(
            errors,
            'lastUsedChain',
            isPlainObject(r.lastUsedChain)
                && Object.entries(r.lastUsedChain).every(([network, chainId]) =>
                    isOneOf(network, NETWORKS) && isNonEmptyString(chainId)),
            `must map a network (${NETWORKS.join(', ')}) to a chainId when present`,
        );
    }
    if (r.showFiatInHistory !== undefined) {
        check(
            errors,
            'showFiatInHistory',
            isBoolean(r.showFiatInHistory),
            'must be a boolean when present',
        );
    }
    if (r.watch !== undefined) {
        check(
            errors,
            'watch',
            isPlainObject(r.watch)
                && isBoolean(r.watch.enabled)
                && isOneOf(r.watch.tokenMode, WATCH_TOKEN_MODES)
                && isOneOf(r.watch.startIn, WATCH_START_MODES)
                && isBoolean(r.watch.showTotal)
                && isBoolean(r.watch.backgroundActivityCheck),
            'malformed',
        );
    }
    if (r.quietHours !== undefined) {
        check(
            errors,
            'quietHours',
            isPlainObject(r.quietHours)
                && isBoolean(r.quietHours.enabled)
                && QUIET_HOURS_TIME_RE.test(r.quietHours.start)
                && QUIET_HOURS_TIME_RE.test(r.quietHours.end),
            "must be { enabled: boolean, start: 'HH:MM', end: 'HH:MM' } when present",
        );
    }
    // §6 M4.2 event sounds. Additive TOP-LEVEL field, so no version bump
    // and no migration: an absent `sounds` inflates to the silent default.
    // The value grammar is deliberately loose (ruling I-75): any family
    // key, any non-empty id, because a palette rename must never make a
    // stored record unreadable. An id the palette no longer knows falls
    // back to the family default at read time (`pickedSoundForFamily`)
    // rather than failing validation here.
    if (r.sounds !== undefined) {
        check(
            errors,
            'sounds',
            isPlainObject(r.sounds)
                && isBoolean(r.sounds.enabled)
                && isRecordOf(r.sounds.perKind, isNonEmptyString),
            'must be { enabled: boolean, perKind: Record<familyKey, soundId> } when present',
        );
    }
    if (r.customChains !== undefined) {
        // Only enforces "array of plain objects" here. Per-descriptor
        // validation runs in the `chainRegistry.addCustomChain` host route
        // (`addCustomChain` in flows/customChains.js) via
        // `validateChainDescriptor` before the descriptor is appended.
        // A corrupt persisted blob (the field somehow ended up with a
        // malformed descriptor) is skipped row by row at load time by
        // `hydrateCustomChainsFromSettings` (registry/hydrateCustomChains.js),
        // never raised to the user.
        check(
            errors,
            'customChains',
            Array.isArray(r.customChains)
                && r.customChains.every((entry) => isPlainObject(entry)),
            'must be an array of ChainDescriptor objects',
        );
    }

    return result(errors);
}

// ---------------------------------------------------------------------------
// Sparse storage (§35.10 / §36.6, the "FreeWallet rule"): the vault stores
// only what DIFFERS from the current release's defaults. `deflateSettings`
// runs before persistence and drops every field whose value equals the
// code default; `inflateSettings` runs on read and lays the stored deltas
// over `createDefaultSettings()`. A default retuned in a later release
// therefore reaches every wallet whose user never overrode that field.
//
// Chain-keyed records (fees, sdkEndpoints) are the one
// exception to plain diffing: their KEYS are load-bearing (they encode
// which chains are active, see seedChainIds), so entries always survive
// even when emptied to {}; only null preference fields inside them are
// dropped (null and absent both mean "follow the release default").

/** Structural equality for JSON-ish settings data. */
function deepEqual(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
        return a.every((v, i) => deepEqual(v, b[i]));
    }
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
}

const CHAIN_KEYED_FIELDS = ['fees', 'sdkEndpoints'];

/**
 * Reduce a full Settings record to the stored form: only deltas vs
 * `createDefaultSettings()` survive, plus `schemaVersion` and the
 * chain-keyed records' entries (with null fields dropped).
 *
 * @param {Settings} full
 * @returns {Record<string, unknown>}
 */
export function deflateSettings(full) {
    if (!isPlainObject(full)) return full;
    const defaults = createDefaultSettings();
    const out = { schemaVersion: full.schemaVersion };
    for (const [k, v] of Object.entries(full)) {
        if (k === 'schemaVersion') continue;
        if (CHAIN_KEYED_FIELDS.includes(k)) {
            const entries = dropNullFieldsPerEntry(v);
            if (entries && Object.keys(entries).length > 0) out[k] = entries;
            continue;
        }
        const deflated = deflateValue(v, defaults[k]);
        if (deflated !== OMIT) out[k] = deflated;
    }
    return out;
}

const OMIT = Symbol('omit');

function deflateValue(value, defaultValue) {
    if (deepEqual(value, defaultValue)) return OMIT;
    if (isPlainObject(value) && isPlainObject(defaultValue)) {
        // One-level-deep objects (privacy, notifications, grace, ...):
        // keep only the differing sub-fields.
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (!deepEqual(v, defaultValue[k])) out[k] = v;
        }
        return Object.keys(out).length > 0 ? out : OMIT;
    }
    return value;
}

/** Per-chain entries survive with their null preference fields dropped. */
function dropNullFieldsPerEntry(record) {
    if (!isPlainObject(record)) return record;
    const out = {};
    for (const [chainId, entry] of Object.entries(record)) {
        if (!isPlainObject(entry)) { out[chainId] = entry; continue; }
        const kept = {};
        for (const [k, v] of Object.entries(entry)) {
            if (v !== null) kept[k] = v;
        }
        out[chainId] = kept;
    }
    return out;
}

/**
 * Lay a stored (sparse) record over the current release's defaults to
 * produce the full Settings record every reader sees. Stored values win;
 * one-level-deep objects merge; chain-keyed entries are taken verbatim
 * (their absent preference fields resolve later, against the chain
 * descriptor, via resolveFeeConfig).
 *
 * @param {Record<string, unknown> | null | undefined} stored
 * @returns {Settings}
 */
export function inflateSettings(stored) {
    const defaults = createDefaultSettings();
    if (!isPlainObject(stored)) return defaults;
    const out = { ...defaults };
    for (const [k, v] of Object.entries(stored)) {
        if (v === undefined) continue;
        if (isPlainObject(v) && isPlainObject(defaults[k]) && !CHAIN_KEYED_FIELDS.includes(k)) {
            out[k] = { ...defaults[k], ...v };
        } else {
            out[k] = v;
        }
    }
    out.schemaVersion = stored.schemaVersion ?? defaults.schemaVersion;
    return out;
}
