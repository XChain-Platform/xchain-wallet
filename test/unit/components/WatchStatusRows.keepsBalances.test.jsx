// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WatchStatusRows } from '../../../packages/core/src/shared/components/settings/WatchStatusRows.jsx';

const NOW = 1_700_000_000_000;
const entry = {
    id: 'watch-test-1700000000000',
    family: 'priceAlerts',
    kind: 'price-alert',
    title: 'Test alert',
    body: 'Your watch is getting alerts.',
    at: NOW,
    read: false,
};

function bridgeStub() {
    return {
        status: vi.fn(async () => ({ paired: true, installed: true, reachable: true })),
        sendSnapshot: vi.fn(async () => true),
    };
}

async function clickTestAlert(sendTestAlert) {
    const bridge = bridgeStub();
    const notify = vi.fn(async () => true);
    render(
        <WatchStatusRows
            bridge={bridge}
            platform="ios"
            notify={notify}
            sendTestAlert={sendTestAlert}
        />,
    );
    await waitFor(() => expect(bridge.status).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: /^Send test alert/ }));
    await waitFor(() => expect(sendTestAlert).toHaveBeenCalledOnce());
    return { bridge, notify };
}

describe('WatchStatusRows balance-preserving test alert', () => {
    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(NOW);
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it('uses the watch host without replacing its balance snapshot', async () => {
        const sendTestAlert = vi.fn(() => true);
        const { bridge } = await clickTestAlert(sendTestAlert);

        expect(sendTestAlert).toHaveBeenCalledWith(entry);
        expect(bridge.sendSnapshot).not.toHaveBeenCalled();
    });

    it('falls back to the empty snapshot when the watch host has no Home state', async () => {
        const sendTestAlert = vi.fn(() => false);
        const { bridge } = await clickTestAlert(sendTestAlert);
        await waitFor(() => expect(bridge.sendSnapshot).toHaveBeenCalledOnce());

        expect(sendTestAlert).toHaveBeenCalledWith(entry);
        expect(bridge.sendSnapshot.mock.calls[0][0]).toMatchObject({
            rows: [],
            inbox: [entry],
        });
    });
});
