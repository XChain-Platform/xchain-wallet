import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/screens/g16.js';
import '../../i18n/locales/en/screens/g16Boot.js';
import { t } from '../../i18n/index.js';
import { BETTING_REFUSED_ACTIONS } from '../bettingProtocol.js';
import { bettingActionLabels } from '../bettingSurface.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Plain-language display label for a protocol ACTION name.
//
// The raw wire names are all-caps protocol verbs (SEND, ISSUE,
// BROADCAST, LIST, …) that mean nothing to a non-technical wallet user.
// Activity feeds, transaction-detail rows, and action pickers show the
// action to end users, so each surface translates the verb into a short
// Title Case noun phrase before rendering. Keys are upper-cased so both
// protocol names (entry.action = "ISSUE") and the UI's lower-case
// classify-kinds (kind = "issue", "crosschain") resolve through the same
// map. LINK is the neutral label, true on one chain or across two;
// CROSSCHAIN is the UI kind for a LINK whose two sides sit on different chains.

const DISPLAY_MAP = /** @type {Record<string, string>} */ ({
    SEND: t("send.title", {}, "Send"),
    RECEIVE: t("uri.intent.receive", {}, "Receive"),
    ISSUE: t("screen.actionDisplayLabel.ISSUE", {}, "Issue"),
    MINT: t("screen.actionDisplayLabel.MINT", {}, "Mint"),
    DESTROY: t("screen.actionDisplayLabel.DESTROY", {}, "Destroy"),
    SWEEP: t("screen.actionDisplayLabel.SWEEP", {}, "Sweep"),
    DISPENSER: t("screen.actionDisplayLabel.DISPENSER", {}, "Dispenser"),
    DISPENSE: t("screen.actionDisplayLabel.DISPENSE", {}, "Dispense"),
    ORDER: t("screen.actionDisplayLabel.ORDER", {}, "Order"),
    SWAP: t("screen.actionDisplayLabel.SWAP", {}, "Swap"),
    DIVIDEND: t("screen.actionDisplayLabel.DIVIDEND", {}, "Dividend"),
    BROADCAST: t("screen.actionDisplayLabel.BROADCAST", {}, "Announcement"),
    // A pasted, already-signed transaction pushed as it is; not the BROADCAST action.
    BROADCAST_SIGNED_TX: t("screen.actionDisplayLabel.BROADCASTSIGNEDTX", {}, "Raw transaction"),
    MESSAGE: t("screen.actionDisplayLabel.MESSAGE", {}, "Message"),
    AIRDROP: t("screen.actionDisplayLabel.AIRDROP", {}, "Airdrop"),
    BATCH: t("screen.actionDisplayLabel.BATCH", {}, "Batch"),
    CALLBACK: t("screen.actionDisplayLabel.CALLBACK", {}, "Token recall"),
    COINPAY: t("screen.actionDisplayLabel.COINPAY", {}, "Coin payment"),
    FILE: t("screen.actionDisplayLabel.FILE", {}, "File"),
    LINK: t("screen.actionDisplayLabel.LINK", {}, "Link"),
    CROSSCHAIN: t("screen.actionDisplayLabel.CROSSCHAIN", {}, "Cross-chain link"),
    LIST: t("screen.actionDisplayLabel.LIST", {}, "Recipient list"),
    PRICE: t("screen.actionDisplayLabel.PRICE", {}, "Price"),
    // Name SLEEP by all three things it does (lock an address, pause a token,
    // resume a paused token): a History row cannot tell them apart by name.
    SLEEP: t("screen.actionDisplayLabel.SLEEP", {}, "Lock, pause or resume"),
    COLLECT: t("screen.actionDisplayLabel.COLLECT", {}, "Collect rewards"),
    DELEGATE: t("screen.actionDisplayLabel.DELEGATE", {}, "Delegate"),
    DEPLOY: t("screen.actionDisplayLabel.DEPLOY", {}, "Publish contract"),
    DEPOSIT: t("screen.actionDisplayLabel.DEPOSIT", {}, "Deposit"),
    EXECUTE: t("screen.actionDisplayLabel.EXECUTE", {}, "Contract call"),
    STAKE: t("screen.actionDisplayLabel.STAKE", {}, "Stake"),
    UNSTAKE: t("screen.actionDisplayLabel.UNSTAKE", {}, "Unstake"),
    WITHDRAW: t("screen.actionDisplayLabel.WITHDRAW", {}, "Withdraw"),
    // ADDRESS v0 sets fee and dispenser preferences; v1 binds or unbinds a
    // controller. A History row cannot distinguish the versions by name, so
    // use wording that is true of both. VOTE is an authorable governance action.
    ADDRESS: t("screen.actionDisplayLabel.ADDRESS", {}, "Address settings"),
    VOTE: t("screen.actionDisplayLabel.VOTE", {}, "Vote"),
    // Validator and mirror-injected verbs the user never authors but the
    // indexer still returns for an address. The vendored action manifest
    // marks all eight indexerHandled + explorerRender, so History does
    // render them; unmapped they degrade to recased opcodes ("Xcall",
    // "Nodeproof", "Cross settle", "Rollcall").
    ANCHOR: t("screen.actionDisplayLabel.ANCHOR", {}, "Network checkpoint"),
    ATTEST: t("screen.actionDisplayLabel.ATTEST", {}, "Validator attestation"),
    NODEPROOF: t("screen.actionDisplayLabel.NODEPROOF", {}, "Node proof"),
    LIST_SHARE: t("screen.actionDisplayLabel.LISTSHARE", {}, "Shared list settlement"),
    // ROLLCALL closes a liveness epoch: one on-chain record of which
    // validators were present and which were absent. A holder only ever sees
    // it because a validator address they watch published or was named in it.
    ROLLCALL: t("screen.actionDisplayLabel.ROLLCALL", {}, "Validator roll call"),
    SLASH: t("screen.actionDisplayLabel.SLASH", {}, "Validator penalty"),
    XCALL: t("screen.actionDisplayLabel.XCALL", {}, "Cross-chain call"),
    XEXEC: t("screen.actionDisplayLabel.XEXEC", {}, "Cross-chain execution"),
    XPOLICY: t("screen.actionDisplayLabel.XPOLICY", {}, "Bridge policy settlement"),
    CROSS_SETTLE: t("screen.actionDisplayLabel.CROSSSETTLE", {}, "Cross-chain settlement"),
    // XBRIDGE is one verb over four user versions (lock / burn) plus the two
    // mirror-injected settle legs, and a History row cannot tell them apart
    // from the name alone. "Bridge transfer" is the only wording true of all
    // six; the leg itself ("locked", "released") is on the action page, which
    // reads the version. Unmapped this recases to "Xbridge".
    XBRIDGE: t("screen.actionDisplayLabel.XBRIDGE", {}, "Bridge transfer"),
    // Lifecycle verbs the indexer emits when an open position closes out.
    // The user never authors them, but the vendored action manifest marks
    // each one indexerHandled + explorerRender, so they land in History
    // beside the base action. Unmapped they recase into protocol coinage
    // the map already refuses for the base verb ("Coinpay expire" next to
    // "Coin payment").
    // The cancel/edit half of the same family arrives differently: the user
    // DID author these, and the indexer rewrites the stored name on the row
    // the wallet itself composed (ORDER -> ORDER_CANCEL in xchain-indexer
    // actions/order.js, and the dispenser/swap equivalents), so an owner who
    // cancels their own order reads the result in their own History.
    // The betting family's labels come from shared/bettingProtocol.js, empty
    // in a build that hides the surface.
    ...bettingActionLabels(t),
    COINPAY_EXPIRE: t("screen.actionDisplayLabel.COINPAYEXPIRE", {}, "Coin payment expired"),
    DISPENSER_CANCEL: t("screen.actionDisplayLabel.DISPENSERCANCEL", {}, "Dispenser cancelled"),
    DISPENSER_CLOSE: t("screen.actionDisplayLabel.DISPENSERCLOSE", {}, "Dispenser closed"),
    DISPENSER_EDIT: t("screen.actionDisplayLabel.DISPENSEREDIT", {}, "Dispenser updated"),
    DISPENSER_EXPIRE: t("screen.actionDisplayLabel.DISPENSEREXPIRE", {}, "Dispenser expired"),
    ORDER_CANCEL: t("screen.actionDisplayLabel.ORDERCANCEL", {}, "Order cancelled"),
    ORDER_EDIT: t("screen.actionDisplayLabel.ORDEREDIT", {}, "Order updated"),
    ORDER_EXPIRE: t("screen.actionDisplayLabel.ORDEREXPIRE", {}, "Order expired"),
    ORDER_MATCH: t("screen.actionDisplayLabel.ORDERMATCH", {}, "Order matched"),
    SWAP_CANCEL: t("screen.actionDisplayLabel.SWAPCANCEL", {}, "Swap cancelled"),
    SWAP_EDIT: t("screen.actionDisplayLabel.SWAPEDIT", {}, "Swap updated"),
    SWAP_EXPIRE: t("screen.actionDisplayLabel.SWAPEXPIRE", {}, "Swap expired"),
    SWAP_MATCH: t("screen.actionDisplayLabel.SWAPMATCH", {}, "Swap matched"),
});

