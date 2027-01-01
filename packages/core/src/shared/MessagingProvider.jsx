// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import {
    Children,
    cloneElement,
    isValidElement,
    useMemo,
    useSyncExternalStore,
} from 'react';
import { currentChangeWait, subscribeChangeWait } from './changeWait.js';
import { MessagingContext } from './MessagingContext.js';
import { PrivacyBlurGate } from './PrivacyBlurGate.jsx';
import { LocaleSync } from './LocaleSync.jsx';
import { DisplayPrefsGate } from './DisplayPrefsGate.jsx';
import { getLocale, onLocaleChange } from '../i18n/index.js';
import { withRecordChanges } from './utils/recordChanges.js';

function reconcileForLocale(node) {
    if (!isValidElement(node)) return node;
    const children = Children.map(node.props.children, reconcileForLocale);
    return cloneElement(node, undefined, children);
}

/** Draws the wait for the change of the last transaction, whichever form is waiting. */
function ChangeWaitHost() {
    return useSyncExternalStore(subscribeChangeWait, currentChangeWait, currentChangeWait);
}

/**
 * Wraps the app shell so every shared route can reach the correct
 * messaging module + know which shell it's rendering in.
 *
 * Hosts the §26 / G069 PrivacyBlurGate as a sibling to children so the
 * hook re-runs whenever settings change, without forcing every shell
 * to mount the gate manually.
 *
 * Cluster R FOLLOWUP 4: also mounts <LocaleSync /> so a saved
 * `settings.language` rehydrates the live i18n locale on cold start.
 *
 * And <DisplayPrefsGate />, which stamps the theme, reduced-motion
 * and learn-mode settings onto <html> for CSS and components to read.
 *
 * @param {object} props
 * @param {'popup' | 'web' | 'desktop'} props.shell
 * @param {import('./MessagingContext.js').MessagingModule} props.messaging
 * @param {import('react').ReactNode} props.children
 */
export function MessagingProvider({ shell, messaging, children }) {
    // Locale is part of the shared render context so a runtime switch
    // invalidates mounted screens while preserving their local state.
    const locale = useSyncExternalStore(onLocaleChange, getLocale, getLocale);
    // Record writes made through the shared screens tell mounted lists to read again.
    const tracked = useMemo(() => withRecordChanges(messaging), [messaging]);
    const value = useMemo(() => ({ shell, messaging: tracked, locale }), [shell, tracked, locale]);
    const renderedChildren = useMemo(
        () => Children.map(children, reconcileForLocale),
        [children, locale],
    );
    return (
        <MessagingContext.Provider value={value}>
            <PrivacyBlurGate />
            <LocaleSync />
            <DisplayPrefsGate />
            {renderedChildren}
            <ChangeWaitHost />
        </MessagingContext.Provider>
    );
}
