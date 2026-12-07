// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WatchStatusRows } from '../../../packages/core/src/shared/components/settings/WatchStatusRows.jsx';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function bridgeStub() {
    return {
        status: vi.fn(async () => ({ paired: true, installed: true, reachable: true })),
        sendSnapshot: vi.fn(async () => true),
    };
}

async function clickSendTest({ settings, notify = vi.fn(async () => true) } = {}) {
    const bridge = bridgeStub();
    render(<WatchStatusRows bridge={bridge} platform="ios" settings={settings} notify={notify} />);
    await waitFor(() => expect(bridge.status).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: /^Send test alert/ }));
    await waitFor(() => expect(bridge.sendSnapshot).toHaveBeenCalledOnce());
    return { bridge, notify };
}

describe('WatchStatusRows test alert post', () => {
    it('schedules the alert before sending the matching inbox entry', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
        const { bridge, notify } = await clickSendTest();

        expect(notify).toHaveBeenCalledOnce();
        expect(notify).toHaveBeenCalledWith({
            id: 'watch-test-1700000000000',
            title: 'Test alert',
            body: 'Your watch is getting alerts.',
            family: 'priceAlerts',
            sound: null,
            category: 'alert',
            threadId: 'priceAlerts',
            actions: [],
            at: 1700000010000,
        });
        expect(bridge.sendSnapshot.mock.calls[0][0].inbox[0]).toMatchObject({
            id: 'watch-test-1700000000000',
        });
        expect(notify.mock.invocationCallOrder[0]).toBeLessThan(bridge.sendSnapshot.mock.invocationCallOrder[0]);
    });

    it('uses the configured bundled price alert sound', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
        const settings = { sounds: { enabled: true, perKind: { priceAlerts: 'chime' } } };
        const { notify } = await clickSendTest({ settings });

        expect(notify).toHaveBeenCalledWith(expect.objectContaining({ sound: 'chime' }));
    });

    it('sends the snapshot when notification scheduling rejects', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
        const notify = vi.fn(async () => { throw new Error('schedule failed'); });
        const { bridge } = await clickSendTest({ notify });

        expect(notify).toHaveBeenCalledOnce();
        expect(bridge.sendSnapshot).toHaveBeenCalledOnce();
    });
});
