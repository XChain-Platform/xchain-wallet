// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// §34.3 shortcut-help modal. Opened by `?` or Cmd/Ctrl+/ (see
// useKeyboardShortcuts). Renders the effective (default + user-override)
// bindings grouped by section, so it is always in sync with what the
// dispatcher actually binds. Rebinding itself lives in Settings → Keyboard;
// the footer points there.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Icon } from '../../ui/index.js';
import { SHORTCUT_GROUPS, formatBinding, resolveBindings } from './shortcuts.js';
import styles from './ShortcutHelp.module.css';
import { useBackHandler } from '../../ui/backStack.js';
import { useFocusTrap } from '../utils/focusTrap.js';
import { WarningCard, WarningLine } from '../components/WarningCard.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/keyboard.js';
import '../../i18n/locales/en/ui.js';

function isMac() {
    if (typeof navigator === 'undefined') return false;
    const p = navigator.platform || navigator.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(p);
}

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {Record<string, string>} [props.overrides]  settings.keyboard.bindings (§34.1)
 * @param {boolean} [props.hasDexSurface]
 */
export function ShortcutHelp({ open, onClose, overrides, hasDexSurface }) {
    const shortcuts = useMemo(
        () => resolveBindings(overrides, { hasDexSurface }),
        [overrides, hasDexSurface],
    );
    const [extensionCommands, setExtensionCommands] = useState([]);
    // The system Back gesture closes this before it leaves the screen.
    useBackHandler(open ? onClose : undefined);
    // Opened by a bare key, so focus starts on the page: move it into the
    // dialog, keep Tab inside it, and hand it back to the opener on close.
    const dialogRef = useRef(null);
    useFocusTrap(dialogRef, { active: open });
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);
    useEffect(() => {
        if (!open || typeof chrome === 'undefined' || !chrome.commands?.getAll) return undefined;
        let active = true;
        chrome.commands.getAll((commands) => {
            if (!active) return;
            setExtensionCommands((Array.isArray(commands) ? commands : []).filter(
                (command) => command?.name && command?.description,
            ));
        });
        return () => { active = false; };
    }, [open]);

    if (!open) return null;
    const mac = isMac();

    return (
        <div
            ref={dialogRef}
            className={styles.overlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="xc-shortcut-help-title"
            aria-describedby="xc-shortcut-help-body"
            onMouseDown={onClose}
        >
            <div className={styles.panel} role="presentation" onMouseDown={(e) => e.stopPropagation()}>
                <header className={styles.header}>
                    <span id="xc-shortcut-help-title" className={styles.title}>{t('keyboard.shortcutHelp.title')}</span>
                    <span className={styles.close}>
                        <Button
                            variant="secondary"
                            size="md"
                            icon={<Icon.XIcon />}
                            onClick={onClose}
                            aria-label={t('components.gatedFileViewer.close')}
                        />
                    </span>
                </header>
                <div id="xc-shortcut-help-body" className={styles.body} role="region" aria-label={t('keyboard.shortcutHelp.shortcutList')} tabIndex={0}>
                    {SHORTCUT_GROUPS.map((group) => (
                        <section key={group} className={styles.group}>
                            <h2 className={styles.groupTitle}>{group}</h2>
                            <dl className={styles.list}>
                                {shortcuts.filter((s) => s.group === group).map((s) => (
                                    <div key={s.id} className={styles.row}>
                                        <dt className={styles.label}>{s.label}</dt>
                                        <dd className={styles.keys}>
                                            <kbd className={styles.kbd}>{formatBinding(s.binding, mac)}</kbd>
                                            {s.altBinding ? (
                                                <>
                                                    <span className={styles.or}>{t('ui.qrScanner.or')}</span>
                                                    <kbd className={styles.kbd}>{formatBinding(s.altBinding, mac)}</kbd>
                                                </>
                                            ) : null}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ))}
                    {extensionCommands.length > 0 ? (
                        <section className={styles.group}>
                            <h2 className={styles.groupTitle}>{t('keyboard.shortcutHelp.browserExtension')}</h2>
                            <dl className={styles.list}>
                                {extensionCommands.map((command) => (
                                    <div key={command.name} className={styles.row}>
                                        <dt className={styles.label}>{command.description}</dt>
                                        <dd className={styles.keys}>
                                            <kbd className={styles.kbd}>{command.shortcut || t('keyboard.shortcutHelp.notSet')}</kbd>
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ) : null}
                    {/* A note sits in the shared WarningCard, never as a loose
                        paragraph. */}
                    <WarningCard className={styles.footerNote}>
                        <WarningLine>
                            {t('keyboard.shortcutHelp.rebindWalletShortcutsInSettings')}
                            {extensionCommands.length > 0
                                ? t('keyboard.shortcutHelp.manageBrowserExtensionShortcutsIn')
                                : null}
                        </WarningLine>
                    </WarningCard>
                </div>
            </div>
        </div>
    );
}
