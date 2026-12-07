// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Shared layout primitives for the §35 Settings panels. Extracted so
// each section gets the same row chrome / status fallback / toggle
// styling without restating the inline-style blob 14 times.
//
// Underscore prefix marks this as internal to `components/settings/`;
// other directories shouldn't import from here.

import { cloneElement, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { StatusMessage, Switch } from '@xchain-wallet/core/ui';
import { userFacingMessage } from '../../utils/userFacingMessage.js';
import cardStyles from '../../../ui/Card.module.css';
import { InfoTip } from '../../../ui/InfoTip.jsx';
import { useBackHandler } from '../../../ui/backStack.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/ui.js';
import '../../../i18n/locales/en/screens/g01d.js';
import { formatBytes } from '../../utils/formatBytes.js';

// A row's layout. The rows below draw their surface with the shared card
// class (ui/Card.module.css), so a row inside a wide form card flattens.
export const ROW_LAYOUT = {
    display: 'flex',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    fontSize: 'var(--xc-text-sm)',
    gap: 'var(--xc-space-3)',
};
// A row inherits its surface from the Settings page. Outside that shared
// surface the fallback values still draw the row as a standalone card.
// Inside it, the page changes the variables once and the inset shadow becomes
// the divider between rows.
export const ROW = {
    ...ROW_LAYOUT,
    padding: 'var(--xc-settings-row-pad, var(--xc-card-pad))',
    background: 'var(--xc-settings-row-bg, var(--xc-card-bg))',
    border: 'var(--xc-settings-row-border, var(--xc-card-border))',
    borderRadius: 'var(--xc-settings-row-radius, var(--xc-card-radius))',
    boxShadow: 'inset 0 -1px var(--xc-settings-row-divider, transparent)',
};
export const STACK = {
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--xc-settings-row-gap)',
};
export const ROW_LABEL = { color: 'var(--xc-text-muted)' };
// A row's own title: full-strength text so every card in one list reads alike.
export const ROW_TITLE = { color: 'var(--xc-text)', fontWeight: 500 };
export const ROW_VALUE = { color: 'var(--xc-text)', fontWeight: 500 };
export const ROW_HINT = {
    color: 'var(--xc-text-muted)',
    fontSize: 'var(--xc-text-xs)',
    marginTop: 2,
    lineHeight: 1.3,
};
export const ROW_COPY = {
    display: 'flex',
    flexDirection: 'column',
    flex: '1 1 280px',
    minWidth: 'min(100%, 280px)',
};
const ROW_LABEL_LINE = {
    display: 'flex',
    alignItems: 'center',
    // The tip's own start margin (--xc-label-help-gap) spaces it from the label.
    gap: 0,
};
const preventSwitchLabelActivation = (event) => {
    if (event.target.closest?.('button')) event.preventDefault();
};
// A secondary row action keeps the compact control's intrinsic dimensions.
// The surrounding row supplies the touch target and may wrap the action, but
// it never stretches the visible control to the row's height or width.
export const COMPACT_CONTROL = {
    flex: '0 0 auto',
    alignSelf: 'center',
    width: 'auto',
};
// The control keeps to the row end beside the copy. On a phone the Settings
// page stylesheet widens this slot to the full row once it wraps under the
// copy, so a kit Select, whose own wrapper would otherwise shrink-wrap, fills
// the line like a native select does.
const CONTROL_SLOT = {
    display: 'flex',
    justifyContent: 'flex-end',
    marginInlineStart: 'auto',
    minWidth: 0,
    maxWidth: '100%',
};
export const EMBEDDED_ROW = {
    ...ROW,
    padding: 'var(--xc-space-1) 0',
    background: 'transparent',
    border: 0,
    borderRadius: 0,
};
// With no hint between them, a control that wraps under its label sits one
// label gap below it, like every other labelled field.
const HINTLESS_ROW = { rowGap: 'var(--xc-label-gap)' };

/**
 * A settings row that associates one visible label and description with its control.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {import('react').ReactNode} [props.help]
 * @param {string} [props.hint]
 * @param {import('react').ReactElement} props.children
 * @param {boolean} [props.embedded]
 */
export function SettingsFieldRow({ label, help, hint, children, embedded = false }) {
    const generatedId = useId();
    const controlId = children.props.id || `settings-field-${generatedId}`;
    const hintId = hint ? `${controlId}-hint` : undefined;
    const describedBy = [children.props['aria-describedby'], hintId].filter(Boolean).join(' ') || undefined;
    const control = cloneElement(children, {
        id: controlId,
        'aria-describedby': describedBy,
    });

    const rowStyle = embedded ? EMBEDDED_ROW : ROW;
    return (
        <div className={embedded ? undefined : cardStyles.card} style={hint ? rowStyle : { ...rowStyle, ...HINTLESS_ROW }}>
            <div style={ROW_COPY}>
                {help ? (
                    <div style={ROW_LABEL_LINE}>
                        <label htmlFor={controlId} style={ROW_VALUE}>{label}</label>
                        <InfoTip label={help} aria={t('ui.field.about', { label })} />
                    </div>
                ) : (
                    <label htmlFor={controlId} style={ROW_VALUE}>{label}</label>
                )}
                {hint ? <span id={hintId} style={ROW_HINT}>{hint}</span> : null}
            </div>
            <div data-settings-control="" style={CONTROL_SLOT}>{control}</div>
        </div>
    );
}

