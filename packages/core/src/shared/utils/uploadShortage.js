// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// uploadShortage: the sentences a file upload says when its address cannot pay
// for it, before Publish (the form's own sums) and after (the encoder's refusal).

import { satsToCoinDecimal } from '../../flows/feeEstimate.js';
import { coinsSetAsideMessage } from '../../flows/inputLiveness.js';
import { encoderErrorCode } from '../../sdk/encoderErrorCode.js';
import { INSUFFICIENT_RE } from '../../sdk/encoderFieldMatch.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/flows.js';
import '../../i18n/locales/en/uploadFunds.js';
import { formatBytes } from './formatBytes.js';

/**
 * The least an address must hold, when that is clearly under what the upload
 * sets aside in all: parts are funded in turns, and a file can shrink.
 */
export function leastWorthNaming({ need, least }) {
    return least > 0 && least < need * 0.95 ? least : null;
}

/** What the address must hold for the upload and what it holds, or what holds the rest of its coins. */
export function uploadShortageText({ need, least = null, balance, ticker, coinsInUpload = false }) {
    if (coinsInUpload) return coinsSetAsideMessage(balance > 0 ? 'rest' : 'all', 'upload');
    const [needed, have] = [need, balance].map(satsToCoinDecimal);
    return least === null
        ? t('uploadFunds.short', { need: needed, have, ticker })
        : t('uploadFunds.shortLeast', { need: needed, least: satsToCoinDecimal(least), have, ticker });
}

/** What helps, with the size that fits when it is known. */
export function uploadShortageHelp({ covers = null, ticker, coinsInUpload = false }) {
    if (coinsInUpload) return '';
    return covers
        ? t('uploadFunds.helpSize', { size: formatBytes(covers, { limit: true }), ticker })
        : t('uploadFunds.help', { ticker });
}

/**
 * What an upload needs and its address holds, read from the encoder's shortage
 * refusal, or null for any other error and for coins another build still holds,
 * which no smaller file fixes.
 *
 * @param {unknown} err
 * @param {{ need?: number | null, least?: number | null, balance?: number | null } | null | undefined} funds
 * @returns {{ need: number, least?: number, balance: number } | null}
 */
export function uploadShortage(err, funds) {
    const text = String(/** @type {any} */ (err)?.message || '');
    if (!text || /reserved/i.test(text)) return null;
    const refused = INSUFFICIENT_RE.exec(text);
    let need = funds?.need ?? 0;
    let balance = funds?.balance ?? 0;
    let asked = funds?.least ?? 0;
    if (refused) {
        balance = Number(refused[1]);
        // The form's sum covers every transaction; the refusal may name only the first.
        need = Math.max(need, Number(refused[2]));
        asked = Math.max(asked, Number(refused[2]));
    } else if (encoderErrorCode(err) !== 'NO_UTXOS' || !(need > balance)) {
        return null;
    }
    const least = leastWorthNaming({ need, least: asked });
    return { need, balance, ...(least === null ? {} : { least }) };
}

/**
 * That refusal in the upload's own words, for a screen without the file field.
 *
 * @param {unknown} err
 * @param {{ ticker: string, need?: number | null, balance?: number | null, covers?: number | null }} funds
 * @param {{ parts?: boolean }} [opts]  parts: earlier parts may already be on the chain
 * @returns {string | null}
 */
export function uploadShortageMessage(err, funds, { parts = false } = {}) {
    const shortage = uploadShortage(err, funds);
    return shortage && [
        uploadShortageText({ ...shortage, ticker: funds.ticker }),
        uploadShortageHelp({ covers: funds.covers, ticker: funds.ticker }),
        parts ? '' : t('flows.submit.nothingSigned'),
    ].filter(Boolean).join(' ');
}
