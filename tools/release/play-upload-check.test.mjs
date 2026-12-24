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
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { checkProvenance } from './cws-upload.mjs';
import { main } from './play-upload-check.mjs';

const phone = 'xchain-wallet-android-v9.8.7.aab';
const wear = 'xchain-wallet-wear-v9.8.7.aab';
const fingerprint = 'A'.repeat(40);
const args = (dir, manifest = join(dir, 'RELEASE_HASHES.txt'), tag = 'v9.8.7') => (
    [dir, '--tag', tag, '--manifest', manifest]
);

async function staged(t, { provenance = 'tag:  v9.8.7\nrehearsal:  no\n', files = {} } = {}) {
    const dir = await mkdtemp(join(tmpdir(), 'play-upload-check-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    if (provenance !== null) {
        await mkdir(join(dir, 'records'));
        await writeFile(join(dir, 'records', 'PROVENANCE.txt'), provenance);
    }
    for (const [name, contents] of Object.entries(files)) await writeFile(join(dir, name), contents);
    return dir;
}

async function run(argv) {
    let stdout = '';
    let stderr = '';
    const code = await main(argv, {
        verifyArtifact: async ({ zipPath, manifestPath, tag, allowUnsigned }) => {
            assert.equal(manifestPath, argv[4]);
            assert.equal(tag, 'v9.8.7');
            assert.equal(allowUnsigned, false);
            const bytes = await readFile(zipPath);
            return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
        },
        stdout: { write: (text) => { stdout += text; } },
        stderr: { write: (text) => { stderr += text; } },
    });
    return { code, stdout, stderr };
}

async function sha256(path) {
    return createHash('sha256').update(await readFile(path)).digest('hex');
}

test('prints exactly the phone and Wear bundles in that order with their hashes', async (t) => {
    const dir = await staged(t, { files: { [phone]: 'phone', [wear]: 'wear', 'xchain-wallet-v9.8.7.apk': 'apk' } });
    const result = await run(args(dir));
    assert.deepEqual(result, {
        code: 0,
        stdout: `upload ${phone} 5 sha256:${await sha256(join(dir, phone))}\n`
            + `upload ${wear} 4 sha256:${await sha256(join(dir, wear))}\n`,
        stderr: '',
    });
});

test('marks a bundle above the Chrome tool cap for dragging', async (t) => {
    const dir = await staged(t, { files: { [phone]: 'phone', [wear]: '' } });
    await truncate(join(dir, wear), 10_000_001);
    const result = await run(args(dir));
    assert.equal(result.code, 0);
    assert.match(result.stdout, new RegExp(`^upload ${phone} 5 sha256:[a-f0-9]{64}\\ndrag ${wear} 10000001 sha256:[a-f0-9]{64}\\n$`));
    assert.equal(result.stderr, '');
});

for (const [label, options, named] of [
    ['rehearsal', { provenance: 'tag:  v9.8.7\nrehearsal:  yes\n', files: { [phone]: '', [wear]: '' } }, 'rehearsal'],
    ['missing record', { provenance: null, files: { [phone]: '', [wear]: '' } }, 'PROVENANCE.txt'],
    ['missing Wear bundle', { files: { [phone]: '' } }, wear],
]) {
    test(`${label} prints exactly one problem`, async (t) => {
        const dir = await staged(t, options);
        const result = await run(args(dir));
        assert.equal(result.code, 1);
        assert.equal(result.stdout.trim().split('\n').length, 1);
        assert.match(result.stdout, new RegExp(`^problem: .*${named.replace('.', '\\.')}.*\\n$`));
        assert.equal(result.stderr, '');
    });
}

for (const [label, files, named] of [
    ['wrong Wear version', { [phone]: '', 'xchain-wallet-wear-v9.8.6.aab': '' }, 'xchain-wallet-wear-v9.8.6.aab'],
    ['stray bundle', { [phone]: '', [wear]: '', 'extra.aab': '' }, 'extra.aab'],
]) {
    test(`${label} is refused by name`, async (t) => {
        const dir = await staged(t, { files });
        const result = await run(args(dir));
        assert.equal(result.code, 1);
        assert.match(result.stdout, new RegExp(`^problem: .*${named.replaceAll('.', '\\.')}.*$`, 'm'));
        assert.equal(result.stderr, '');
    });
}

test('--help and -h print usage to stdout, exit 0 and read nothing', async () => {
    for (const flag of ['--help', '-h']) {
        let reads = 0;
        const result = { stdout: '', stderr: '' };
        const code = await main([flag], {
            readDir: async () => { reads += 1; return []; },
            stdout: { write: (text) => { result.stdout += text; } },
            stderr: { write: (text) => { result.stderr += text; } },
        });
        assert.equal(code, 0);
        assert.equal(reads, 0);
        assert.match(result.stdout, /^Usage: node tools\/release\/play-upload-check\.mjs <staged dir> --tag <vX\.Y\.Z> --manifest <path>\n\n/);
        assert.match(result.stdout, /PROVENANCE\.txt/);
        assert.equal(result.stderr, '');
    }
});

test('invalid argument shapes print usage and read nothing', async () => {
    for (const argv of [[], ['one', 'two'], ['--lane'], ['/stage', '--tag', 'v1.2.3']]) {
        let reads = 0;
        let stderr = '';
        const code = await main(argv, {
            readDir: async () => { reads += 1; return []; },
            stderr: { write: (text) => { stderr += text; } },
        });
        assert.equal(code, 2);
        assert.equal(reads, 0);
        assert.equal(stderr, 'Usage: node tools/release/play-upload-check.mjs <staged dir> --tag <vX.Y.Z> --manifest <path>\n');
    }
});

test('provenance refusal fails the check after reading no second artifact copy', async (t) => {
    const dir = await staged(t, { files: { [phone]: 'phone', [wear]: 'wear' } });
    let verified = 0;
    let stdout = '';
    const code = await main(args(dir), {
        verifyArtifact: async () => {
            verified += 1;
            throw Object.assign(new Error('signature did not verify'), { code: 1 });
        },
        stdout: { write: (text) => { stdout += text; } },
    });
    assert.equal(code, 1);
    assert.equal(verified, 2);
    assert.match(stdout, /^problem: signature did not verify\n$/);
});

function signedStatus(signer = fingerprint) {
    return `[GNUPG:] GOODSIG ${signer.slice(-16)} Release\n`
        + `[GNUPG:] VALIDSIG ${signer} 2026-12-23 0 4 0 1 10 00 ${signer}\n`;
}

async function realGateFixture(t, {
    manifestTag = 'v9.8.7', gate = 'enforced', rows = 'both', phoneBytes = 'phone',
} = {}) {
    const dir = await staged(t, { files: { [phone]: phoneBytes, [wear]: 'wear' } });
    const manifest = join(dir, 'RELEASE_HASHES.txt');
    const phoneHash = createHash('sha256').update(phoneBytes).digest('hex');
    const wearHash = createHash('sha256').update('wear').digest('hex');
    const listed = rows === 'none' ? '' : `${phoneHash}  ${phone}\n${rows === 'both' ? `${wearHash}  ${wear}\n` : ''}`;
    await writeFile(manifest, `# tag: ${manifestTag}\n${gate === null ? '' : `# dev-mock-gate: ${gate}\n`}${listed}`);
    await writeFile(`${manifest}.asc`, 'detached signature');
    return { dir, manifest };
}

function realVerifier({ status = signedStatus(), reads = [] } = {}) {
    return (options) => checkProvenance({
        ...options,
        readFileImpl: async (path, encoding) => {
            if (String(path).endsWith('release-key-pin.json')) {
                return JSON.stringify({ fingerprint });
            }
            if (!encoding && String(path).endsWith('.aab')) reads.push(String(path));
            return readFile(path, encoding);
        },
        runImpl: () => ({ stdout: status }),
    });
}

test('the real signed provenance gate accepts both caller-anchored bundles and reads each once', async (t) => {
    const { dir, manifest } = await realGateFixture(t);
    const reads = [];
    const result = await main(args(dir, manifest), {
        verifyArtifact: realVerifier({ reads }),
        stdout: { write() {} },
        stderr: { write() {} },
    });
    assert.equal(result, 0);
    assert.deepEqual(reads.sort(), [join(dir, phone), join(dir, wear)].sort());
});

for (const [label, fixture, verifier, match] of [
    ['wrong signer', {}, { status: signedStatus('B'.repeat(40)) }, /WRONG KEY/],
    ['wrong signed tag', { manifestTag: 'v9.8.6' }, {}, /describes v9\.8\.6/],
    ['missing dev-mock gate', { gate: null }, {}, /dev-mock gate/],
    ['absent manifest row', { rows: 'phone' }, {}, /is not listed/],
    ['artifact hash mismatch', { phoneBytes: 'changed' }, {}, /does not match the hash/],
]) {
    test(`the real provenance gate refuses ${label}`, async (t) => {
        const options = { ...fixture };
        const { dir, manifest } = await realGateFixture(t, options);
        if (label === 'artifact hash mismatch') {
            const good = createHash('sha256').update('phone').digest('hex');
            const text = await readFile(manifest, 'utf8');
            await writeFile(manifest, text.replace(/^[0-9a-f]{64}(?=\s+xchain-wallet-android)/m, good));
        }
        let stdout = '';
        const code = await main(args(dir, manifest), {
            verifyArtifact: realVerifier(verifier),
            stdout: { write: (text) => { stdout += text; } },
            stderr: { write() {} },
        });
        assert.equal(code, 1);
        assert.match(stdout, match);
    });
}

test('a caller tag that differs from PROVENANCE is refused before signature verification', async (t) => {
    const oldPhone = 'xchain-wallet-android-v9.8.6.aab';
    const oldWear = 'xchain-wallet-wear-v9.8.6.aab';
    const dir = await staged(t, {
        provenance: 'tag: v9.8.6\nrehearsal: no\n',
        files: { [oldPhone]: 'phone', [oldWear]: 'wear' },
    });
    let verified = 0;
    let stdout = '';
    const code = await main(args(dir), {
        verifyArtifact: async ({ zipPath }) => {
            verified += 1;
            const bytes = await readFile(zipPath);
            return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
        },
        stdout: { write: (text) => { stdout += text; } },
    });
    assert.equal(code, 1);
    assert.equal(verified, 0);
    assert.match(stdout, /describes v9\.8\.6, not v9\.8\.7/);
});

test('the real provenance gate refuses a missing caller-supplied manifest', async (t) => {
    const dir = await staged(t, { files: { [phone]: 'phone', [wear]: 'wear' } });
    let stdout = '';
    const missing = join(dir, 'external-manifest.txt');
    const code = await main(args(dir, missing), {
        verifyArtifact: realVerifier(),
        stdout: { write: (text) => { stdout += text; } },
        stderr: { write() {} },
    });
    assert.equal(code, 1);
    assert.match(stdout, /no release manifest/);
});
