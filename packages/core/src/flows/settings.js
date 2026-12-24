// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// settings: read + patch the Settings record. Sits above the
// raw `vault.settings.get/put` primitives so callers don't need to
// reason about the default-vs-persisted state, the schema validator,
// or the deep-merge semantics every time.
//
// Patch model: deep merge.
//   - Top-level scalars (theme, autolockMinutes, language, etc.) are
//     replaced when the patch carries them.
//   - Nested plain objects (privacy, notifications, grace, ads) merge;
//     caller can flip a single sub-flag without restating the rest.
//   - Chain-keyed records (sdkEndpoints, fees) merge by
//     chainId; caller updating one chain's endpoint keeps the other
//     chains untouched.
//   - An empty object replaces the object at that path, which lets reset
//     actions clear maps. Keyboard bindings are also replaced as one map
//     so removing one override does not leave its persisted key behind.
//   - Arrays / primitives / null in the patch always replace.
//
// Validation runs on the merged record before persistence; an invalid
// patch throws and the on-disk record stays untouched.

import {
    createDefaultAdsSettings,
    createDefaultSettings,
    resolveFeeConfig,
    validateSettings,
} from '../schemas/settings.js';
import { ADS_AMOUNTS } from '../schemas/adsAmounts.js';
import { defaultRegistry } from '../registry/index.js';
import { compareDecimalStrings } from '../shared/utils/amountFormat.js';
import { DEFAULT_COLOR_THEME_ID } from '../theme/applyTheme.js';

export { DEFAULT_COLOR_THEME_ID };

export function withThemeDefaults(settings) {
    return {
        ...settings,
        colorTheme: settings.colorTheme ?? DEFAULT_COLOR_THEME_ID,
        importedThemes: settings.importedThemes ?? [],
    };
}

/**
 * Return the persisted Settings record, falling back to the default
 * when no record exists yet (fresh install pre-`ensureSettings`).
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @returns {Promise<import('../schemas/settings.js').Settings>}
 */
export async function getSettings(vault) {
    if (!vault) throw new Error('getSettings: vault is required');
    const current = await vault.settings.get();
    return current ? withThemeDefaults(current) : createDefaultSettings();
}

/**
 * Apply a deep-merge patch to the current Settings record, validate
 * the result, persist, and return the merged record.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {Record<string, unknown>} patch
 * @returns {Promise<import('../schemas/settings.js').Settings>}
 */
export async function updateSettings(vault, patch) {
    if (!vault) throw new Error('updateSettings: vault is required');
    if (patch === null || typeof patch !== 'object') {
        throw new Error('updateSettings: patch must be an object');
    }
    // Custom chains are written by the add and remove routes, which validate
    // each descriptor, cap its size, and keep the live registry and endpoint
    // overrides in step with the stored list. A patch would skip all of that.
    if (patch.customChains !== undefined) {
        throw new Error('updateSettings: customChains is written through addCustomChain and removeCustomChain');
    }
    // A patch is read, merged and written back. Two patches in flight would
    // both read the same record and the later write would drop the earlier
    // one's keys, so each vault takes its patches one at a time.
    return serializeSettingsWrites(vault, () => applyPatch(vault, patch));
}

/** Tail of each vault's settings write queue; a failed write never blocks the next. */
const writeQueues = new WeakMap();

