// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// Every form that offers the fee choice reads the servers' answer for the
// chain it signs on, and passes the hook's flag on as it is: `flag || undefined`
// would turn a stated XCHAIN choice into the chain's default.

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHARED = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'core', 'src', 'shared');
// The batch composer always pays in coin where coin is the default.
const NO_CHOICE = new Set(['BatchComposerForm.jsx']);

const forms = ['components', 'routes'].flatMap((dir) => readdirSync(join(SHARED, dir))
    .filter((file) => file.endsWith('.jsx') && !NO_CHOICE.has(file))
    .map((file) => ({ file, src: readFileSync(join(SHARED, dir, file), 'utf8') })))
    .filter(({ src }) => /\buseNativeFee\(/.test(src));

describe('forms that offer the fee choice', () => {
    it('finds them', () => expect(forms.length).toBeGreaterThan(18));

    it.each(forms.map(({ file, src }) => [file, src]))('%s reads the servers and keeps the choice', (_file, src) => {
        const calls = src.match(/\buseNativeFee\([^)]*\)/g);
        for (const call of calls) expect(call).toMatch(/\{ messaging, chainId(: \w+)? \}/);
        expect(src).not.toMatch(/payFeeInNativeCoin: (payFeeInNativeCoin|nativeFee\.flag|nativeFeeFlag) \|\| undefined/);
        expect(src).not.toMatch(/\.flag \? \{ payFeeInNativeCoin: true \}/);
    });
});
