// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// ChainRegistry: the chain set as data, not code. UI surfaces enumerate
// `registry.supportedChains()` and render from descriptor metadata (§9.7).
// Adding a chain means adding a descriptor; no code changes to pickers,
// filters, or forms.

import { BUNDLED_DESCRIPTORS } from './descriptors/index.js';
import { customChainReservedIdError, validateChainDescriptor } from './validate.js';
import { counterwalletDerivationPath } from '../crypto/counterwallet.js';
import { isFreeWalletFormat } from '../schemas/constants.js';

export class ChainRegistry {
    /**
     * @param {{ bundled?: import('./validate.js').ChainDescriptor[], userAdded?: import('./validate.js').ChainDescriptor[] }} [opts]
     */
    constructor(opts = {}) {
        const bundled = opts.bundled ?? BUNDLED_DESCRIPTORS;
        /** @type {Map<string, import('./validate.js').ChainDescriptor>} */
        this._entries = new Map();
        // Change channel for UI surfaces (§9.7 hot-swap contract): every
        // mutation bumps the version and notifies subscribers, so a surface
        // re-reads supportedChains() instead of freezing the answer at import
        // time (shared/hooks/useSupportedChains.js is the React consumer).
        this._version = 0;
        /** @type {Set<() => void>} */
        this._listeners = new Set();
        for (const d of bundled) this._install(d, false);
        for (const d of opts.userAdded ?? []) this._install(d, true);
    }

    /** Monotonic counter, bumped on every descriptor mutation. */
    getVersion() {
        return this._version;
    }

    /**
     * Subscribe to descriptor changes (addCustom / removeCustom /
     * applyRemoteDescriptors). Returns the unsubscribe function.
     *
     * @param {() => void} fn
     * @returns {() => void}
     */
    subscribe(fn) {
        this._listeners.add(fn);
        return () => { this._listeners.delete(fn); };
    }

    _notify() {
        this._version += 1;
        // Copy before iterating so a listener that unsubscribes mid-notify
        // cannot disturb the walk, and a throwing listener never starves the rest.
        for (const fn of Array.from(this._listeners)) {
            try { fn(); } catch { /* listener errors never escape the registry */ }
        }
    }

    /** @param {import('./validate.js').ChainDescriptor} descriptor */
    _install(descriptor, isUserAdded) {
        const res = validateChainDescriptor(descriptor);
        if (!res.ok) {
            throw new Error(
                `ChainRegistry: invalid descriptor "${descriptor?.id}": ${res.errors.join('; ')}`,
            );
        }
        const reserved = isUserAdded ? customChainReservedIdError(descriptor) : null;
        if (reserved) {
            throw new Error(`ChainRegistry: invalid descriptor "${descriptor?.id}": ${reserved}`);
        }
        if (this._entries.has(descriptor.id)) {
            throw new Error(
                `ChainRegistry: duplicate chain id "${descriptor.id}"`,
            );
        }
        this._entries.set(descriptor.id, { ...descriptor, isUserAdded });
    }

    /** @param {string} chainId */
    get(chainId) {
        return this._entries.get(chainId);
    }

    /** @param {string} chainId */
    has(chainId) {
        return this._entries.has(chainId);
    }

    /** @returns {import('./validate.js').ChainDescriptor[]} */
    supportedChains() {
        return Array.from(this._entries.values());
    }

    /** @param {string} coin  e.g. 'bitcoin' */
    byCoin(coin) {
        return this.supportedChains().filter((d) => d.coin === coin);
    }

    /** @param {'mainnet' | 'testnet' | 'regtest'} networkKind */
    byNetworkKind(networkKind) {
        return this.supportedChains().filter(
            (d) => d.networkKind === networkKind,
        );
    }

    coins() {
        return Array.from(new Set(this.supportedChains().map((d) => d.coin)));
    }

