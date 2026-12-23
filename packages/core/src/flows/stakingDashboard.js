// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// stakingDashboard (PC-47): the two derived numbers the staking list needs -
// what a validator can claim right now, and when a releasing position matures.
// Pure and synchronous; the callers own the fetching.
//
// UNCLAIMED REWARDS mirrors the indexer's own getUnclaimedRewardTotal exactly:
//
//     sum(validator_rewards.amount) - sum(reward_claims.amount WHERE valid)
//
// The `WHERE valid` half is the part that is easy to miss and expensive to get
// wrong. A COLLECT that the chain REJECTED - most usefully, one rejected as
// `insufficient reward pool` - still leaves a reward_claims row behind. Counting
// it would tell a validator their rewards were already paid out when in fact
// nothing moved and the claim is still available to retry. So only claims the
// indexer marked valid subtract here.
//
// Arithmetic is BigInt over base units, the same posture as balances.js: these
// are money totals, and floating-point summation of many reward rows drifts.
//
// COOLDOWN needs no derivation at all, and this is a correction to the item's
// premise. PC-47 was written expecting the wallet to compute maturity itself
// from getUnstakes plus a per-lane cooldown source (the protocol constant for
// validator stakes, the contract's own COOLDOWN_BLOCKS for stakeable
// contracts). At HEAD the indexer ALREADY resolves that per lane and stamps the
// result on the row as `cooldown_end_block` (xchain-indexer/src/actions/
// unstake.js: the contract lane reads contractInfo.cooldown_blocks, the
// validator lane the protocol constant), and the explorer projects it. So the
// wallet only needs the chain height to count down. Re-deriving it wallet-side
// would risk DISAGREEING with the block the chain actually stamped, which is
// the one number that matters.
//
// The zero trap: the indexer deliberately leaves `cooldown_end_block` at 0 on
// INVALID unstake rows rather than persisting a phantom maturity. Zero is a
// smaller number than any real height, so a naive comparison reports those as
// matured long ago. They are treated as unknown here.

import { estimateBlockDate } from '../shared/utils/blockDateEstimate.js';

/**
 * Explorer rows are rendered field by field, so a field that is an object or
 * array (a malformed row) is dropped here, before any screen tries to draw it.
 *
 * @param {unknown} row
 * @returns {Record<string, unknown> | null}
 */
export function scalarRow(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    const out = {};
    for (const [key, value] of Object.entries(row)) {
        if (value === null || typeof value !== 'object') out[key] = value;
    }
    return out;
}

/** @param {unknown} rows */
export function scalarRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(scalarRow).filter(Boolean);
}

/** Base units per whole token at 8dp (XCHAIN's scale; see the genesis spec). */
const SCALE = 8;

/**
 * Parse a plain decimal into base units, TRUNCATED toward zero at `decimals`,
 * reporting whether anything was dropped.
 *
 * The two facts are kept apart on purpose. A row finer than the scale is not
 * representable, and every way of forcing it into a total is a rounding choice
 * the caller has to make: dropping the row is a whole-amount error, truncating
 * it silently is a sub-satoshi one, and which direction is safe depends on which
 * side of the subtraction the row sits. Callers pick; this helper only reports.
 *
 * @param {string | number | null | undefined} value
 * @param {number} decimals
 * @returns {{ units: bigint, exact: boolean } | null}  null when it is not a plain decimal
 */
function parseAmount(value, decimals) {
    if (value == null || value === '') return null;
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
    if (!m) return null;
    const digits = m[3] || '';
    const frac = digits.slice(0, decimals).padEnd(decimals, '0');
    const magnitude = BigInt(m[2]) * (10n ** BigInt(decimals)) + BigInt(frac || '0');
    return { units: m[1] === '-' ? -magnitude : magnitude, exact: digits.length <= decimals };
}

/** Truncated-toward-zero units taken DOWN to a true floor. */
function floorUnits(p) { return p.exact || p.units >= 0n ? p.units : p.units - 1n; }

/** Truncated-toward-zero units taken UP to a true ceiling. */
function ceilUnits(p) { return p.exact || p.units <= 0n ? p.units : p.units + 1n; }

/**
 * Exact decimal string -> base-unit BigInt. Returns null for anything that
 * isn't a plain decimal, and for a decimal carrying MORE fractional digits than
 * the scale can hold, so a row is refused rather than silently rounded into a
 * money total.
 *
 * @param {string | number | null | undefined} value
 * @param {number} [decimals]
 * @returns {bigint | null}
 */
