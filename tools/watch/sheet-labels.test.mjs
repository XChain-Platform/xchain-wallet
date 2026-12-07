// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    catalogStrings,
    missingLabels,
    sheetLabels,
} from './sheet-labels.mjs';

test('accepts an exact label match', () => {
    assert.deepEqual(missingLabels('Tap **Send Test Alert**', [
        "'watch.sendTestAlert': 'Send Test Alert'",
    ]), []);
});

test('keeps case significant', () => {
    assert.deepEqual(missingLabels('Tap **Send test alert**', [
        "'watch.sendTestAlert': 'Send Test Alert'",
    ]), ['Send test alert']);
});

test('decodes escaped quotes in catalog strings', () => {
    assert.equal(catalogStrings([String.raw`'Don\'t send'`]).has("Don't send"), true);
});

test('ignores labels below the not-confirmed heading', () => {
    const markdown = '**Shown**\n\n## Not confirmed in code\n\n**Future**\n';
    assert.deepEqual(sheetLabels(markdown), ['Shown']);
});

test('accepts a value from a JSON catalog', () => {
    assert.deepEqual(missingLabels('Read **Updated just now**', [
        '{"updated":"Updated just now"}',
    ]), []);
});
