import '../../i18n/locales/en/screens/g16.js';
import { t } from '../../i18n/index.js';
// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { BIDI_CONTROLS, CONTROLS, ZERO_WIDTH } from './textHardening.js';
import '../../i18n/locales/en/screens/pinned21.js';

export const MAX_MEMO_LENGTH = 250;

const ACTION_TEXT_FIELDS = Object.freeze({
    MEMO: t("screen.actionTextSafety.MEMO", {}, "Memo"),
    MESSAGE: t("screen.actionDisplayLabel.MESSAGE", {}, "Message"),
    PLAINTEXT_MESSAGE: t("screen.actionDisplayLabel.MESSAGE", {}, "Message"),
    NAME: t("screen.actionTextSafety.NAME", {}, "Name"),
    TITLE: t("screen.actionTextSafety.TITLE", {}, "Title"),
    DESCRIPTION: t("screen.actionTextSafety.DESCRIPTION", {}, "Description"),
    QUESTION: t("screen.actionTextSafety.QUESTION", {}, "Question"),
    OPTION: t("screen.actionTextSafety.OPTION", {}, "Option"),
    OPTIONS: t("screen.actionTextSafety.OPTION", {}, "Option"),
    LABEL: t("screen.actionTextSafety.LABEL", {}, "Label"),
    OUTCOMES: t("screen.actionTextSafety.OUTCOMES", {}, "Outcome"),
    METHOD: t("screen.actionTextSafety.METHOD", {}, "Method"),
    CALLBACK_METHOD: t("screen.actionTextSafety.CALLBACKMETHOD", {}, "Callback method"),
    CALLBACK_PARAMS: t("screen.actionTextSafety.CALLBACKPARAMS", {}, "Callback arguments"),
    PARAMS: t("screen.actionTextSafety.PARAMS", {}, "Parameter"),
    DETAILS: t("components.reachabilityLine.details", {}, "Details"),
    RESOLUTION_CRITERIA: t("screen.actionTextSafety.RESOLUTIONCRITERIA", {}, "Settlement rule"),
    SOURCE: t("screen.actionTextSafety.SOURCE", {}, "Result source"),
    CATEGORY: t("screen.actionTextSafety.CATEGORY", {}, "Category"),
    OUTCOME_DETAILS: t("screen.actionTextSafety.OUTCOMEDETAILS", {}, "Outcome note"),
    URI: t("screen.actionTextSafety.URI", {}, "URL"),
    URL: t("screen.actionTextSafety.URI", {}, "URL"),
    TEXT: t("screen.actionTextSafety.TEXT", {}, "Text"),
    NOTE: t("screen.actionTextSafety.NOTE", {}, "Note"),
});

// Free-text fields typed into a multi-line control keep tabs and line breaks,
// which are ordinary formatting there. Single-line fields (memo, names,
// methods) still refuse every C0 control.
const MULTILINE_LABELS = new Set([
    ACTION_TEXT_FIELDS.MESSAGE,
    ACTION_TEXT_FIELDS.DESCRIPTION,
    ACTION_TEXT_FIELDS.DETAILS,
    ACTION_TEXT_FIELDS.TEXT,
    ACTION_TEXT_FIELDS.NOTE,
    ACTION_TEXT_FIELDS.RESOLUTION_CRITERIA,
    ACTION_TEXT_FIELDS.OUTCOME_DETAILS,
]);
export const MULTILINE_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

// Emoji ZWJ sequences (family, profession, rainbow flag) need U+200D and
// U+FE0F to render. U+200D is ordinary only between two pictographs (a skin
// tone or variation selector may sit on the left one); U+FE0F only right
// after a pictograph or a keycap base. Anywhere else both stay refused, so a
// joiner cannot hide between letters or trail a string.
const EMOJI_JOINER = /(?<=\p{Extended_Pictographic}[️\u{1F3FB}-\u{1F3FF}]*)‍(?=\p{Extended_Pictographic})/gu;
const EMOJI_VARIATION = /(?<=[\p{Extended_Pictographic}0-9#*])️/gu;
const VARIATION_SELECTOR = /️/;

function withoutEmojiJoiners(text) {
    return text.replace(EMOJI_JOINER, '').replace(EMOJI_VARIATION, '');
}

function matches(pattern, value) {
    pattern.lastIndex = 0;
    return pattern.test(value);
}

/**
 * Refuse invisible formatting that can change or conceal what a review screen
 * displays. Ordinary printable Unicode remains valid.
 *
 * @param {unknown} value
 * @param {string} [label]
 * @returns {string|null}
 */
export function actionTextSafetyError(value, label = t('screen.actionTextSafety.TEXT', {}, 'Text')) {
    const text = value == null ? '' : String(value);
    if (matches(MULTILINE_LABELS.has(label) ? MULTILINE_CONTROLS : CONTROLS, text)) {
        return t('screen.pinned21.actionText.controlCharacters', { label }, "{label} can't contain control characters.");
    }
    if (matches(BIDI_CONTROLS, text)) {
        return t('screen.pinned21.actionText.directionControls', { label }, "{label} can't contain text-direction control characters.");
    }
    const bare = withoutEmojiJoiners(text);
    if (matches(ZERO_WIDTH, bare) || VARIATION_SELECTOR.test(bare)) {
        return t('screen.pinned21.actionText.zeroWidth', { label }, "{label} can't contain zero-width characters.");
    }
    return null;
}

/**
 * Validate user-facing text inside an action param tree. Structured fields,
 * ciphertext, binary file data, addresses, amounts, and tickers are excluded.
 *
 * @param {{ action?: unknown, params?: unknown } | null | undefined} actionData
 * @returns {string|null}
 */
export function actionParamsTextError(actionData) {
    let firstError = null;
    const visit = (value) => {
        if (firstError || value == null || typeof value !== 'object') return;
        for (const [key, child] of Object.entries(value)) {
            const field = String(key).toUpperCase();
            const label = ACTION_TEXT_FIELDS[field];
            if (label) {
                const values = Array.isArray(child) ? child : [child];
                for (const item of values) {
                    const error = actionTextSafetyError(item, label);
                    if (error) { firstError = error; return; }
                    if (field === 'MEMO') {
                        const length = String(item ?? '').length;
                        if (length > MAX_MEMO_LENGTH) {
                            firstError = t('screen.actionTextSafety.memoTooLongError', {
                                length,
                                max: MAX_MEMO_LENGTH,
                            }, 'Memo is {length} characters; the network accepts at most {max} characters.');
                            return;
                        }
                    }
                }
            }
            visit(child);
        }
    };
    visit(actionData?.params);
    return firstError;
}

/** @param {{ action?: unknown, params?: unknown } | null | undefined} actionData */
export function assertSafeActionText(actionData) {
    const error = actionParamsTextError(actionData);
    if (error) throw new Error(error);
}
