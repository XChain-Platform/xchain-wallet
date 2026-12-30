// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Publish a file with the default upload method the way the desktop app does:
// Electron's main process signs and sends, and it has neither localStorage nor
// chrome.storage, so the recovery record has to be a file in the app's data.

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { COMMIT_VALUE, PRIVATE_KEY, launchDesktop } from '../../helpers/desktopTaprootPublish.js';

const NEVER = new Promise(() => {});
const UNSAVED = "Nothing was sent, because the wallet couldn't save the recovery details for this transaction. "
    + 'Check that this device has free storage space and try again, or choose another upload method if the form offers one.';

/** Wait for the app to stop mid-send; an answer first means it never got that far. */
const stopsDuring = (answer, stopped) => Promise.race([
    stopped, answer.then((early) => { throw new Error(`answered before it stopped: ${JSON.stringify(early)}`); }),
]);

describe.each(['bitcoin-regtest', 'litecoin-regtest'])('publishing a file from the desktop main process on %s', (chainId) => {
    let userData;
    let recordsPath;

    const launch = (prior = null) => {
        vi.resetModules();
        return launchDesktop({ chainId, userData, node: prior?.node });
    };
    const records = async () => JSON.parse(await fs.readFile(recordsPath, 'utf8'));
    /** Publish and stop for good once the first transaction is out. */
    const stopAfterCommit = async (app) => {
        const stopped = new Promise((resolve) => {
            app.node.onSend = async (_txid, accept) => { accept(); resolve(); return NEVER; };
        });
        await stopsDuring(app.publish(), stopped);
        app.node.onSend = async (_txid, accept) => accept();
    };

    beforeEach(async () => {
        expect(typeof localStorage).toBe('undefined');
        expect(typeof chrome).toBe('undefined');
        userData = await fs.mkdtemp(join(tmpdir(), 'xchain-desktop-publish-'));
        recordsPath = join(userData, 'envelope-recovery.json');
    });
    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.rm(userData, { recursive: true, force: true });
    });

    it('saves the recovery record before the first transaction, sends both, then closes the record', async () => {
        const app = await launch();
        const saved = [];
        app.node.onSend = async (_txid, accept) => { saved.push(await records()); return accept(); };

        const answer = await app.publish();

        expect(answer.ok, JSON.stringify(answer.error)).toBe(true);
        expect(app.node.sent).toHaveLength(2);
        expect(answer.result.txid).toBe(app.node.sent[1]);
        expect(saved[0].map((record) => record.commitTxid)).toEqual([app.node.sent[0]]);
        expect(Object.keys(saved[0][0]).sort()).toEqual([
            'coin', 'commitAddress', 'commitTxid', 'commitValue', 'commitVout', 'createdAt', 'internalKeyPath', 'tapleafHash',
        ]);
        expect(JSON.stringify(saved)).not.toContain(PRIVATE_KEY.toString('hex'));
        expect(await records()).toEqual([]);
        if (process.platform !== 'win32') expect((await fs.stat(recordsPath)).mode & 0o777).toBe(0o600);
    });

    it('publishes after a lock and an unlock', async () => {
        const app = await launch();
        app.lock();
        await app.unlock();

        const answer = await app.publish();

        expect(answer.ok, JSON.stringify(answer.error)).toBe(true);
        expect(app.node.sent).toHaveLength(2);
    });

    it.each([
        ['refuses the write', () => vi.spyOn(fs, 'writeFile').mockRejectedValue(new Error('ENOSPC'))],
        ['refuses to move the file into place', () => vi.spyOn(fs, 'rename').mockRejectedValue(new Error('EPERM'))],
        ['refuses the read', () => vi.spyOn(fs, 'readFile').mockRejectedValue(Object.assign(new Error('EACCES'), { code: 'EACCES' }))],
        ['accepts the write and keeps nothing', () => vi.spyOn(fs, 'rename').mockResolvedValue()],
    ])('sends nothing, says why and keeps older records when the disk %s', async (_label, breakDisk) => {
        const earlier = [{ commitTxid: 'ee'.repeat(32), commitVout: 0 }];
        await fs.writeFile(recordsPath, JSON.stringify(earlier));
        const app = await launch();
        const real = { writeFile: fs.writeFile, rename: fs.rename, readFile: fs.readFile };
        const broken = breakDisk();
        const [name] = Object.entries(real).find(([key]) => fs[key] === broken);
        const refuse = broken.getMockImplementation();
        // Only the record's own file is refused; the vault keeps working.
        broken.mockImplementation((path, ...rest) => (
            String(path).startsWith(recordsPath) ? refuse(path, ...rest) : real[name].call(fs, path, ...rest)));

        const answer = await app.publish();

        expect(answer.ok).toBe(false);
        expect(app.node.sent).toEqual([]);
        expect(app.shown(answer)).toBe(UNSAVED);
        expect((await app.call('broadcast.queue.list', {})).result).toEqual([]);
        vi.restoreAllMocks();
        expect(await records()).toEqual(earlier);
    });

    it('keeps what cancels the first transaction across a restart, and still finishes the pair', async () => {
        const first = await launch();
        await stopAfterCommit(first);

        const second = await launch(first);
        const [record, ...others] = await second.listPendingCommits();
        expect(others).toEqual([]);
        expect(record).toMatchObject({
            commitTxid: first.node.sent[0], commitVout: 0, commitValue: COMMIT_VALUE, coin: chainId,
        });
        expect(record.tapleafHash).toMatch(/^[0-9a-f]{64}$/);
        expect(record.internalKeyPath).toBeTruthy();

        const [entry] = (await second.call('broadcast.queue.list', {})).result;
        const answer = await second.call('broadcast.queue.broadcast', { id: entry.id });
        expect(answer.ok, JSON.stringify(answer.error)).toBe(true);
        expect(second.node.sent).toHaveLength(2);
        expect(answer.result.txid).toBe(second.node.sent[1]);
    });

    it('erases the record and its half-written copy with the wallet', async () => {
        const app = await launch();
        await stopAfterCommit(app);
        expect(await records()).toHaveLength(1);
        await fs.writeFile(`${recordsPath}.tmp`, 'half');

        const wiped = await app.wipe();

        expect(wiped).toMatchObject({ ok: true, errors: [] });
        expect(wiped.cleared).toContain('envelopeRecovery');
        expect((await fs.readdir(userData)).filter((name) => name.startsWith('envelope-recovery'))).toEqual([]);
    });

    it('says so when the record cannot be erased', async () => {
        const app = await launch();
        await stopAfterCommit(app);
        const unlink = fs.unlink;
        vi.spyOn(fs, 'unlink').mockImplementation((path) => (
            path === recordsPath ? Promise.reject(new Error('EPERM')) : unlink.call(fs, path)));

        expect(await app.wipe()).toMatchObject({ ok: false, errors: [{ store: 'envelopeRecovery', message: 'EPERM' }] });
    });
});
