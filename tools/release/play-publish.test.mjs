// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';

import { main } from './play-publish.mjs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = { client_email: 'svc@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const P = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/io.xchain.wallet.android';
const U = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/io.xchain.wallet.android';

const reply = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });

function harness({ tracks, bundles = [], uploadCodes = ['500', '501'], wearFractionRejected = false } = {}) {
    const calls = [];
    let up = 0;
    const fetch = async (url, init = {}) => {
        const method = init.method ?? 'GET';
        const body = typeof init.body === 'string' && init.headers?.['content-type'] === 'application/json' ? JSON.parse(init.body) : init.body;
        calls.push({ method, url, body });
        if (url === 'https://oauth2.googleapis.com/token') return reply(200, { access_token: 'tok' });
        if (method === 'POST' && url === `${P}/edits`) return reply(200, { id: 'E1' });
        if (method === 'GET' && url === `${P}/edits/E1/tracks`) return reply(200, { tracks });
        if (method === 'GET' && url === `${P}/edits/E1/bundles`) return reply(200, { bundles: bundles.map((versionCode) => ({ versionCode })) });
        if (method === 'POST' && url.startsWith(`${U}/edits/E1/bundles`)) return reply(200, { versionCode: Number(uploadCodes[up++]) });
        if (method === 'PUT' && url === `${P}/edits/E1/tracks/wear:production` && wearFractionRejected && body.releases[0].status === 'inProgress') {
            return reply(400, { error: { message: 'userFraction not supported' } });
        }
        return reply(200, {});
    };
    const out = []; const err = [];
    const io = {
        fetch,
        readKey: async () => KEY,
        check: async () => ({
            code: 0,
            lines: [],
            tag: 'v0.344.0',
            uploads: [
                { name: 'xchain-wallet-android-v0.344.0.aab', bytes: Buffer.from('phone-aab') },
                { name: 'xchain-wallet-wear-v0.344.0.aab', bytes: Buffer.from('wear-aab') },
            ],
        }),
        stdout: { write: (s) => out.push(s) },
        stderr: { write: (s) => err.push(s) },
    };
    return { calls, io, out, err };
}

const existing = () => [
    { track: 'production', releases: [{ name: '0.343.1', status: 'completed', versionCodes: ['400'] }] },
    { track: 'wear:production', releases: [{ name: '0.343.1', status: 'completed', versionCodes: ['401'] }] },
];
const rolling = () => [
    { track: 'production', releases: [{ name: '0.344.0', status: 'inProgress', userFraction: 0.2, versionCodes: ['500'] }] },
    { track: 'wear:production', releases: [{ name: '0.344.0', status: 'inProgress', userFraction: 0.2, versionCodes: ['501'] }] },
];
const rel = (extra = []) => [
    'release', '--dir', '/x', '--name', '0.344.0', '--tag', 'v0.344.0',
    '--manifest', '/release/RELEASE_HASHES.txt', '--fraction', '0.2', ...extra,
];
const puts = (calls) => calls.filter((c) => c.method === 'PUT');
const has = (calls, suffix) => calls.some((c) => c.url.endsWith(suffix));

test('status prints every release and deletes the edit', async () => {
    const h = harness({ tracks: existing() });
    assert.equal(await main(['status'], h.io), 0);
    assert.match(h.out.join(''), /production \| 0\.343\.1 \| completed \| codes 400 \| frac -/);
    assert.ok(h.calls.some((c) => c.method === 'DELETE' && c.url === `${P}/edits/E1`));
    assert.ok(!has(h.calls, ':commit'));
    assert.ok(!h.out.join('').includes('tok'));
});

test('release dry-run uploads and validates but never commits', async () => {
    const h = harness({ tracks: existing() });
    assert.equal(await main(rel(['--dry-run']), h.io), 0);
    assert.ok(has(h.calls, ':validate'));
    assert.ok(!has(h.calls, ':commit'));
    assert.ok(h.calls.some((c) => c.method === 'DELETE'));
});

test('release commits both tracks with staged payloads', async () => {
    const h = harness({ tracks: existing() });
    assert.equal(await main(rel(), h.io), 0);
    const [phone, wear] = puts(h.calls);
    assert.deepEqual(phone.body, { track: 'production', releases: [{ name: '0.344.0', status: 'inProgress', userFraction: 0.2, versionCodes: ['500'] }] });
    assert.deepEqual(wear.body, { track: 'wear:production', releases: [{ name: '0.344.0', status: 'inProgress', userFraction: 0.2, versionCodes: ['501'] }] });
    assert.ok(has(h.calls, ':commit'));
    assert.ok(!h.calls.some((c) => c.method === 'DELETE'));
    const uploads = h.calls.filter((c) => c.method === 'POST' && c.url.startsWith(`${U}/edits/E1/bundles`));
    assert.deepEqual(uploads.map((call) => call.body), [Buffer.from('phone-aab'), Buffer.from('wear-aab')]);
});

test('release passes the external tag and manifest to the staged gate', async () => {
    const h = harness({ tracks: existing() });
    let received;
    const original = h.io.check;
    h.io.check = async (dir, options) => { received = { dir, options }; return original(); };
    assert.equal(await main(rel(['--dry-run']), h.io), 0);
    assert.deepEqual(received, {
        dir: '/x', options: { tag: 'v0.344.0', manifestPath: '/release/RELEASE_HASHES.txt' },
    });
});

