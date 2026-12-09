// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Security regression (AutoLock): the extension popup's foreground idle timer
// stops when the popup closes, so a configured auto-lock never fired while the
// popup was closed. The background backstop enforces it. These tests pin the
// arm/disarm + activity accounting and the pure lock decision.

import { describe, it, expect, beforeEach } from 'vitest';
import {
    readAutoLockState,
    AutoLockStateMalformedError,
    AutoLockStateUnreadableError,
    applyAutoLockSignal,
    stampAutoLockActivity,
    clearAutoLockState,
    shouldAutoLock,
} from '../../../packages/extension/src/background/autoLockState.js';

// Minimal in-memory chrome.storage.session shim.
function installSessionArea() {
    const store = new Map();
    globalThis.chrome = {
        storage: {
            session: {
                async get(key) { return store.has(key) ? { [key]: store.get(key) } : {}; },
                async set(obj) { for (const [k, v] of Object.entries(obj)) store.set(k, v); },
                async remove(key) { store.delete(key); },
            },
        },
    };
    return store;
}

describe('autoLockState.shouldAutoLock (pure)', () => {
    it('never locks when unarmed, missing, or without a positive idleMs/activity', () => {
        expect(shouldAutoLock(null, 1000)).toBe(false);
        expect(shouldAutoLock({ armed: false, idleMs: 100, lastActivity: 1 }, 1000)).toBe(false);
        expect(shouldAutoLock({ armed: true, idleMs: 0, lastActivity: 1 }, 1000)).toBe(false);
        expect(shouldAutoLock({ armed: true, idleMs: 100, lastActivity: 0 }, 1000)).toBe(false);
    });

    it('locks only once the idle window has elapsed since last activity', () => {
        const state = { armed: true, idleMs: 100, lastActivity: 1000 };
        expect(shouldAutoLock(state, 1099)).toBe(false); // 99 < 100
        expect(shouldAutoLock(state, 1100)).toBe(true);  // exactly at threshold
        expect(shouldAutoLock(state, 5000)).toBe(true);
    });

    it('locks when the clock was set back past the stamp', () => {
        const MIN = 60_000;
        const state = { armed: true, idleMs: 15 * MIN, lastActivity: 100 * MIN };
        expect(shouldAutoLock(state, 100 * MIN - 10 * MIN)).toBe(true);
        // A small correction inside the tolerance still reads as within the window.
        expect(shouldAutoLock(state, 100 * MIN - 2 * MIN)).toBe(false);
    });
});

describe('autoLockState arm/stamp/clear', () => {
    beforeEach(() => { installSessionArea(); });

    it('arm stores armed + idleMs and stamps activity to now (full window)', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 900_000 }, 5000);
        const s = await readAutoLockState();
        expect(s).toEqual({ armed: true, idleMs: 900_000, lastActivity: 5000 });
        // A full window remains right after arming.
        expect(shouldAutoLock(s, 5000)).toBe(false);
    });

    it('disarm flips armed off so the alarm no-ops', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 1000 }, 1000);
        await applyAutoLockSignal({ armed: false }, 2000);
        const s = await readAutoLockState();
        expect(s.armed).toBe(false);
        expect(shouldAutoLock(s, 999_999)).toBe(false);
    });

    it('activity stamps only while armed', async () => {
        // Unarmed: stamp is a no-op.
        await applyAutoLockSignal({ armed: false }, 1000);
        await stampAutoLockActivity(4000);
        expect((await readAutoLockState()).lastActivity).toBe(1000);

        // Armed: stamp advances lastActivity, keeping the session alive.
        await applyAutoLockSignal({ armed: true, idleMs: 1000 }, 2000);
        await stampAutoLockActivity(2500);
        const s = await readAutoLockState();
        expect(s.lastActivity).toBe(2500);
        expect(shouldAutoLock(s, 3400)).toBe(false); // 900 < 1000 since last activity
        expect(shouldAutoLock(s, 3500)).toBe(true);  // 1000 since last activity
    });

    it('clear removes the state entirely', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 1000 }, 1000);
        await clearAutoLockState();
        expect(await readAutoLockState()).toBeNull();
    });

    it('a rejected/absent idleMs never arms a lock', async () => {
        for (const idleMs of ['oops', undefined, NaN, 0, -1, Infinity]) {
            expect(await applyAutoLockSignal({ armed: true, idleMs }, 1000)).toEqual({ saved: false });
        }
        expect(await readAutoLockState()).toBeNull();
    });

    it('ignores malformed activity without weakening an existing deadline', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 1000);
        expect(await applyAutoLockSignal({ armed: true, idleMs: 'oops', activity: true }, 2000))
            .toEqual({ saved: true });
        expect(await readAutoLockState()).toEqual({ armed: true, idleMs: 60_000, lastActivity: 1000 });
    });

    it('rejects malformed stored records as unreadable', async () => {
        const store = installSessionArea();
        const malformed = [
            {}, null, 'x', [],
            { armed: 'true', idleMs: 60_000, lastActivity: 1 },
            { armed: 1, idleMs: 60_000, lastActivity: 1 },
            { armed: true, lastActivity: 1 },
            { armed: true, idleMs: 0, lastActivity: 1 },
            { armed: true, idleMs: '60000', lastActivity: 1 },
            { armed: true, idleMs: 60_000 },
            { armed: true, idleMs: 60_000, lastActivity: 1, armedAt: 'x' },
        ];
        for (const value of malformed) {
            store.set('xchain:autolock', value);
            let error;
            try { await readAutoLockState(); } catch (err) { error = err; }
            expect(error).toBeInstanceOf(AutoLockStateMalformedError);
            expect(error).toBeInstanceOf(AutoLockStateUnreadableError);
        }
    });

    it('keeps an explicit disarm valid', async () => {
        const store = installSessionArea();
        store.set('xchain:autolock', { armed: false, idleMs: 0, lastActivity: 1000 });
        const state = await readAutoLockState();
        expect(state).toEqual({ armed: false, idleMs: 0, lastActivity: 1000 });
        expect(shouldAutoLock(state, 9_999_999)).toBe(false);
    });

    it('does not rewrite a malformed record while stamping activity', async () => {
        const store = installSessionArea();
        const malformed = { armed: true, idleMs: 60_000 };
        store.set('xchain:autolock', malformed);
        await stampAutoLockActivity(2000);
        expect(store.get('xchain:autolock')).toBe(malformed);
    });
});

