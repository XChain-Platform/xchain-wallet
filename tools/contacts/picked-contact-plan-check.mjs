// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFile } from 'node:fs/promises';

import { candidateFromPicked } from '../../packages/core/src/shared/contactsPicker.js';
import { planContactImport } from '../../packages/core/src/shared/utils/contactImportPlan.js';

function check(condition, name) {
    if (condition) return;
    console.error(`picked contact ios plan: FAIL: ${name}`);
    process.exit(1);
}

const input = process.argv[2];
check(input, 'JSON file argument');

let picked;
try {
    picked = JSON.parse(await readFile(input, 'utf8'));
} catch {
    check(false, 'JSON file read');
}

const candidate = candidateFromPicked(picked);
check(candidate.name === 'Ada Lovelace', 'name');
check(
    JSON.stringify(candidate.phones) === JSON.stringify([{ label: 'mobile', value: '+1 202 555 0100' }]),
    'phone',
);
check(
    JSON.stringify(candidate.emails) === JSON.stringify([{ label: 'work', value: 'ada@example.com' }]),
    'email',
);
check(candidate.postalAddresses.length === 2, 'postal address count');
check(
    candidate.postalAddresses[0].label === 'home'
        && candidate.postalAddresses[0].street === '1 Main St'
        && candidate.postalAddresses[0].locality === 'Town'
        && candidate.postalAddresses[0].countryCode === 'US',
    'home postal address',
);
check(
    candidate.postalAddresses[1].label === 'shipping'
        && candidate.postalAddresses[1].street === '2 Dock Rd'
        && candidate.postalAddresses[1].locality === 'Port'
        && candidate.postalAddresses[1].countryCode === 'CA',
    'shipping postal address',
);
check(candidate.website === 'https://example.com', 'website');
check(candidate.birthday === '--04-12', 'birthday');
check(candidate.dropped === 0, 'dropped count');

const plan = planContactImport([], [candidate]);
check(plan.length === 1, 'plan row count');
check(plan[0].status === 'New', 'plan status');
check(plan[0].include === true, 'plan include');
check(plan[0].added.phones === 1, 'plan phones added');
check(plan[0].added.emails === 1, 'plan emails added');
check(plan[0].added.postalAddresses === 2, 'plan postal addresses added');
check(plan[0].added.website === true, 'plan website added');
check(plan[0].added.birthday === true, 'plan birthday added');

console.log('picked contact ios plan: PASS');
