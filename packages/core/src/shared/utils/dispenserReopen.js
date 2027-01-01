import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/mySwaps.js';
import '../../i18n/locales/en/governance.js';
import '../../i18n/locales/en/screens/g16.js';
import { t } from '../../i18n/index.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// What the detail page says, and offers, once a dispenser is over.
//
// The indexer refuses a close or edit (Refill is an edit) unless the
// dispenser's status is `open` (xchain-indexer actions/dispenser/index.js,
// checkDispenserAuthority), and a drained dispenser goes straight to `empty`
// at the fill that drains it, with no close window (actions/dispense/settle.js).
// So on these statuses Close / Refill / Edit can never succeed, and showing
// them disabled only raised the question of when they would come back. They
// never do. What the owner CAN do is open a new dispenser on the same address:
// the creator keeps origin standing there permanently (dispenser.md, Rules c).

import { boundListIndex } from '../../flows/accessListSlots.js';

// `closed` and `complete` are not written by the indexer today; they are the
// spellings older explorers and the demo fixtures use for the same end state,
// and DispensersList already treats them as terminal.
const NOTICES = {
    empty: {
        what: t("screen.dispenserReopen.completeWhat", {}, "This dispenser sold out."),
        rule: t("screen.dispenserReopen.completeRule", {}, "Sold-out dispensers can't be refilled"),
    },
    complete: {
        what: t("screen.dispenserReopen.completeWhat", {}, "This dispenser sold out."),
        rule: t("screen.dispenserReopen.completeRule", {}, "Sold-out dispensers can't be refilled"),
    },
    max_dispenses_reached: {
        what: t("screen.dispenserReopen.maxDispensesReachedWhat", {}, "This dispenser reached its 1,000-dispense limit and closed. Anything still for sale went back to the owner."),
        rule: t("screen.dispenserReopen.maxDispensesReachedRule", {}, "A closed dispenser can't be refilled"),
    },
    // A cancel returns escrow to whichever owner address closed it, or to a
    // SWEEP destination, so this copy does not name where it went.
    cancelled: {
        what: t("screen.dispenserReopen.cancelledWhat", {}, "This dispenser was closed and anything still for sale was returned."),
        rule: t("screen.dispenserReopen.cancelledRule", {}, "A closed dispenser can't be reopened"),
    },
    closed: {
        what: t("screen.dispenserReopen.cancelledWhat", {}, "This dispenser was closed and anything still for sale was returned."),
        rule: t("screen.dispenserReopen.cancelledRule", {}, "A closed dispenser can't be reopened"),
    },
    expired: {
        what: t("screen.dispenserReopen.expiredWhat", {}, "This dispenser expired. Anything still for sale went back to the owner."),
        rule: t("screen.dispenserReopen.expiredRule", {}, "An expired dispenser can't be refilled"),
    },
};

/**
 * Whether a live dispenser status is one no owner action can move again.
 * `cancelling` is deliberately absent: the close window is still running and
 * its own banner explains it.
 *
 * @param {string} status  dispenserLiveState(...).status
 * @returns {boolean}
 */
export function isTerminalDispenserStatus(status) {
    return Object.prototype.hasOwnProperty.call(NOTICES, String(status || ''));
}

/**
 * The plain-text explanation for a terminal dispenser, or null.
 *
 * The "open a new one" clause is for the owner only: a visitor has no
 * standing on the address, so telling them they can reuse it would be wrong.
 *
 * @param {string} status
 * @param {{ canReopen: boolean }} opts
 * @returns {string | null}
 */
export function terminalDispenserNotice(status, { canReopen }) {
    const notice = NOTICES[String(status || '')];
    if (!notice) return null;
    return canReopen
        ? t('screen.dispenserReopen.canReopen', {
            what: notice.what, rule: notice.rule,
        }, '{what} {rule}, but you can open a new one on the same address.')
        : t('screen.dispenserReopen.terminal', {
            what: notice.what, rule: notice.rule,
        }, '{what} {rule}.');
}

// The word a badge or status row shows for each lifecycle status. `valid` is what an
// explorer without the lifecycle column reports, which says nothing about being open.
const STATUS_LABELS = {
    open: t("governance.statusFilter.open", {}, "Open"),
    cancelling: t("mySwaps.status.cancelling", {}, "Closing"),
    empty: t("screen.dispenserReopen.complete", {}, "Sold out"),
    complete: t("screen.dispenserReopen.complete", {}, "Sold out"),
    max_dispenses_reached: t("screen.dispenserReopen.maxDispensesReached", {}, "Limit reached"),
    cancelled: t("governance.statusFilter.closed", {}, "Closed"),
    closed: t("governance.statusFilter.closed", {}, "Closed"),
    expired: t("mySwaps.status.expired", {}, "Expired"),
    valid: t("screen.StakingList.unknown", {}, "Unknown"),
};

