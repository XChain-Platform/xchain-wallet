// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import * as pollDisplay from '../../../packages/core/src/shared/routes/pollDisplay.js';

const VOTER = 'bc1qrevoterrevoterrevoterrevoterrevoter0';
const OTHER = 'bc1qotherotherotherotherotherotherother0';

// Two ballots from one voter, newest first as the explorer lists them.
const REVOTE = Object.freeze([
    Object.freeze({ action_index: '665', choice: 1, source: VOTER, status: 'valid' }),
    Object.freeze({ action_index: '664', choice: 2, source: VOTER, status: 'valid' }),
]);

describe('currentBallotRows', () => {
    it('keeps only the latest ballot of a voter who voted again', () => {
        expect(typeof pollDisplay.currentBallotRows).toBe('function');
        expect(pollDisplay.currentBallotRows(REVOTE)).toEqual([REVOTE[0]]);
    });

    it('keeps every row of a multi-choice ballot and each voter apart', () => {
        const rows = [
            { action_index: '700', choice: 0, source: VOTER, status: 'valid' },
            { action_index: '700', choice: 2, source: VOTER, status: 'valid' },
            { action_index: '650', choice: 1, source: VOTER, status: 'valid' },
            { action_index: '690', choice: 1, source: OTHER, status: 'valid' },
        ];
        expect(pollDisplay.currentBallotRows(rows).map((row) => `${row.source}:${row.action_index}:${row.choice}`))
            .toEqual([`${VOTER}:700:0`, `${VOTER}:700:2`, `${OTHER}:690:1`]);
    });

    it('lets an invalid later ballot leave the earlier valid one standing', () => {
        const rows = [
            { action_index: '900', choice: 0, source: VOTER, status: 'invalid: poll closed' },
            { action_index: '800', choice: 1, source: VOTER, status: 'valid' },
        ];
        expect(pollDisplay.currentBallotRows(rows)).toEqual([rows[1]]);
    });

    it('compares action indexes past the safe integer range exactly', () => {
        const rows = [
            { action_index: '9007199254740993', choice: 0, source: VOTER },
            { action_index: '9007199254740992', choice: 1, source: VOTER },
        ];
        expect(pollDisplay.currentBallotRows(rows)).toEqual([rows[0]]);
    });

    it('reads a missing list as no ballots', () => {
        expect(pollDisplay.currentBallotRows(null)).toEqual([]);
    });
});
