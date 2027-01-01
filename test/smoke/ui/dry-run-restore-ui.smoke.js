// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Cluster B Step 4, G038: dry-run restore UI.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

const sectionSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'components', 'settings', 'BackupSection.jsx'),
    'utf8',
);
const localeSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'screens', 'g01d.js'),
    'utf8',
);
const hostSrc = readFileSync(
    join(wsRoot, 'packages', 'extension', 'src', 'background', 'createBackgroundHost.js'),
    'utf8',
);
const webMessagingSrc = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'messaging.js'),
    'utf8',
);
const popupMessagingSrc = readFileSync(
    join(wsRoot, 'packages', 'extension', 'src', 'popup', 'messaging.js'),
    'utf8',
);

// --- BackupSection wiring ---------------------------------------------

assert.match(sectionSrc, /messaging\.dryRunRestoreRequest/, 'calls dryRunRestoreRequest');
assert.match(sectionSrc, /dryRunStage/, 'tracks dry-run stage');
assert.match(sectionSrc, /'idle' \| 'form' \| 'running' \| 'result'/, 'four dry-run stages');
assert.match(sectionSrc, /<DryRunForm/, 'inline form component');
assert.match(sectionSrc, /<DryRunReport/, 'comparison report component');
assert.match(sectionSrc, /Run Test|settings\.backup\.runTest/, 'submit copy');
assert.match(
    sectionSrc,
    /Backup matches this wallet/,
    'overall-match success copy',
);
assert.match(
    sectionSrc,
    /screen\.BackupSection\.backupDoesNotMatchEveryNetwork/,
    'overall-match failure copy lookup',
);
assert.match(
    localeSrc,
    /"screen\.BackupSection\.backupDoesNotMatchEveryNetwork": "✗ Backup doesn't match this wallet on at least one network\."/,
    'overall-match failure copy',
);
assert.match(sectionSrc, /matchedCount/, 'shows matched counts');
assert.match(sectionSrc, /divergentCount/, 'shows divergent counts');
assert.match(sectionSrc, /missingCount/, 'shows missing counts');

// Stored format is displayed without an editable override.
assert.match(sectionSrc, /isKnownFormat/, 'recognizes stored recovery phrase formats');
assert.match(sectionSrc, /styles\.readOnlyFormat/, 'shows the stored format as text');
assert.doesNotMatch(sectionSrc, /aria-label=\{t\('settings\.backup\.phraseFormat'\)\}/,
    'does not render the phrase format selector');

// Counterwallet branch hides BIP39 passphrase input.
assert.match(
    sectionSrc,
    /!isFreeWallet \?[\s\S]{0,500}(?:Extra passphrase|importWallet\.passphrase\.label)/,
    'passphrase input is hidden for both stored FreeWallet formats',
);

// --- host handler -----------------------------------------------------

assert.match(hostSrc, /dryRunRestore\b/, 'host destructures dryRunRestore from flows');
assert.match(
    hostSrc,
    /host\.register\('wallet\.dryRunRestore'/,
    'host registers wallet.dryRunRestore',
);

// --- messaging wrappers -----------------------------------------------

for (const [src, name] of [
    [webMessagingSrc, 'web'],
    [popupMessagingSrc, 'popup'],
]) {
    assert.match(
        src,
        /export function dryRunRestoreRequest/,
        `${name} messaging exports dryRunRestoreRequest`,
    );
    assert.match(
        src,
        /sendMessage\('wallet\.dryRunRestore'/,
        `${name} messaging dispatches wallet.dryRunRestore`,
    );
}

console.log('dry-run-restore-ui smoke OK');
