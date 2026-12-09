// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { candidateFromPicked } from '../contactsPicker.js';
import { planContactImport } from './contactImportPlan.js';

export async function planPickedContact(existing, pick) {
    let picked;
    try {
        picked = await pick();
    } catch (error) {
        if (error?.code === 'UNREADABLE') return { status: 'unreadable' };
        throw error;
    }
    if (picked == null) return { status: 'cancelled' };
    return {
        status: 'review',
        plan: planContactImport(
            Array.isArray(existing) ? existing : [],
            [candidateFromPicked(picked)],
        ),
        refused: 0,
    };
}