    /**
     * Forward lookup: given a chainId, return the descriptor or `null`.
     *
     * @param {string} chainId
     * @returns {import('./validate.js').ChainDescriptor | null}
     */
    descriptorFor(chainId) {
        return this._entries.get(chainId) ?? null;
    }

    /**
     * Reverse lookup: given (coin, networkKind) from an Address record,
     * return the matching chainId, or `null` if no descriptor matches.
     *
     * @param {string} coin          e.g. 'bitcoin'
     * @param {'mainnet' | 'testnet' | 'regtest'} networkKind
     * @returns {string | null}
     */
    chainIdFor(coin, networkKind) {
        for (const d of this._entries.values()) {
            if (d.coin === coin && d.networkKind === networkKind) return d.id;
        }
        return null;
    }

    /**
     * Resolve the BIP-style derivation path for a (chain, addressType,
     * account, change, index) tuple. Returns null if the chain or address
     * type isn't registered.
     *
     * A FreeWallet wallet (either format) does not use the descriptor's
     * templates at all: it derives one chain, `m/0'/<change>/<index>`,
     * shared by every address type (§19.7). Resolving that here rather
     * than at each call site is deliberate - address derivation,
     * restore-discovery and the dry-run restore check all ask this one
     * function, and a legacy wallet whose three answers disagreed would
     * report a correct backup as broken.
     *
     * @param {string} chainId
     * @param {string} addressType
     * @param {number} accountIndex
     * @param {0 | 1} change   BIP44 branch: 0 external (receive/dispenser), 1 internal change (§16)
     * @param {number} index
     * @param {{ format?: 'bip39' | 'counterwallet-legacy' | 'freewallet-bip39' | 'wif-only' }} [opts]
     */
    derivationPathFor(chainId, addressType, accountIndex, change, index, opts = {}) {
        const d = this._entries.get(chainId);
        if (!d) return null;
        if (isFreeWalletFormat(opts.format)) {
            // Counterwallet had a single account, so there is no path
            // level to put a second one on. Deriving account 1 from the
            // account-0 path would hand back addresses that already
            // belong to account 0 - silently, and with real funds on
            // them - so refuse instead.
            if (accountIndex !== 0) {
                throw new Error(
                    `derivationPathFor: ${opts.format} wallets have a single account (m/0'/C/I); `
                    + `cannot derive account ${accountIndex}`,
                );
            }
            return counterwalletDerivationPath(change, index);
        }
        const template = d.derivationPaths[addressType];
        if (!template) return null;
        // Anchored expansion of the fixed `A'/C/I` tail (validateChainDescriptor
        // guarantees the `m/<purpose>'/<coin-type>'/A'/C/I` shape). Matching the
        // trailing segment as a unit prevents an un-anchored single-char replace
        // from ever landing a substitution in the wrong path segment.
        return template.replace(
            /A'\/C\/I$/,
            `${accountIndex}'/${change}/${index}`,
        );
    }

    /**
     * Register a user-added chain at runtime (Developer Mode). Validates
     * the descriptor and sets isUserAdded = true.
     *
     * @param {import('./validate.js').ChainDescriptor} descriptor
     */
    addCustom(descriptor) {
        this._install(descriptor, true);
        this._notify();
    }

    /** @param {string} chainId */
    removeCustom(chainId) {
        const entry = this._entries.get(chainId);
        if (!entry) return false;
        if (!entry.isUserAdded) {
            throw new Error(
                `ChainRegistry: "${chainId}" is bundled and cannot be removed`,
            );
        }
        const removed = this._entries.delete(chainId);
        if (removed) this._notify();
        return removed;
    }