test('release falls back to completed on wear when the fraction is rejected', async () => {
    const h = harness({ tracks: existing(), wearFractionRejected: true });
    assert.equal(await main(rel(), h.io), 0);
    const wear = puts(h.calls).filter((c) => c.url.endsWith('wear:production')).pop();
    assert.deepEqual(wear.body.releases, [{ name: '0.344.0', status: 'completed', versionCodes: ['501'] }]);
    assert.match(h.out.join(''), /falling back to completed for wear only/);
    assert.ok(has(h.calls, ':commit'));
});

test('release refuses a versionCode already on Play and commits nothing', async () => {
    const h = harness({ tracks: existing(), uploadCodes: ['400', '501'] });
    assert.equal(await main(rel(), h.io), 1);
    assert.match(h.err.join(''), /versionCode 400 already exists/);
    assert.equal(puts(h.calls).length, 0);
    assert.ok(!has(h.calls, ':commit'));
    assert.ok(h.calls.some((c) => c.method === 'DELETE'));
});

test('release refuses when staged validation fails', async () => {
    const h = harness({ tracks: existing() });
    h.io.check = async () => ({ code: 1, lines: ['problem: records/PROVENANCE.txt is missing'] });
    assert.equal(await main(rel(), h.io), 1);
    assert.match(h.err.join(''), /failed play-upload-check/);
    assert.ok(!h.calls.some((c) => c.url === `${P}/edits`));
});

test('release refuses a verified set for another tag before opening an edit', async () => {
    const h = harness({ tracks: existing() });
    h.io.check = async () => ({ code: 0, lines: [], tag: 'v0.343.1', uploads: [] });
    assert.equal(await main(rel(), h.io), 1);
    assert.match(h.err.join(''), /does not match v0\.344\.0/);
    assert.ok(!h.calls.some((call) => call.url === `${P}/edits`));
});

test('raise changes the fraction on both tracks', async () => {
    const h = harness({ tracks: rolling() });
    assert.equal(await main(['raise', '--name', '0.344.0', '--fraction', '0.5'], h.io), 0);
    for (const p of puts(h.calls)) assert.equal(p.body.releases[0].userFraction, 0.5);
    assert.equal(puts(h.calls).length, 2);
    assert.ok(has(h.calls, ':commit'));
});

test('complete sets completed and drops the fraction on both tracks', async () => {
    const h = harness({ tracks: rolling() });
    assert.equal(await main(['complete', '--name', '0.344.0'], h.io), 0);
    for (const p of puts(h.calls)) {
        assert.equal(p.body.releases[0].status, 'completed');
        assert.ok(!('userFraction' in p.body.releases[0]));
    }
    assert.ok(has(h.calls, ':commit'));
});

test('raise and complete refuse a release that is not on the track', async () => {
    for (const argv of [['raise', '--name', '0.399.0', '--fraction', '0.5'], ['complete', '--name', '0.399.0']]) {
        const h = harness({ tracks: rolling() });
        assert.equal(await main(argv, h.io), 1);
        assert.match(h.err.join(''), /is not on production/);
        assert.equal(puts(h.calls).length, 0);
        assert.ok(!has(h.calls, ':commit'));
    }
});

test('bad usage exits 2', async () => {
    const h = harness({ tracks: [] });
    assert.equal(await main(['release', '--name', '0.344.0'], h.io), 2);
    assert.equal(await main(['raise', '--name', '0.344.0', '--fraction', '1.5'], h.io), 2);
    assert.equal(await main(['release', '--dir', '/x', '--name', '0.344.0', '--tag', 'v0.343.0', '--manifest', '/m', '--fraction', '0.2'], h.io), 2);
});

for (const [label, wearTracks] of [
    ['no wear track entry', []],
    ['an empty wear track', [{ track: 'wear:production', releases: [] }]],
]) {
    test(`release completes the first wear release (${label}) and stages phone`, async () => {
        const h = harness({ tracks: [{ track: 'production', releases: [{ name: '0.343.1', status: 'completed', versionCodes: ['400'] }] }, ...wearTracks] });
        assert.equal(await main(rel(), h.io), 0);
        const all = puts(h.calls);
        const phone = all.find((c) => c.url.endsWith('/tracks/production'));
        const wear = all.filter((c) => c.url.endsWith('wear:production'));
        assert.deepEqual(phone.body.releases, [{ name: '0.344.0', status: 'inProgress', userFraction: 0.2, versionCodes: ['500'] }]);
        assert.equal(wear.length, 1);
        assert.deepEqual(wear[0].body, { track: 'wear:production', releases: [{ name: '0.344.0', status: 'completed', versionCodes: ['501'] }] });
        assert.ok(!wear.some((c) => c.body.releases.some((r) => r.status === 'inProgress' || 'userFraction' in r)));
        assert.match(h.out.join(''), /first release on the track cannot be staged/);
        assert.ok(has(h.calls, ':commit'));
    });
}

test('complete tolerates a wear release that is already completed', async () => {
    const h = harness({ tracks: [
        { track: 'production', releases: [{ name: '0.344.0', status: 'inProgress', userFraction: 0.2, versionCodes: ['500'] }] },
        { track: 'wear:production', releases: [{ name: '0.344.0', status: 'completed', versionCodes: ['501'] }] },
    ] });
    assert.equal(await main(['complete', '--name', '0.344.0'], h.io), 0);
});
