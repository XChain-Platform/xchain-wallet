// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Used-address discovery for a restored wallet (§15.4).
//
// A restore writes address 0 per chain. Funds an older install received at a
// later receive index, or that a send returned to a change index, sit at keys
// the wallet holds but has not written down, so the balance reads short. This
// flow walks the receive (0) and change (1) branches of every account on each
// chain the wallet already uses, at the address types the wallet already holds
// there, and writes every used address it finds as an ordinary address record.
//
// Derivation goes through the wallet's own unlocked signer, so the paths are
// exactly the ones the wallet derives for receive and change addresses (BIP39
// purpose paths, or m/0'/C/I for a FreeWallet wallet). Nothing is derived
// anywhere else. FreeWallet encodings share one gap counter because they also
// share one key index space.
//
// Usage is read through the explorer's batch route: one request answers 20
// addresses with their token ledger and their native-coin figures. An explorer
// without the route is read per address, in order, through the same SDK whose
// network policy applies the shared rate limiter. A reply the flow does not
// recognise stops that chain's scan as failed: counting it as unused would
// close the gap early and leave funds hidden behind a "done".

import { createAddress } from '../schemas/address.js';
import { addressSourceForSignerKind } from '../schemas/constants.js';
import { tickerForCoin } from '../registry/coinTicker.js';
import {
    BATCH_FEATURE_BALANCES,
    isBatchShape,
    isBatchUnsupported,
    isBatchUnsupportedError,
    rememberBatchUnsupported,
} from './balances.js';
import { branchOf } from './changeAddress.js';
import { indexSpaceSharedAcrossTypes } from './_addressIndexSpace.js';
import { defaultAddressLabelNumbered, highestDefaultAddressNumber } from './_defaultAddressLabel.js';
import { importedAddressIdsOfWallet } from './_importedAddressIds.js';
import { hardwareWalletRecord, isHardwareWallet } from './hardwareWallet.js';
import {
    scanBranch,
    scanSharedBranch,
} from './addressDiscovery/walletBranchScan.js';
import { installSdkNetworkPolicy } from '../sdk/explorerRateLimit.js';

/** BIP44 standard gap limit: this many unused addresses in a row end a branch. */
export const DISCOVERY_GAP_LIMIT = 20;

/**
 * Longest wait for one window's usage read. An explorer that never answers
 * (a blocked host, a transport stuck in backoff) fails the chain with the
 * retry message instead of leaving the check running forever.
 */
export const DISCOVERY_READ_TIMEOUT_MS = 30000;
const DISCOVERY_SCAN_CONCURRENCY = 2;

const RECEIVE_BRANCH = 0;
const CHANGE_BRANCH = 1;
/** An explorer answer the flow cannot read as used or unused. */
export class UnrecognizedExplorerReplyError extends Error {
    constructor(address, reason) {
        super(`Explorer reply for ${address} is not readable: ${reason}`);
        this.name = 'UnrecognizedExplorerReplyError';
        this.address = address;
    }
}

function isAmount(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0;
    return typeof value === 'string' && /^\+?\d+(?:\.\d+)?$/.test(value.trim());
}

function isSignedAmount(value) {
    if (typeof value === 'number') return Number.isFinite(value);
    return typeof value === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim());
}

function isPositiveAmount(value) {
    if (value === null || value === undefined) return false;
    return Number(value) > 0;
}

/**
 * Has this address been used, from its `/balances/` (token ledger) and
 * `/address/` (native coin) bodies? Throws UnrecognizedExplorerReplyError for
 * any body it cannot read, including a native figure the explorer could not
 * source (`tracker_available: false`): an address whose coin history is
 * unknown is not an unused address.
 *
 * @param {string} address
 * @param {{ balResp: unknown, addrResp: unknown }} reads
 * @returns {boolean}
 */
