// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Cluster B Step 5: Seed-phrase reveal UI wiring.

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
const settingsLocaleSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'settings.js'),
    'utf8',
);
const printStylesSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'components', 'settings', 'BackupSection.module.css'),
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

assert.match(sectionSrc, /messaging\.revealMnemonicRequest/, 'calls revealMnemonicRequest');
assert.match(sectionSrc, /revealStage/, 'tracks reveal stage');
assert.match(sectionSrc, /'idle' \| 'password' \| 'shown'/, 'three reveal stages');
assert.match(sectionSrc, /<UnlockPrompt/, 'inline password prompt');
assert.match(sectionSrc, /<RevealedMnemonic/, 'mnemonic display component');
assert.match(sectionSrc, /mnemonicHidden/, 'tap-to-reveal toggle state');
assert.match(sectionSrc, /filter: hidden \? 'blur\(8px\)'/, 'CSS blur when hidden');
assert.match(sectionSrc, /t\('settings\.backup\.tapToReveal'\)/, 'reveal hint is wired');
assert.match(settingsLocaleSrc, /'settings\.backup\.tapToReveal': 'Tap to reveal\.'/,
    'reveal hint copy');
assert.match(sectionSrc, /t\('settings\.backup\.tapToHideAgain'\)/, 'hide hint is wired');
assert.match(settingsLocaleSrc, /'settings\.backup\.tapToHideAgain': 'Tap to hide again\.'/,
    'hide hint copy');
assert.match(sectionSrc, /t\('settings\.backup\.printRecoverySheet'\)/, 'print action is wired');
assert.match(settingsLocaleSrc, /'settings\.backup\.printRecoverySheet': 'Print Recovery Sheet'/,
    'print action copy is present');
assert.match(sectionSrc, /window\.print\(\)/, 'print action opens the platform print dialog');
assert.match(printStylesSrc, /@media print/, 'recovery sheet has print styles');
assert.match(
    printStylesSrc,
    /body\.xc-print-recovery-sheet \*\)[\s\S]*visibility: hidden !important/,
    'print mode hides application chrome',
);
assert.match(
    printStylesSrc,
    /\.recoverySheet \*[\s\S]*visibility: visible !important/,
    'print mode reveals the recovery sheet',
);
assert.match(
    sectionSrc,
    /NoMnemonicForWifOnlyError/,
    'maps wif-only error to friendly copy',
);
assert.match(
    sectionSrc,
    /no recovery phrase to reveal/,
    'wif-only friendly copy text',
);

// `Show…` button only enabled when a wallet is active.
assert.match(
    sectionSrc,
    /label=\{t\('settings\.backup\.backUpRecoveryPhrase'\)\}[\s\S]*disabled=\{!activeWallet\}/,
    'reveal row disabled until activeWallet is supplied',
);
assert.match(settingsLocaleSrc, /'settings\.backup\.backUpRecoveryPhrase': 'Back up recovery phrase'/,
    'reveal row keeps its English label');

// --- host handler -----------------------------------------------------

assert.match(hostSrc, /revealMnemonic\b/, 'host imports revealMnemonic from flows');
assert.match(
    hostSrc,
    /host\.register\('wallet\.revealMnemonic'/,
    'host registers wallet.revealMnemonic',
);

// --- messaging wrappers -----------------------------------------------

for (const [src, name] of [
    [webMessagingSrc, 'web'],
    [popupMessagingSrc, 'popup'],
]) {
    assert.match(
        src,
        /export function revealMnemonicRequest/,
        `${name} messaging exports revealMnemonicRequest`,
    );
    assert.match(
        src,
        /sendMessage\('wallet\.revealMnemonic'/,
        `${name} messaging dispatches wallet.revealMnemonic`,
    );
}

console.log('reveal-mnemonic-ui smoke OK');
