// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// LearnNote shows concise confirmation help when Learn Mode is on. Each
// confirmation kind has its own dismissal so hiding familiar advice does not
// hide help for a different kind of signature.

import { useState } from 'react';
import { Notice } from '@xchain-wallet/core/ui';
import { useLearnMode } from '../hooks/useLearnMode.js';
import styles from './LearnNote.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/screens/g01b.js';

const DOCS_URL = 'https://docs.xchain.io/components/wallet/security#sign-screen-safety-rails';
const DISMISSED_KEY_PREFIX = 'xc:learn-note:dismissed:';

function dismissalKey(variant) {
    return `${DISMISSED_KEY_PREFIX}${variant}`;
}

function readDismissed(key) {
    try {
        return globalThis.localStorage?.getItem(key) === '1';
    } catch {
        return false;
    }
}

/**
 * @param {object} props
 * @param {'action'|'psbt'|'message'} [props.variant]   which confirmation surface this is
 * @param {import('react').ReactNode} [props.chainLabel] text such as "Bitcoin" is named in the action copy; an icon element is not
 * @param {string} [props.title]
 * @param {import('react').ReactNode} [props.children]  overrides the built-in copy
 */
export function LearnNote({ variant = 'action', chainLabel, title = t('components.learnNote.goodToKnow'), children }) {
    const enabled = useLearnMode();
    const key = dismissalKey(variant);
    const [dismissedKey, setDismissedKey] = useState(
        () => (readDismissed(key) ? key : null),
    );

    if (!enabled || dismissedKey === key || readDismissed(key)) return null;

    let body = children;
    if (!body) {
        if (variant === 'message') {
            body = t(
                'screen.LearnNote.messageBody',
                {},
                'Only sign text you understand because its signature proves your approval without moving coins or paying a fee.',
            );
        } else if (variant === 'psbt') {
            body = t(
                'screen.LearnNote.psbtBody',
                {},
                'Check every input and output before approving because another app, not your wallet, built this transaction.',
            );
        } else if (typeof chainLabel === 'string' && chainLabel) {
            body = t(
                'screen.LearnNote.actionNetworkBody',
                { chainLabel },
                "Check the amounts and addresses before approving on the {chainLabel} network because a broadcast transaction can't be recalled.",
            );
        } else {
            body = t(
                'screen.LearnNote.actionBody',
                {},
                "Check the amounts and addresses before approving on the network because a broadcast transaction can't be recalled.",
            );
        }
    }

    const dismiss = () => {
        try {
            globalThis.localStorage?.setItem(key, '1');
        } catch { /* The current view can still hide help when storage is unavailable. */ }
        setDismissedKey(key);
    };

    return (
        // Help, not a fault: an info Notice that is part of the page, so it is
        // not a live region, with the close X in its top end corner.
        <Notice
            tone="info"
            role={null}
            title={title}
            testId="learn-note"
            onDismiss={dismiss}
            dismissLabel={t('screen.LearnNote.dismissLearnNote', {}, 'Dismiss learn note')}
        >
            <p className={styles.body} data-learn-note-body="">
                {body}{' '}
                <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">
                    {t('screen.LearnNote.learnMore', {}, 'Learn more')} <span aria-hidden="true">↗</span>
                </a>
            </p>
        </Notice>
    );
}
