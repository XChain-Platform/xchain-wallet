import '../i18n/locales/en/screens/g16Boot.js';
import '../i18n/locales/en/shell.js';
import { t } from '../i18n/index.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The short copy of an alert row. Every row on the Notifications page is
// exactly three lines, each one line tall:
//   line 1  `label`    what kind of activity it is (the time sits beside it)
//   line 2  `title`    a short detail
//   line 3  `message`  the short description beneath it
// The full text stays where it was: the OS notification carries the long
// wording, and the row opens the page that holds the detail.
//
// Budgets are in characters and come from the 360 px phone width: the page
// gutter (2 x 16), the row padding (2 x 8), the 40 px icon and three 8 px
// grid gaps and the 10 px chevron leave about 238 px for lines 2 and 3, which
// span under the time. At 14 px (about 7.3 px a character) that is 32
// characters for the title; the message is set at 12 px (about 6.2 px a
// character), so 38. The label shares line 1 with the 48 px time at 10 px
// capitals with letter spacing (about 8 px a character), so 20. The row's CSS
// clamps each line to one line with an ellipsis, which is the backstop at a
// larger text scale; these budgets keep ordinary copy whole.

export const ALERT_LABEL_MAX = 20;
export const ALERT_TITLE_MAX = 32;
export const ALERT_MESSAGE_MAX = 38;

