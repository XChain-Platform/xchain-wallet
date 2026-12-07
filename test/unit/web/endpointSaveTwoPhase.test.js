// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import {
    BOOT_CSP_SETTINGS_KEY,
    ENDPOINT_SAVE_PENDING_KEY,
} from '../../../packages/web/src/bootCsp.js';

const updateSettings = vi.fn();
const checkEndpoints = vi.fn();
let settingsRecord;

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({
        settings: settingsRecord,
        loading: false,
        error: null,
        update: updateSettings,
    }),
}));
vi.mock('../../../packages/core/src/flows/endpointReachability.js', () => ({
    checkEndpoints: (...args) => checkEndpoints(...args),
}));

const { NetworkEndpointsNetworkPage } = await import(
    '../../../packages/core/src/shared/components/settings/NetworkEndpointsSection.jsx'
);
const {
    __resetForTests,
    __setHostForTests,
    reconcilePendingEndpointSave,
    sendMessage,
} = await import('../../../packages/web/src/hostBridge.js');

function fakeStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        get length() { return values.size; },
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: (key) => values.delete(key),
        clear: () => values.clear(),
        key: (index) => [...values.keys()][index] ?? null,
    };
}

const chainId = 'bitcoin-mainnet';

function renderEndpointPage() {
    render(React.createElement(NetworkEndpointsNetworkPage, { chainId }));
    return screen.getByRole('region', { name: 'Bitcoin' });
}

function saveExplorer(block, value) {
    fireEvent.change(within(block).getByRole('textbox', { name: 'Explorer URL' }), {
        target: { value },
    });
    fireEvent.click(within(block).getByRole('button', { name: 'Save Endpoints' }));
}

function installSettingsUpdate() {
    __setHostForTests({
        handle: vi.fn(async ({ type, request }) => {
            expect(type).toBe('settings.update');
            const { patch } = request;
            settingsRecord = {
                ...settingsRecord,
                sdkEndpoints: {
                    ...settingsRecord.sdkEndpoints,
                    ...patch.sdkEndpoints,
                },
            };
            return { ok: true, result: settingsRecord };
        }),
    });
    updateSettings.mockImplementation((patch) => sendMessage('settings.update', { patch }));
}

beforeEach(() => {
    settingsRecord = { developerMode: true, sdkEndpoints: {} };
    updateSettings.mockReset();
    checkEndpoints.mockReset();
    checkEndpoints.mockResolvedValue({ ok: true, failures: [] });
});

afterEach(() => {
    cleanup();
    __resetForTests();
    vi.unstubAllGlobals();
});

describe('web endpoint save under the boot CSP', () => {
    it('saves a new origin without a pre-save probe and checks it after reload', async () => {
        const storage = fakeStorage({
            [BOOT_CSP_SETTINGS_KEY]: JSON.stringify({ sdkEndpoints: {} }),
        });
        const noticeStorage = fakeStorage();
        const reload = vi.fn();
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('sessionStorage', noticeStorage);
        vi.stubGlobal('location', { origin: 'https://wallet.example', reload });
        installSettingsUpdate();

        const block = renderEndpointPage();
        saveExplorer(block, 'https://new-node.example/explorer');

        await waitFor(() => expect(updateSettings).toHaveBeenCalledOnce());
        expect(checkEndpoints).not.toHaveBeenCalled();
        expect(reload).toHaveBeenCalledOnce();
        expect(storage.getItem(ENDPOINT_SAVE_PENDING_KEY)).not.toBeNull();

        const result = await reconcilePendingEndpointSave({
            settings: settingsRecord,
            storage,
            noticeStorage,
            check: checkEndpoints,
            update: vi.fn(),
        });

        expect(result.status).toBe('accepted');
        expect(checkEndpoints).toHaveBeenCalledOnce();
        expect(checkEndpoints.mock.calls[0][0]).toMatchObject({
            explorerUrl: 'https://new-node.example/explorer',
            encoderUrl: undefined,
            hubUrl: undefined,
            chain: expect.objectContaining({ id: chainId }),
        });
        expect(storage.getItem(ENDPOINT_SAVE_PENDING_KEY)).toBeNull();
    });

    it('restores a failed candidate and raises the notice on the chain page', async () => {
        const storage = fakeStorage({
            [BOOT_CSP_SETTINGS_KEY]: JSON.stringify({ sdkEndpoints: {} }),
        });
        const noticeStorage = fakeStorage();
        const reload = vi.fn();
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('sessionStorage', noticeStorage);
        vi.stubGlobal('location', { origin: 'https://wallet.example', reload });
        installSettingsUpdate();

        const firstPage = renderEndpointPage();
        saveExplorer(firstPage, 'https://bad-node.example/explorer');
        await waitFor(() => expect(updateSettings).toHaveBeenCalledOnce());
        const previous = JSON.parse(storage.getItem(ENDPOINT_SAVE_PENDING_KEY)).previous;
        checkEndpoints.mockResolvedValueOnce({
            ok: false,
            failures: [{ which: 'explorer', reason: 'unreachable' }],
        });

        const result = await reconcilePendingEndpointSave({
            settings: settingsRecord,
            storage,
            noticeStorage,
            check: checkEndpoints,
            update: updateSettings,
        });

        expect(result.status).toBe('restored');
        expect(settingsRecord.sdkEndpoints[chainId]).toEqual(previous);
        expect(storage.getItem(ENDPOINT_SAVE_PENDING_KEY)).toBeNull();
        expect(reload).toHaveBeenCalledTimes(2);

        cleanup();
        const restoredPage = renderEndpointPage();
        expect(await within(restoredPage).findByRole('alert')).toHaveTextContent(
            "Couldn't save because these servers failed their checks: Explorer URL.",
        );
    });

    it('checks before saving when the changed origin is already projected', async () => {
        const existing = {
            explorerUrl: 'https://saved-node.example/explorer',
            encoderUrl: 'https://api.xchain.io',
            hubUrl: 'https://hub.xchain.io',
            custom: true,
        };
        settingsRecord = {
            developerMode: true,
            sdkEndpoints: { [chainId]: existing },
        };
        const storage = fakeStorage({
            [BOOT_CSP_SETTINGS_KEY]: JSON.stringify({
                sdkEndpoints: { [chainId]: existing },
            }),
        });
        const noticeStorage = fakeStorage();
        const reload = vi.fn();
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('sessionStorage', noticeStorage);
        vi.stubGlobal('location', { origin: 'https://wallet.example', reload });
        installSettingsUpdate();

        const block = renderEndpointPage();
        saveExplorer(block, 'https://saved-node.example/another-path');

        await waitFor(() => expect(updateSettings).toHaveBeenCalledOnce());
        expect(checkEndpoints).toHaveBeenCalledOnce();
        expect(checkEndpoints.mock.invocationCallOrder[0])
            .toBeLessThan(updateSettings.mock.invocationCallOrder[0]);
        expect(storage.getItem(ENDPOINT_SAVE_PENDING_KEY)).toBeNull();
    });
});
