// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('packages/core/src/shared/routes/ActionDetailView.jsx', 'utf8');

describe('ActionDetail replacement eligibility', () => {
    it('gates speed up and cancel independently', () => {
        expect(source).toContain('const speedUpOffered = rbf.canSpeedUp && !confirmed && !failure;');
        expect(source).toContain('const cancelOffered = rbf.canCancel && !confirmed && !failure;');
        expect(source).not.toContain('const replaceOffered = rbf.available');
    });
});