/** Cuts text to `max` characters, ending in an ellipsis when it was cut. */
export function clip(text, max) {
    const value = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (value.length <= max) return value;
    return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** A long id or index in a short form: `1a2b…89f` for anything over 8 characters. */
export function shortId(value) {
    const text = String(value ?? '').trim();
    return text.length > 8 ? `${text.slice(0, 4)}…${text.slice(-3)}` : text;
}

/** An amount that fits a title: over 12 characters ends in an ellipsis. */
export function shortAmount(value) {
    const text = String(value ?? '').trim();
    return text.length > 12 ? `${text.slice(0, 11)}…` : text;
}

function firstSentence(text) {
    const value = String(text ?? '').trim();
    const match = value.match(/^.*?[.!?](?=\s|$)/);
    return (match ? match[0] : value).replace(/[.!?]+$/, '');
}

/** The sentence of the refusal text that says to check activity first. */
export function checkActivityFirst() {
    return t('shell.queuedBroadcastBanner.permanentFailureRemoved').replace(/^.*?[.。]\s*(?=\S)/, '');
}

/** A `{tick}` title inside the title budget, shortening only the ticker so the rest reads whole. */
function tickTitle(tick, render) {
    const room = ALERT_TITLE_MAX - render('').length;
    return render(clip(tick, Math.max(1, room)));
}

/** The copy as the row stores it: every line inside its budget. */
function fit({ label, title, message }) {
    return {
        label: clip(label, ALERT_LABEL_MAX),
        title: clip(title, ALERT_TITLE_MAX),
        message: clip(message, ALERT_MESSAGE_MAX),
    };
}

export { fit as fitAlertCopy };

// The amount a payment notice quotes, read back from its own sentence
// ("Pay 0.5 BTC for ...", "0.5 BTC is due ...", "Paid 0.5 BTC for ...").
function quotedAmount(body) {
    const match = String(body || '').match(/(?:^|Pay |Paid )(\d[\d.,]*) ([A-Z][A-Z0-9.]*)(?: is due| for)/);
    return match ? `${shortAmount(match[1])} ${match[2]}` : '';
}

const MANUAL_COPY = {
    locked: (amount) => ({
        title: t("screen.alertCopy.autoPayIsPaused", {}, "Auto pay is paused"),
        message: amount
            ? t('screen.alertCopy.unlockToPay', { amount }, 'Unlock to pay {amount}')
            : t('screen.alertCopy.unlockToResumeAutoPay', {}, 'Unlock to resume auto pay'),
    }),
    'unusable-amount': () => ({ title: t("screen.alertCopy.paymentNeedsAttention", {}, "Payment needs attention"), message: t("screen.alertCopy.amountDueCouldNotBeRead", {}, "Amount due couldn't be read") }),
    'amounts-unavailable': () => ({ title: t("screen.alertCopy.paymentNeedsAttention", {}, "Payment needs attention"), message: t("screen.alertCopy.paymentCouldNotBeVerified", {}, "Payment couldn't be verified") }),
    'match-unavailable': () => ({ title: t("screen.alertCopy.paymentNeedsAttention", {}, "Payment needs attention"), message: t("screen.alertCopy.paymentCouldNotBeVerified", {}, "Payment couldn't be verified") }),
    'balance-short': (_amount, title) => ({ title, message: t("screen.alertCopy.fundItsAddressOrOpenPayments", {}, "Fund its address or open Payments") }),
    'pay-failed': () => ({ title: t("screen.alertCopy.autoPayFailed", {}, "Auto pay failed"), message: t("screen.alertCopy.openPaymentsDueBeforeDeadline", {}, "Open Payments due before deadline") }),
    // Keep the sentence that says what to do; the first one alone fills the line.
    'maybe-sent': () => ({ title: t("screen.alertCopy.autoPayFailed", {}, "Auto pay failed"), message: checkActivityFirst() }),
    'past-arming-cutoff': (amount) => ({ title: amount
        ? t('screen.alertCopy.payAmount', { amount }, 'Pay {amount}')
        : t('screen.alertCopy.paymentIsDue', {}, 'Payment is due'), message: t("screen.alertCopy.autoPayIsOffPayByHand", {}, "Auto pay is off, pay by hand") }),
    // Ask for no payment here: one was already signed for this match.
    'past-retry-cutoff': () => ({ title: t("screen.alertCopy.paymentNeedsAttention", {}, "Payment needs attention"), message: checkActivityFirst() }),
};

/**
 * The three-line copy for a notification payload ({ kind, title, body, data }).
 * A kind this does not know falls back to the title and the first sentence of
 * the body, clipped to the budgets.
 *
 * @param {{ kind?: string, title?: string, body?: string, data?: any }} payload
 * @returns {{ label: string, title: string, message: string }}
 */
export function compactNotification(payload) {
    const kind = String(payload?.kind || '');
    const title = String(payload?.title || t('screen.alertCopy.walletAlert', {}, 'Wallet alert'));
    const body = String(payload?.body || '');
    const data = payload?.data || {};
    switch (kind) {
        case 'incoming-pending':
            return fit({ label: t("screen.alertCopy.incomingPayment", {}, "Incoming payment"), title, message: t("screen.alertCopy.waitingForConfirmation", {}, "Waiting for confirmation") });
        case 'tx-confirmed':
            return fit({ label: t("screen.alertCopy.transaction", {}, "Transaction"), title, message: t("screen.alertCopy.yourTransactionIsConfirmed", {}, "Your transaction is confirmed") });
        case 'incoming-message':
            return fit({ label: t("screen.alertCopy.newMessage", {}, "New message"), title: t("screen.alertCopy.youReceivedAMessage", {}, "You received a message"), message: t("screen.alertCopy.openMessagingToReadIt", {}, "Open Messaging to read it") });
        case 'incoming-receipt':
            return fit({ label: t("screen.alertCopy.paymentReceived", {}, "Payment received"), title, message: t("screen.alertCopy.arrivedAtYourAddress", {}, "Arrived at your address") });
        case 'order-fill':
            return fit({ label: t("screen.alertCopy.orderMatch", {}, "Order match"), title, message: /^Swap/.test(title)
                ? t('screen.alertCopy.swapWasMatched', {}, 'Your swap was matched')
                : t('screen.alertCopy.orderWasMatched', {}, 'Your order was matched') });
        case 'dispenser-fill':
            return fit({ label: t("screen.actionDisplayLabel.DISPENSER", {}, "Dispenser"), title: t("screen.alertCopy.dispenserSale", {}, "Dispenser sale"), message: t("screen.alertCopy.someoneBoughtFromYourDispenser", {}, "Someone bought from your dispenser") });
        case 'coinpay-required': {
            if (/^Payment due/.test(title)) return fit({ label: t("screen.alertCopy.paymentDue", {}, "Payment due"), title: t("screen.actionEntries.payForAMatchedOrder", {}, "Pay for a matched order"), message: t("screen.alertCopy.payBeforeTheWindowCloses", {}, "Pay before the window closes") });
            if (/^Order matched/.test(title)) return fit({ label: t("screen.alertCopy.orderMatch", {}, "Order match"), title: t("screen.alertCopy.awaitingTheBuyerPayment", {}, "Awaiting the buyer payment"), message: t("screen.alertCopy.buyerPaysBeforeWindowCloses", {}, "Buyer pays before window closes") });
            return fit({ label: t("screen.alertCopy.paymentDue", {}, "Payment due"), title: t("screen.alertCopy.coinPaymentDue", {}, "Coin payment due"), message: t("screen.alertCopy.payBeforeTheWindowCloses", {}, "Pay before the window closes") });
        }
        case 'coinpay-autopay-manual': {
            const amount = quotedAmount(body) || quotedAmount(`${title}`);
            const make = MANUAL_COPY[data.reason];
            const copy = make ? make(amount, title) : { title: amount
                ? t('screen.alertCopy.payAmount', { amount }, 'Pay {amount}')
                : t("screen.alertCopy.paymentNeedsAttention", {}, "Payment needs attention"), message: t("screen.alertCopy.openPaymentsDueToReview", {}, "Open Payments due to review") };
            return fit({ label: t("screen.alertCopy.paymentDue", {}, "Payment due"), ...copy });
        }
        case 'coinpay-autopaid': {
            const amount = quotedAmount(body);
            return fit({ label: t("screen.alertCopy.autoPay", {}, "Auto pay"), title: t("screen.alertCopy.autoPayComplete", {}, "Auto pay complete"), message: amount
                ? t('screen.alertCopy.paidAmount', { amount }, 'Paid {amount}')
                : t('screen.alertCopy.paymentWasSent', {}, 'Your payment was sent') });
        }
        case 'deadline-summary': {
            const window = body.match(/within (.+?)\./);
            return fit({ label: t("screen.alertCopy.deadlines", {}, "Deadlines"), title, message: window
                ? t('screen.alertCopy.itemsCloseWithin', { window: window[1] }, 'Items close within {window}')
                : t('screen.alertCopy.openNotifications', {}, 'Open Notifications to review') });
        }
        case 'deadline': {
            const when = body.match(/(?:expires|closes) (in [^.(]+?)(?: \(block|\.|$)/);
            const ref = data.actionIndex != null && data.actionIndex !== '' && data.kind !== 'poll' ? `#${shortId(data.actionIndex)} ` : '';
            const text = when
                ? data.kind === 'poll'
                    ? t('screen.alertCopy.pollCloses', { ref, when: when[1] }, '{ref}Closes {when}')
                    : t('screen.alertCopy.itemExpires', { ref, when: when[1] }, '{ref}expires {when}')
                : firstSentence(body);
            return fit({ label: t("screen.alertCopy.expiringSoon", {}, "Expiring soon"), title, message: text.charAt(0).toUpperCase() + text.slice(1) });
        }
        case 'dispenser-escrow': {
            const left = Number(data.dispensesLeft);
            const tick = String(data.giveTick || '').trim();
            const empty = tick && data.dispensesLeft != null ? left === 0 : /is empty$/.test(title);
            return fit({
                label: t("screen.actionDisplayLabel.DISPENSER", {}, "Dispenser"),
                title: tick
                    ? tickTitle(tick, empty
                        ? (value) => t('screen.alertCopy.tickIsEmpty', { tick: value }, '{tick} is empty')
                        : (value) => t('screen.alertCopy.tickRunningLow', { tick: value }, '{tick} is running low'))
                    : title,
                message: empty
                    ? t('screen.alertCopy.topUpToResume', {}, 'Top it up to resume sales')
                    : Number.isFinite(left)
                        ? t('screen.alertCopy.enoughForBuyers', { left }, 'Enough for {left} more {left, plural, one {buyer} other {buyers}}')
                        : t('screen.alertCopy.topUpSoon', {}, 'Top it up soon'),
            });
        }
        case 'governance-poll': {
            const tick = String(data.tick || '').trim();
            return fit({
                label: data.binding
                    ? t('screen.alertCopy.bindingPoll', {}, 'Binding poll')
                    : t('screen.alertCopy.governancePoll', {}, 'Governance poll'),
                title: tick
                    ? t('screen.alertCopy.tickPollOpen', { tick }, '{tick} poll is open')
                    : t('screen.alertCopy.pollOpen', {}, 'A poll is open'),
                message: data.binding
                    ? t('screen.alertCopy.resultTriggersContract', {}, 'Its result triggers a contract')
                    : data.endBlock != null
                        ? t('screen.alertCopy.closesAtBlock', { block: data.endBlock }, 'Closes at block {block}')
                        : t('screen.alertCopy.openToReview', {}, 'Open it to review'),
            });
        }
        case 'price-alert':
            return fit({ label: t("screen.alertCopy.priceAlert", {}, "Price alert"), title: firstSentence(body) || title, message: t("screen.alertCopy.yourPriceAlertWasTriggered", {}, "Your price alert was triggered") });
        default:
            return fit({ label: '', title, message: firstSentence(body) });
    }
}

/** The three-line copy of the Home-notice alerts (payment due, pending airdrop). */
export function paymentDueCopy({ amount, ticker, order, watcher = false }) {
    return fit({
        label: t("screen.alertCopy.paymentDue", {}, "Payment due"),
        title: t('screen.alertCopy.payTickerAmount', {
            amount: shortAmount(amount),
            ticker: ticker ? ` ${ticker}` : '',
        }, 'Pay {amount}{ticker}'),
        message: watcher
            ? t('screen.alertCopy.buildUnsignedOrder', { order: shortId(order) }, 'Order #{order}: build unsigned tx')
            : t('screen.alertCopy.signOrderToPay', { order: shortId(order) }, 'Order #{order}: sign to pay'),
    });
}

export function airdropCopy({ amount, token, count, stage }) {
    return fit({
        label: t("screen.actionDisplayLabel.AIRDROP", {}, "Airdrop"),
        title: t('screen.alertCopy.airdropRecipients', {
            amount: shortAmount(amount), token, count,
        }, '{amount} {token} to {count} {count, plural, one {address} other {addresses}}'),
        message: stage === 'waiting-index'
            ? t('screen.alertCopy.waitingForList', {}, 'Waiting for the list to index')
            : t('screen.alertCopy.readyToSign', {}, 'Ready to sign'),
    });
}