export function addressUsedFromReads(address, { balResp, addrResp }) {
    if (!addrResp || typeof addrResp !== 'object' || Array.isArray(addrResp)) {
        throw new UnrecognizedExplorerReplyError(address, 'no address body');
    }
    if (addrResp.tracker_available !== true) {
        throw new UnrecognizedExplorerReplyError(address, 'coin balance unavailable');
    }
    const balances = addrResp.balances;
    if (!balances || typeof balances !== 'object' || !isAmount(balances.confirmed)) {
        throw new UnrecognizedExplorerReplyError(address, 'no coin balance');
    }
    if (balances.pending != null && !isSignedAmount(balances.pending)) {
        throw new UnrecognizedExplorerReplyError(address, 'unreadable pending figure');
    }
    if (balances.received != null && !isAmount(balances.received)) {
        throw new UnrecognizedExplorerReplyError(address, 'unreadable received figure');
    }
    if (!balResp || typeof balResp !== 'object' || !Array.isArray(balResp.data)) {
        throw new UnrecognizedExplorerReplyError(address, 'no token ledger');
    }
    const utxos = addrResp.utxos && typeof addrResp.utxos === 'object' ? addrResp.utxos : {};
    return isPositiveAmount(balances.received)
        || isPositiveAmount(balances.confirmed)
        || (balances.pending != null && Number(balances.pending) !== 0)
        || isPositiveAmount(utxos.confirmed)
        || isPositiveAmount(utxos.pending)
        || balResp.data.length > 0;
}

function asError(e) {
    return e instanceof Error ? e : new Error(String(e));
}

async function perAddressUsage(sdk, addresses, opts) {
    const used = [];
    // In order, one address at a time: the SDK's network policy spaces these
    // under the shared explorer budget, and a failure stops the walk at once.
    for (const address of addresses) {
        const balResp = await sdk.getBalances(address, opts);
        const addrResp = await sdk.getAddress(address, opts);
        used.push(addressUsedFromReads(address, { balResp, addrResp }));
    }
    return used;
}

/**
 * Used or unused for each address, in order. Throws on any failure or any
 * reply it cannot read.
 *
 * @param {any} sdk
 * @param {string[]} addresses   at most BALANCES_BATCH_MAX_ADDRESSES
 * @returns {Promise<boolean[]>}
 */
export async function readAddressUsage(sdk, addresses, opts) {
    if (!sdk) throw new Error('readAddressUsage: no explorer for this chain');
    const canBatch = typeof sdk.getBalancesBatch === 'function'
        && !isBatchUnsupported(sdk, BATCH_FEATURE_BALANCES);
    if (!canBatch) return perAddressUsage(sdk, addresses, opts);
    let resp;
    try {
        resp = await sdk.getBalancesBatch(addresses, opts);
    } catch (e) {
        if (!isBatchUnsupportedError(e)) throw asError(e);
        rememberBatchUnsupported(sdk, BATCH_FEATURE_BALANCES);
        return perAddressUsage(sdk, addresses, opts);
    }
    if (!isBatchShape(resp, addresses[0])) {
        rememberBatchUnsupported(sdk, BATCH_FEATURE_BALANCES);
        return perAddressUsage(sdk, addresses, opts);
    }
    return addresses.map((address) => {
        const entry = resp[address];
        if (!entry || typeof entry !== 'object') {
            throw new UnrecognizedExplorerReplyError(address, 'missing from the batch reply');
        }
        if (entry.error) {
            const err = new Error(String(entry.error?.error || entry.error));
            if (typeof entry.error?.code === 'string') err.code = entry.error.code;
            throw err;
        }
        return addressUsedFromReads(address, { balResp: entry.balances, addrResp: entry.address });
    });
}

function throwIfAborted(signal) {
    if (!signal?.aborted) return;
    const err = new Error('Address discovery cancelled.');
    err.name = 'AbortError';
    throw err;
}

/**
 * @typedef {Object} DiscoveryChainResult
 * @property {string} chainId
 * @property {'complete' | 'failed'} status
 * @property {number} found        new address records written on this chain
 * @property {string | null} error
 */

/**
 * @typedef {Object} DiscoverWalletAddressesOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {string} walletId
 * @property {import('../signers/Signer.js').Signer} signer    the wallet's unlocked software signer
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {'mainnet' | 'testnet' | 'regtest'} [activeNetwork]  only chains on this network are read
 * @property {number} [gapLimit]                default {@link DISCOVERY_GAP_LIMIT}
 * @property {number} [readTimeoutMs]           default {@link DISCOVERY_READ_TIMEOUT_MS}
 * @property {(event: { phase: 'chain-start' | 'chain-complete' | 'chain-failed', chainId: string, found?: number, error?: string }) => void} [onProgress]
 * @property {AbortSignal} [signal]
 */

