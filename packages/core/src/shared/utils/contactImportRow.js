// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

export function importRowAddedCount(row) {
    const added = row?.added;
    if (!added) return 0;
    return added.phones
        + added.emails
        + added.postalAddresses
        + Number(added.website === true)
        + Number(added.birthday === true)
        + Number(added.notes === true);
}

export function importRowChoices(row) {
    if (!row?.target) return [];
    return row.canKeepBoth ? ['merge', 'new'] : ['merge'];
}

export function withImportRowChange(plan, index, change) {
    const row = Number.isInteger(index) && index >= 0 ? plan?.[index] : undefined;
    if (!row || typeof change !== 'object' || change === null) return plan;

    const keys = Reflect.ownKeys(change);
    if (keys.length !== 1) return plan;
    const [key] = keys;
    if (key === 'include' && typeof change.include !== 'boolean') return plan;
    if (key === 'choice' && !importRowChoices(row).includes(change.choice)) return plan;
    if (key !== 'include' && key !== 'choice') return plan;

    const next = plan.slice();
    next[index] = { ...row, [key]: change[key] };
    return next;
}