export function toBaseUnits(value, decimals = SCALE) {
    const p = parseAmount(value, decimals);
    return p !== null && p.exact ? p.units : null;
}

/**
 * Base-unit BigInt -> exact decimal string, trailing zeros trimmed.
 *
 * @param {bigint} units
 * @param {number} [decimals]
 * @returns {string}
 */
export function fromBaseUnits(units, decimals = SCALE) {
    const neg = units < 0n;
    const abs = neg ? -units : units;
    const div = 10n ** BigInt(decimals);
    const whole = (abs / div).toString();
    const frac = (abs % div).toString().padStart(decimals, '0').replace(/0+$/, '');
    return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/**
 * @typedef {Object} UnclaimedRewards
 * @property {string} accrued    total ever accrued, exact decimal
 * @property {string} claimed    total successfully claimed, exact decimal
 * @property {string} unclaimed  accrued - claimed, floored at 0, exact decimal
 * @property {boolean} hasRejectedClaim  a claim exists that the chain refused
 * @property {boolean} hasUnrepresentableAmount  a counted row carried finer
 *   precision than the 8dp scale, so the totals are rounded by up to one base
 *   unit and are approximate
 */

/**
 * Unclaimed validator rewards for one address.
 *
 * @param {object} args
 * @param {Array<{ amount?: string }>} [args.rewards]  validator_rewards rows (accrual ledger)
 * @param {Array<{ amount?: string, status?: string }>} [args.claims]  reward_claims rows (COLLECT events)
 * @returns {UnclaimedRewards}
 */
export function unclaimedRewards({ rewards, claims } = {}) {
    // Every reward row the indexer writes lands on the 8dp grid (bcmulfloor at
    // 8 in actions/price/index.js and attest/index.js), so nothing below is reachable from
    // today's data. It exists so a finer-precision reward type cannot arrive and
    // be miscounted in silence.
    //
    // Rounding direction is the whole point: accrual floors and a claim ceils,
    // so `unclaimed` can only ever come out at or below what is really owed. The
    // opposite pairing, or dropping the row outright the way a strict refusal
    // would, overstates what a validator can claim - a worse error than the
    // sub-satoshi one it replaces, and by the amount of the whole row.
    let hasUnrepresentableAmount = false;
    // The explorer pages by position, so a row can arrive twice when new rows
    // land between page reads; a ledger row is counted once per identity.
    const seenRewards = new Set();
    const seenClaims = new Set();
    let accrued = 0n;
    for (const r of Array.isArray(rewards) ? rewards : []) {
        if (r?.id != null && r.id !== "") {
            if (seenRewards.has(String(r.id))) continue;
            seenRewards.add(String(r.id));
        }
        const p = parseAmount(r?.amount, SCALE);
        if (p === null || p.units < 0n) continue;
        if (!p.exact) hasUnrepresentableAmount = true;
        accrued += floorUnits(p);
    }
    let claimed = 0n;
    let hasRejectedClaim = false;
    for (const c of Array.isArray(claims) ? claims : []) {
        if (c?.action_index != null && c.action_index !== "") {
            if (seenClaims.has(String(c.action_index))) continue;
            seenClaims.add(String(c.action_index));
        }
        const valid = String(c?.status ?? '') === 'valid';
        if (!valid) { hasRejectedClaim = true; continue; }
        const p = parseAmount(c?.amount, SCALE);
        if (p === null || p.units < 0n) continue;
        if (!p.exact) hasUnrepresentableAmount = true;
        claimed += ceilUnits(p);
    }
    const remaining = accrued - claimed;
    return {
        accrued: fromBaseUnits(accrued),
        claimed: fromBaseUnits(claimed),
        // A negative can only mean inconsistent reads mid-reorg; showing a
        // negative claimable would be worse than showing nothing owed.
        unclaimed: fromBaseUnits(remaining > 0n ? remaining : 0n),
        hasRejectedClaim,
        hasUnrepresentableAmount,
    };
}

function lifecycleBlock(row, lower, upper) {
    const value = row?.[lower] ?? row?.[upper];
    if (value == null || value === '') return null;
    const block = Number(value);
    return Number.isFinite(block) ? block : NaN;
}

/**
 * Resolve a mutable staking row against the explorer's indexed tip.
 * Rows from older explorers carry neither lifecycle field and remain active
 * as a compatibility fallback. A missing tip keeps a served row visible but
 * marks its state unknown because its activation window cannot be resolved.
 *
 * @param {any} row
 * @param {number|string|null|undefined} height
 * @returns {'active'|'pending'|'inactive'|'invalid'|'unknown'|'unexpected'}
 */
export function stakingRowState(row, height) {
    if (!row || typeof row !== 'object') return 'invalid';
    const status = String(row.status ?? row.STATUS ?? '').trim().toLowerCase();
    if (/^(invalid|rejected|completed|inactive)(?::|$)/.test(status)) return 'invalid';
    if (status && !['valid', 'active', 'open'].includes(status)) return 'unexpected';

    const activation = lifecycleBlock(row, 'activation_block', 'ACTIVATION_BLOCK');
    const deactivation = lifecycleBlock(row, 'deactivation_block', 'DEACTIVATION_BLOCK');
    if (activation === null && deactivation === null) return 'active';
    if (Number.isNaN(activation) || Number.isNaN(deactivation)) return 'invalid';

    const tip = height == null || height === '' ? NaN : Number(height);
    if (!Number.isFinite(tip)) return 'unknown';
    if (activation !== null && activation > tip) return 'pending';
    if (deactivation !== null && deactivation <= tip) return 'inactive';
    return 'active';
}

/** Return a positive lifecycle height from either explorer field casing. */
export function stakingActivationBlock(row) {
    const block = lifecycleBlock(row, 'activation_block', 'ACTIVATION_BLOCK');
    return block !== null && Number.isFinite(block) && block > 0 ? block : null;
}

/** Keep rows effective at the indexed tip, with compatibility fallbacks. */
export function effectiveStakingRows(rows, height) {
    return (Array.isArray(rows) ? rows : []).filter((row) => {
        const state = stakingRowState(row, height);
        return state === 'active' || state === 'unknown';
    });
}

/** Select the newest effective row without trusting explorer page order. */
export function latestEffectiveStakingRow(rows, height) {
    return effectiveStakingRows(rows, height).sort((a, b) => {
        const action = Number(b?.action_index ?? 0) - Number(a?.action_index ?? 0);
        if (action !== 0) return action;
        return Number(b?.block_index ?? 0) - Number(a?.block_index ?? 0);
    })[0] || null;
}

/**
 * This address's own row in the chain's validator roster, matched on the
 * delegated signing key (case-insensitive) and the address. A roster row is
 * the operator's only when it names both: a row pairing the key with another
 * address is someone else's record.
 *
 * @param {object} args
 * @param {any[]} [args.validators]        rows from getValidatorsForChain
 * @param {string | null | undefined} args.signingPubkey  the active delegation's key
 * @param {string} args.address
 * @returns {any | null}
 */
export function ownValidatorRow({ validators, signingPubkey, address } = {}) {
    if (!signingPubkey) return null;
    const pk = String(signingPubkey).toLowerCase();
    return (Array.isArray(validators) ? validators : []).find((v) => {
        const vk = String(v?.signing_pubkey || v?.SIGNING_PUBKEY || '').toLowerCase();
        const source = v?.source ?? v?.SOURCE ?? v?.address ?? v?.ADDRESS;
        return vk === pk && source === address;
    }) || null;
}

/** Sum current staking row amounts exactly at the protocol token scale. */
export function sumStakingAmounts(rows) {
    let total = 0n;
    for (const row of Array.isArray(rows) ? rows : []) {
        const units = toBaseUnits(row?.amount ?? row?.AMOUNT ?? row?.quantity);
        if (units === null) return null;
        total += units;
    }
    return fromBaseUnits(total);
}

/** Whether a contract unstake still represents funds in cooldown. */
export function isPendingContractUnstake(row) {
    if (!row || typeof row !== 'object') return false;
    const status = String(row.status ?? row.STATUS ?? '').trim().toLowerCase();
    return !status || ['valid', 'open', 'pending', 'releasing', 'cooldown'].includes(status);
}

/**
 * @typedef {Object} CooldownStatus
 * @property {'matured' | 'releasing' | 'unknown'} state
 * @property {number | null} blocksRemaining
 * @property {number | null} endBlock
 * @property {Date | null} maturityEstimate  approximate wall-clock maturity
 */

/**
 * Where a releasing position stands, from the end block the CHAIN stamped.
 *
 * @param {object} args
 * @param {{ cooldown_end_block?: number | string | null }} args.unstake
 * @param {number | string | null | undefined} args.height  current chain height
 * @param {string | null | undefined} [args.coin]  for the maturity estimate
 * @param {number | null} [args.blockSeconds]  the chain's measured pace, over the coin's target interval
 * @returns {CooldownStatus}
 */
export function cooldownStatus({ unstake, height, coin, blockSeconds } = {}) {
    const raw = unstake ? unstake.cooldown_end_block : null;
    const endBlock = raw == null || raw === '' ? NaN : Number(raw);
    const current = height == null || height === '' ? NaN : Number(height);
    // 0 is the indexer's "no maturity recorded" marker on invalid unstakes, not
    // a block that has long since passed.
    if (!Number.isFinite(endBlock) || endBlock <= 0 || !Number.isFinite(current)) {
        return { state: 'unknown', blocksRemaining: null, endBlock: null, maturityEstimate: null };
    }
    const blocksRemaining = endBlock - current;
    if (blocksRemaining <= 0) {
        return { state: 'matured', blocksRemaining: 0, endBlock, maturityEstimate: null };
    }
    return {
        state: 'releasing',
        blocksRemaining,
        endBlock,
        maturityEstimate: estimateBlockDate({ coin, currentHeight: current, targetBlock: endBlock, blockSeconds }),
    };
}

/**
 * Countdown until a newly committed stake becomes active and can be unstaked.
 *
 * @param {object} args
 * @param {{ activation_block?: number | string | null }} args.stake
 * @param {number | string | null | undefined} args.height
 * @param {string | null | undefined} [args.coin]
 * @param {number | null} [args.blockSeconds]  the chain's measured pace, over the coin's target interval
 * @returns {{ state: 'unlocked'|'locked'|'unknown', blocksRemaining: number|null, endBlock: number|null, maturityEstimate: Date|null }}
 */
export function stakingLockStatus({ stake, height, coin, blockSeconds } = {}) {
    const endBlock = stakingActivationBlock(stake);
    const current = height == null || height === '' ? NaN : Number(height);
    if (endBlock === null || !Number.isFinite(current)) {
        return { state: 'unknown', blocksRemaining: null, endBlock, maturityEstimate: null };
    }
    const blocksRemaining = endBlock - current;
    if (blocksRemaining <= 0) {
        return { state: 'unlocked', blocksRemaining: 0, endBlock, maturityEstimate: null };
    }
    return {
        state: 'locked',
        blocksRemaining,
        endBlock,
        maturityEstimate: estimateBlockDate({ coin, currentHeight: current, targetBlock: endBlock, blockSeconds }),
    };
}

/** Plain-language activation countdown for a locked stake. */
export function stakingLockText(status) {
    if (!status || status.state !== 'locked') return null;
    const blocks = status.blocksRemaining;
    const plural = blocks === 1 ? 'block' : 'blocks';
    if (!status.maturityEstimate) return `Locked: ${blocks} ${plural} to go`;
    const when = status.maturityEstimate.toLocaleDateString(undefined, {
        month: 'short', day: 'numeric',
    });
    return `Locked: ${blocks} ${plural} to go (~${when})`;
}

/**
 * Plain-language countdown for a releasing position. Returns null when there
 * is nothing meaningful to say, so the caller keeps its existing text.
 *
 * The matured wording forks on `kind`. Validator (capability) unstakes wait
 * on a manual COLLECT-style step, so "Ready to withdraw" is accurate there.
 * Contract positions have no such step - per contract-staking.md the
 * block-end sweep credits the staker back automatically and "there is no
 * intermediate 'release' action" - so telling a contract holder something
 * is waiting on THEM would be wrong even though the wallet's own height
 * read can outrun the indexer's sweep and show `matured` before the row's
 * status flips to `completed`.
 *
 * @param {CooldownStatus} status
 * @param {'validator' | 'contract'} [kind]
 * @returns {string | null}
 */
export function cooldownText(status, kind) {
    if (!status) return null;
    if (status.state === 'matured') {
        return kind === 'contract' ? 'Released automatically' : 'Ready to withdraw';
    }
    if (status.state !== 'releasing') return null;
    const blocks = status.blocksRemaining;
    const plural = blocks === 1 ? 'block' : 'blocks';
    if (!status.maturityEstimate) return `Releasing: ${blocks} ${plural} to go`;
    const when = status.maturityEstimate.toLocaleDateString(undefined, {
        month: 'short', day: 'numeric',
    });
    // "~" throughout: block intervals are a difficulty target, not a schedule.
    return `Releasing: ${blocks} ${plural} to go (~${when})`;
}