/**
 * Scan the wallet's chains for used addresses and write each one found.
 *
 * @param {DiscoverWalletAddressesOpts} opts
 * @returns {Promise<{ found: number, chains: DiscoveryChainResult[] }>}
 */
export async function discoverWalletAddresses({
    vault,
    walletId,
    signer,
    chainRegistry,
    sdkRegistry,
    activeNetwork,
    gapLimit = DISCOVERY_GAP_LIMIT,
    readTimeoutMs = DISCOVERY_READ_TIMEOUT_MS,
    onProgress = () => {},
    signal,
}) {
    if (!vault) throw new Error('discoverWalletAddresses: vault is required');
    if (typeof walletId !== 'string' || walletId.length === 0) {
        throw new Error('discoverWalletAddresses: walletId is required');
    }
    if (!signer || typeof signer.getAddresses !== 'function') {
        // A hardware wallet never has a pooled signer; it is skipped below
        // anyway, so answer "nothing found" instead of asking for one.
        if (await hardwareWalletRecord(vault, walletId)) return { found: 0, chains: [] };
        throw new Error('discoverWalletAddresses: an unlocked signer is required');
    }
    if (!chainRegistry) throw new Error('discoverWalletAddresses: chainRegistry is required');
    if (!sdkRegistry) throw new Error('discoverWalletAddresses: sdkRegistry is required');
    if (!Number.isInteger(gapLimit) || gapLimit < 1 || gapLimit > 200) {
        throw new Error('discoverWalletAddresses: gapLimit must be an integer in [1, 200]');
    }
    if (!Number.isInteger(readTimeoutMs) || readTimeoutMs < 1) {
        throw new Error('discoverWalletAddresses: readTimeoutMs must be a positive integer');
    }

    const plan = await discoveryPlan({ vault, walletId, chainRegistry, activeNetwork });
    if (!plan) return { found: 0, chains: [] };
    const {
        scopes, knownAddresses, changeCounts, labelNumbers, accountById, heldIndices, sharedIndexSpace,
    } = plan;

    const chainPlans = [];
    const scanTasks = [];
    for (const [chainId, byAccount] of scopes) {
        throwIfAborted(signal);
        const descriptor = chainRegistry.descriptorFor(chainId);
        const sdk = installSdkNetworkPolicy(sdkRegistry.get(chainId));
        const ticker = tickerForCoin(descriptor.coin);
        safeCallback(onProgress, { phase: 'chain-start', chainId });
        const chainPlan = {
            chainId,
            descriptor,
            ticker,
            scans: [],
            results: [],
            nextResult: 0,
            found: 0,
            summary: null,
            persistQueue: Promise.resolve(),
        };
        for (const [accountId, types] of byAccount) {
            const account = accountById.get(accountId);
            const typeGroups = sharedIndexSpace && types.size > 1
                ? [[...types]]
                : [...types].map((addressType) => [addressType]);
            for (const addressTypes of typeGroups) {
                const task = {
                    chainId, account, addressTypes, signer, sdk, gapLimit, readTimeoutMs,
                    knownAddresses, heldIndices, signal,
                };
                task.index = scanTasks.length;
                task.chainOrder = chainPlan.scans.length;
                task.chainPlan = chainPlan;
                scanTasks.push(task);
                chainPlan.scans.push(task);
            }
        }
        chainPlans.push(chainPlan);
    }

    await mapWithConcurrency(
        scanTasks,
        DISCOVERY_SCAN_CONCURRENCY,
        async (task) => {
            const result = await scanWalletScope(task);
            task.chainPlan.results[task.chainOrder] = result;
            task.chainPlan.persistQueue = task.chainPlan.persistQueue.then(() => (
                persistReadyWalletScopes({
                    plan: task.chainPlan,
                    vault,
                    signer,
                    knownAddresses,
                    changeCounts,
                    labelNumbers,
                    onProgress,
                })
            ));
            await task.chainPlan.persistQueue;
        },
    );
    await Promise.all(chainPlans.map((plan) => plan.persistQueue));
    const chains = chainPlans.map((plan) => plan.summary);
    const found = chainPlans.reduce((total, plan) => total + plan.found, 0);
    return { found, chains };
}

