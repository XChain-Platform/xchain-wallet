// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The look of every Settings group page (G08): labelled list cards 8px apart,
// one row per setting with a divider line between rows, each row led by its
// icon. The data-driven group pages (SettingsRowGroupsPage) and the pages
// whose rows hold state of their own (Watch) draw through these same pieces,
// so both read as one settings list.

import groupListStyles from '../../routes/CoSignerAccountList.module.css';

// Sizes the icon in each settings group row; CSS, not user-facing copy.
const GROUP_ICON_CSS = '[data-settings-group-icon] svg { width: var(--xc-icon-xl); height: var(--xc-icon-xl); }';

const PAGE_STYLE = { display: 'flex', flexDirection: 'column', gap: 'var(--xc-space-2)' };
const GROUP_STYLE = { display: 'flex', flexDirection: 'column', gap: 'var(--xc-space-1)', border: 0, borderTop: 0, boxShadow: 'none', padding: 0, margin: 0 };
const HEADING_STYLE = { fontSize: 'var(--xc-text-xs)', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--xc-text-muted)', margin: 'var(--xc-space-2) var(--xc-space-1) 0' };
const ICON_STYLE = { width: 'var(--xc-icon-xl)', height: 'var(--xc-icon-xl)', alignItems: 'center', justifyContent: 'center' };

/**
 * A group page: its list cards stacked 8px apart.
 *
 * @param {object} props
 * @param {string} [props.label]   the page name, for assistive tech
 * @param {import('react').ReactNode} props.children   the groups
 */
export function SettingsRowGroups({ label, children }) {
    return (
        <div style={PAGE_STYLE} aria-label={label}>
            <style>{GROUP_ICON_CSS}</style>
            {children}
        </div>
    );
}

/**
 * One labelled list card. A card with no label shows no heading and takes
 * the page name as its list name.
 *
 * @param {object} props
 * @param {string} [props.label]
 * @param {string} [props.pageLabel]
 * @param {boolean} [props.hasControls]   a row holds an inline control, so a dropdown may open past the card edge
 * @param {import('react').ReactNode} props.children   SettingsGroupRow items
 */
export function SettingsRowGroup({ label, pageLabel, hasControls = false, children }) {
    return (
        <div style={GROUP_STYLE}>
            {/* A page of one card shows no heading over it (2026-11-13); its list takes the page name. */}
            {label ? <div style={HEADING_STYLE}>{label}</div> : null}
            {/* Safari needs an explicit list role because this class removes list styling. */}
            <ul className={groupListStyles.list} role="list" aria-label={label || pageLabel} style={{ border: '1px solid var(--xc-border)', borderRadius: 'var(--xc-radius-md)', background: 'var(--xc-surface)', overflow: hasControls ? 'visible' : 'hidden' }}>
                {children}
            </ul>
        </div>
    );
}

/**
 * One row of a list card; the id lets a Settings search hit highlight it.
 *
 * @param {object} props
 * @param {string} props.id
 * @param {import('react').ReactNode} props.children
 */
export function SettingsGroupRow({ id, children }) {
    return <li data-settings-row-id={id}>{children}</li>;
}

/**
 * The row's leading icon at the Settings row size.
 *
 * @param {object} props
 * @param {import('react').ComponentType} props.icon
 */
export function SettingsRowIcon({ icon: RowIcon }) {
    return <span className={groupListStyles.rowIcon} aria-hidden="true" data-settings-group-icon="" style={ICON_STYLE}><RowIcon /></span>;
}
