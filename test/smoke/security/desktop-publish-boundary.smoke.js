// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Desktop package builds disable the builder's implicit CI publishing once,
// at the package-script boundary every workflow and local caller shares.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const executableLines = (text) => text.split('\n')
    .filter((line) => !/^\s*#/.test(line) && !line.includes('echo'));

const desktopPkg = JSON.parse(read('packages/desktop/package.json'));
const workflowLines = executableLines(read('.github/workflows/release.yml'));
const buildLines = executableLines(read('packages/desktop/scripts/build.sh'));

for (const script of ['dist', 'dist:unpacked']) {
    assert.match(desktopPkg.scripts[script], /electron-builder\b.*--publish never(?:\s|$)/,
        `packages/desktop script '${script}' must disable implicit CI publishing; `
        + 'a package target can otherwise select an edge-channel publisher');
}

const callerPublishFlag = [...workflowLines, ...buildLines]
    .find((line) => /--publish\b/.test(line));
assert.ok(!callerPublishFlag,
    `desktop dist callers must inherit one --publish setting from package.json: ${callerPublishFlag}`);

const publishCommand = [...workflowLines, ...buildLines]
    .find((line) => /snapcraft\s+(?:upload|push|release)\b/i.test(line));
assert.ok(!publishCommand, `desktop build automation must not publish packages: ${publishCommand}`);

const desktopBuilderLines = workflowLines
    .filter((line) => /(?:^|[\s;&|])electron-builder(?:\s|$)/.test(line)
        || /pnpm -C packages\/desktop dist\b/.test(line));
assert.ok(desktopBuilderLines.length > 0, 'release.yml must keep desktop package build calls');
for (const line of desktopBuilderLines) {
    assert.match(line, /pnpm -C packages\/desktop dist\b/,
        `release.yml bypasses the package script that disables publishing: ${line.trim()}`);
}

console.log('desktop publish boundary smoke: ok');
