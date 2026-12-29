// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The stored policy of an agent account in the form the SDK takes. A record
// stores null for a limit nobody set, and the SDK reads a present null as a
// malformed limit, so an unset limit is left out here. Everything else reaches
// the SDK as stored, empty and malformed limits included, because each of those
// can be the reason a request is refused.

const UNSET_WHEN_NULL = ['allowedDestinations', 'maxPerAction', 'maxPerWindow', 'confirmAbove'];

const isTable = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function mapTable(table, fn) {
    if (!isTable(table)) return table;
    return Object.fromEntries(Object.entries(table).map(([key, value]) => [key, fn(value)]));
}

// Earlier editors saved an amount typed as ".5" or "1.", which the SDK bound as
// 0.5 and 1 and now refuses. Only the missing digit or the spare point changes.
function plainAmount(cap) {
    if (typeof cap !== 'string') return cap;
    if (/^\.\d+$/.test(cap)) return `0${cap}`;
    if (/^\d+\.$/.test(cap)) return cap.slice(0, -1);
    return cap;
}

const plainAmounts = (table) => mapTable(table, plainAmount);

function withPlainPerTick(rule) {
    if (!isTable(rule) || !('perTick' in rule)) return rule;
    const { perTick, ...rest } = rule;
    return perTick == null ? rest : { ...rest, perTick: plainAmounts(perTick) };
}

/**
 * The policy to hand to the SDK's co-signer or policy evaluator. Never changes
 * the stored policy.
 *
 * @param {import('../schemas/coSignerAccount.js').CoSignerAccountPolicy} policy
 * @returns {object}
 */
export function policyForSdk(policy) {
    const out = { ...policy };
    for (const field of UNSET_WHEN_NULL) {
        if (out[field] == null) delete out[field];
    }
    if ('maxPerAction' in out) out.maxPerAction = mapTable(out.maxPerAction, plainAmounts);
    if ('maxPerWindow' in out) out.maxPerWindow = withPlainPerTick(out.maxPerWindow);
    if ('confirmAbove' in out) out.confirmAbove = withPlainPerTick(out.confirmAbove);
    return out;
}
