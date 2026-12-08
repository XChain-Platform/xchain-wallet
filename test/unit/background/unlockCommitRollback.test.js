// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

let openBehaviour = async () => {};

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        crypto: { ...actual.crypto, deriveMasterKey: () => new Uint8Array(32).fill(3) },
        storage: {
            ...actual.storage,
            Vault: class ScriptedVault {
                async open() { return openBehaviour(); }
                close() {}
            },
        },
    };
});

const core = await import('@xchain-wallet/core');
const { handleWalletUnlock } = await import('../../../packages/extension/src/background/walletUnlock.js');
const { handleWalletLock } = await import('../../../packages/extension/src/background/walletLock.js');

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}

function slotBackend(saveError = null, clearError = null) {
    let value = null;
    return {
        save: vi.fn(async (next) => {
            value = new Uint8Array(next);
            if (saveError) throw saveError;
        }),
        load: vi.fn(async () => value),
        clear: vi.fn(async () => {
            value = null;
            if (clearError) throw clearError;
        }),
    };
}

function makeDeps({ sessionBackend = slotBackend(), signingSecretBackend = slotBackend() } = {}) {
    return {
        // A sealed blob is on disk; the scripted Vault never reads it.
        storageBackend: { load: async () => new Uint8Array([1]) },
        sessionBackend,
        signingSecretBackend,
        metaBackend: { load: async () => ({ kdfParams: { algorithm: 'argon2id' } }) },
        signerPool: {
            populate: vi.fn(async () => ({
                pooled: [],
                passphraseCaptureNeeded: [], passphraseCaptureNames: [],
                passphraseMismatch: [], passphraseMatched: [],
            })),
            evict: vi.fn(),
            lockAll: vi.fn(),
        },
        chainRegistry: {},
        sdkRegistry: {},
        onUnlocked: vi.fn(),
    };
}

beforeEach(() => { openBehaviour = async () => {}; });