/**
 * Run a read-modify-write of the Settings record after every earlier one on
 * the same vault has finished. Any flow that reads the record and puts it
 * back goes through here, or its write can erase a patch made in between.
 * The task must not start another serialized write: it would wait on itself.
 *
 * @template T
 * @param {object} vault
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export function serializeSettingsWrites(vault, task) {
    if (vault === null || typeof vault !== 'object') return task();
    const previous = writeQueues.get(vault) ?? Promise.resolve();
    const run = previous.then(task);
    writeQueues.set(vault, run.catch(() => {}));
    return run;
}

async function applyPatch(vault, patch) {
    const current = await getSettings(vault);
    const patched = normalizeAdsCurrencyPatch(current, patch, deepMerge(current, patch));
    const merged = normalizeChainScopedDefaults(patched);
    const validation = validateSettings(merged);
    if (!validation.ok) {
        const detail = (validation.errors ?? [])
            .map((e) => (e?.path ? `${e.path}: ${e.message}` : String(e?.message ?? e)))
            .join('; ');
        throw new Error(`updateSettings: invalid settings: ${detail}`);
    }
    await vault.settings.put(merged);
    return merged;
}

function normalizeAdsCurrencyPatch(current, patch, merged) {
    const storedAds = isPlainObject(current.ads) ? current.ads : {};
    const currentAds = { ...createDefaultAdsSettings(storedAds.currency), ...storedAds };
    const nextCurrency = merged?.ads?.currency;
    if (typeof nextCurrency !== 'string' || nextCurrency === currentAds.currency) return merged;
    if (!Object.hasOwn(ADS_AMOUNTS, nextCurrency)) {
        throw new Error(`updateSettings: no automatic donation amounts for ${nextCurrency}`);
    }

    const hasMoney = compareDecimalStrings(currentAds.queued, '0') !== 0
        || compareDecimalStrings(currentAds.donated, '0') !== 0
        || currentAds.donationCount > 0;
    if (hasMoney || currentAds.reserved != null) {
        throw new Error('updateSettings: cannot change ads currency while its queue has money or a reservation');
    }

    const patchAds = patch.ads;
    const defaults = createDefaultAdsSettings(nextCurrency);
    let perTransaction = merged.ads?.perTransaction;
    if (patchAds?.perTransaction === undefined) {
        perTransaction = compareDecimalStrings(currentAds.perTransaction, '0') === 0
            ? '0'
            : defaults.perTransaction;
    }
    const sendAt = patchAds?.sendAt !== undefined ? merged.ads?.sendAt : defaults.sendAt;
    return { ...merged, ads: { ...merged.ads, perTransaction, sendAt } };
}

function isPlainObject(v) {
    if (v === null || typeof v !== 'object') return false;
    if (Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
}

function deepMerge(base, patch, path = '') {
    if (!isPlainObject(patch)) return patch;
    if (!isPlainObject(base)) return { ...patch };
    // Only a nested map is replaced; an empty top-level patch changes nothing.
    if (path && (Object.keys(patch).length === 0 || path === 'keyboard.bindings')) return { ...patch };
    const out = { ...base };
    for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) continue;
        if (isPlainObject(v) && isPlainObject(base[k])) {
            out[k] = deepMerge(base[k], v, path ? `${path}.${k}` : k);
        } else {
            out[k] = v;
        }
    }
    return out;
}

// §35.10 / §36.6 (the FreeWallet rule): a per-chain preference written
// with a value EQUAL to the chain descriptor's current default is
// stored as null ("follow the release default") instead. Users who
// pick the default value keep following it when a later release
// retunes it; only a value that differs from the default is a real
// override. Chains the registry doesn't know (tests, stale entries)
// pass through untouched. Top-level fields need no equivalent here:
// the vault's deflate pass drops those against createDefaultSettings.
function normalizeChainScopedDefaults(settings) {
    const registry = defaultRegistry();
    let fees = settings.fees;
    for (const [chainId, entry] of Object.entries(settings.fees ?? {})) {
        const descriptor = registry.get(chainId);
        if (!descriptor || !entry) continue;
        const d = resolveFeeConfig(null, descriptor);
        const next = { ...entry };
        if (next.strategy != null && next.strategy === d.strategy) next.strategy = null;
        if (next.rbfByDefault != null && next.rbfByDefault === d.rbfByDefault) next.rbfByDefault = null;
        if (next.strategy !== entry.strategy || next.rbfByDefault !== entry.rbfByDefault) {
            if (fees === settings.fees) fees = { ...settings.fees };
            fees[chainId] = next;
        }
    }
    if (fees === settings.fees) return settings;
    return { ...settings, fees };
}
