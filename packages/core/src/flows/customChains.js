// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Custom chain registry: §9.7 / Cluster Q FOLLOWUP 2.
//
// Developer Mode lets a user plug in a non-bundled chain at runtime by
// supplying a full ChainDescriptor JSON blob. The wallet validates the
// descriptor against the bundled validator, persists it under
// `settings.customChains`, and registers it with the running
// ChainRegistry. On the next SW / renderer boot, createBackgroundHost
// re-seeds the registry from the persisted list.
//
// Flow surface (used by createBackgroundHost handlers):
//   - listCustomChains({ vault })
//       Returns the persisted descriptor list (a copy; mutating the
//       returned array is safe).
//   - addCustomChain({ vault, chainRegistry, descriptor, sdkRegistry })
//       Validates → checks for collisions against bundled + already-
//       persisted ids → persists → registers. Returns the descriptor.
//       Throws on validation failure / duplicate id. A persisted but
//       unregistered id restores its stored row, or replaces it when no
//       stored row would be installed at boot (invalid, or reserved id).
//   - replaceCustomChain validates and replaces one descriptor in one queued write.
//   - removeCustomChain({ vault, chainRegistry, chainId, sdkRegistry })
//       Removes from settings + ChainRegistry. Bundled chains can't be
//       removed (the registry's removeCustom enforces this). Returns
//       `{ removed: boolean }`.
//
// Both mutators drop the chain's cached SDK client. SDKRegistry caches one
// instance per chainId and `get()` returns it before it re-reads the
// descriptor, so removing a chain and re-adding the same id with different
// endpoints kept dialling the ORIGINAL node, signed submissions included,
// with no self-heal short of a restart: a settings save carrying no
// endpoint override reports `changed: []` and tears nothing down.
// `sdkRegistry` is optional so callers that hold none still work; the host
// routes pass it.
//
// Endpoints come from two sources, the descriptor and the chain's
// `settings.sdkEndpoints` override, so both are reset. A removal prunes the
// override in the same write, a fresh add prunes any residue an earlier
// removal left, and both mutators re-apply the live override map from the
// record just persisted (a stale override otherwise came back on the next
// boot or settings.get and redirected the re-added chain to the old node).
//
// Per-descriptor validation re-runs at write time so a user can paste a
// JSON descriptor without trusting that the source verified the shape.
// The settings-schema validator only enforces "array of plain objects"
// because a future ChainDescriptor schema bump should not retroactively
// invalidate already-persisted records; the registry's own validator
// is the single source of truth for "is this descriptor usable?".

import { customChainReservedIdError, validateChainDescriptor } from '../registry/validate.js';
import { serializeSettingsWrites } from './settings.js';

// A pasted descriptor is stored in the vault settings and read on every boot,
// so its serialized size is capped well above any real descriptor.
export const MAX_CUSTOM_DESCRIPTOR_CHARS = 32768;

async function readSettings(vault) {
    return vault.settings.get();
}

async function writeSettings(vault, next) {
    await vault.settings.put(next);
}

function asList(settings) {
    const list = settings?.customChains;
    return Array.isArray(list) ? list.slice() : [];
}

/**
 * Persisted custom-chain descriptors, in insertion order.
 *
 * @param {{ vault: any }} args
 * @returns {Promise<object[]>}
 */
export async function listCustomChains({ vault }) {
    const settings = await readSettings(vault);
    return asList(settings);
}
function assertCustomDescriptor(descriptor) {
    if (!descriptor || typeof descriptor !== 'object')
        throw new Error('The network description must be a JSON object.');
    if (JSON.stringify(descriptor).length > MAX_CUSTOM_DESCRIPTOR_CHARS)
        throw new Error('The network description is too large.');
    const res = validateChainDescriptor(descriptor);
    if (!res.ok) throw new Error(`This network can't be added. ${res.errors.join('; ')}`);
    const reserved = customChainReservedIdError(descriptor);
    if (reserved) throw new Error(`This network can't be added. ${reserved}`);
}

/**
 * Result of addCustomChain and of the chainRegistry.addCustomChain route.
 * @typedef {object} AddCustomChainResult
 * @property {object} descriptor  The registered descriptor (the stored row when `restored`).
 * @property {true} [restored]    An installable stored same-id row was registered instead; nothing written.
 * @property {true} [replaced]    Stored same-id rows that boot would skip were replaced by the pasted descriptor.
 */