describe('wallet.unlock commit rollback', () => {
    it('returns the existing { locked: true } lock-state reply when lock overtakes populate', async () => {
        const populateStarted = deferred();
        const resumePopulate = deferred();
        const deps = makeDeps();
        deps.signerPool.populate = vi.fn(async () => {
            populateStarted.resolve();
            await resumePopulate.promise;
            return {
                pooled: ['wallet-from-stale-unlock'],
                passphraseCaptureNeeded: [], passphraseCaptureNames: [],
                passphraseMismatch: [], passphraseMatched: [],
            };
        });

        const unlocking = handleWalletUnlock({ password: 'password' }, deps);
        await populateStarted.promise;
        await handleWalletLock(null, {
            sessionBackend: deps.sessionBackend,
            signingSecretBackend: deps.signingSecretBackend,
            onLocked: () => deps.signerPool.lockAll(),
        });
        resumePopulate.resolve();

        await expect(unlocking).resolves.toEqual({ locked: true });
        expect(await deps.sessionBackend.load()).toBeNull();
        expect(await deps.signingSecretBackend.load()).toBeNull();
        expect(deps.signerPool.lockAll).toHaveBeenCalledOnce();
        expect(deps.signerPool.evict).toHaveBeenCalledWith('wallet-from-stale-unlock');
        expect(deps.onUnlocked).not.toHaveBeenCalled();
    });

    it('does not let a stale failed save roll back a newer successful unlock', async () => {
        const staleSaveStarted = deferred();
        const failStaleSave = deferred();
        let value = null;
        let saves = 0;
        const sessionBackend = {
            save: vi.fn(async (next) => {
                saves += 1;
                if (saves === 1) {
                    staleSaveStarted.resolve();
                    await failStaleSave.promise;
                    throw new Error('stale session save failed');
                }
                value = new Uint8Array(next);
            }),
            load: vi.fn(async () => value),
            clear: vi.fn(async () => { value = null; }),
        };
        const deps = makeDeps({ sessionBackend });

        const staleUnlock = handleWalletUnlock({ password: 'password' }, deps);
        await staleSaveStarted.promise;
        await handleWalletLock(null, {
            sessionBackend,
            signingSecretBackend: deps.signingSecretBackend,
            onLocked: () => deps.signerPool.lockAll(),
        });
        await expect(handleWalletUnlock({ password: 'password' }, deps))
            .resolves.toMatchObject({ unlocked: true });
        failStaleSave.resolve();
        await expect(staleUnlock).rejects.toThrow('stale session save failed');

        expect(await sessionBackend.load()).not.toBeNull();
        expect(await deps.signingSecretBackend.load()).not.toBeNull();
        expect(deps.onUnlocked).toHaveBeenCalledOnce();
    });

    it('does not let a stale completed save clear or evict a newer unlock', async () => {
        const staleSaveStarted = deferred();
        const resumeStaleSave = deferred();
        const sessionBackend = slotBackend();
        const save = sessionBackend.save.getMockImplementation();
        let saves = 0;
        sessionBackend.save.mockImplementation(async (next) => {
            saves += 1;
            if (saves === 1) {
                staleSaveStarted.resolve();
                await resumeStaleSave.promise;
            }
            await save(next);
        });
        const deps = makeDeps({ sessionBackend });
        deps.signerPool.populate.mockResolvedValue({
            pooled: ['shared-wallet'],
            passphraseCaptureNeeded: [], passphraseCaptureNames: [],
            passphraseMismatch: [], passphraseMatched: [],
        });

        const staleUnlock = handleWalletUnlock({ password: 'password' }, deps);
        await staleSaveStarted.promise;
        await handleWalletLock(null, {
            sessionBackend,
            signingSecretBackend: deps.signingSecretBackend,
            onLocked: () => deps.signerPool.lockAll(),
        });
        await expect(handleWalletUnlock({ password: 'password' }, deps))
            .resolves.toMatchObject({ unlocked: true });
        resumeStaleSave.resolve();
        await expect(staleUnlock).resolves.toEqual({ locked: true });

        expect(await sessionBackend.load()).not.toBeNull();
        expect(await deps.signingSecretBackend.load()).not.toBeNull();
        expect(deps.signerPool.evict).not.toHaveBeenCalled();
        expect(deps.signerPool.lockAll).toHaveBeenCalledOnce();
        expect(deps.onUnlocked).toHaveBeenCalledOnce();
    });

    it('takes back a signing secret written after lock cleared the slots', async () => {
        const signingSaveStarted = deferred();
        const resumeSigningSave = deferred();
        let secret = null;
        const signingSecretBackend = {
            save: vi.fn(async (next) => {
                signingSaveStarted.resolve();
                await resumeSigningSave.promise;
                secret = new Uint8Array(next);
            }),
            load: vi.fn(async () => secret),
            clear: vi.fn(async () => { secret = null; }),
        };
        const deps = makeDeps({ signingSecretBackend });

        const unlocking = handleWalletUnlock({ password: 'password' }, deps);
        await signingSaveStarted.promise;
        await handleWalletLock(null, {
            sessionBackend: deps.sessionBackend,
            signingSecretBackend,
            onLocked: () => deps.signerPool.lockAll(),
        });
        resumeSigningSave.resolve();

        await expect(unlocking).resolves.toEqual({ locked: true });
        expect(await deps.sessionBackend.load()).toBeNull();
        expect(await signingSecretBackend.load()).toBeNull();
        expect(deps.onUnlocked).not.toHaveBeenCalled();
    });

    it('clears the session and signer pool when the signing-secret save fails', async () => {
        const failure = new Error('secret storage failed');
        const deps = makeDeps({ signingSecretBackend: slotBackend(failure) });

        await expect(handleWalletUnlock({ password: 'password' }, deps)).rejects.toBe(failure);

        expect(deps.signerPool.lockAll).toHaveBeenCalledOnce();
        expect(await deps.sessionBackend.load()).toBeNull();
        expect(await deps.signingSecretBackend.load()).toBeNull();
        expect(deps.onUnlocked).not.toHaveBeenCalled();
    });

    it('clears every slot when the session save fails after caching bytes', async () => {
        const failure = new Error('session storage failed');
        const deps = makeDeps({ sessionBackend: slotBackend(failure) });

        await expect(handleWalletUnlock({ password: 'password' }, deps)).rejects.toBe(failure);

        expect(deps.signerPool.lockAll).toHaveBeenCalledOnce();
        expect(await deps.sessionBackend.load()).toBeNull();
        expect(deps.signingSecretBackend.clear).toHaveBeenCalledOnce();
    });

    it('preserves the commit error when one rollback step also fails', async () => {
        const failure = new Error('secret storage failed');
        const clearFailure = new Error('session clear failed');
        const deps = makeDeps({
            sessionBackend: slotBackend(null, clearFailure),
            signingSecretBackend: slotBackend(failure),
        });
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});

        await expect(handleWalletUnlock({ password: 'password' }, deps)).rejects.toBe(failure);

        expect(deps.signerPool.lockAll).toHaveBeenCalledOnce();
        expect(deps.signingSecretBackend.clear).toHaveBeenCalledOnce();
        expect(log).toHaveBeenCalledWith(
            '[xchain] wallet.unlock rollback: sessionBackend.clear failed:', clearFailure,
        );
    });

    it('does not clear an existing session for a wrong password', async () => {
        openBehaviour = async () => {
            throw new core.crypto.AeadAuthError(new Error('aes/gcm: invalid ghash tag'));
        };
        const deps = makeDeps();

        await expect(handleWalletUnlock({ password: 'wrong' }, deps))
            .rejects.toMatchObject({ name: 'InvalidPasswordError' });

        expect(deps.signerPool.lockAll).not.toHaveBeenCalled();
        expect(deps.sessionBackend.clear).not.toHaveBeenCalled();
        expect(deps.signingSecretBackend.clear).not.toHaveBeenCalled();
    });

    it('keeps the successful commit path unchanged', async () => {
        const deps = makeDeps();

        await expect(handleWalletUnlock({ password: 'password' }, deps))
            .resolves.toMatchObject({ unlocked: true });

        expect(deps.onUnlocked).toHaveBeenCalledOnce();
        expect(deps.sessionBackend.clear).not.toHaveBeenCalled();
        expect(deps.signingSecretBackend.clear).not.toHaveBeenCalled();
    });
});
