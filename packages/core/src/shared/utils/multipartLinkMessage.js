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

export const LINK_TARGET_REASONS = Object.freeze([
    'not_indexed',
    'pending',
    'unreadable',
    'mismatch',
    'not_a_manifest',
    'no_link_target',
    'token_mismatch',
    'bad_index',
]);

const LINK_TARGET_MESSAGES = Object.freeze({
    not_indexed: Object.freeze([
        t("screen.multipartLinkMessage.notIndexed0", {}, "The file's manifest isn't indexed yet. The link review will open once it's indexed."),
        true,
    ]),
    pending: Object.freeze([
        t("screen.multipartLinkMessage.pending0", {}, "Not every part of the file is confirmed yet. The link review will open once the file is complete."),
        true,
    ]),
    unreadable: Object.freeze([
        t("screen.multipartLinkMessage.unreadable0", {}, "The file's state couldn't be read from the explorer. Try again in a moment."),
        true,
    ]),
    mismatch: Object.freeze([
        t('screen.multipartFailureMessage.FILEMULTIPARTMISMATCH0', {}, "The uploaded parts don't match the file manifest. This upload can't finish, so publish the file again as a new upload."),
        false,
    ]),
    not_a_manifest: Object.freeze([
        t("screen.multipartLinkMessage.notAManifest0", {}, "That transaction isn't a multi-part file, so it can't be linked as artwork."),
        false,
    ]),
    no_link_target: Object.freeze([
        t("screen.multipartLinkMessage.noLinkTarget0", {}, "This upload was not started for a token, so there is nothing to link."),
        false,
    ]),
    token_mismatch: Object.freeze([
        t("screen.multipartLinkMessage.tokenMismatch0", {}, "This upload was started for another token. Open that token to link it."),
        false,
    ]),
    bad_index: Object.freeze([
        t("screen.multipartLinkMessage.badIndex0", {}, "The file or token index couldn't be read, so the link was not built."),
        false,
    ]),
});

/**
 * @param {unknown} reason
 * @returns {{reason: string, message: string, retryable: boolean} | null}
 */
export function multipartLinkMessage(reason) {
    if (typeof reason !== 'string' || !Object.hasOwn(LINK_TARGET_MESSAGES, reason)) return null;
    const [message, retryable] = LINK_TARGET_MESSAGES[reason];
    return { reason, message, retryable };
}