/** @typedef {{ descriptor: object }} ReplaceCustomChainResult */
/**
 * Validate, persist, and register a user-supplied ChainDescriptor.
 *
 * When the id is already persisted but not registered, the first stored row
 * that passes validation and the reserved-id check is registered instead
 * (`restored: true`, nothing written); when no stored row does, the new
 * descriptor replaces them
 * (`replaced: true`). Either way the vault and the registry agree.
 *
 * @param {{ vault: any, chainRegistry: any, descriptor: object, sdkRegistry?: any }} args
 * @returns {Promise<AddCustomChainResult>}
 */
export async function addCustomChain({ vault, chainRegistry, descriptor, sdkRegistry }) {
    assertCustomDescriptor(descriptor);
    if (chainRegistry?.has?.(descriptor.id)) {
        throw new Error(`The network "${descriptor.id}" is already registered.`);
    }
    // Queued with every other Settings read-modify-write, so a concurrent save
    // can neither drop this chain nor be erased by it (rollback included).
    return serializeSettingsWrites(vault, () => addCustomChainNow({ vault, chainRegistry, descriptor, sdkRegistry }));
}

/** @param {{ vault: any, chainRegistry: any, descriptor: object, sdkRegistry?: any }} args */
async function addCustomChainNow({ vault, chainRegistry, descriptor, sdkRegistry }) {
    // Re-checked in the queue: a same-id add queued ahead may have registered it.
    if (chainRegistry?.has?.(descriptor.id)) {
        throw new Error(`The network "${descriptor.id}" is already registered.`);
    }
    const settings = await readSettings(vault);
    if (!settings) {
        throw new Error('Settings are unavailable, so the network was not added.');
    }
    const list = asList(settings);
    const firstSameId = list.findIndex((d) => d?.id === descriptor.id);
    if (firstSameId !== -1) {
        // Persisted but not registered. Decide by the stored rows the way boot
        // does: the first one this build accepts is the chain, so register THAT
        // row with its own override and write nothing. The caller learns via
        // `restored` that its paste was not what got installed.
        const stored = list.find((d) => d?.id === descriptor.id
            && validateChainDescriptor(d).ok
            && !customChainReservedIdError(d));
        if (stored) {
            chainRegistry.addCustom(stored);
            dropCachedSdk(sdkRegistry, descriptor.id);
            refreshEndpointOverrides(sdkRegistry, settings);
            return { descriptor: stored, restored: true };
        }
    }
    // Persist first; if the addCustom call throws (race against another
    // handler that just registered the same id), the persisted record
    // is rolled back below. The new row drops any endpoint override and fee
    // entry for this id, since no live persisted descriptor owns them (a window
    // that had not yet heard of a removal can still have saved a rate for it). Stored same-id rows that
    // reach here all fail validation or the reserved-id check, so boot skips
    // them: the new row takes the first one's place and the rest go, or the
    // vault keeps a dead chain.
    const kept = list.filter((d) => d?.id !== descriptor.id);
    kept.splice(firstSameId === -1 ? kept.length : firstSameId, 0, descriptor);
    const next = withoutFeeEntry(
        withoutEndpointOverride({ ...settings, customChains: kept }, descriptor.id),
        descriptor.id,
    );
    await writeSettings(vault, next);
    try {
        chainRegistry.addCustom(descriptor);
    } catch (err) {
        // Roll back the persisted record so the next boot doesn't try
        // to seed an already-rejected descriptor.
        const rolled = { ...settings, customChains: list };
        await writeSettings(vault, rolled);
        throw err;
    }
    // Only after the registration stands: the rollback path above leaves
    // the descriptor unregistered, so there is nothing to rebuild from.
    dropCachedSdk(sdkRegistry, descriptor.id);
    refreshEndpointOverrides(sdkRegistry, next);
    return firstSameId === -1 ? { descriptor } : { descriptor, replaced: true };
}
function replacementSettings(settings, list, chainId, descriptor) {
    const oldIndex = list.findIndex((row) => row?.id === chainId);
    const keep = (row) => row?.id !== chainId && row?.id !== descriptor.id;
    const keptBefore = list.slice(0, oldIndex).filter(keep).length;
    const nextList = list.filter(keep);
    nextList.splice(keptBefore, 0, descriptor);
    let next = withoutEndpointOverride({ ...settings, customChains: nextList }, chainId);
    next = withoutFeeEntry(next, chainId);
    next = withoutEndpointOverride(next, descriptor.id);
    return withoutFeeEntry(next, descriptor.id);
}
function persistedInstallable(list, chainId) {
    return list.some((row) => row?.id === chainId
        && validateChainDescriptor(row).ok
        && !customChainReservedIdError(row));
}
async function restoreReplacement({ vault, chainRegistry, settings, chainId, previous }) {
    try {
        if (!chainRegistry?.has?.(chainId)) chainRegistry.addCustom(previous);
    } finally {
        await writeSettings(vault, settings);
    }
}
/** @returns {Promise<ReplaceCustomChainResult>} */
export async function replaceCustomChain({ vault, chainRegistry, chainId, descriptor, sdkRegistry }) {
    if (typeof chainId !== 'string' || !chainId) {
        throw new Error('replaceCustomChain: chainId is required');
    }
    assertCustomDescriptor(descriptor);
    return serializeSettingsWrites(vault, () => replaceCustomChainNow({
        vault, chainRegistry, chainId, descriptor, sdkRegistry,
    }));
}

