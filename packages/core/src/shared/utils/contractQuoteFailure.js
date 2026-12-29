// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { deployRefusalKind } from '../../flows/deployFeeQuote.js';
import { feeQuoteIsBusy, feeQuoteIsUnfinished } from '../../flows/feeQuoteRetry.js';
import { invalidDetailFromMessage } from '../../sdk/nativeFeePreflight.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/preflightCopy.js';
import { isShowableRefusal } from './userFacingMessage.js';

// The complete reasons the indexer's fee quote gives for a contract action, each with its own sentence.
const WORDS = {
    'CODE_ENCODING (required)': 'preflightCopy.contractQuote.codeUnreadable',
    'CODE_ENCODING (base64 decode failed)': 'preflightCopy.contractQuote.codeUnreadable',
    'CODE_ENCODING (hex decode failed)': 'preflightCopy.contractQuote.codeUnreadable',
    'VERSION (unknown)': 'preflightCopy.contractQuote.version',
    'CONTRACT_ACTION_INDEX (unknown)': 'preflightCopy.contractQuote.contractUnknown',
    'CONTRACT_ACTION_INDEX (required)': 'preflightCopy.contractQuote.contractUnknown',
    'CONTRACT_ACTION_INDEX (format)': 'preflightCopy.contractQuote.contractUnknown',
    'METHOD (required)': 'preflightCopy.contractQuote.methodRequired',
    'contract (not active)': 'preflightCopy.contractQuote.contractInactive',
    'SOURCE (sleeping)': 'preflightCopy.contractQuote.sourceSleeping',
    'insufficient funds (GAS)': 'preflightCopy.contractQuote.gasFunds',
    'GAS (insufficient)': 'preflightCopy.contractQuote.gasFunds',
    reverted: 'preflightCopy.contractQuote.reverted',
    failed: 'preflightCopy.contractQuote.failed',
    out_of_resource: 'preflightCopy.contractQuote.outOfResource',
};
// Refusals that end a publish, by the kind deployRefusalKind gives them.
const LASTING = {
    'contract-refused': 'preflightCopy.contractQuote.tooHeavy',
    'contract-too-large': 'preflightCopy.contractQuote.codeTooLarge',
    'parts-used': 'preflightCopy.contractQuote.partsUsed',
};
// Every other reason about the code gets the general sentence. So does text a contract wrote,
// or text with line breaks or hidden characters, which is never quoted.
const GENERAL = /^(?:CODE_ENCODING|CODE_HASH|constructor)\b|[\p{Cc}\p{Cf}\u2028\u2029]/u;
// The general sentence quotes only one short line in the network's own form.
const QUOTED = /^(?:CODE_ENCODING|CODE_HASH) \([^()\p{Cc}\p{Cf}\u2028\u2029]{1,80}\)$/u;

/** Why a publish can't be finished, or '' for any other kind. It does not say what was sent. */
export function lastingRefusalText(kind) {
    return Object.hasOwn(LASTING, kind || '') ? t(LASTING[kind]) : '';
}

/** What the parts already sent have cost. */
export function partsSentText(count) {
    return t('preflightCopy.contractQuote.partsSent', { count });
}

/**
 * Plain words for a contract action the fee pre-flight stopped before signing,
 * or '' when the reason is not one of the contract reasons above. They say that
 * nothing was sent, so they are not for a publish with parts on chain.
 *
 * @param {unknown} err  the NativeFeeForfeitError, in process or after a messaging boundary
 * @returns {string}
 */
export function contractQuoteFailureMessage(err) {
    const reason = invalidDetailFromMessage(err) || '';
    if (feeQuoteIsBusy(err?.quote || { error: reason })) return t('preflightCopy.contractQuote.busy');
    const lasting = lastingRefusalText(deployRefusalKind({ valid: false, error: reason }));
    if (lasting) return `${lasting} ${partsSentText(0)}`;
    if (Object.hasOwn(WORDS, reason)) return t(WORDS[reason]);
    if (!GENERAL.test(reason)) return '';
    const quoted = QUOTED.test(reason) ? t('preflightCopy.contractQuote.refusedReason', { reason }) : '';
    return isShowableRefusal(quoted) ? quoted : t('preflightCopy.contractQuote.refused');
}

/**
 * The same reason for a publish with parts on chain, without a word about what
 * was sent. '' when the network gave no verdict.
 *
 * @param {unknown} err
 * @returns {string}
 */
export function contractRefusalReason(err) {
    if (feeQuoteIsUnfinished({ valid: false, error: invalidDetailFromMessage(err) || '' })) return '';
    const general = t('preflightCopy.contractQuote.refused');
    const nothingSent = general.replace(/^.*?[.。]\s*/, '');
    return (contractQuoteFailureMessage(err) || general)
        .replace(nothingSent, '').replace(partsSentText(0), '').replace(/ {2,}/g, ' ').trim();
}
