// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// KeyboardSection: §34.1 shortcut rebinding.
//
// Lists every shortcut from the keyboard catalogue grouped as in the help
// modal. Rebindable entries (the globally-dispatched set + the palette
// combo) get a "Rebind" affordance: click, press the new key(s), done.
// Capture keeps each shortcut in its original binding family - a modifier
// combo records Cmd/Ctrl+key, a single key records one key, a leader
// sequence records two keys in succession - so the dispatcher's focus rules
// stay coherent. Overrides persist in settings.keyboard.bindings and apply
// live (the App shells thread them into useKeyboardShortcuts /
// useCommandPalette / ShortcutHelp). Context shortcuts (§34.2) render
// read-only: they dispatch inside their route, not from the settings table.

import { useEffect, useId, useMemo, useState } from 'react';
import { Button, Icon, SectionHeader } from '@xchain-wallet/core/ui';
import { useSettings } from '../../hooks/useSettings.js';
import { useBackHandler } from '../../../ui/backStack.js';
import {
    SHORTCUTS,
    SHORTCUT_GROUPS,
    bindingFamily,
    findBindingConflict,
    formatBinding,
    isRebindable,
    isValidBinding,
    reservedChordLabel,
    resolveBindings,
} from '../../keyboard/shortcuts.js';
import { ROW, ROW_LABEL, STACK, SettingsLoadError, Status } from './_settingsPrimitives.jsx';
import { WarningCard, WarningLine } from '../WarningCard.jsx';
import { userFacingMessage } from '../../utils/userFacingMessage.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/settings.js';
import '../../../i18n/locales/en/screens/g02a.js';
import '../../../i18n/locales/en/screens/pinned18.js';

// Each group is a region named by its SectionHeader. The space above a group
// sits on the section, so the title and the rows under it keep their places.
// The title sits the section header gap above its rows; inside the Settings
// card the row gap is 0 (divider rows), so the rows stack in their own column.
const GROUP = { ...STACK, gap: 'var(--xc-section-header-gap)', marginTop: 'var(--xc-space-3)' };
const SHORTCUT_ROW = {
    ...ROW,
    boxSizing: 'border-box',
    minHeight: 'var(--xc-control-h-lg)',
    paddingBlock: 'var(--xc-space-1)',
};
const KBD = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: '7rem',
    fontFamily: 'var(--xc-font-sans)',
    fontSize: 'var(--xc-text-xs)',
    color: 'var(--xc-text)',
    background: 'var(--xc-bg-muted)',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'var(--xc-border)',
    borderRadius: 'var(--xc-radius-sm)',
    padding: '2px 7px',
    whiteSpace: 'nowrap',
};
const CAPTURING = {
    ...KBD,
    borderColor: 'var(--xc-accent)',
    color: 'var(--xc-accent)',
};
const ACTIONS = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 'var(--xc-space-2)',
    flexShrink: 0,
};

function isMac() {
    if (typeof navigator === 'undefined') return false;
    return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');
}

/**
 * Translate a captured keydown into a binding fragment, or null when the
 * event is a bare modifier / unusable key.
 * @param {KeyboardEvent} e
 * @param {'combo' | 'single' | 'leader'} kind
 */
function bindingFromEvent(e, kind) {
    const key = (e.key || '').toLowerCase();
    if (['shift', 'control', 'meta', 'alt'].includes(key)) return null;
    if (kind === 'combo') {
        if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return null;
        const named = { enter: 'enter', escape: 'escape', backspace: 'backspace', tab: 'tab', ' ': 'space' };
        return `mod+${named[key] || key}`;
    }
    // single / leader fragments: one printable key, no modifiers. '?' needs
    // shift on most layouts, so only block ctrl/meta/alt here.
    if (e.metaKey || e.ctrlKey || e.altKey) return null;
    const k = kind === 'single' ? e.key : key;
    return k.length === 1 ? k : null;
}

