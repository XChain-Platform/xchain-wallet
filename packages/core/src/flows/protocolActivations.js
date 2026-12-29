// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// protocolActivations (PC-29): the wallet's single source of truth for
// protocol extensions it must not emit before their deployment interlock
// is released.
//
// GATE_MIN_AMOUNT is a DECIDED protocol extension (operator, 2026-07-24;
// wallet coverage spec §5 PC-29): an optional
// unlock-threshold field appended to FILE format 0's tail, plus a SEND
// rule change (the paired key-handoff MESSAGE is required only when the
// destination's post-send balance of the gate tick meets the threshold;
// below it a plain SEND is valid and carries no key).
//
// TESTNET is active from genesis (operator, 2026-08-10): the fresh
// testnet genesis reseeds all three testnet chains from a new XChain
// start height with every feature live from block 0, so there is no
// pre-extension testnet history for a flag-day to protect and the
// indexer/encoder/SDK legs it round-trips against all ship PC-29
// ungated at HEAD. Height 0 is the active-from-genesis idiom already
// used across xchain-indexer/src/stateHash.js. That decision retired
// the coordinated train for testnet before mainnet was armed.
//
// MAINNET is active from genesis after the deployed services completed the
// batch rollout and soak. REGTEST stays null. The indexer at HEAD validates
// and enforces GATE_MIN_AMOUNT without an activation gate, but a pre-batch
// deployed indexer or SDK can silently drop the trailing ninth field.
//
// Setting an entry to 0 is the wallet-last deployment step after that
// soak. It lets forms offer the threshold field and lets the publish flow
// emit the ninth FILE field. This map protects only that publish side.
// The send guard instead honors thresholds already recorded and served
// by the indexer, so a pre-batch indexer that drops the field exposes no
// threshold to act on. Smoke tests pin the mainnet entries active and the
// regtest entries null so the interlock cannot move accidentally.

/**
 * chainId -> GATE_MIN_AMOUNT activation block height. 0 means active
 * from genesis; null means unscheduled and the extension stays inert.
 */
export const GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS = Object.freeze({
    'bitcoin-mainnet': 0,
    'bitcoin-testnet': 0,
    'bitcoin-regtest': null,
    'litecoin-mainnet': 0,
    'litecoin-testnet': 0,
    'litecoin-regtest': null,
    'dogecoin-mainnet': 0,
    'dogecoin-testnet': 0,
    'dogecoin-regtest': null,
});

/**
 * The scheduled activation height for a chain, or null when none is
 * scheduled (unknown chains count as unscheduled).
 *
 * @param {string} chainId
 * @param {Record<string, number | null>} [heights]  test override
 * @returns {number | null}
 */
export function gateMinAmountScheduledHeight(chainId, heights = GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS) {
    const h = heights ? heights[chainId] : null;
    return Number.isFinite(h) ? Number(h) : null;
}

/**
 * Synchronous check against a known block height. Activation is
 * inclusive: the extension is live AT the pinned height.
 *
 * @param {{ chainId: string, blockHeight: number | null | undefined,
 *           heights?: Record<string, number | null> }} params
 * @returns {boolean}
 */
export function isGateMinAmountActive({ chainId, blockHeight, heights }) {
    const scheduled = gateMinAmountScheduledHeight(chainId, heights);
    if (scheduled === null) return false;
    return Number.isFinite(blockHeight) && Number(blockHeight) >= scheduled;
}

/**
 * Async check for flows that must fetch the chain tip themselves.
 * `getBlockHeight` is only invoked when a height is actually scheduled,
 * so the unscheduled regtest fast path costs no network call.
 * A failed/garbage height reads as NOT active: the fail-closed
 * direction for an emission gate (never emit a field the network might
 * not accept yet).
 *
 * @param {{ chainId: string,
 *           getBlockHeight: () => Promise<number | null>,
 *           heights?: Record<string, number | null> }} params
 * @returns {Promise<boolean>}
 */
export async function resolveGateMinAmountActive({ chainId, getBlockHeight, heights }) {
    const scheduled = gateMinAmountScheduledHeight(chainId, heights);
    if (scheduled === null) return false;
    let height = null;
    try { height = await getBlockHeight(); } catch (_e) { return false; }
    return Number.isFinite(height) && Number(height) >= scheduled;
}

// Signed wallet policies become active when each chain reaches its scheduled height.
// Full public chain ids keep the cutovers distinct; regtest starts at genesis.
export const WALLET_SIGNED_POLICY_UNARMED_HEIGHT = 9999999999;

export const WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS = Object.freeze({
    'bitcoin-mainnet': 982_272,
    'litecoin-mainnet': 3_238_988,
    'dogecoin-mainnet': 6_520_420,
    'bitcoin-testnet': 169_121,
    'litecoin-testnet': 5_206_175,
    'dogecoin-testnet': 68_219_171,
    regtest: 0,
});

