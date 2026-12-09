// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { forwardRef } from 'react';
import styles from './Button.module.css';

export function Spinner({ size = 'md', label, className, ...rest }) {
    return (
        <span
            className={[styles.spinnerStatus, className].filter(Boolean).join(' ')}
            role={label ? 'status' : undefined}
            aria-label={label || undefined}
            {...rest}
        >
            <span
                className={[styles.spinner, styles[`spinner_${size}`]].filter(Boolean).join(' ')}
                aria-hidden="true"
            />
            {label ? <span>{label}</span> : null}
        </span>
    );
}

function isPlainText(children) {
    const parts = Array.isArray(children) ? children : [children];
    return parts.length > 0 && parts.every((part) => typeof part === 'string' || typeof part === 'number');
}

export const StartupButton = forwardRef(function StartupButton({
    variant = 'primary',
    size = 'md',
    block = false,
    loading = false,
    disabled = false,
    type = 'button',
    className,
    onClick,
    icon,
    iconPlacement = 'leading',
    children,
    ...rest
}, ref) {
    const resolvedIcon = icon ?? null;
    const iconOnly = Boolean(resolvedIcon) && children == null;
    const trailingIcon = iconPlacement === 'trailing' || iconPlacement === 'trailing-edge';
    const edgePinnedIcon = Boolean(resolvedIcon) && !iconOnly
        && (iconPlacement === 'leading-edge' || iconPlacement === 'trailing-edge');
    const textOnly = isPlainText(children);
    const ariaLabel = rest['aria-label'];
    const ariaLabelledBy = rest['aria-labelledby'];
    if (iconOnly && !(typeof ariaLabel === 'string' && ariaLabel.trim()) && !ariaLabelledBy) {
        throw new Error('Icon-only Button requires an aria-label or aria-labelledby.');
    }
    const title = rest.title || (iconOnly && typeof ariaLabel === 'string' ? ariaLabel : undefined);
    const drawnVariant = type === 'submit' && variant === 'primary' ? 'success' : variant;
    const classes = [
        styles.btn,
        styles[drawnVariant],
        styles[size],
        iconOnly ? styles.iconOnly : null,
        edgePinnedIcon ? styles.edgePinnedIcon : null,
        block ? styles.block : null,
        loading ? styles.loading : null,
        className,
    ].filter(Boolean).join(' ');
    return (
        <button
            {...rest}
            ref={ref}
            type={type}
            className={classes}
            disabled={disabled || loading}
            onClick={onClick}
            aria-busy={loading || String(rest['aria-busy']) === 'true' ? 'true' : 'false'}
            title={title}
        >
            {loading ? <Spinner size={size} className={styles.busySpinner} /> : null}
            {edgePinnedIcon ? (
                <>
                    <span className={styles.edgeIconSlot} aria-hidden="true">
                        {trailingIcon ? null : <span className={styles.icon}>{resolvedIcon}</span>}
                    </span>
                    <span className={textOnly ? `${styles.label} ${styles.textLabel}` : styles.label}>{children}</span>
                    <span className={styles.edgeIconSlot} aria-hidden="true">
                        {trailingIcon ? <span className={styles.icon}>{resolvedIcon}</span> : null}
                    </span>
                </>
            ) : (
                <>
                    {trailingIcon ? null : (resolvedIcon ? <span className={styles.icon} aria-hidden="true">{resolvedIcon}</span> : null)}
                    {iconOnly ? null : (
                        <span className={textOnly ? `${styles.label} ${styles.textLabel}` : styles.label}>{children}</span>
                    )}
                    {trailingIcon && resolvedIcon ? <span className={styles.icon} aria-hidden="true">{resolvedIcon}</span> : null}
                </>
            )}
        </button>
    );
});

StartupButton.__xchainButton = true;
