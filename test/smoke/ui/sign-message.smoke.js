// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Cluster B Step 1, G024: Sign Message route.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { surfacesEntry } from '../_action-entries.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

const formSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'SignMessageForm.jsx'),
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
const webAppSrc = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'App.jsx'),
    'utf8',
);
const popupAppSrc = readFileSync(
    join(wsRoot, 'packages', 'extension', 'src', 'popup', 'App.jsx'),
    'utf8',
);
const desktopAppSrc = readFileSync(
    join(wsRoot, 'packages', 'desktop', 'renderer', 'App.jsx'),
    'utf8',
);
const componentsCopy = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'components.js'),
    'utf8',
);
const commonCopy = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'common.js'),
    'utf8',
);

// --- form structure ---------------------------------------------------

assert.match(formSrc, /export function SignMessageForm/, 'exports SignMessageForm');
assert.match(formSrc, /messaging\.signMessageRequest/, 'calls messaging.signMessageRequest');
assert.match(formSrc, /messaging\.getAddressesByChain/, 'loads chain/address map');
// The Wallet Form Standard's FromSection renders the NetworkField
// picker and the own-address AddressField (icon="addresses").
assert.match(formSrc, /<FromSection[\s\S]*title=\{t\(["']components\.confirmActionModal\.signingWith["'][^)]*\)\}[\s\S]*onNetworkChange=/, 'uses the standard Signing with section (NetworkField picker, U59)');
assert.match(componentsCopy, /["']components\.confirmActionModal\.signingWith["']:\s*["']Signing with["']/, 'the standard source section keeps its English title');
assert.match(formSrc, /<FromSection[\s\S]*onOpenPicker=/, 'uses the own-address field of the standard source section');
assert.match(formSrc, /<OwnAddressPickerScreen/, 'opens the own-address picker');
assert.match(formSrc, /<Textarea/, 'uses the kit message textarea');
assert.match(
    formSrc,
    /!signerReady[\s\S]*type="password"[\s\S]*label=\{t\(["']common\.password["'][^)]*\)\}/,
    'the form asks for a password only when the signer is not ready',
);
assert.match(commonCopy, /["']common\.password["']:\s*["']Password["']/,
    'the conditional password field keeps its English label');
assert.match(formSrc, /CopyButton/, 'has copy-signature affordance');
assert.match(
    formSrc,
    /The signature appears here after you sign\./,
    'shows the empty signature box before signing',
);
assert.match(
    formSrc,
    /InvalidPasswordError[\s\S]*Incorrect password/,
    'maps InvalidPasswordError to user-friendly copy',
);
assert.doesNotMatch(formSrc, /MessageConfirmScreen|isConfirmOpenPhase/, 'does not open an approval page');

// --- host handler -----------------------------------------------------

assert.match(hostSrc, /signMessageFlow/, 'host destructures signMessageFlow from flows');
assert.match(
    hostSrc,
    /host\.register\('auth\.signMessage'/,
    'host registers auth.signMessage',
);
assert.match(
    hostSrc,
    /address\.source === 'hd'/,
    'host distinguishes HD vs imported addresses',
);
assert.match(
    hostSrc,
    /path: isHd \? address\.derivationPath : undefined/,
    'host routes HD addresses via path',
);
assert.match(
    hostSrc,
    /addressId: isHd \? undefined : addressId/,
    'host routes imported addresses via addressId',
);

// --- messaging wrappers -----------------------------------------------

for (const [src, name] of [
    [webMessagingSrc, 'web'],
    [popupMessagingSrc, 'popup'],
]) {
    assert.match(
        src,
        /export function signMessageRequest/,
        `${name} messaging exports signMessageRequest`,
    );
    assert.match(
        src,
        /sendMessage\('auth\.signMessage'/,
        `${name} messaging dispatches auth.signMessage`,
    );
}

// --- App wiring -------------------------------------------------------

// All three shells, not two. The desktop renderer had the route and the
// Home button since v0.238.0 but never armed the Actions-menu handler, and
// this loop covering only [web, popup] is why no run could say so.
for (const [src, name] of [
    [webAppSrc, 'web'],
    [popupAppSrc, 'popup'],
    [desktopAppSrc, 'desktop'],
]) {
    assert.match(
        src,
        /import \{ SignMessageForm \}|const SignMessageForm = lazyRoute\(\(\) => import\('@xchain-wallet\/core\/shared\/routes\/SignMessageForm\.jsx'\)/,
        `${name} App imports SignMessageForm`,
    );
    assert.match(
        src,
        /unlockedView === 'sign-message'/,
        `${name} App has sign-message branch`,
    );
    assert.match(
        src,
        /onSignMessage: \(\) => setUnlockedView\('sign-message'\)/,
        `${name} App passes onSignMessage to ActionsMenu`,
    );
    assert.ok(
        surfacesEntry(src, 'sign-message', 'Sign message'),
        `${name} App buildActionEntries lists Sign message entry`,
    );
}

console.log('sign-message smoke OK');