// Contract capacity and the public-network cross-chain offer closure use the
// same per-chain activation heights. Contract capacity starts at genesis on
// regtest, while new cross-chain offers remain available there.
export const CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS = WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS;
export const CONTRACT_CALL_GAS_LIMIT = 250_000;
export const LEGACY_CONTRACT_CALL_GAS_LIMIT = 1_000_000;

/** From these heights an accepted final part of a multipart publish uses up its
 * parts whatever its result, so a second final part cannot create the contract. */
export const DEPLOY_CHUNK_GROUP_ACTIVATION_HEIGHTS = Object.freeze({
    'bitcoin-mainnet': 981_500,
    'litecoin-mainnet': 3_235_500,
    'dogecoin-mainnet': 6_512_500,
    'bitcoin-testnet': 166_300,
    'litecoin-testnet': 5_162_100,
    'dogecoin-testnet': 68_166_900,
    regtest: 0,
});

export const CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS = Object.freeze({
    'bitcoin-mainnet': WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS['bitcoin-mainnet'],
    'litecoin-mainnet': WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS['litecoin-mainnet'],
    'dogecoin-mainnet': WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS['dogecoin-mainnet'],
    'bitcoin-testnet': WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS['bitcoin-testnet'],
    'litecoin-testnet': WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS['litecoin-testnet'],
    'dogecoin-testnet': WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS['dogecoin-testnet'],
});

/** The contract-call ceiling at a known height. Unknown and pre-train heights
 * retain the previous limit, so an unreadable tip never applies a future rule. */
export function contractCallGasLimitAtHeight(chainId, blockHeight) {
    const start = walletSignedPolicyScheduledHeight(chainId, CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS);
    return Number.isFinite(start) && Number.isFinite(blockHeight) && Number(blockHeight) >= Number(start)
        ? CONTRACT_CALL_GAS_LIMIT
        : LEGACY_CONTRACT_CALL_GAS_LIMIT;
}

export const CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS =
    WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS;

export const CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS =
    WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS;

export const ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS =
    WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS;

// Address-list removals matched by address id. Until a network reaches its
// height it refuses to remove a member stored in a form it no longer accepts.
export const LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION_HEIGHTS =
    WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS;

/** The scheduled height for one chain: a full chain id key (`bitcoin-mainnet`)
 * wins over the bare network key, matching the registry's `<COIN>:<network>`
 * row with its bare-network fallback, so one coin can arm without a code change. */
export function walletSignedPolicyScheduledHeight(chainId, heights) {
    if (typeof chainId !== 'string' || !heights) return null;
    if (Object.hasOwn(heights, chainId)) return heights[chainId];
    const network = chainId.split('-').at(-1);
    return Object.hasOwn(heights, network) ? heights[network] : null;
}

/** Resolve a wallet signed-byte height gate without reading the tip for a
 * genesis-active or UNARMED network. Positive armed heights fail closed when
 * the indexed tip cannot be read. */
export async function resolveWalletSignedPolicyActive({ chainId, heights, getBlockHeight }) {
    const scheduled = walletSignedPolicyScheduledHeight(chainId, heights);
    if (scheduled === 0) return true;
    if (!Number.isFinite(scheduled) || scheduled >= WALLET_SIGNED_POLICY_UNARMED_HEIGHT) return false;
    let height = null;
    try { height = await getBlockHeight(); } catch { return false; }
    return Number.isFinite(height) && Number(height) >= Number(scheduled);
}

/** Latest indexed height for a wallet policy gate, or null on any read gap. */
export async function walletPolicyBlockHeight(sdk) {
    if (!sdk || typeof sdk.getStatus !== 'function') return null;
    let status = null;
    try { status = await sdk.getStatus(); } catch { return null; }
    const blocks = status && typeof status === 'object' ? status.last_block : null;
    if (!blocks || typeof blocks !== 'object') return null;
    const coin = typeof sdk.explorer?.coin === 'string' ? sdk.explorer.coin : null;
    if (!coin) return null;
    const own = blocks[coin];
    return own != null && Number.isFinite(Number(own)) ? Number(own) : null;
}

/**
 * Chain activation block times for the zero sentinel on DISPENSER, ORDER, and
 * SWAP list edits. Null leaves the feature unarmed.
 */
export const LIST_EDIT_REMOVE_ACTIVATION_TIMES = Object.freeze({
    'bitcoin-mainnet': 0,
    'bitcoin-testnet': 1791061097,
    'bitcoin-regtest': 0,
    'litecoin-mainnet': 0,
    'litecoin-testnet': 1791061097,
    'litecoin-regtest': 0,
    'dogecoin-mainnet': 0,
    'dogecoin-testnet': 1791061097,
    'dogecoin-regtest': 0,
});

/** @deprecated Use LIST_EDIT_REMOVE_ACTIVATION_TIMES. */
export const LIST_EDIT_REMOVE_ACTIVATION_HEIGHTS = LIST_EDIT_REMOVE_ACTIVATION_TIMES;

