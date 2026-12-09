// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    clearImportPlan,
    setImportPlan,
    takeImportPlan,
} from '../../../../packages/core/src/shared/utils/contactImportSession.js';

afterEach(() => {
    clearImportPlan();
    vi.restoreAllMocks();
});

describe('contact import session', () => {
    it('starts with nothing held', () => {
        expect(takeImportPlan()).toBeNull();
    });

    it('answers the held plan on repeated takes', () => {
        const plan = [{ status: 'New' }];
        const held = { plan, refused: 2 };
        setImportPlan(held);

        const firstTake = takeImportPlan();
        expect(firstTake).toEqual(held);
        expect(firstTake.plan).toBe(plan);
        expect(takeImportPlan()).toBe(firstTake);
    });

    it('replaces the held plan on a second set', () => {
        setImportPlan({ plan: [{ status: 'New' }], refused: 1 });
        const replacement = { plan: [{ status: 'Merge' }], refused: 3 };

        setImportPlan(replacement);

        expect(takeImportPlan()).toEqual(replacement);
    });

    it('clears the held plan explicitly and for a null plan', () => {
        setImportPlan({ plan: [], refused: 0 });
        clearImportPlan();
        expect(takeImportPlan()).toBeNull();

        setImportPlan({ plan: [], refused: 0 });
        setImportPlan({ plan: null, refused: 4 });
        expect(takeImportPlan()).toBeNull();

        setImportPlan({ plan: [], refused: 0 });
        setImportPlan({ plan: 'invalid', refused: 4 });
        expect(takeImportPlan()).toBeNull();
    });

    it.each([
        [-1, 0],
        ['x', 0],
        [undefined, 0],
        [3, 3],
    ])('normalizes refused value %s to %s', (refused, expected) => {
        setImportPlan({ plan: [], refused });
        expect(takeImportPlan()).toEqual({ plan: [], refused: expected });
    });

    it('does not write browser storage', () => {
        const localSetItem = vi.spyOn(localStorage, 'setItem');
        const sessionSetItem = vi.spyOn(sessionStorage, 'setItem');

        setImportPlan({ plan: [{ status: 'New' }], refused: 0 });
        takeImportPlan();
        clearImportPlan();

        expect(localSetItem).not.toHaveBeenCalled();
        expect(sessionSetItem).not.toHaveBeenCalled();
    });
});
