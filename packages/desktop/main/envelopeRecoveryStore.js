// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Keeps Taproot commit-recovery records (core envelopeRecoveryMemory.js) in a
// file under userData, since the main process that signs has no localStorage.
// A refused read or write rejects, so a record is never taken as saved when it
// is not, and an unread file is never replaced by a list without its records.

import { promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';

export class FileEnvelopeRecoveryStore {
    /** @param {string} filePath */
    constructor(filePath) {
        if (typeof filePath !== 'string' || !filePath) {
            throw new Error('FileEnvelopeRecoveryStore: filePath is required');
        }
        this._filePath = filePath;
        this._tmpPath = `${filePath}.tmp`;
    }

    get filePath() { return this._filePath; }

    /** Always reads the file, so core's check after a save sees what was kept. */
    async load() {
        let raw;
        try {
            raw = await fs.readFile(this._filePath, 'utf8');
        } catch (err) {
            if (err?.code === 'ENOENT') return null;
            throw err;
        }
        try {
            return JSON.parse(raw);
        } catch {
            // Damaged content holds no record to protect, as in core's localStorage read.
            return null;
        }
    }

    /** @param {import('@xchain-wallet/core/shared/utils/envelopeRecoveryMemory.js').EnvelopeRecoveryRecord[]} records */
    async save(records) {
        await fs.mkdir(dirname(this._filePath), { recursive: true });
        // Flushed to disk: the first transaction goes out right after this returns.
        await fs.writeFile(this._tmpPath, JSON.stringify(records), { mode: 0o600, flush: true });
        await fs.rename(this._tmpPath, this._filePath);
    }

    async clear() {
        for (const p of [this._filePath, this._tmpPath]) {
            try {
                await fs.unlink(p);
            } catch (err) {
                if (err?.code === 'ENOENT') continue;
                throw err;
            }
        }
    }
}

/** @param {string} userDataDir */
export function envelopeRecoveryPathFor(userDataDir) {
    if (typeof userDataDir !== 'string' || !userDataDir) {
        throw new Error('envelopeRecoveryPathFor: userDataDir is required');
    }
    return join(userDataDir, 'envelope-recovery.json');
}
