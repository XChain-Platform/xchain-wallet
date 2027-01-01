// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef } from 'react';
import { Button, Spinner } from '@xchain-wallet/core/ui';
import { useBackHandler } from '../../ui/backStack.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/flows.js';
import { showChangeWait } from '../changeWait.js';
import { useFocusTrap } from '../utils/focusTrap.js';
import { OverlaySurface } from './OverlaySurface.jsx';

/**
 * Shown while the wallet waits for the change of its last transaction. Cancel,
 * Escape and Back end the wait; a tap beside the dialog does not.
 *
 * @param {object} props
 * @param {() => void} props.onCancel
 */
export function ChangeWaitDialog({ onCancel }) {
    const rootRef = useRef(null);
    const panelRef = useRef(null);
    const messageId = useId();
    useFocusTrap(panelRef, { active: true });
    useBackHandler(onCancel);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onCancel]);
    return (
        <OverlaySurface
            rootRef={rootRef}
            surfaceRef={panelRef}
            aria-labelledby={messageId}
            aria-busy="true"
            data-testid="change-wait"
            tabIndex={-1}
            footer={<Button variant="secondary" block onClick={onCancel} autoFocus>{t('common.cancel')}</Button>}
        >
            <Spinner size="md" />
            <p id={messageId}>{t('flows.changeWait.waiting')}</p>
        </OverlaySurface>
    );
}

/**
 * Show the wait in this window.
 *
 * @param {() => void} onCancel
 * @returns {() => void} closes it
 */
export function openChangeWait(onCancel) {
    return showChangeWait(<ChangeWaitDialog onCancel={onCancel} />);
}
