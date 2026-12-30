// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The /link/ page as the web wallet serves it: through <App>, starting with
// the page's own chunk still on its way.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

async function openLinkPage(search) {
    window.history.replaceState({}, '', `/link/${search}`);
    const { App } = await import('../../../packages/web/src/App.jsx');
    const view = render(<App />);
    await act(async () => { await vi.dynamicImportSettled(); });
    return view;
}

// React.lazy keeps a chunk it has loaded, so each case needs a fresh App to
// pass through the loading state again.
beforeEach(() => { vi.resetModules(); });

afterEach(() => {
    cleanup();
    window.history.replaceState({}, '', '/');
});

describe('the /link/ page through <App>', () => {
    it.each([
        ['xchain:request?v=1&req=eyJ2IjoxfQ', 'Approval Request'],
        ['xchain:BTC/send?amount=1', 'Send'],
    ])('shows the request and its three links for %s', async (payload, copy) => {
        await openLinkPage(`?uri=${encodeURIComponent(payload)}`);

        expect(await screen.findByRole('heading', { name: 'Link actions' })).toBeInTheDocument();
        expect(screen.getByText(copy)).toBeInTheDocument();
        expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
            payload,
            `/?uri=${encodeURIComponent(payload)}`,
            'https://xchain.io/wallet/download/',
        ]);
    });

    it.each([
        ['no request', ''],
        ['an empty request', '?uri='],
        ['an unsupported request', '?uri=https%3A%2F%2Fexample.com%2F'],
    ])('stays up and empty with %s', async (_name, search) => {
        const { container } = await openLinkPage(search);

        expect(container).toBeEmptyDOMElement();
    });
});
