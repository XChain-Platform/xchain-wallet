// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const count = (value) => Number.isInteger(value) && value >= 0 ? value : 0;

export function importPlanSummary(plan) {
    const summary = { found: 0, added: 0, merged: 0, saved: 0, kept: 0, dropped: 0 };
    if (!Array.isArray(plan)) return summary;
    summary.found = plan.length;
    for (const row of plan) {
        summary.added += row?.status === 'New' ? 1 : 0;
        summary.merged += row?.status === 'Merge' ? 1 : 0;
        summary.saved += row?.status === 'Duplicate' ? 1 : 0;
        summary.kept += count(row?.kept);
        summary.dropped += count(row?.dropped);
    }
    return summary;
}

export function importSaveCounts(result, { photosDropped = 0 } = {}) {
    return {
        imported: Array.isArray(result?.saved) ? result.saved.length : 0,
        failed: Array.isArray(result?.failures) ? result.failures.length : 0,
        dropped: count(photosDropped),
    };
}
