// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §20 / Cluster X Step 8: BroadcastForm watcher-mode branch.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const formSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'BroadcastForm.jsx'),
    'utf8',
);
const routesMessagesSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'routes.js'),
    'utf8',
);

assert.match(formSrc, /import \{ useWalletMode \} from '\.\.\/hooks\/useWalletMode\.js';/);
assert.match(formSrc, /import \{ ResultScreen \} from '\.\.\/components\/ResultScreen\.jsx';/);
assert.match(formSrc, /const \{ isWatcherMode \} = useWalletMode\(\);/);
assert.match(
    formSrc,
    /messaging\.buildActionPsbtRequest\(\{[\s\S]+?action: 'BROADCAST'/,
);
assert.match(formSrc, /if \(!isWatcherMode && !isHwSource && \(!signerReady && password\.length === 0\)\) return;/);
assert.match(formSrc, /if \(result\?\.psbtHex && !txid\) \{[\s\S]+?<ResultScreen/);
assert.match(formSrc, /singleEncode = !isWatcherMode/);
assert.match(formSrc, /<ConfirmActionModal[\s\S]+?credentials=\{<p[^>]*>\{t\('common\.watcherBuildsUnsigned'\)\}<\/p>\}/);
assert.match(formSrc, /<FormAction[\s\S]+?<Icon\.BroadcastIcon \/>[\s\S]+?>\s*\{t\('routes\.manageToken\.broadcast', \{\}, 'Announce'\)\}\s*<\/FormAction>/);
assert.match(routesMessagesSrc, /['"]routes\.manageToken\.broadcast['"]:\s*['"]Announce['"]/);
assert.match(formSrc, /\{ VERSION: '0', MESSAGE: message \}/);
assert.doesNotMatch(formSrc, /broadcastSignedTxRequest|Signed transaction code/);
console.log('broadcast-watcher-mode smoke OK');
