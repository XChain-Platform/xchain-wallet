// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContactPickFieldAction } from '../../../packages/core/src/shared/components/contactProfile/ContactPickFieldAction.jsx';

afterEach(cleanup);

function nativeEnv(pick) {
    return {
        Capacitor: {
            isNativePlatform: () => true,
            Plugins: { XChainContacts: { pick } },
        },
    };
}

function mount(pick, props = {}) {
    const onResult = props.onResult ?? vi.fn();
    render(<ContactPickFieldAction contacts={[]} onResult={onResult} env={nativeEnv(pick)} {...props} />);
    return { button: screen.getByRole('button', { name: 'Choose from phone contacts' }), onResult };
}

describe('ContactPickFieldAction', () => {
    it('renders nothing without the native plugin', () => {
        const { rerender } = render(<ContactPickFieldAction contacts={[]} onResult={vi.fn()} env={{}} />);
        expect(screen.queryByRole('button')).toBeNull();

        const select = vi.fn();
        rerender(<ContactPickFieldAction contacts={[]} onResult={vi.fn()} env={{ navigator: { contacts: { select } } }} />);
        expect(screen.queryByRole('button')).toBeNull();
        expect(select).not.toHaveBeenCalled();
    });

    it('uses the translated accessible name when the plugin is available', () => {
        mount(vi.fn());
        expect(screen.getByRole('button', { name: 'Choose from phone contacts' })).toBeTruthy();
    });

    it.each([
        ['a cancelled pick', null, { status: 'cancelled' }],
        ['an unreadable pick', Object.assign(new Error('unreadable'), { code: 'UNREADABLE' }), { status: 'unreadable' }],
    ])('reports %s once', async (_label, answer, expected) => {
        const pick = answer instanceof Error ? vi.fn().mockRejectedValue(answer) : vi.fn().mockResolvedValue(answer);
        const { button, onResult } = mount(pick);
        fireEvent.click(button);

        await waitFor(() => expect(onResult).toHaveBeenCalledOnce());
        expect(onResult).toHaveBeenCalledWith(expected);
        expect(pick).toHaveBeenCalledOnce();
    });

    it('reports another picker rejection as failed without throwing it', async () => {
        const error = Object.assign(new Error('picker failed'), { code: 'OTHER' });
        const { button, onResult } = mount(vi.fn().mockRejectedValue(error));
        fireEvent.click(button);

        await waitFor(() => expect(onResult).toHaveBeenCalledOnce());
        expect(onResult).toHaveBeenCalledWith({ status: 'failed', error });
    });

    it('plans one picked phone as one New review row', async () => {
        const pick = vi.fn().mockResolvedValue({
            name: 'Ada Lovelace',
            phones: [{ label: 'mobile', value: '+1 555 0100' }],
        });
        const { button, onResult } = mount(pick);
        fireEvent.click(button);

        await waitFor(() => expect(onResult).toHaveBeenCalledOnce());
        expect(onResult.mock.calls[0][0]).toMatchObject({
            status: 'review',
            plan: [{ status: 'New', candidate: { phones: [{ label: 'mobile', value: '+1 555 0100' }] } }],
        });
    });

    it('stays busy and ignores a second press until the pick settles', async () => {
        let resolvePick;
        const pick = vi.fn(() => new Promise((resolve) => { resolvePick = resolve; }));
        const { button, onResult } = mount(pick);
        fireEvent.click(button);

        expect(button).toBeDisabled();
        expect(button).toHaveAttribute('aria-busy', 'true');
        fireEvent.click(button);
        expect(pick).toHaveBeenCalledOnce();

        await act(async () => resolvePick(null));
        await waitFor(() => expect(button).not.toBeDisabled());
        expect(button).toHaveAttribute('aria-busy', 'false');
        expect(onResult).toHaveBeenCalledOnce();
    });
});
