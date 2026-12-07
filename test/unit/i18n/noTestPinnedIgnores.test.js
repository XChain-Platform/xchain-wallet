// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';

import { listTestPinnedIgnores } from '../../../tools/i18n/test-pinned-ignores.mjs';

describe('test-pinned i18n ignore markers', () => {
    it('are absent from product source outside the dictionaries', () => {
        expect(listTestPinnedIgnores()).toEqual([]);
    });
});
