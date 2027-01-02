// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// onChainFileName: the name a file is published under. A form keeps it in
// `fileMeta.name`, which every size, fee, review and compose reads, and keeps
// the picked file's own name in `fileMeta.pickedName`.

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/publishFile.js';
import '../../i18n/locales/en/screens/g11.js';
import '../../i18n/locales/en/fileName.js';
import { actionTextSafetyError } from './actionTextSafety.js';

/** The chain refuses a longer name (xchain-indexer message_limits.js MAX_FILE_NAME_LENGTH). */
export const MAX_FILE_NAME_LENGTH = 250;

/**
 * Why the chain or the encoder would not take this name, or undefined. An
 * empty name is valid: the chain records the file without one.
 *
 * @param {unknown} name
 * @returns {string | undefined}
 */
export function onChainNameError(name) {
    const text = String(name ?? '').trim();
    if (/[|;]/.test(text)) return t('publishFile.fileNameBadCharacters');
    if (text.length > MAX_FILE_NAME_LENGTH) return t('fileName.tooLong', { max: MAX_FILE_NAME_LENGTH });
    // Half a surrogate pair has no UTF-8 form, so the encoder refuses it.
    if (/\p{Surrogate}/u.test(text)) return t('fileName.brokenCharacter');
    return actionTextSafetyError(text, t('screen.publishFileForm.fileName')) || undefined;
}

/** The name as the chain records it, or the words for a file without one. */
export function fileNameShown(name) {
    return String(name ?? '').trim() || t('fileName.none');
}

/** A name's ending with its dot, lower case, or '' when it has none. */
export function fileNameEnding(name) {
    return (/[^.]\.([^.\s]{1,16})$/.exec(String(name ?? '').trim())?.[1] ?? '').toLowerCase();
}
