// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface's part of the action decoder: the BET describer that
// actionDecoder.js calls before its generic fallback.
//
// This module exists to be REPLACED. A build whose profile hides `betting`
// (`apple-store`, the iOS app and the Mac App Store app) swaps it for
// `bettingDecoder.hidden.js`, which describes nothing, so that build reads a
// BET as a generic action (packages/web/src/surfaces/registry.js).
//
// No imports: helpers come from the decoder, the twin imports nothing, and
// the two export the same names (a unit test holds both).

/**
 * The BET describer (§11.3 signing), or null for any other action. One action
 * name over five formats, so the summary must name WHICH one is being signed:
 * approving a resolve is not the same act as approving a purchase.
 *
 * Reads the SDK builder's own camelCase output (what the host composes and
 * hands to the confirm page), and tolerates the uppercase wire spelling so a
 * pasted or imported raw action still reads sensibly.
 *
 * The warnings are the irreversibilities, not lint. A purchase cannot be
 * cancelled, a resolve is the payout decision itself, and a cancel refunds and
 * ends the market.
 */
export function decodeBettingAction(action, p, chainSuffix, { str, isPositiveDecimal }) {
    if (action !== 'BET') return null;
    const pick = (camel, upper) => {
        const a = p[camel];
        if (a !== undefined && a !== null && a !== '') return str(a);
        const b = p[upper];
        return (b === undefined || b === null) ? '' : str(b);
    };

    const version = pick('version', 'VERSION');
    const feedRef = pick('feedActionIndex', 'FEED_ACTION_INDEX');
    const outcome = pick('outcome', 'OUTCOME');
    const memo = pick('memo', 'MEMO');
    const memoWarn = memo && /[|;]/.test(memo)
        ? ['Memo contains | or ;: the protocol will reject this transaction.']
        : [];

    // v4 edit an open market's membership-list references
    if (version === '4') {
        const describeList = (value) => (value === '' ? 'Retain current' : value === '0' ? 'Detach' : value);
        const allowList = pick('allowList', 'ALLOW_LIST');
        const blockList = pick('blockList', 'BLOCK_LIST');
        return {
            summary: `Edit membership lists for market ${feedRef || '?'}${chainSuffix}`,
            details: [
                { label: 'Market', value: feedRef },
                { label: 'Allow list', value: describeList(allowList) },
                { label: 'Block list', value: describeList(blockList) },
                ...(memo ? [{ label: 'Memo', value: memo }] : []),
            ],
            warnings: [
                'Only the market creator can make this edit, and only while the market is open.',
                'The new membership lists affect future purchases only. Existing positions are unchanged.',
                ...memoWarn,
            ],
        };
    }

    // v2 place a bet
    if (version === '2') {
        const amount = pick('amount', 'AMOUNT');
        return {
            summary: `Buy ${amount || '?'} of outcome ${outcome || '?'} in market ${feedRef || '?'}${chainSuffix}`,
            details: [
                { label: 'Market', value: feedRef },
                { label: 'Outcome', value: outcome },
                { label: 'Stake', value: amount },
                ...(memo ? [{ label: 'Memo', value: memo }] : []),
            ],
            warnings: [
                'Purchases are final. There is no cancel and no way to change your outcome once this is signed.',
                'This is a parimutuel market, so your share is not fixed now: later purchases change what a win pays.',
                ...(!isPositiveDecimal(amount) ? ['Stake is not positive.'] : []),
                ...memoWarn,
            ],
        };
    }

    // v3 resolve a market
    if (version === '3') {
        return {
            summary: `Resolve market ${feedRef || '?'} to outcome ${outcome || '?'}${chainSuffix}`,
            details: [
                { label: 'Market', value: feedRef },
                { label: 'Winning outcome', value: outcome },
                ...(memo ? [{ label: 'Memo', value: memo }] : []),
            ],
            warnings: [
                'This pays out the market. Everyone backing this outcome splits the pot, everyone else loses their stake.',
                'Resolving cannot be undone or corrected afterwards.',
                ...memoWarn,
            ],
        };
    }

    // v1 cancel a market
    if (version === '1') {
        return {
            summary: `Cancel market ${feedRef || '?'} and refund every position${chainSuffix}`,
            details: [
                { label: 'Market', value: feedRef },
                ...(memo ? [{ label: 'Memo', value: memo }] : []),
            ],
            warnings: [
                'Every open position is refunded in full and the market is over. This cannot be undone.',
                ...memoWarn,
            ],
        };
    }

    // v0 create a market (also the fallback when VERSION is absent, since the
    // create format is the only one carrying a label).
    const label = pick('label', 'LABEL');
    const outcomes = pick('outcomes', 'OUTCOMES');
    const tick = pick('tick', 'TICK');
    const fee = pick('fee', 'FEE');
    const deadline = pick('deadline', 'DEADLINE');
    const refundWindow = pick('refundWindow', 'REFUND_WINDOW');
    const minAmount = pick('minAmount', 'MIN_AMOUNT');
    const allowList = pick('allowList', 'ALLOW_LIST');
    const blockList = pick('blockList', 'BLOCK_LIST');
    const outcomeList = outcomes ? outcomes.split(',') : [];

    return {
        summary: `Open a prediction market on ${tick || '?'}${chainSuffix}: ${label || '(untitled)'}`,
        details: [
            { label: 'Market', value: label },
            { label: 'Outcomes', value: outcomeList.join(' / ') },
            { label: 'Position token', value: tick },
            // Named to keep it distinct from the protocol's market duration fee,
            // which is a different charge paid to a different party.
            { label: 'Oracle fee (percent of pot)', value: fee ? `${fee}%` : '0%' },
            { label: 'Purchases close', value: deadline },
            { label: 'Refund window (seconds)', value: refundWindow },
            ...(minAmount ? [{ label: 'Minimum purchase', value: minAmount }] : []),
            ...(allowList ? [{ label: 'Allow list', value: allowList }] : []),
            ...(blockList ? [{ label: 'Block list', value: blockList }] : []),
            ...(memo ? [{ label: 'Memo', value: memo }] : []),
        ],
        warnings: [
            'Market terms cannot be edited after this. Only allow and block list references can change while the market is open.',
            'You are the oracle: if you never resolve it, participants are refunded after the refund window, and your address carries that record publicly.',
            ...(outcomeList.length < 2 ? ['A market needs at least two outcomes.'] : []),
            ...memoWarn,
        ],
    };
}
