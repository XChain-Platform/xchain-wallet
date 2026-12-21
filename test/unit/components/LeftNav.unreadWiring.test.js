// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Check that every shell hands its Messaging unread count to the side menu and
// the wallet menu, so the pill shows in web, desktop and the extension alike.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SHELLS = {
    web: '../../../packages/web/src/App.jsx',
    desktop: '../../../packages/desktop/renderer/App.jsx',
    extension: '../../../packages/extension/src/popup/App.jsx',
};

// Returns the JSX from `<LeftNav` to its self-closing `/>`.
function leftNavElement(src) {
    const start = src.indexOf('<LeftNav\n');
    if (start < 0) return '';
    return src.slice(start, src.indexOf('/>', start));
}

// Returns the object literal passed as the palette's `menu={{ ... }}` prop.
function paletteMenuProp(src) {
    const start = src.indexOf('menu={{');
    if (start < 0) return '';
    return src.slice(start, src.indexOf('}}', src.indexOf('currentView:', start)));
}

describe('Messaging unread shell wiring', () => {
    for (const [shell, path] of Object.entries(SHELLS)) {
        const src = readFileSync(new URL(path, import.meta.url), 'utf8');

        it(`${shell} passes the unread count to the side menu`, () => {
            expect(leftNavElement(src)).toMatch(/\bmessagingUnread=\{messagingUnread\}/);
        });

        it(`${shell} passes the unread count to the wallet menu`, () => {
            expect(paletteMenuProp(src)).toMatch(/\bmessagingUnread[,\s]/);
        });
    }
});