export function KeyboardSection({ hasDexSurface }) {
    const { settings, update, loading, error } = useSettings({ reportsOwnError: true });
    const overrides = settings?.keyboard?.bindings || {};
    const shortcuts = useMemo(
        () => resolveBindings(overrides, { hasDexSurface }),
        [overrides, hasDexSurface],
    );
    const mac = isMac();

    // id of the shortcut being rebound, plus the captured leader lead key
    // while waiting for the sequence's second key.
    const [capturingId, setCapturingId] = useState(/** @type {string | null} */ (null));
    const [leaderLead, setLeaderLead] = useState(/** @type {string | null} */ (null));
    const [status, setStatus] = useState(/** @type {{ kind: 'ok' | 'error', text: string } | null} */ (null));

    const labelPrefix = useId();
    // Escape cancels a capture in progress before it can close the sub-page.
    useBackHandler(capturingId ? () => { setCapturingId(null); setLeaderLead(null); } : undefined);

    useEffect(() => {
        if (!capturingId || typeof window === 'undefined') return undefined;
        const target = shortcuts.find((s) => s.id === capturingId);
        if (!target) { setCapturingId(null); return undefined; }
        // Rebinding keeps the DEFAULT binding's family even when an override
        // is active, so a combo can't drift into a leader sequence.
        const defaultEntry = SHORTCUTS.find((s) => s.id === capturingId);
        const defaultBinding = defaultEntry?.binding || target.binding;
        const kind = bindingFamily(defaultEntry || target);

        const commit = (binding) => {
            setCapturingId(null);
            setLeaderLead(null);
            if (!isValidBinding(binding, kind)) {
                setStatus({
                    kind: 'error',
                    text: t('screen.KeyboardSection.unusableBinding', { binding, kind }, '"{binding}" isn\'t a usable {kind} binding.'),
                });
                return;
            }
            const conflict = findBindingConflict(capturingId, binding, overrides, { hasDexSurface });
            if (conflict) {
                const other = shortcuts.find((s) => s.id === conflict);
                setStatus({
                    kind: 'error',
                    text: t('screen.KeyboardSection.bindingConflict', {
                        binding: formatBinding(binding, mac),
                        label: other?.label || conflict,
                    }, '{binding} is already used by "{label}".'),
                });
                return;
            }
            const next = { ...overrides };
            if (binding === defaultBinding) delete next[capturingId];
            else next[capturingId] = binding;
            update({ keyboard: { bindings: next } })
                .then(() => setStatus({
                    kind: 'ok',
                    text: t('screen.KeyboardSection.bindingChanged', {
                        label: target.label,
                        binding: formatBinding(binding, mac),
                    }, '{label} is now {binding}.'),
                }))
                .catch((err) => setStatus({
                    kind: 'error',
                    text: userFacingMessage(err, t(
                        'screen.KeyboardSection.saveFailed',
                        undefined,
                        "Couldn't save this shortcut. Try again.",
                    )),
                }));
        };

        const onKey = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Escape' && kind !== 'combo') { setCapturingId(null); setLeaderLead(null); return; }
            // The browser or desktop keeps these chords, so a binding on one
            // would never fire.
            const reserved = reservedChordLabel(e, mac);
            if (reserved) {
                setCapturingId(null);
                setLeaderLead(null);
                setStatus({ kind: 'error', text: t('settings.keyboard.reservedChord', { chord: reserved }) });
                return;
            }
            const frag = bindingFromEvent(e, kind);
            if (frag === null) return;
            if (kind === 'leader') {
                if (!leaderLead) { setLeaderLead(frag); return; }
                commit(`${leaderLead} ${frag}`);
                return;
            }
            commit(frag);
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [capturingId, leaderLead, overrides, shortcuts, update, mac]);

    const resetOne = (id) => {
        const next = { ...overrides };
        delete next[id];
        update({ keyboard: { bindings: next } })
            .then(() => setStatus({
                kind: 'ok',
                text: t('screen.KeyboardSection.shortcutReset', {}, 'Shortcut reset to its default.'),
            }))
            .catch((err) => setStatus({
                kind: 'error',
                text: userFacingMessage(err, t(
                    'screen.KeyboardSection.resetFailed',
                    undefined,
                    "Couldn't reset this shortcut. Try again.",
                )),
            }));
    };
    const resetAll = () => {
        setCapturingId(null);
        setLeaderLead(null);
        update({ keyboard: { bindings: {} } })
            .then(() => setStatus({
                kind: 'ok',
                text: t('screen.KeyboardSection.allShortcutsReset', {}, 'All shortcuts reset to defaults.'),
            }))
            .catch((err) => setStatus({
                kind: 'error',
                text: userFacingMessage(err, t(
                    'screen.KeyboardSection.resetAllFailed',
                    undefined,
                    "Couldn't reset shortcuts. Try again.",
                )),
            }));
    };

    if (loading) return <p style={ROW_LABEL}>{t('common.loading')}</p>;
    if (error) return <SettingsLoadError error={error} />;

    return (
        <div style={STACK}>
            {/* A note lives in the shared notice card, never as a loose paragraph. */}
            <WarningCard>
                <WarningLine>{t('settings.keyboard.selectRebindThenPressThe')}</WarningLine>
            </WarningCard>
            {status ? <Status text={status.text} tone={status.kind === 'error' ? 'error' : 'muted'} /> : null}
            {SHORTCUT_GROUPS.map((group, index) => (
                <section key={group} style={GROUP} aria-labelledby={`${labelPrefix}-group-${index}`}>
                    <SectionHeader id={`${labelPrefix}-group-${index}`} title={group} />
                    <div style={STACK}>
                    {shortcuts.filter((s) => s.group === group).map((s) => {
                        const capturing = capturingId === s.id;
                        const availability = s.id === 'balances-pin' && settings.showPinAffordance !== true
                            ? t('screen.KeyboardSection.pinRequiresAppearance', {}, 'Requires “Show pin button on rows” in Appearance.')
                            : s.id === 'balances-hide' && settings.showHideAffordance !== true
                                ? t('screen.KeyboardSection.hideRequiresAppearance', {}, 'Requires “Show hide button on rows” in Appearance.')
                                : null;
                        return (
                            <div key={s.id} style={SHORTCUT_ROW}>
                                <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                                    <span id={`${labelPrefix}-${s.id}`} style={ROW_LABEL}>{s.label}</span>
                                    {availability ? <span style={{ ...ROW_LABEL, fontSize: 'var(--xc-text-xs)' }}>{availability}</span> : null}
                                </span>
                                <span style={ACTIONS}>
                                    {s.overridden ? (
                                        <Button size="sm" variant="secondary" icon={<Icon.RefreshIcon />} onClick={() => resetOne(s.id)} aria-describedby={`${labelPrefix}-${s.id}`}>
                                            {t('settings.keyboard.reset')}
                                        </Button>
                                    ) : null}
                                    <kbd style={capturing ? CAPTURING : KBD} aria-live={capturing ? 'polite' : undefined}>
                                        {capturing
                                            ? (leaderLead ? t('settings.keyboard.then', { value: leaderLead.toUpperCase() }) : t('settings.keyboard.pressKeys'))
                                            : [s.binding, s.altBinding]
                                                .filter(Boolean)
                                                .map((binding) => formatBinding(binding, mac))
                                                .join(' / ')}
                                    </kbd>
                                    {isRebindable(s) ? (
                                        <>
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                icon={capturing ? <Icon.XIcon /> : <Icon.PencilIcon />}
                                                aria-describedby={`${labelPrefix}-${s.id}`}
                                                onClick={() => {
                                                    setStatus(null);
                                                    setLeaderLead(null);
                                                    setCapturingId(capturing ? null : s.id);
                                                }}
                                            >
                                                {capturing ? t('common.cancel') : t('settings.keyboard.rebind')}
                                            </Button>
                                        </>
                                    ) : null}
                                </span>
                            </div>
                        );
                    })}
                    </div>
                </section>
            ))}
            <section style={GROUP} aria-labelledby={`${labelPrefix}-group-defaults`}>
                <SectionHeader as="h3" id={`${labelPrefix}-group-defaults`} title={t('settings.display.defaults')} />
                <div style={ROW}>
                    <span style={ROW_LABEL}>{t('settings.keyboard.restoreEveryCustomShortcutTo')}</span>
                    <Button
                        size="sm"
                        variant="secondary"
                        icon={<Icon.RefreshIcon />}
                        onClick={resetAll}
                        disabled={Object.keys(overrides).length === 0}
                    >
                        {t('settings.keyboard.resetAllShortcuts')}
                    </Button>
                </div>
            </section>
        </div>
    );
}
