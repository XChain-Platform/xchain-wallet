// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useId } from 'react';
import { registry as registryLib } from '../../index.js';
import { TickerIcon } from './TickerIcon.jsx';
import { TokenListIcon } from '../../ui/icons/index.jsx';
import { OptionalPill } from '../../ui/OptionalPill.jsx';
import { fieldHelpName, resolveFieldRequirement } from '../../ui/fieldRequirement.js';
import { InfoTip } from '../../ui/InfoTip.jsx';
import { usePickedFieldError } from '../../ui/formErrors.js';
// Ahead of the field's own sheet, so the shared button base loads first and the
// control's rules follow it; a CSS-file composes would inline a second copy of
// Button.module.css that re-applies .btn over other buttons.
import buttonStyles from '../../ui/Button.module.css';
import styles from './TokenField.module.css';
import inputStyles from '../../ui/Input.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/ui.js';
import '../../i18n/locales/en/screens/g02a.js';

/**
 * TokenField: the canonical inline token/asset selector for forms.
 *
 * A field-shaped button that shows the selected token's icon (with its
 * chain pip) and ticker, and opens the full-page TokenPicker when
 * tapped. Presentation + click only: the host owns the picker navigation and
 * feeds the chosen `{ chainId, tick }` back in via `value`, mirroring how
 * AmountField is presentation-only and the route owns the data. This keeps
 * `core` shell-agnostic (no routing baked in).
 *
 * Sized to match the shared Input via the same `size` contract ('md' 36px
 * default / 'lg' 48px hero), so it drops into a form next to Input fields
 * without a size clash. Replaces the bare "type the ticker" `<Input>` used
 * across the action forms; the read-only sibling for locked tokens is
 * `LockedTokenContext`.
 *
 * @param {object} props
 * @param {string} [props.label]                              field label above the control (default 'Token')
 * @param {'md' | 'lg'} [props.size]
 * @param {{ chainId: string, tick: string } | null} [props.value]   selected token, or null for the empty state
 * @param {() => void} props.onOpenPicker                     called on click; host opens TokenPicker and writes the selection back to `value`
 * @param {string} [props.placeholder]                        empty-state text (default 'Select a token')
 * @param {boolean} [props.disabled]
 * @param {string} [props.error]                              error message shown below the control; wins over the form's entry
 * @param {string} [props.id]                                 with a form on the form error standard (useFormErrors), the field reads its entry by this id, outlines red with its line under it, and drops it when a new token is picked
 * @param {string} [props.formErrorKey]                      read this entry of the form's map instead of `id` (a form-level key, listed as a plain line)
 * @param {boolean} [props.optional]                         shows the shared Optional pill on the field label
 * @param {import('react').ReactNode} [props.help]             help for this field on this form, shown from the label-row InfoTip as Input and Select do
 */
export function TokenField({
    label = t('send.fields.token'),
    size = 'md',
    value = null,
    onOpenPicker,
    placeholder = t('components.tokenField.selectAToken'),
    disabled = false,
    error: errorProp,
    id,
    formErrorKey,
    optional = false,
    help,
}) {
    const autoId = useId();
    const controlId = id || autoId;
    const chainId = value?.chainId;
    const tick = value?.tick;
    const hasValue = Boolean(chainId && tick);
    // The host writes a pick back as a new value, so the form's entry for
    // this field leaves the map when the token changes.
    const formField = usePickedFieldError(formErrorKey ?? id, `${chainId || ''}|${tick || ''}`);
    const error = errorProp || formField.error;
    const errorId = error ? `${controlId}-error` : undefined;
    const requirement = resolveFieldRequirement({ label, optional });
    const optionalPillId = requirement.isOptional ? `${controlId}-optional` : undefined;
    const hasHelp = Boolean(label && help);

    const iconSize = size === 'lg' ? 24 : 20;

    // Accessible name carries the field label + current selection (or the
    // empty-state text), since the visual chip isn't a native form control.
    // The chain shows only as the icon overlay, so the name says which chain
    // the token is on (without the network kind): every chain lists XCHAIN.
    const chainName = hasValue ? registryLib.defaultRegistry().get(chainId)?.displayName : null;
    const selectionText = hasValue
        ? (chainName
            ? t('screen.TickerIcon.tokenOnChain', { ticker: tick, chain: chainName }, '{ticker} on {chain}')
            : tick)
        : placeholder;
    const accessibleName = requirement.label ? `${requirement.label}: ${selectionText}` : selectionText;
    const describedBy = [optionalPillId, errorId].filter(Boolean).join(' ') || undefined;

    return (
        <div className={`${styles.field} ${styles[size] || ''}`.trim()}>
            {label && (requirement.isOptional || hasHelp) ? (
                <div className={inputStyles.labelRow}>
                    <span className={`${styles.label} ${inputStyles.label}`}>{requirement.label}</span>
                    {requirement.isOptional ? <OptionalPill id={optionalPillId} /> : null}
                    {hasHelp ? (
                        <InfoTip
                            className={inputStyles.labelHelp}
                            label={help}
                            aria={t('ui.field.about', { label: fieldHelpName(requirement.label) })}
                        />
                    ) : null}
                </div>
            ) : label ? <span className={styles.label}>{requirement.label}</span> : null}
            <button
                type="button"
                id={controlId}
                // G112: leadIcon puts the token icon in its square slot.
                className={[buttonStyles.btn, styles.control, hasValue ? styles.leadIcon : '', error ? styles.invalid : ''].filter(Boolean).join(' ')}
                onClick={onOpenPicker}
                disabled={disabled}
                aria-invalid={error ? 'true' : undefined}
                aria-describedby={describedBy}
                aria-label={accessibleName}
            >
                {hasValue ? (
                    <>
                        <TickerIcon chainId={chainId} tick={tick} size={iconSize} />
                        <span className={styles.text}>
                            <span className={styles.tick} title={tick}>{tick}</span>
                        </span>
                    </>
                ) : (
                    <span className={styles.placeholder}>{placeholder}</span>
                )}
                {/* Trailing token-list icon: mirrors AddressField's icon slot; the
                    whole control opens the token list, the icon signals it. */}
                <span className={styles.caret} aria-hidden="true">
                    <TokenListIcon />
                </span>
            </button>
            {error ? (
                <div id={errorId} className={inputStyles.error} role="alert">{error}</div>
            ) : null}
        </div>
    );
}
