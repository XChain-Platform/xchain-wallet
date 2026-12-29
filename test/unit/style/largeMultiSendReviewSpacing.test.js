// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(
    process.cwd(),
    'packages/core/src/shared/routes/LargeMultiSend.module.css',
), 'utf8');

describe('Large Send review spacing', () => {
    it('keeps the review cards eight pixels apart', () => {
        expect(css).toMatch(/\.reviewSections\s*\{[^}]*--xc-form-gap:\s*var\(--xc-space-2\)/s);
        expect(css).toMatch(/\.reviewSections\s*\{[^}]*gap:\s*var\(--xc-space-2\)/s);
    });
});