async function replaceCustomChainNow({ vault, chainRegistry, chainId, descriptor, sdkRegistry }) {
    const settings = await readSettings(vault);
    if (!settings) throw new Error('replaceCustomChain: settings store unavailable');
    const list = asList(settings);
    const previous = list.find((row) => row?.id === chainId);
    const live = chainRegistry?.get?.(chainId);
    if (!live?.isUserAdded) {
        if (live) throw new Error(`removeCustomChain: "${chainId}" is a bundled chain and cannot be removed`);
        throw new Error(`replaceCustomChain: "${chainId}" is not a registered custom network`);
    }
    if (!previous) throw new Error(`replaceCustomChain: "${chainId}" is not stored in settings`);
    if (descriptor.id !== chainId
        && (chainRegistry?.has?.(descriptor.id) || persistedInstallable(list, descriptor.id))) {
        throw new Error(`The network "${descriptor.id}" is already registered.`);
    }
    if (await networkHoldsAddresses(vault, previous)) {
        throw new Error(
            `removeCustomChain: "${chainId}" still holds addresses in a wallet account, so it can't be removed. Its funds stay reachable while the network is installed.`,
        );
    }
    const next = replacementSettings(settings, list, chainId, descriptor);
    await writeSettings(vault, next);
    try {
        chainRegistry.removeCustom(chainId);
        chainRegistry.addCustom(descriptor);
    } catch (err) {
        await restoreReplacement({ vault, chainRegistry, settings, chainId, previous });
        throw err;
    }
    dropCachedSdk(sdkRegistry, chainId);
    if (descriptor.id !== chainId) dropCachedSdk(sdkRegistry, descriptor.id);
    refreshEndpointOverrides(sdkRegistry, next);
    return { descriptor };
}

/**
 * Return `settings` without its `sdkEndpoints[chainId]` override, leaving
 * every other chain's entry untouched. Returns the input when there is none.
 *
 * @param {Record<string, any>} settings
 * @param {string} chainId
 * @returns {Record<string, any>}
 */
function withoutEndpointOverride(settings, chainId) {
    const endpoints = settings?.sdkEndpoints;
    if (!endpoints || typeof endpoints !== 'object' || !Object.hasOwn(endpoints, chainId)) {
        return settings;
    }
    const { [chainId]: _dropped, ...rest } = endpoints;
    return { ...settings, sdkEndpoints: rest };
}

/**
 * Return `settings` without its `fees[chainId]` entry, leaving every other
 * chain's entry untouched; left behind, it renders with no descriptor to give
 * it a unit, and a re-added chain of the same id inherits its custom rate.
 *
 * @param {Record<string, any>} settings
 * @param {string} chainId
 * @returns {Record<string, any>}
 */
function withoutFeeEntry(settings, chainId) {
    const fees = settings?.fees;
    if (!fees || typeof fees !== 'object' || !Object.hasOwn(fees, chainId)) {
        return settings;
    }
    const { [chainId]: _dropped, ...rest } = fees;
    return { ...settings, fees: rest };
}

/**
 * Re-derive the live endpoint override map from a persisted Settings record,
 * so the running session matches what the next boot computes.
 *
 * @param {any} sdkRegistry
 * @param {Record<string, any>} settings
 */
function refreshEndpointOverrides(sdkRegistry, settings) {
    if (typeof sdkRegistry?.applyEndpointOverridesFromSettings !== 'function') return;
    try { sdkRegistry.applyEndpointOverridesFromSettings(settings); } catch { /* never fail the mutation on a refresh */ }
}

