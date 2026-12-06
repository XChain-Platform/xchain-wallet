// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { forwardRef, useCallback, useEffect, useId, useRef, useState } from 'react';
import { ClearFieldButton, clearControlValue } from './ClearFieldButton.jsx';
import { EyeIcon, EyeOffIcon } from './icons/startup.jsx';
import { InfoTip } from './InfoTip.jsx';
import styles from './Input.module.css';
import { fieldHelpName, resolveFieldRequirement } from './fieldRequirement.js';
import { OptionalPill } from './OptionalPill.jsx';
import { localTimeZoneNote } from './localTimeZoneNote.js';
import { useFormFieldError } from './formErrors.js';
import { t } from '../i18n/index.js';
import '../i18n/locales/en/ui.js';
import { useProtectedScreen } from '../shared/utils/screenGuard.js';

const PHONE_PLACEHOLDER_QUERY = '(max-width: 480px)';
const LONG_PLACEHOLDER_LENGTH = 30;

function phonePlaceholderMatches() {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
        return window.matchMedia(PHONE_PLACEHOLDER_QUERY).matches;
    }
    return (window.innerWidth || document.documentElement?.clientWidth || 0) <= 480;
}

export function useResponsivePlaceholder(placeholder, compactPlaceholder) {
    const [isPhoneWidth, setIsPhoneWidth] = useState(phonePlaceholderMatches);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const query = typeof window.matchMedia === 'function'
            ? window.matchMedia(PHONE_PLACEHOLDER_QUERY)
            : null;
        const update = () => setIsPhoneWidth(phonePlaceholderMatches());
        update();
        if (query?.addEventListener) {
            query.addEventListener('change', update);
            return () => query.removeEventListener('change', update);
        }
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);

    return isPhoneWidth && compactPlaceholder ? compactPlaceholder : placeholder;
}

export const HIDDEN_PASTE_MESSAGE = 'Pasted text contains hidden characters. Check it and try again.';

const FIELD_PASTE_EDGE = /^[\s\u200B-\u200D\u2060\uFEFF]+|[\s\u200B-\u200D\u2060\uFEFF]+$/g;
const FIELD_PASTE_HIDDEN = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/;

/** Strip paste artifacts at the edges and refuse hidden characters in the value. */
export function inspectFieldPaste(value) {
    const normalized = String(value ?? '').replace(FIELD_PASTE_EDGE, '');
    return FIELD_PASTE_HIDDEN.test(normalized)
        ? { ok: false, value: normalized, error: HIDDEN_PASTE_MESSAGE }
        : { ok: true, value: normalized, error: null };
}

/**
 * Controlled text input with label, hint, and error slots. Pass-through
 * props land on the underlying `<input>` so callers can wire `value`,
 * `onChange`, `autoFocus`, `autoComplete`, etc. directly.
 *
 * Password fields render an inline Caps-Lock warning when the modifier
 * is on (§26 / G067). A password field marked `revealable` also carries a
 * show and hide button inside its border; the value is only ever held by the
 * input itself, so revealing it writes nothing anywhere. A password field also holds
 * the screen guard while it is mounted. Detection runs only for `type="password"`; other
 * inputs see no behavior change. Caller-provided `onKeyDown` / `onKeyUp`
 * / `onFocus` / `onBlur` handlers are chained, never replaced.
 *
 * Date-time fields (`type="datetime-local"`) always carry a line naming the
 * device time zone the value is read in, plus the entered moment in UTC,
 * because the browser control shows no zone and every expiration and
 * deadline form parses it as local time. Date, date-time, and time fields
 * retain their native picker and report required, malformed, min, max, and
 * step validity errors through the same accessible error slot.
 *
 * @typedef {object} InputOwnProps
 * @property {string} [label]
 * @property {import('react').ReactNode} [help] contextual help shown from the label-row InfoTip.
 * @property {string} [hint]
 * @property {string} [error]
 * @property {string | number} [errorKey]
 * @property {string} [id]
 * @property {string} [compactPlaceholder] concise phone-width placeholder; long placeholders default to the field's accessible name.
 * @property {import('react').ReactNode} [fieldAction] one small control drawn
 *   inside the field at its trailing edge.
 * @property {boolean} [pasteGuard] guards address-style text fields; decimal and number fields are guarded automatically.
 * @property {boolean} [optional]   shows the shared Optional pill and exposes the field as optional to assistive technology.
 * @property {'sm' | 'md' | 'lg'} [size] field size; defaults to 'md'.
 * @property {boolean} [revealable] password fields only: a show and hide button sits inside the field.
 * @property {boolean} [clearable] draws a small X inside the field at its
 *   trailing edge, shown only while the field has text, named "Clear <label>".
 * @property {() => void} [onClear] what the X does; by default it empties the
 *   field through an ordinary change event.
 * @property {boolean} [hideCounter] with maxLength: the host shows the character count elsewhere (MemoSection's header), so the field draws none.
 * @property {import('react').ReactNode} [counter] custom counter content shown
 *   in the label-row counter slot instead of the `maxLength` character count.
 */
