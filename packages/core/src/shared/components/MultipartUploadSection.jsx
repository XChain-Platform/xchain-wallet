// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import React from 'react';
import { MultipartUploadPanel } from './MultipartUploadPanel.jsx';
import { StatusMessage } from '../../ui/index.js';
import { satsToCoinDecimal } from '../../flows/feeEstimate.js';
import { COINS_HELD_NAME } from '../../flows/inputLiveness.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import { multipartFailureMessage } from '../utils/multipartFailureMessage.js';
import { multipartUploadErrorMessage } from '../utils/multipartUploadErrorMessage.js';
import { resumePickMessage } from '../utils/resumePickMessage.js';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';

function statusText({ resumeReason, error, listError, fallbackMessage, topUp }) {
    const resumeMessage = resumePickMessage(resumeReason);
    if (resumeMessage) return resumeMessage.message;
    if (topUp?.missing) {
        return t('components.multipartUploadPanel.continueShort', {
            missing: satsToCoinDecimal(Number(topUp.missing)), ticker: topUp.ticker,
        });
    }
    const uploadErrorMessage = multipartUploadErrorMessage(error);
    if (uploadErrorMessage) return uploadErrorMessage;
    const failureMessage = multipartFailureMessage(error);
    if (failureMessage) return failureMessage.message;
    if (error?.name === COINS_HELD_NAME) return submitFailureMessage(error);
    if ((error || listError) && fallbackMessage) return fallbackMessage;
    return null;
}

export function MultipartUploadSection({
    panelProps,
    fileInput,
    resumeReason,
    error,
    listError,
    fallbackMessage,
}) {
    const message = statusText({
        resumeReason, error, listError, fallbackMessage, topUp: panelProps?.topUp,
    });
    return (
        <>
            {fileInput ? (
                <input type="file" hidden aria-label={t('components.multipartUploadPanel.resumeFileLabel')} ref={fileInput.ref} onChange={fileInput.onChange} />
            ) : null}
            {message ? <StatusMessage variant="error">{message}</StatusMessage> : null}
            {panelProps && typeof panelProps === 'object' ? (
                <MultipartUploadPanel {...panelProps} />
            ) : null}
        </>
    );
}