describe('autoLockState when session storage refuses a write', () => {
    let store;
    let refuse;
    beforeEach(() => {
        store = installSessionArea();
        refuse = false;
        const area = globalThis.chrome.storage.session;
        const set = area.set;
        const remove = area.remove;
        area.set = async (obj) => { if (refuse) throw new Error('quota exceeded'); return set(obj); };
        area.remove = async (key) => { if (refuse) throw new Error('quota exceeded'); return remove(key); };
    });

    it('a refused arm still locks once the idle window passes', async () => {
        refuse = true;
        await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 1000);
        expect(store.has('xchain:autolock')).toBe(false);
        expect(shouldAutoLock(await readAutoLockState(), 61_000)).toBe(true);
    });

    it('reports a refused arm as unsaved, and a saved one as saved', async () => {
        expect(await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 1000)).toEqual({ saved: true });
        refuse = true;
        expect(await applyAutoLockSignal({ armed: true, idleMs: 30_000 }, 2000)).toEqual({ saved: false });
    });

    it('reports a refused activity stamp or disarm as saved, since neither delays a lock', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 1000);
        refuse = true;
        expect(await applyAutoLockSignal({ armed: true, idleMs: 60_000, activity: true }, 2000)).toEqual({ saved: true });
        expect(await applyAutoLockSignal({ armed: false }, 3000)).toEqual({ saved: true });
    });

    it('a refused activity stamp keeps the newer stamp', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 1000);
        refuse = true;
        await stampAutoLockActivity(50_000);
        expect(shouldAutoLock(await readAutoLockState(), 61_000)).toBe(false);
        expect(shouldAutoLock(await readAutoLockState(), 110_000)).toBe(true);
    });

    it('a refused clear hides the earlier deadline, and a later saved arm reads from storage', async () => {
        await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 1000);
        refuse = true;
        await clearAutoLockState();
        expect(await readAutoLockState()).toBeNull();
        refuse = false;
        await applyAutoLockSignal({ armed: true, idleMs: 120_000 }, 200_000);
        expect(store.get('xchain:autolock')).toEqual({ armed: true, idleMs: 120_000, lastActivity: 200_000 });
        expect(await readAutoLockState()).toEqual({ armed: true, idleMs: 120_000, lastActivity: 200_000 });
    });
});

describe('autoLockState when session storage refuses a read', () => {
    let store;
    beforeEach(async () => {
        store = installSessionArea();
        // A saved write drops any copy an earlier refusal left in this worker,
        // the state a freshly restarted worker starts from.
        await clearAutoLockState();
        globalThis.chrome.storage.session.get = async () => { throw new Error('storage unavailable'); };
    });

    it('throws rather than reading the record as absent', async () => {
        await expect(readAutoLockState()).rejects.toBeInstanceOf(AutoLockStateUnreadableError);
    });

    it('still arms over an unreadable record with a full idle window', async () => {
        expect(await applyAutoLockSignal({ armed: true, idleMs: 60_000 }, 5000)).toEqual({ saved: true });
    });

    it('keeps an armed record when a stamped disarm cannot read it', async () => {
        const armed = { armed: true, idleMs: 60_000, lastActivity: 2000, armedAt: 2000 };
        store.set('xchain:autolock', armed);

        expect(await applyAutoLockSignal({ armed: false, issuedAt: 1000 }, 3000)).toEqual({ saved: true });
        expect(store.get('xchain:autolock')).toBe(armed);
    });
});

describe('autoLockState when a stamped disarm finds a malformed record', () => {
    it('keeps the malformed record for the fail-closed alarm path', async () => {
        const store = installSessionArea();
        const malformed = { armed: true, idleMs: 0, lastActivity: 1 };
        store.set('xchain:autolock', malformed);

        expect(await applyAutoLockSignal({ armed: false, issuedAt: 1000 }, 3000)).toEqual({ saved: true });
        expect(store.get('xchain:autolock')).toBe(malformed);
        await expect(readAutoLockState()).rejects.toBeInstanceOf(AutoLockStateMalformedError);
    });
});