const ACTION_TITLE = {
    ...ROW_VALUE,
    margin: 0,
    fontSize: 'inherit',
    lineHeight: 1.3,
    overflowWrap: 'anywhere',
};
const ACTION_HINT = { ...ROW_HINT, margin: 0, overflowWrap: 'anywhere' };
// When the row wraps on a narrow screen the actions keep to the row end, the
// same edge a switch or select sits on.
const ACTION_SLOT = {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 'var(--xc-space-2)',
    marginInlineStart: 'auto',
    maxWidth: '100%',
    ...COMPACT_CONTROL,
};

/**
 * A settings row whose control is one or more action buttons: the same
 * bordered row, label and hint as a toggle or field row, with the actions at
 * the row end. The label stays a heading so screen readers can jump between
 * rows.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {import('react').ReactNode} [props.hint]
 * @param {'h2' | 'h3'} [props.headingLevel]
 * @param {import('react').ReactNode} [props.children]   the row's actions
 */
export function SettingsActionRow({ label, hint, headingLevel: Heading = 'h2', children }) {
    return (
        <section className={cardStyles.card} data-settings-row="" style={ROW}>
            <div style={ROW_COPY}>
                <Heading style={ACTION_TITLE}>{label}</Heading>
                {hint ? <p style={ACTION_HINT}>{hint}</p> : null}
            </div>
            {children ? <div data-settings-actions="" style={ACTION_SLOT}>{children}</div> : null}
        </section>
    );
}

/**
 * Two-column row with a label, hint, and on-off control.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {import('react').ReactNode} [props.help]
 * @param {string} [props.hint]
 * @param {boolean} props.checked
 * @param {(next: boolean) => void} props.onChange
 * @param {boolean} [props.disabled]
 * @param {string} [props.accessibleLabel]
 * @param {boolean} [props.embedded]
 */
export function ToggleRow({
    label,
    help,
    hint,
    checked,
    onChange,
    disabled,
    accessibleLabel,
    embedded = false,
}) {
    return (
        <div className={embedded ? undefined : cardStyles.card} style={embedded ? EMBEDDED_ROW : ROW}>
            <Switch
                label={help ? (
                    <span style={ROW_LABEL_LINE} onClickCapture={preventSwitchLabelActivation}>
                        <span>{label}</span>
                        <InfoTip label={help} aria={t('ui.field.about', { label })} />
                    </span>
                ) : label}
                description={hint}
                // The help tip sits inside the switch's label, so naming the switch
                // from that label would add the tip's name and open text to it.
                aria-label={accessibleLabel ?? (help ? label : undefined)}
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
            />
        </div>
    );
}

/**
 * A settings message: the shared StatusMessage row, so a settings error or
 * status looks like every other inline message in the wallet (it was an
 * outlined box for errors and a dashed box otherwise).
 *
 * @param {object} props
 * @param {string} props.text
 * @param {'error'|'warning'|'success'|'muted'} [props.tone]   muted (the default) is a plain status
 * @param {string} [props.id]
 */
export function Status({ text, tone, id }) {
    const variant = tone === 'error' || tone === 'warning' || tone === 'success' ? tone : 'status';
    return (
        <StatusMessage variant={variant} id={id}>
            {text}
        </StatusMessage>
    );
}

/**
 * The one shape of an inline form on a settings card. A message about a single
 * field goes under that field (the field's own `error`); a message about the
 * form as a whole is the first item of the section, above the form's card at
 * the full width, never a box drawn inside the card. The wrapper is always
 * there, so a message coming or going never remounts the form being typed in.
 *
 * @param {object} props
 * @param {string | null | undefined} [props.error]   the form-level error, if any
 * @param {{ label: string, onAction: () => void | Promise<void> }} [props.recovery]   a one-click fix shown with the error
 * @param {() => void} [props.onCancel]   closes the form; passing it also moves focus into the form on open, closes it on Escape and returns focus to its opener
 * @param {boolean} [props.cancelDisabled]   swallow Escape while the form is busy
 * @param {import('react').ReactNode} props.children  the form and its card
 */
