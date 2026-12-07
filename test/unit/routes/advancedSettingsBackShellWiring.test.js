// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const SHELLS = [
    ['web', join(root, 'packages/web/src/App.jsx')],
    ['desktop', join(root, 'packages/desktop/renderer/App.jsx')],
    ['extension', join(root, 'packages/extension/src/popup/App.jsx')],
];

const ENTRIES = [
    ['onNavigateToAdvanced', 'advanced'],
    ['onNavigateToActionQueue', 'parallel-compose'],
    ['onPairAnotherPhone', 'pair-partner'],
];

describe.each(SHELLS)('%s Advanced settings entries', (_name, path) => {
    const source = readFileSync(path, 'utf8');

    it.each(ENTRIES)('%s records the Advanced page so Back returns to it', (handler, view) => {
        // The shell restores Settings on the recorded page when Back pops the history.
        const re = new RegExp(
            `${handler}=\\{\\(\\) => \\{\\s*setSettingsInitialSection\\('g-advanced'\\);\\s*setUnlockedView\\('${view}'\\);\\s*\\}\\}`,
        );
        expect(source).toMatch(re);
    });
});