async function persistReadyWalletScopes({
    plan,
    vault,
    signer,
    knownAddresses,
    changeCounts,
    labelNumbers,
    onProgress,
}) {
    while (!plan.summary && Object.prototype.hasOwnProperty.call(plan.results, plan.nextResult)) {
        const task = plan.scans[plan.nextResult];
        const result = plan.results[plan.nextResult];
        try {
            for (const branchResult of result.branches) {
                plan.found += await persistDiscoveredRecords({
                    vault,
                    signer,
                    chainId: plan.chainId,
                    descriptor: plan.descriptor,
                    ticker: plan.ticker,
                    account: task.account,
                    addressTypes: task.addressTypes,
                    branch: branchResult.branch,
                    records: branchResult.records,
                    knownAddresses,
                    changeCounts,
                    labelNumbers,
                });
            }
            if (result.error) throw result.error;
            plan.nextResult += 1;
        } catch (e) {
            const error = e?.message ? String(e.message) : String(e);
            plan.summary = {
                chainId: plan.chainId,
                status: 'failed',
                found: plan.found,
                error,
            };
            safeCallback(onProgress, {
                phase: 'chain-failed',
                chainId: plan.chainId,
                found: plan.found,
                error,
            });
        }
    }
    if (!plan.summary && plan.nextResult === plan.scans.length) {
        plan.summary = {
            chainId: plan.chainId,
            status: 'complete',
            found: plan.found,
            error: null,
        };
        safeCallback(onProgress, {
            phase: 'chain-complete',
            chainId: plan.chainId,
            found: plan.found,
        });
    }
}

async function scanWalletScope(opts) {
    const branches = [];
    try {
        for (const branch of [RECEIVE_BRANCH, CHANGE_BRANCH]) {
            const common = {
                chainId: opts.chainId,
                account: opts.account,
                branch,
                signer: opts.signer,
                sdk: opts.sdk,
                gapLimit: opts.gapLimit,
                readTimeoutMs: opts.readTimeoutMs,
                knownAddresses: opts.knownAddresses,
                signal: opts.signal,
                readUsage: readAddressUsage,
            };
            const records = opts.addressTypes.length > 1
                ? await scanSharedBranch({
                    ...common,
                    addressTypes: opts.addressTypes,
                    heldIndices: opts.heldIndices.get(
                        `${opts.chainId}|${opts.account.id}|${branch}`,
                    ) ?? new Set(),
                })
                : await scanBranch({ ...common, addressType: opts.addressTypes[0] });
            branches.push({ branch, records });
        }
        return { branches, error: null };
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        return { branches, error: asError(error) };
    }
}

async function persistDiscoveredRecords({
    vault,
    signer,
    chainId,
    descriptor,
    ticker,
    account,
    addressTypes,
    branch,
    records,
    knownAddresses,
    changeCounts,
    labelNumbers,
}) {
    let found = 0;
    for (const derived of records) {
        const knownKey = `${chainId}|${derived.address}`;
        if (knownAddresses.has(knownKey)) continue;
        const addressType = derived.addressType ?? addressTypes[0];
        const countKey = `${chainId}|${account.id}`;
        let label;
        if (branch === CHANGE_BRANCH) {
            const n = (changeCounts.get(countKey) ?? 0) + 1;
            changeCounts.set(countKey, n);
            label = `${ticker} Change #${n}`;
        } else {
            const n = (labelNumbers.get(chainId) ?? 0) + 1;
            labelNumbers.set(chainId, n);
            label = defaultAddressLabelNumbered(ticker, n);
        }
        await vault.addresses.put(createAddress({
            accountId: account.id,
            chain: descriptor.coin,
            network: descriptor.networkKind,
            source: addressSourceForSignerKind(signer.kind),
            addressType,
            derivationPath: derived.path,
            address: derived.address,
            publicKey: derived.publicKey,
            label,
            ...(branch === CHANGE_BRANCH ? { role: 'change' } : {}),
            signerId: signer.id,
        }));
        knownAddresses.add(knownKey);
        found += 1;
    }
    return found;
}

