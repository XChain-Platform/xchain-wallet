// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SOURCE = readFileSync(
    new URL('../../../../packages/core/src/shared/hooks/useConfirmAction.js', import.meta.url),
    'utf8',
);

describe('useConfirmAction native fee safety wiring', () => {
    it('selects the action limit from the local chain id before judging the remote requote', () => {
        const limit = SOURCE.indexOf(
            'nativeFeeSafetyLimitForChain(args.chainId, built.actionString, fresh)',
        );
        const comparison = SOURCE.indexOf(
            'compareNativeFeeQuote({ composed: built.quote, fresh, safetyLimitSats })',
        );
        expect(limit).toBeGreaterThan(0);
        expect(comparison).toBeGreaterThan(limit);
    });
});
