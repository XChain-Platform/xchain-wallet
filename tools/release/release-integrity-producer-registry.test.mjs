// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    UPDATE_CHANNELS,
    UPDATE_HOSTS,
    publishedUpdateTargetMatches,
} from '../../packages/core/src/shared/releaseFeed.js';
import { buildReleaseJson } from './releases-json.mjs';

const VERSION = '1.2.3';

function hostileUrl(channel) {
    return `https://${UPDATE_HOSTS[channel][0]}/attacker-selected-listing`;
}

function producerFiles(channel) {
    const root = mkdtempSync(path.join(tmpdir(), 'release-producer-guard-'));
    const input = path.join(root, 'input.json');
    const out = path.join(root, 'releases.json');
    writeFileSync(input, `${JSON.stringify({
        latest: VERSION,
        channels: { [channel]: { version: VERSION, url: hostileUrl(channel) } },
    })}\n`);
    return { input, out };
}

const guardedChannels = [];
for (const channel of UPDATE_CHANNELS) {
    if (!publishedUpdateTargetMatches(channel, VERSION, hostileUrl(channel))) {
        guardedChannels.push(channel);
    }
}

test('the producer registry includes at least one pinned update channel', () => {
    assert.ok(guardedChannels.length > 0);
    assert.ok(guardedChannels.length < UPDATE_CHANNELS.length);
});

for (const channel of guardedChannels) {
    test(`release producer refuses an unpinned ${channel} destination`, async () => {
        const files = producerFiles(channel);
        await assert.rejects(
            buildReleaseJson(files),
            new RegExp(`${channel}.*pinned update target`, 'i'),
        );
    });
}