/**
 * Map a protocol action name (any case) to a plain-language label.
 * An unmapped/unknown action degrades to a Title Case humanization of
 * the raw token so a future action still renders something readable
 * rather than exposing raw all-caps jargon.
 *
 * @param {string} name
 * @returns {string}
 */
export function actionDisplayLabel(name) {
    if (!name) return '';
    const key = String(name).trim().toUpperCase();
    if (DISPLAY_MAP[key]) return DISPLAY_MAP[key];
    // A family this build does not carry (its _EXPIRE / _EDIT rows included)
    // reads as a plain action rather than a humanized protocol name.
    if (BETTING_REFUSED_ACTIONS.some((family) => key === family || key.startsWith(`${family}_`))) {
        return t('actionDetail.title', {}, 'Action');
    }
    // Fallback: "FOO_BAR" → "Foo bar".
    const words = String(name).trim().toLowerCase().replace(/[_-]+/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Whether an action name has a curated label rather than the Title Case
 * fallback. Exposed so a completeness guard can join the action manifest's
 * explorerRender slice against this map WITHOUT exporting the map itself:
 * the map stays module-private and unmutable by a consumer, and the answer
 * is read off the same lookup actionDisplayLabel() performs.
 *
 * @param {string} name
 * @returns {boolean}
 */
export function hasActionDisplayLabel(name) {
    if (!name) return false;
    return Boolean(DISPLAY_MAP[String(name).trim().toUpperCase()]);
}

/**
 * Summarize an action decoded out of a PSBT for every PSBT sign screen.
 * Stays terse: the output set is what gets verified, the action is context.
 * The wire version is left out on purpose, since "(v2)" tells a signer nothing.
 *
 * @param {{ action?: string, version?: number | null } | null | undefined} parsed
 * @returns {string}
 */
export function psbtActionSummary(parsed) {
    const label = parsed?.action
        ? t('screen.actionDisplayLabel.knownPsbtAction', {
            action: actionDisplayLabel(parsed.action),
        }, 'XChain {action} action')
        : t('screen.actionDisplayLabel.unknownPsbtAction', {}, 'XChain action of unknown type');
    return t('screen.actionDisplayLabel.psbtSummary', { label }, 'Carries an {label}');
}
