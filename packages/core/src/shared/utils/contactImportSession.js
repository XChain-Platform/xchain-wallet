// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

let importPlan = null;

export function setImportPlan({ plan, refused }) {
    if (plan === null || typeof plan !== 'object') {
        importPlan = null;
        return;
    }
    importPlan = {
        plan,
        refused: Number.isInteger(refused) && refused >= 0 ? refused : 0,
    };
}

export function takeImportPlan() {
    return importPlan;
}

export function clearImportPlan() {
    importPlan = null;
}