async function mapWithConcurrency(items, limit, fn) {
    const results = new Array(items.length);
    let cursor = 0;
    let firstError = null;
    const worker = async () => {
        for (;;) {
            const index = cursor++;
            if (index >= items.length) return;
            try {
                results[index] = await fn(items[index]);
            } catch (error) {
                if (!firstError) firstError = error;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    if (firstError) throw firstError;
    return results;
}

// Build the scan scopes, or return null for wallets that must not be scanned.
async function discoveryPlan({ vault, walletId, chainRegistry, activeNetwork }) {
    const wallet = await vault.wallets.get(walletId);
    // A hardware wallet is skipped: its accounts were chosen on the device at
    // connect time, and a gap-limit scan would wake the device for every
    // derivation.
    if (!wallet || wallet.origin === 'demo' || wallet.format === 'wif-only'
        || isHardwareWallet(wallet)) return null;
    const sharedIndexSpace = indexSpaceSharedAcrossTypes(wallet.format);
    const accounts = await vault.accounts.findBy('walletId', walletId);
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    // Every chain, account and address type the wallet already derives on.
    const scopes = new Map();
    const knownAddresses = new Set();
    const changeCounts = new Map();
    const heldIndices = new Map();
    // Highest "<TICKER> Address #N" per chain id over every address the
    // wallet owns (any type, account, source or imported key), so the
    // receive addresses found below continue that numbering.
    const labelNumbers = new Map();
    const importedIds = importedAddressIdsOfWallet(wallet);
    for (const a of await vault.addresses.list()) {
        const account = a.accountId ? accountById.get(a.accountId) : null;
        if (account || (!a.accountId && importedIds.has(a.id))) {
            const labelChainId = chainRegistry.chainIdFor(a.chain, a.network);
            if (labelChainId) {
                const n = highestDefaultAddressNumber(tickerForCoin(a.chain), [a.label]);
                if (n > (labelNumbers.get(labelChainId) ?? 0)) labelNumbers.set(labelChainId, n);
            }
        }
        // Discovery runs with the wallet seed signer, which cannot derive a
        // hardware account's independent key material.
        if (!account || a.source !== 'hd') continue;
        const chainId = chainRegistry.chainIdFor(a.chain, a.network);
        if (!chainId) continue;
        const descriptor = chainRegistry.descriptorFor(chainId);
        if (!descriptor) continue;
        if (activeNetwork && descriptor.networkKind !== activeNetwork) continue;
        knownAddresses.add(`${chainId}|${a.address}`);
        const parsed = branchOf(a.derivationPath);
        if (parsed) {
            const heldKey = `${chainId}|${account.id}|${parsed.branch}`;
            if (!heldIndices.has(heldKey)) heldIndices.set(heldKey, new Set());
            heldIndices.get(heldKey).add(parsed.index);
        }
        if (parsed?.branch === String(CHANGE_BRANCH)) {
            const key = `${chainId}|${account.id}`;
            changeCounts.set(key, (changeCounts.get(key) ?? 0) + 1);
        }
        if (!descriptor.addressTypes.includes(a.addressType)) continue;
        if (!scopes.has(chainId)) scopes.set(chainId, new Map());
        const byAccount = scopes.get(chainId);
        if (!byAccount.has(account.id)) byAccount.set(account.id, new Set());
        const types = byAccount.get(account.id);
        if (sharedIndexSpace) descriptor.addressTypes.forEach((type) => types.add(type));
        else types.add(a.addressType);
    }
    return {
        scopes,
        knownAddresses,
        changeCounts,
        labelNumbers,
        accountById,
        heldIndices,
        sharedIndexSpace,
    };
}

/**
 * The chain ids a scan of this wallet reads, in scan order.
 *
 * @param {{ vault: any, walletId: string, chainRegistry: any, activeNetwork?: string }} opts
 * @returns {Promise<string[]>}
 */
export async function discoveryChainIds(opts) {
    const plan = await discoveryPlan(opts);
    return plan ? [...plan.scopes.keys()] : [];
}

function safeCallback(fn, event) {
    if (typeof fn !== 'function') return;
    try { fn(event); } catch { /* a progress listener never stops the scan */ }
}