export const Input = forwardRef(function Input(
    {
        label,
        help,
        hint,
        counter: customCounter,
        error: errorProp,
        errorKey: errorKeyProp,
        id,
        fieldAction,
        clearable = false,
        onClear,
        compactPlaceholder,
        optional = false,
        size = 'md',
        revealable = false,
        type = 'text',
        value,
        defaultValue,
        placeholder,
        maxLength,
        hideCounter = false,
        className,
        onChange,
        autoCapitalize = 'off',
        autoCorrect = 'off',
        spellCheck = false,
        inputMode,
        dir,
        enterKeyHint,
        onKeyDown,
        onKeyUp,
        onFocus,
        onBlur,
        onPaste,
        pasteGuard = false,
        required = false,
        onInvalid,
        'aria-invalid': externalInvalid,
        'aria-label': externalLabel,
        'aria-describedby': externalDescribedBy,
        'aria-required': externalRequired,
        ...rest
    },
    ref,
) {
    const autoId = useId();
    const inputId = id || autoId;
    // A form on the form error standard (useFormErrors) hands its map to the
    // page template; this field shows its own entry and drops it on change.
    // An `error` the caller passes wins.
    const formField = useFormFieldError(id);
    const error = errorProp || formField.error;
    const errorKey = errorProp ? errorKeyProp : formField.errorKey;
    const requirement = resolveFieldRequirement({
        label,
        optional,
        required,
        ariaRequired: externalRequired,
    });
    const hasFieldAction = fieldAction != null && fieldAction !== false;
    const hasHelp = Boolean(label && help);
    const [dismissedError, setDismissedError] = useState(null);
    const errorIsDismissed = dismissedError !== null && dismissedError.message === error
        && Object.is(dismissedError.key, errorKey);
    const isDateOrTime = type === 'date' || type === 'datetime-local' || type === 'time';
    const [dateError, setDateError] = useState(null);
    const [pasteError, setPasteError] = useState(null);
    const callerError = error && !errorIsDismissed ? error : null;
    const visibleError = pasteError || dateError || callerError;
    const hintId = hint && !visibleError ? `${inputId}-hint` : undefined;
    const errorId = visibleError ? `${inputId}-error` : undefined;
    const optionalPillId = requirement.isOptional ? `${inputId}-optional` : undefined;
    const capsLockId = `${inputId}-capslock`;
    const isDateTime = type === 'datetime-local';
    const zoneId = isDateTime ? `${inputId}-zone` : undefined;
    // A host that shows the count itself (MemoSection, in its section
    // header) passes hideCounter, so the field draws none of its own.
    const hasCustomCounter = customCounter != null && customCounter !== false;
    const counterId = !hideCounter && (hasCustomCounter || maxLength != null) ? `${inputId}-counter` : undefined;
    const fullPlaceholder = typeof placeholder === 'string' ? placeholder : undefined;
    const fieldName = typeof externalLabel === 'string'
        ? externalLabel
        : (typeof label === 'string' ? label : undefined);
    const inferredCompactPlaceholder = fullPlaceholder?.length > LONG_PLACEHOLDER_LENGTH
        && fieldName?.length < fullPlaceholder.length
        ? fieldName
        : undefined;
    const visiblePlaceholder = useResponsivePlaceholder(
        fullPlaceholder,
        compactPlaceholder || inferredCompactPlaceholder,
    );
    const placeholderDescriptionId = visiblePlaceholder !== fullPlaceholder
        ? `${inputId}-placeholder-description`
        : undefined;
    const initialValue = value ?? defaultValue ?? '';
    const [uncontrolledLength, setUncontrolledLength] = useState(() => String(initialValue).length);
    const characterCount = value === undefined ? uncontrolledLength : String(value ?? '').length;
    const resolvedInputMode = inputMode ?? ({
        email: 'email',
        number: 'decimal',
        search: 'search',
        tel: 'tel',
        url: 'url',
    }[type]);
    const resolvedEnterKeyHint = enterKeyHint || (type === 'search' ? 'search' : 'done');
    const resolvedDir = dir || (resolvedInputMode === 'decimal' || resolvedInputMode === 'numeric'
        ? 'ltr'
        : undefined);
    const shouldGuardPaste = pasteGuard
        || resolvedInputMode === 'decimal'
        || type === 'number'
        || /address/i.test(typeof label === 'string' ? label : '')
        || /address/i.test(String(externalLabel || ''));

    const isPassword = type === 'password';
    // A password or passphrase on screen is key material under the screen
    // guard policy: no screenshot and no recents thumbnail while the field is
    // mounted. Keyed on the type the caller asked for, so showing the value
    // through the reveal button keeps the screen protected.
    useProtectedScreen(isPassword);
    const canReveal = isPassword && revealable;
    const [revealed, setRevealed] = useState(false);
    const renderedType = canReveal && revealed ? 'text' : type;
    // The button is tied to its field by aria-controls, so its own name stays
    // short: repeating the field label would make a lookup by that label find
    // the button as well as the field.
    const revealsPassphrase = /passphrase/i.test(fieldName || '');
    const revealLabel = revealsPassphrase
        ? (revealed ? t('common.hidePassphrase') : t('common.showPassphrase'))
        : (revealed ? t('common.hidePassword') : t('common.showPassword'));
    const [capsLockOn, setCapsLockOn] = useState(false);
    const [focused, setFocused] = useState(false);
    const showCapsLock = isPassword && focused && capsLockOn;

    const describedBy = [
        externalDescribedBy,
        optionalPillId,
        hintId,
        errorId,
        zoneId,
        counterId,
        showCapsLock ? capsLockId : undefined,
        placeholderDescriptionId,
    ].filter(Boolean).join(' ') || undefined;
    // The clear X is one more trailing action, drawn only while there is text
    // to clear and the field can be edited.
    const innerRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const setRefs = useCallback((node) => {
        innerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
    }, [ref]);
    const showClear = clearable && characterCount > 0 && !rest.disabled && !rest.readOnly;
    const actionCount = (hasFieldAction ? 1 : 0) + (showClear ? 1 : 0) + (canReveal ? 1 : 0);
    const clearAction = showClear ? (
        <ClearFieldButton
            label={fieldName}
            onClear={() => (onClear ? onClear() : clearControlValue(innerRef.current))}
        />
    ) : null;
    const inputClass = [
        styles.input,
        visibleError ? styles.invalid : '',
        actionCount >= 1 ? styles.inputWithFieldAction : '',
        actionCount >= 2 ? styles.inputWithTwoFieldActions : '',
        className,
    ]
        .filter(Boolean).join(' ');

    useEffect(() => {
        if (!error) setDismissedError(null);
    }, [error]);

    const readCapsLock = (event) => {
        if (!isPassword) return;
        if (typeof event.getModifierState !== 'function') return;
        setCapsLockOn(event.getModifierState('CapsLock'));
    };

    const handleKeyDown = (event) => {
        readCapsLock(event);
        onKeyDown?.(event);
    };
    const handleKeyUp = (event) => {
        readCapsLock(event);
        onKeyUp?.(event);
    };
    const handleFocus = (event) => {
        if (isPassword) {
            setFocused(true);
            readCapsLock(event);
        }
        onFocus?.(event);
    };
    const handleBlur = (event) => {
        if (isPassword) setFocused(false);
        if (isDateOrTime) setDateError(dateValidationMessage(event.currentTarget));
        onBlur?.(event);
    };
    const handleChange = (event) => {
        setUncontrolledLength(event.currentTarget.value.length);
        if (isDateOrTime) setDateError(null);
        setPasteError(null);
        if (error) setDismissedError({ message: error, key: errorKey });
        formField.clear();
        onChange?.(event);
    };
    const handlePaste = (event) => {
        if (!shouldGuardPaste) {
            onPaste?.(event);
            return;
        }
        const pasted = event.clipboardData?.getData?.('text');
        if (typeof pasted !== 'string') {
            onPaste?.(event);
            return;
        }
        const inspected = inspectFieldPaste(pasted);
        if (!inspected.ok) {
            event.preventDefault();
            setPasteError(inspected.error);
            return;
        }
        setPasteError(null);
        const normalizedEvent = pasted === inspected.value ? event : {
            clipboardData: { getData: () => inspected.value },
            currentTarget: event.currentTarget,
            target: event.target,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
                event.preventDefault();
            },
        };
        onPaste?.(normalizedEvent);
        if (normalizedEvent.defaultPrevented || pasted === inspected.value) return;

        const input = event.currentTarget;
        const current = String(value ?? input.value ?? '');
        const start = input.selectionStart ?? current.length;
        const end = input.selectionEnd ?? start;
        const nextValue = `${current.slice(0, start)}${inspected.value}${current.slice(end)}`;
        const syntheticTarget = {
            value: nextValue,
            selectionStart: start + inspected.value.length,
        };
        event.preventDefault();
        handleChange({ target: syntheticTarget, currentTarget: syntheticTarget });
    };
    const handleInvalid = (event) => {
        if (isDateOrTime) {
            setDateError(dateValidationMessage(event.currentTarget));
            event.preventDefault();
        }
        onInvalid?.(event);
    };
    const counter = counterId ? (
        <div id={counterId} className={styles.counter} aria-live="polite">
            {hasCustomCounter ? customCounter : <>{characterCount} / {maxLength}</>}
        </div>
    ) : null;

    return (
        <div className={`${styles.field} ${styles[size] || ''}`.trim()}>
            {label && (requirement.isOptional || hasHelp || counter) ? (
                <div className={styles.labelRow}>
                    <label htmlFor={inputId} className={styles.label}>
                        {requirement.label}
                    </label>
                    {hasHelp ? (
                        <InfoTip
                            className={styles.labelHelp}
                            label={help}
                            aria={t('ui.field.about', { label: fieldHelpName(requirement.label, externalLabel) })}
                        />
                    ) : null}
                    {/* The ? help comes first, then the Optional tag. */}
                    {requirement.isOptional ? <OptionalPill id={optionalPillId} /> : null}
                    {counter}
                </div>
            ) : label ? (
                <label htmlFor={inputId} className={styles.label}>
                    {requirement.label}
                </label>
            ) : null}
            <div className={styles.controlHitArea} onPointerDown={activateControlHitArea}>
                <input
                    ref={setRefs}
                    id={inputId}
                    type={renderedType}
                    autoCapitalize={autoCapitalize}
                    autoCorrect={autoCorrect}
                    spellCheck={spellCheck}
                    inputMode={resolvedInputMode}
                    dir={resolvedDir}
                    enterKeyHint={resolvedEnterKeyHint}
                    className={inputClass}
                    aria-invalid={visibleError ? 'true' : externalInvalid}
                    aria-label={externalLabel}
                    aria-describedby={describedBy}
                    aria-required={requirement.ariaRequired}
                    required={required}
                    value={value}
                    defaultValue={defaultValue}
                    maxLength={maxLength}
                    placeholder={visiblePlaceholder}
                    onChange={handleChange}
                    onKeyDown={handleKeyDown}
                    onKeyUp={handleKeyUp}
                    onFocus={handleFocus}
                    onBlur={handleBlur}
                    onPaste={handlePaste}
                    onInvalid={handleInvalid}
                    {...rest}
                />
                {actionCount > 0 ? (
                    <div className={styles.controlActions}>
                        {hasFieldAction ? fieldAction : null}
                        {clearAction}
                        {canReveal ? (
                            <button
                                type="button"
                                className={styles.revealToggle}
                                onClick={() => setRevealed((shown) => !shown)}
                                aria-label={revealLabel}
                                aria-pressed={revealed}
                                aria-controls={inputId}
                                title={revealLabel}
                            >
                                {revealed ? <EyeOffIcon /> : <EyeIcon />}
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </div>
            {placeholderDescriptionId ? (
                <span id={placeholderDescriptionId} className="sr-only">{fullPlaceholder}</span>
            ) : null}
            {hint && !visibleError ? (
                <div id={hintId} className={styles.hint}>{hint}</div>
            ) : null}
            {isDateTime ? (
                <div id={zoneId} className={styles.hint}>{localTimeZoneNote(value)}</div>
            ) : null}
            {visibleError ? (
                <div id={errorId} className={styles.error} role="alert">{visibleError}</div>
            ) : null}
            {!label ? counter : null}
            {showCapsLock ? (
                <div
                    id={capsLockId}
                    className={styles.capsLock}
                    role="status"
                    aria-live="polite"
                >
                    {t('ui.input.capsLockIsOn')}
                </div>
            ) : null}
        </div>
    );
});

function activateControlHitArea(event) {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    const control = event.currentTarget.firstElementChild;
    control?.focus();
    control?.click();
}

function dateValidationMessage(input) {
    const { validity, type } = input;
    if (!validity || validity.valid) return null;

    const valueName = type === 'time' ? 'time' : type === 'date' ? 'date' : 'date and time';
    if (validity.valueMissing) return `Choose a ${valueName}.`;
    if (validity.badInput || validity.typeMismatch) return `Enter a complete, valid ${valueName}.`;
    if (validity.rangeUnderflow) {
        return `Choose a ${valueName} on or after ${readableDateConstraint(input.min)}.`;
    }
    if (validity.rangeOverflow) {
        return `Choose a ${valueName} on or before ${readableDateConstraint(input.max)}.`;
    }
    if (validity.stepMismatch) return `Choose a ${valueName} that matches the allowed interval.`;
    return `Enter a valid ${valueName}.`;
}

function readableDateConstraint(value) {
    return String(value || '').replace('T', ' at ');
}
