// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The two lines a picked file adds under the file field of Publish File, Gated
// Publish and Attach Artwork: the shortage box and the on-chain name.

import { useEffect, useRef } from 'react';
import { Input } from '../../ui/Input.jsx';
import { StatusMessage } from '../../ui/StatusMessage.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g11.js';
import '../../i18n/locales/en/fileName.js';
import { fileNameEnding, onChainNameError } from '../utils/onChainFileName.js';
import { uploadShortageHelp, uploadShortageText } from '../utils/uploadShortage.js';

// A shortage is news once per file and address: until the balance covers the
// upload again, a new rate or name changes the box without announcing it.
function useSaidOnce({ short, known, subject }, text) {
    const said = useRef(/** @type {{ subject: object, text: string, over: boolean } | null} */ (null));
    if (short && said.current?.subject !== subject) said.current = { subject, text, over: false };
    else if (!short && known) said.current = null;
    else if (said.current && said.current.text !== text) said.current.over = true;
    return short && !said.current.over;
}

/**
 * The red box under the picked file, also for a refusal after Publish: the
 * focus then goes to it, so the form says it in this one place.
 *
 * @param {{ funds: ReturnType<typeof import('../hooks/useUploadFunds.js').useUploadFunds> }} props
 */
export function UploadFundsNote({ funds }) {
    const box = useRef(/** @type {HTMLDivElement | null} */ (null));
    const text = funds.short ? `${uploadShortageText(funds)} ${uploadShortageHelp(funds)}`.trim() : '';
    const announce = useSaidOnce(funds, text);
    useEffect(() => {
        if (!text || !funds.takeFocus()) return undefined;
        // A closed section opens in this same step, so the box takes the focus a frame later.
        const frame = requestAnimationFrame(() => {
            box.current?.focus({ preventScroll: true });
            box.current?.scrollIntoView?.({ block: 'center' });
        });
        return () => cancelAnimationFrame(frame);
    }, [funds.refusals, Boolean(text)]);
    if (!text) return null;
    return (
        <div ref={box} tabIndex={-1}>
            <StatusMessage
                variant="error"
                role={announce && !funds.refused ? 'alert' : null}
                keepsShellNotice
                testId="upload-funds"
            >
                {text}
            </StatusMessage>
        </div>
    );
}

function nameHint({ name, pickedName, type }) {
    if (!name.trim()) return t('fileName.emptyHint');
    const ending = fileNameEnding(pickedName);
    return ending && fileNameEnding(name) !== ending
        ? t('fileName.endingHint', { ending: `.${ending}`, type })
        : undefined;
}

/**
 * @param {object} props
 * @param {{ name: string, pickedName?: string, type: string } | null} props.fileMeta
 * @param {(next: any) => void} props.onChange   takes the file with its new name
 * @param {boolean} [props.disabled]
 */
export function FileNameField({ fileMeta, onChange, disabled = false }) {
    if (!fileMeta) return null;
    return (
        <Input
            label={t('screen.publishFileForm.fileName')}
            optional
            help={t('fileName.help', { type: fileMeta.type })}
            hint={nameHint(fileMeta)}
            error={onChainNameError(fileMeta.name)}
            errorKey={fileMeta.name}
            value={fileMeta.name}
            onChange={(event) => onChange({ ...fileMeta, name: event.target.value })}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
        />
    );
}
