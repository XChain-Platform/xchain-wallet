// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Large Send public source comments', () => {
    it('explains the mempool reconvergence wait without deployment narrative', () => {
        const source = readFileSync('packages/core/src/flows/largeMultiSend/runJob.js', 'utf8');
        const waitComment = source.match(
            /\/\/ A tracker refresh[\s\S]*?export const MEMPOOL_RECONVERGENCE_WAIT_MS/,
        )?.[0] ?? '';

        expect(waitComment).toContain('tracker refresh');
        expect(waitComment).not.toMatch(/production/i);
    });
});
