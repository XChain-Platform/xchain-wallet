import '../../i18n/locales/en/gatedPublish.js';
import '../../i18n/locales/en/screens/g16.js';
import '../../i18n/locales/en/screens/pinned23.js';
import { t } from '../../i18n/index.js';
import { checkActivityFirst } from '../alertCopy.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const RESUMABLE_MESSAGE = t('screen.multipartFailureMessage.resumable', {}, 'Your upload is saved under Unfinished uploads. Choose Continue to finish it.');

const FAILURE_MESSAGES = Object.freeze({
    MULTIPART_NOT_ACTIVE: [t('screen.pinned23.multipartUnavailable', undefined, "Multi-part file publishing isn't available on this network yet. Nothing was sent."), false],
    CHECK_ACTIVITY_FIRST: [`${checkActivityFirst()} ${RESUMABLE_MESSAGE}`, true],
    FILE_FUNDING_NOT_CONFIRMED: [RESUMABLE_MESSAGE, true],
    FILE_PIECE_NOT_INDEXED: [RESUMABLE_MESSAGE, true],
    FILE_MULTIPART_PENDING_TIMEOUT: [RESUMABLE_MESSAGE, true],
    FILE_MULTIPART_MISMATCH: [t("screen.multipartFailureMessage.FILEMULTIPARTMISMATCH0", {}, "The uploaded parts don't match the file manifest. This upload can't finish, so publish the file again as a new upload."), false],
    FUNDING_OUTPUT_SPENT: [t("screen.multipartFailureMessage.FUNDINGOUTPUTSPENT0", {}, "A funding coin for a missing part has already been spent. Discard this upload."), false],
    FILE_FEE_TOO_LOW: [`${t('screen.submitFailureMessage.networkFeeTooLow', {}, 'The network rejected this transaction because its fee is too low.')} ${t('screen.multipartFailureMessage.continueSaved', {}, 'Choose Continue under Unfinished uploads to finish your saved upload.')}`, false],
    RESUME_ORIGINAL_MISMATCH: [t("screen.multipartFailureMessage.RESUMEORIGINALMISMATCH0", {}, "Choose the same file you started this upload with."), false],
    RESUME_PLAN_MISMATCH: [t("screen.multipartFailureMessage.RESUMEORIGINALMISMATCH0", {}, "Choose the same file you started this upload with."), false],
    RESUME_SOURCE_MISMATCH: [t("screen.multipartFailureMessage.RESUMESOURCEMISMATCH0", {}, "Continue this upload from the address that started it."), false],
    GATED_RESUME_KEY_MISMATCH: [t("screen.multipartFailureMessage.GATEDPACKKEYHASHMISMATCH0", {}, "This wallet doesn't hold that gated pack's key."), false],
    GATED_PACK_KEY_MISSING: [t("screen.multipartFailureMessage.GATEDPACKKEYHASHMISMATCH0", {}, "This wallet doesn't hold that gated pack's key."), false],
    GATED_PACK_KEY_HASH_MISMATCH: [t("screen.multipartFailureMessage.GATEDPACKKEYHASHMISMATCH0", {}, "This wallet doesn't hold that gated pack's key."), false],
    FILE_UPLOAD_NOT_FOUND: [t("gatedPublish.multipartFailure.fileUploadNotFound", {}, "This upload is no longer saved."), false],
});

/**
 * @param {unknown} err
 * @returns {{code: string, message: string, resumable: boolean} | null}
 */
export function multipartFailureMessage(err) {
    if (!err || typeof err !== 'object') return null;
    const code = /** @type {{code?: unknown}} */ (err).code;
    if (typeof code !== 'string') return null;
    const failure = FAILURE_MESSAGES[code];
    if (!failure) return null;
    return { code, message: failure[0], resumable: failure[1] };
}