/**
 * Check whether list-removal edits are active at the known chain block time.
 * A genesis activation needs no tip read because every chain block is at or
 * above height zero. Unknown and unarmed chains fail closed.
 *
 * @param {{ chainId: string, blockTime?: number,
 *           times?: Record<string, number | null> }} params
 * @returns {boolean}
 */
export function isListEditRemoveActive({
    chainId,
    blockTime,
    times = LIST_EDIT_REMOVE_ACTIVATION_TIMES,
}) {
    const scheduled = times ? times[chainId] : null;
    if (!Number.isFinite(scheduled)) return false;
    if (Number(scheduled) === 0) return true;
    return Number.isFinite(blockTime) && Number(blockTime) >= Number(scheduled);
}

// ---------------------------------------------------------------------------
// PC-42: the two binding-poll flag-days.
//
// Unlike GATE_MIN_AMOUNT above, these are NOT waiting on the train and
// are NOT block heights. Both are already scheduled in the indexer
// (xchain-indexer/src/protocol_changes.js) as BLOCK-TIMESTAMP gates, with real
// values: mainnet 1786060800 and testnet and regtest 0. Test networks exercise
// the rules from genesis while mainnet waits for its scheduled flag day.
//
// The comparison must be against the CHAIN's block time, never the local
// clock: the indexer gates on the block timestamp of the block the action
// lands in, and a wallet whose clock runs fast would otherwise emit just
// before activation. The explorer's `/status` reports `last_block_time` per
// coin, which is the same quantity, so `chainTipBlockTime` (flows/balances.js)
// is the intended source.
// ---------------------------------------------------------------------------

/** Shared schedule; the two changes activate together but are independent
 *  protocol changes, so each gets its own map to keep a future divergence a
 *  one-line edit rather than a refactor. */
const VOTE_FLAG_DAY_TIMES = {
    'bitcoin-mainnet': 1786060800,
    'bitcoin-testnet': 0,
    'bitcoin-regtest': 0,
    'litecoin-mainnet': 1786060800,
    'litecoin-testnet': 0,
    'litecoin-regtest': 0,
    'dogecoin-mainnet': 1786060800,
    'dogecoin-testnet': 0,
    'dogecoin-regtest': 0,
};

/**
 * VOTE_BINDING_MINIMUMS: from this block time a binding poll MUST carry
 * QUORUM and MIN_VOTERS >= 1 or the v0 is invalid. The wallet requires both
 * unconditionally (a stricter client rule is valid on either side of the flag
 * day); this map exists so the UI can explain WHEN the network itself starts
 * enforcing it.
 */
export const VOTE_BINDING_MINIMUMS_TIMES = Object.freeze({ ...VOTE_FLAG_DAY_TIMES });

/**
 * VOTE_CALLBACK_TIMELOCK: from this block time CALLBACK_DELAY_BLOCKS is
 * honored. BEFORE it the indexer nulls the field and still accepts the poll,
 * so an early emission publishes a permanent poll whose timelock silently does
 * not exist - the wallet must not offer the field until this is active.
 */
export const VOTE_CALLBACK_TIMELOCK_TIMES = Object.freeze({ ...VOTE_FLAG_DAY_TIMES });

/**
 * The activation block time for a chain, or null when the chain is unknown.
 * A scheduled time of 0 means "active from genesis".
 *
 * @param {string} chainId
 * @param {Record<string, number>} times
 * @returns {number | null}
 */
function voteFlagDayTime(chainId, times) {
    const t = times ? times[chainId] : undefined;
    return Number.isFinite(t) ? Number(t) : null;
}

/**
 * Is a VOTE flag-day active at a given chain block time? Fail-closed: an
 * unknown chain or an unusable block time reads as NOT active, so the wallet
 * withholds a field rather than emitting one the network will drop.
 *
 * @param {{ chainId: string, blockTime: number | null | undefined,
 *           times: Record<string, number> }} params
 * @returns {boolean}
 */
function isVoteFlagDayActive({ chainId, blockTime, times }) {
    const scheduled = voteFlagDayTime(chainId, times);
    if (scheduled === null) return false;
    if (!Number.isFinite(blockTime)) return false;
    return Number(blockTime) >= scheduled;
}

/**
 * @param {{ chainId: string, blockTime: number | null | undefined,
 *           times?: Record<string, number> }} params
 * @returns {boolean}
 */
export function isVoteBindingMinimumsActive({ chainId, blockTime, times = VOTE_BINDING_MINIMUMS_TIMES }) {
    return isVoteFlagDayActive({ chainId, blockTime, times });
}

/**
 * @param {{ chainId: string, blockTime: number | null | undefined,
 *           times?: Record<string, number> }} params
 * @returns {boolean}
 */
export function isVoteCallbackTimelockActive({ chainId, blockTime, times = VOTE_CALLBACK_TIMELOCK_TIMES }) {
    return isVoteFlagDayActive({ chainId, blockTime, times });
}
