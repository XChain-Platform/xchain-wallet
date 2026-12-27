// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useEffect, useId, useRef } from 'react';
import { Button, StatusMessage } from '@xchain-wallet/core/ui';
import { OverlaySurface } from './OverlaySurface.jsx';
import { useBackHandler } from '../../ui/backStack.js';
import { useFocusTrap } from '../utils/focusTrap.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/pinned14b.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';

/**
 * Small centered confirm/cancel dialog: the in-app replacement for the native
 * `window.confirm()` (which blocks the renderer thread and looks nothing like
 * the rest of the wallet). Sibling of NoticeModal (OK-only); this one has two
 * exits. Escape and the backdrop both Cancel. Cancel is auto-focused so a
 * destructive action is never one stray Enter away. Pair with `useConfirmModal`
 * for `await confirm(...)` ergonomics at the call site.
 *
 * @param {object} props
 * @param {string} props.title
 * @param {string} [props.message]
 * @param {string} [props.detail]        second paragraph under the message
 * @param {string} [props.confirmLabel]  defaults to "Confirm"
 * @param {import('react').ReactNode} [props.confirmIcon] icon on the confirm button; left out, the label picks it
 * @param {string} [props.cancelLabel]   defaults to "Cancel"
 * @param {boolean} [props.danger]       style the confirm button as destructive
 * @param {boolean} [props.busy]         keep the dialog open and disable dismissal while confirming
 * @param {boolean} [props.confirmDisabled] disable confirmation while inputs are incomplete
 * @param {string | null} [props.error]  confirmation failure shown inside the dialog
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onCancel
 */
export function ConfirmModal({
    title,
    message,
    detail,
    confirmLabel = t('common.confirm'),
    confirmIcon,
    cancelLabel = t('common.cancel'),
    danger = false,
    busy = false,
    confirmDisabled = false,
    error = null,
    onConfirm,
    onCancel,
}) {
    const cancel = useCallback(() => { if (!busy) onCancel(); }, [busy, onCancel]);
    const confirmingRef = useRef(false);
    const confirmationIdRef = useRef(0);
    const releaseTimerRef = useRef(null);
    const confirm = useCallback((event) => {
        event?.preventDefault();
        // Hold the first activation while the parent closes the dialog or exposes its busy state.
        if (busy || confirmDisabled || confirmingRef.current) return;
        confirmingRef.current = true;
        const confirmationId = ++confirmationIdRef.current;
        const release = () => {
            if (confirmationId === confirmationIdRef.current) confirmingRef.current = false;
        };
        try {
            const result = onConfirm();
            if (result && typeof result.then === 'function') {
                Promise.resolve(result).then(release, release);
            } else {
                releaseTimerRef.current = setTimeout(() => {
                    releaseTimerRef.current = null;
                    release();
                }, 0);
            }
        } catch (error) {
            release();
            throw error;
        }
    }, [busy, confirmDisabled, onConfirm]);
    const rootRef = useRef(null);
    const panelRef = useRef(null);
    const titleId = useId();
    const messageId = useId();
    const detailId = useId();
    useFocusTrap(panelRef, { active: true });
    // The trap also inerts the background outside the modal root. A second
    // inert lock here outlived the trap on close, so the browser refused the
    // focus hand-back to the opener.
    // The system Back gesture closes this before it leaves the screen.
    useBackHandler(cancel);
    useEffect(() => () => {
        confirmationIdRef.current += 1;
        if (releaseTimerRef.current !== null) {
            clearTimeout(releaseTimerRef.current);
            releaseTimerRef.current = null;
        }
    }, []);
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') cancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [cancel]);

    return (
        <OverlaySurface
            rootRef={rootRef}
            surfaceRef={panelRef}
            title={title}
            titleId={titleId}
            titleAs="p"
            aria-labelledby={titleId}
            aria-describedby={[message && messageId, detail && detailId].filter(Boolean).join(' ') || undefined}
            aria-busy={busy ? 'true' : 'false'}
            onBackdrop={cancel}
            tabIndex={-1}
            footer={(
                <>
                    <Button variant="secondary" block onClick={cancel} disabled={busy} autoFocus>
                        {cancelLabel}
                    </Button>
                    <Button
                        variant={danger ? 'danger' : 'primary'}
                        block
                        icon={confirmIcon}
                        onClick={confirm}
                        loading={busy}
                        disabled={busy || confirmDisabled}
                    >
                        {confirmLabel}
                    </Button>
                </>
            )}
        >
            {message ? <p id={messageId}>{message}</p> : null}
            {detail ? <p id={detailId}>{detail}</p> : null}
            {error ? (
                <StatusMessage variant="error">
                    {userFacingMessage(
                        error,
                        t('screen.ConfirmModal.couldNotCompleteRequest', undefined, "Couldn't complete this request. Try again."),
                    )}
                </StatusMessage>
            ) : null}
        </OverlaySurface>
    );
}