/**
 * Drop a chain's cached SDK client so the next `get()` rebuilds it from
 * the current descriptor. Tolerates a caller that passes no registry, and
 * a registry that predates `invalidate`; a chain with no live instance is
 * already a no-op inside `invalidate` itself.
 *
 * @param {any} sdkRegistry
 * @param {string} chainId
 */
function dropCachedSdk(sdkRegistry, chainId) {
    if (typeof sdkRegistry?.invalidate !== 'function') return;
    try { sdkRegistry.invalidate(chainId); } catch { /* never fail the mutation on a cache drop */ }
}

/**
 * Whether any stored address belongs to the descriptor's coin and network.
 * A vault without an address store holds no wallet, so nothing is in use.
 *
 * @param {any} vault
 * @param {{ coin?: string, networkKind?: string }} descriptor
 * @returns {Promise<boolean>}
 */
async function networkHoldsAddresses(vault, descriptor) {
    if (typeof vault?.addresses?.list !== 'function') return false;
    const rows = await vault.addresses.list();
    return Array.isArray(rows) && rows.some(
        (a) => a?.chain === descriptor.coin && a?.network === descriptor.networkKind,
    );
}

/**
 * @param {{ vault: any, chainRegistry: any, chainId: string, sdkRegistry?: any }} args
 * @returns {Promise<{ removed: boolean }>}
 */
export async function removeCustomChain({ vault, chainRegistry, chainId, sdkRegistry }) {
    if (typeof chainId !== 'string' || !chainId) {
        throw new Error('removeCustomChain: chainId is required');
    }
    // Queued for the same reason as addCustomChain: an endpoint save that read
    // before this write would otherwise restore the pruned override.
    return serializeSettingsWrites(vault, () => removeCustomChainNow({ vault, chainRegistry, chainId, sdkRegistry }));
}

/** @param {{ vault: any, chainRegistry: any, chainId: string, sdkRegistry?: any }} args */
async function removeCustomChainNow({ vault, chainRegistry, chainId, sdkRegistry }) {
    const settings = await readSettings(vault);
    if (!settings) {
        throw new Error('removeCustomChain: settings store unavailable');
    }
    const list = asList(settings);
    const next = list.filter((d) => d?.id !== chainId);
    const persistedRemoved = next.length !== list.length;
    const live = chainRegistry?.get?.(chainId);
    // Address records name a chain by coin and network, not by id, so a
    // removed network would leave a wallet's accounts holding addresses no
    // registered chain can show or spend. Refuse before anything is written.
    // A bundled chain under this id stays registered, so a stale row of its id
    // takes no addresses with it.
    const owned = live
        ? (live.isUserAdded ? live : null)
        : list.find((d) => d?.id === chainId);
    if (owned && await networkHoldsAddresses(vault, owned)) {
        throw new Error(
            `removeCustomChain: "${chainId}" still holds addresses in a wallet account, so it can't be removed. Its funds stay reachable while the network is installed.`,
        );
    }
    // A stale saved row can share the id of a bundled chain. Remove only the
    // unreachable row because the bundled descriptor and its settings remain live.
    if (persistedRemoved && live && !live.isUserAdded) {
        const persisted = { ...settings, customChains: next };
        await writeSettings(vault, persisted);
        dropCachedSdk(sdkRegistry, chainId);
        refreshEndpointOverrides(sdkRegistry, persisted);
        return { removed: true };
    }
    let persisted = settings;
    if (persistedRemoved) {
        persisted = withoutEndpointOverride({ ...settings, customChains: next }, chainId);
        // Keep the fee entry of a bundled chain that shares this id: that chain stays.
        if (!live || live.isUserAdded) persisted = withoutFeeEntry(persisted, chainId);
        await writeSettings(vault, persisted);
    }
    let registryRemoved = false;
    try {
        registryRemoved = Boolean(chainRegistry?.removeCustom?.(chainId));
    } catch (_err) {
        if (persistedRemoved) {
            // A failed live removal leaves the saved descriptor in place too,
            // so the running registry and the next boot keep the same chain.
            await writeSettings(vault, settings);
        }
        // Bundled chains throw; surface a friendlier error if the
        // user tried to remove one. Otherwise rethrow.
        if (live && !live.isUserAdded) {
            throw new Error(
                `removeCustomChain: "${chainId}" is a bundled chain and cannot be removed`,
            );
        }
        throw _err;
    }
    if (persistedRemoved || registryRemoved) {
        dropCachedSdk(sdkRegistry, chainId);
        // The chain is unregistered now, so this also drops its live override.
        refreshEndpointOverrides(sdkRegistry, persisted);
    }
    return { removed: persistedRemoved || registryRemoved };
}