    /**
     * Hot-swap verified remote descriptors in place (§9.7 registry sync).
     * Additive-only: existing ids are replaced with the remote copy, new ids
     * are added, nothing is ever removed, and a user-added custom chain is
     * never clobbered by a remote id collision (the user's copy wins).
     * Callers MUST have signature-verified and validated the batch first
     * (syncChainRegistryFromHub in ./remote.js is the sanctioned path).
     *
     * @param {import('./validate.js').ChainDescriptor[]} descriptors
     * @returns {{ added: string[], updated: string[], skipped: string[] }}
     */
    applyRemoteDescriptors(descriptors) {
        const added = [], updated = [], skipped = [];
        for (const d of descriptors) {
            const res = validateChainDescriptor(d);
            if (!res.ok) {
                throw new Error(
                    `ChainRegistry: invalid remote descriptor "${d?.id}": ${res.errors.join('; ')}`,
                );
            }
        }
        for (const d of descriptors) {
            const existing = this._entries.get(d.id);
            if (existing?.isUserAdded) { skipped.push(d.id); continue; }
            this._entries.set(d.id, { ...d, isUserAdded: false });
            (existing ? updated : added).push(d.id);
        }
        // A fully-skipped batch changed nothing, so it must not wake subscribers.
        if (added.length || updated.length) this._notify();
        return { added, updated, skipped };
    }
}

// Shared default instance (lazy singleton). Consumers across the app hold
// module-level `defaultRegistry()` references; sharing one instance is what
// lets a verified remote registry sync (applyRemoteDescriptors) hot-swap
// descriptors for every surface at once. Holding the INSTANCE is what is
// shared, never a snapshot of its answer: a surface that needs the chain
// list reads supportedChains() at render time (useSupportedChains re-renders
// it on every mutation), because a module-scope copy freezes the list at
// import and the sync lands after that. Tests that mutate build their own
// `new ChainRegistry()` instead.
let _defaultRegistry = null;
export const defaultRegistry = () => (_defaultRegistry ??= new ChainRegistry());

/**
 * Chain ids a newly created or imported wallet starts with: every bundled
 * mainnet descriptor, in bundle order (the import flow opens on the first).
 * Users change the set later in Settings. Derived from the static bundle,
 * never the live instance: hub-synced descriptors install as non-user-added
 * and may have no SDK adapter, and a module-scope read would race the sync.
 *
 * @param {import('./validate.js').ChainDescriptor[]} [descriptors]
 * @returns {string[]}
 */
export function defaultOnboardingChainIds(descriptors = BUNDLED_DESCRIPTORS) {
    return descriptors.filter((d) => d.networkKind === 'mainnet').map((d) => d.id);
}

/** The one onboarding default every shell imports (web, mobile, extension, desktop). */
export const DEFAULT_ONBOARDING_CHAIN_IDS = defaultOnboardingChainIds();

export { BUNDLED_DESCRIPTORS } from './descriptors/index.js';
export {
    validateChainDescriptor,
    ADDRESS_TYPE_BIP44_PURPOSE_SLOT,
    FAMILY_MAINNET_COIN_TYPE_SLOT,
    FAMILY_NETWORK_WIF_BYTE,
    FAMILY_RBF_SUPPORTED,
    FAMILY_FEE_UNIT,
} from './validate.js';
export {
    COMMON_ACTIONS,
    BTC_EXCLUSIVE_ACTIONS,
    PROTOCOL_ONLY_ACTIONS,
    BITCOIN_ACTIONS,
    DOGECOIN_ACTIONS,
    LITECOIN_ACTIONS,
    AUTHORABLE_ACTIONS,
} from './actions.js';
export {
    FEE_UNITS,
    FEE_STRATEGY_NAMES,
    ADS_DONATION_ADDRESS_PLACEHOLDER,
    isDonationAddressConfigured,
} from './validate.js';
export { filterChainsForUser, isChainVisibleToUser, coinFamiliesForUser } from './visibility.js';
export { hydrateCustomChainsFromSettings } from './hydrateCustomChains.js';
export {
    reconcileCustomChainsFromSettings,
    clearUserAddedChains,
    createCustomChainSync,
} from './hydrateCustomChains.js';
// The signed hub sync (./remote.js) is re-exported by ./namespace.js, the core
// barrel's `registry` namespace, not here: this module is on the web shell's
// first paint and the sync's Ed25519 verifier is not.