export function SettingsInlineForm({ error, recovery, onCancel, cancelDisabled = false, children }) {
    const rootRef = useRef(/** @type {HTMLDivElement | null} */ (null));
    const managed = typeof onCancel === 'function';
    // The control that opened the form is the focused element while this
    // renders, before the commit removes it.
    const openerRef = useRef(/** @type {RememberedControl | null} */ (null));
    const wasManaged = useRef(false);
    if (managed && !wasManaged.current) openerRef.current = rememberFocusedControl();
    useLayoutEffect(() => { wasManaged.current = managed; });
    // Escape closes the form before the Settings page behind it.
    useBackHandler(managed ? onCancel : undefined, cancelDisabled);

    // A form that replaces its opener takes focus on its first field, so the
    // keyboard cursor never falls to the page.
    useLayoutEffect(() => {
        if (!managed || !openerRef.current || !focusIsLost()) return;
        /** @type {HTMLElement | null | undefined} */ (rootRef.current?.querySelector(FORM_FIELD_SELECTOR))?.focus();
    }, [managed]);

    // Closing the form hands focus back to its opener (or the control that
    // replaced it) when the closed form held it.
    useEffect(() => {
        if (!managed) return undefined;
        return () => {
            if (!focusIsLost()) return;
            findRememberedControl(openerRef.current)?.focus();
        };
    }, [managed]);

    return (
        <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--xc-space-2)' }}>
            {error ? <StatusMessage variant="error" recovery={recovery}>{error}</StatusMessage> : null}
            {children}
        </div>
    );
}

/**
 * Keeps the keyboard cursor on a row whose button is replaced by another when
 * the row changes state (Activate then Deactivate). Call `request` from the
 * handler that causes the swap, put `target` on the button that takes over,
 * and pass a value that changes with the swap.
 *
 * @param {unknown} swapKey
 */
export function useFocusAfterSwap(swapKey) {
    const target = useRef(/** @type {HTMLElement | null} */ (null));
    const wanted = useRef(false);
    useEffect(() => {
        if (wanted.current && focusIsLost()) target.current?.focus();
        wanted.current = false;
    }, [swapKey]);
    return { target, request: () => { wanted.current = true; } };
}

const FORM_FIELD_SELECTOR = 'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])';

/** @typedef {{ el: HTMLElement, tag: string, label: string, scope: ParentNode }} RememberedControl */

const controlLabel = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim();

/** True when the cursor is on the page itself, as after the focused control is removed. */
export function focusIsLost() {
    return typeof document !== 'undefined'
        && (!document.activeElement || document.activeElement === document.body);
}

/** @returns {RememberedControl | null} the focused button or field inside the page content, if any */
function rememberFocusedControl() {
    if (typeof document === 'undefined') return null;
    const el = /** @type {HTMLElement | null} */ (document.activeElement);
    const scope = el?.closest?.('main');
    if (!el || !scope || !['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return null;
    return { el, tag: el.tagName, label: controlLabel(el), scope };
}

/** The remembered control itself, or the same-named control that took its place. */
function findRememberedControl(remembered) {
    if (!remembered) return null;
    if (remembered.el.isConnected) return remembered.el;
    const scope = remembered.scope.isConnected ? remembered.scope : document;
    return /** @type {HTMLElement | undefined} */ ([...scope.querySelectorAll(remembered.tag)]
        .find((candidate) => controlLabel(candidate) === remembered.label)) || null;
}

/**
 * A size as people read it: KB below one MB, MB above, never raw bytes.
 *
 * @param {number} bytes
 * @returns {string}
 */
export function formatByteSize(bytes) {
    // The one shared byte formatter: a size rounds up and never reads as 0 KB.
    return formatBytes(bytes);
}

export const SETTINGS_LOAD_FALLBACK = t(
    'screen.settingsPrimitives.settingsLoadFallback',
    {},
    "Settings couldn't be loaded. Close and reopen the wallet, then try again.",
);

/**
 * The settings-load failure as copy a user can read. Copy written for a user
 * passes through; developer or runtime text is logged and replaced.
 *
 * @param {unknown} error
 * @returns {string}
 */
export function settingsLoadErrorText(error) {
    const text = userFacingMessage(error, SETTINGS_LOAD_FALLBACK);
    if (text !== SETTINGS_LOAD_FALLBACK) {
        return t(
            'screen.settingsPrimitives.settingsUnavailableWithReason',
            { text },
            'Settings unavailable: {text}',
        );
    }
    // Keep the raw cause diagnosable without showing it to the user.
    if (error) console.warn(`[settings] load failed: ${error instanceof Error ? error.message : String(error)}`);
    return SETTINGS_LOAD_FALLBACK;
}

/**
 * The status block every Settings section shows when its settings fail to load.
 *
 * @param {{ error: unknown }} props
 */
export function SettingsLoadError({ error }) {
    return <Status text={settingsLoadErrorText(error)} tone="error" />;
}