/**
 * The plain word for a dispenser's lifecycle status, never the indexer's raw token.
 *
 * @param {string} status  dispenserLiveState(...).status
 * @returns {string}  empty when there is no status at all
 */
export function dispenserStatusLabel(status) {
    const key = String(status || '');
    if (!key) return '';
    return Object.prototype.hasOwnProperty.call(STATUS_LABELS, key)
        ? STATUS_LABELS[key]
        : t('screen.StakingList.unknown', {}, 'Unknown');
}

/**
 * Why an owner's refill or close was refused because the dispenser is not open.
 *
 * @param {string} status  the status that refused it
 * @param {'refill' | 'close'} action
 * @returns {string}
 */
export function ownerActionRefusal(status, action) {
    const key = String(status || '');
    const verb = action === 'close'
        ? t('screen.dispenserReopen.closedVerb', {}, 'closed')
        : t('screen.dispenserReopen.refilledVerb', {}, 'refilled');
    if (key === 'cancelling') {
        return action === 'close'
            ? t('screen.dispenserReopen.alreadyClosing', {}, 'This dispenser is already closing.')
            : t('screen.dispenserReopen.closingRefill', {}, "This dispenser is closing, so it can't be refilled.");
    }
    const notice = Object.prototype.hasOwnProperty.call(NOTICES, key) ? NOTICES[key] : null;
    if (notice) return t('screen.dispenserReopen.noticeRefusal', {
        what: notice.what, verb,
    }, "{what} It can't be {verb}.");
    return t('screen.dispenserReopen.notOpen', { verb }, "This dispenser isn't open, so it can't be {verb}.");
}

// Explorer amounts arrive as fixed-scale decimals ("25.00000000"). The form
// validates fiat amounts to two places, so the padding would be refused there.
function plainDecimal(v) {
    if (v == null || v === '') return '';
    const s = String(v).trim();
    if (!/^\d+\.\d+$/.test(s)) return s;
    return s.replace(/0+$/, '').replace(/\.$/, '');
}

function isZero(v) {
    const s = plainDecimal(v);
    return s === '' || s === '0';
}

/**
 * The DispenserForm prefill that opens this dispenser again: same terms, same
 * creator as SOURCE, same dispenser address.
 *
 * SOURCE must be the creator, not merely any wallet address: reusing an
 * address that already hosted a dispenser is allowed only to the address that
 * opened the first one there (origin standing), so any other SOURCE is
 * refused on chain.
 *
 * Expiration carries over only while it is still in the future; a past one
 * would be refused by the form, and on an `expired` dispenser it always is.
 *
 * @param {any} dispenser  the detail page's dispenser row
 * @param {{ expiration: any, allowList: any, blockList: any }} live  dispenserLiveState(dispenser)
 * @param {{ chainId: string, nowSeconds?: number }} opts
 */
export function reopenTermsFrom(dispenser, live, { chainId, nowSeconds = Math.floor(Date.now() / 1000) }) {
    const source = dispenser?.source || '';
    const getTick = dispenser?.get_tick || '';
    const fiatCode = dispenser?.fiat || dispenser?.fiat_code || '';
    const oracleAddress = dispenser?.oracle_address || '';
    const fiatAmount = plainDecimal(dispenser?.fiat_amount);
    const expiration = Number(live?.expiration);
    let pricing;
    if (getTick) {
        pricing = { payWith: 'token', getTick, getTokenAmount: plainDecimal(dispenser?.get_amount) };
    } else if (fiatCode && (oracleAddress || fiatAmount)) {
        // GET_AMOUNT on a fiat-priced dispenser is the protocol's 0
        // placeholder, not a price; carrying it would fill Trigger price with 0.
        pricing = { payWith: 'coin', fiatCode, fiatAmount: oracleAddress ? '' : fiatAmount, oracleAddress };
    } else {
        pricing = { payWith: 'coin', triggerPrice: isZero(dispenser?.get_amount) ? '' : plainDecimal(dispenser?.get_amount) };
    }
    return {
        chainId,
        tick: String(dispenser?.give_tick || '').toUpperCase(),
        giveAmount: plainDecimal(dispenser?.give_amount),
        escrow: plainDecimal(dispenser?.give_escrow),
        ...pricing,
        expiration: Number.isFinite(expiration) && expiration > nowSeconds ? expiration : null,
        allowList: boundListIndex(live?.allowList) || '',
        blockList: boundListIndex(live?.blockList) || '',
        source,
        dispenserAddress: dispenser?.address || dispenser?.get_address || source,
    };
}
