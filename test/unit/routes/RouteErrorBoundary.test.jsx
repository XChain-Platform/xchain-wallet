// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RouteErrorBoundary } from '../../../packages/core/src/shared/components/RouteErrorBoundary.jsx';
import { ShellRouteOutlet } from '../../../packages/core/src/shared/components/ShellRouteOutlet.jsx';
import { logConsole } from '../../../packages/core/src/shared/utils/logConsole.js';

let consoleError;
const preventExpectedError = (event) => event.preventDefault();

beforeEach(() => {
    logConsole.clear();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.addEventListener('error', preventExpectedError);
});

afterEach(() => {
    cleanup();
    logConsole.clear();
    window.removeEventListener('error', preventExpectedError);
    consoleError.mockRestore();
});

function ThrowingRoute() {
    throw new Error('route render failed');
}

function TransientRoute({ shouldFail }) {
    if (shouldFail()) throw new Error('private render details');
    return <h1>Recovered route</h1>;
}

function TestRouter() {
    const [route, setRoute] = useState('broken');
    return (
        <div data-testid="session-provider">
            <RouteErrorBoundary resetKey={route} onHome={() => setRoute('home')}>
                {route === 'broken' ? <ThrowingRoute /> : <h1>Wallet Home</h1>}
            </RouteErrorBoundary>
        </div>
    );
}

describe('RouteErrorBoundary', () => {
    it('replaces a throwing route and returns Home without unmounting the session', async () => {
        render(<TestRouter />);

        expect(screen.getByRole('heading', { name: 'This screen couldn\'t be shown' })).toBeTruthy();
        expect(screen.getByText('Something went wrong while showing this screen. Try again or go to Home.')).toBeTruthy();
        expect(screen.getByTestId('session-provider')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Go to Home' }));

        await waitFor(() => expect(screen.getByRole('heading', { name: 'Wallet Home' })).toBeTruthy());
        expect(screen.getByTestId('session-provider')).toBeTruthy();
    });

    it('uses the application entry point when there is no Home route', () => {
        const onReload = vi.fn();
        render(
            <RouteErrorBoundary onReload={onReload}>
                <ThrowingRoute />
            </RouteErrorBoundary>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Go to Home' }));
        expect(onReload).toHaveBeenCalledOnce();
    });

    it('logs one safe diagnostic without error details', () => {
        const secret = 'correct horse battery staple';

        function SecretThrowingRoute() {
            throw new Error(secret);
        }

        render(
            <RouteErrorBoundary>
                <SecretThrowingRoute />
            </RouteErrorBoundary>,
        );

        const entries = logConsole.entries();
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            level: 'error',
            source: 'ui:route',
            message: 'Route render failed',
        });
        expect(JSON.stringify(entries)).not.toContain(secret);
    });

    it('retries a render without exposing the error or stack trace', async () => {
        let failed = true;
        const stackMarker = 'secret/component/file.jsx:42';
        function FailingRoute() {
            if (failed) {
                const error = new Error('private render details');
                error.stack = stackMarker;
                throw error;
            }
            return <TransientRoute shouldFail={() => false} />;
        }

        render(
            <RouteErrorBoundary onRetry={() => { failed = false; }}>
                <FailingRoute />
            </RouteErrorBoundary>,
        );

        expect(screen.queryByText('private render details')).toBeNull();
        expect(screen.queryByText(stackMarker)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Recovered route' })).toBeTruthy());
    });

    it('renders compact failures without full-screen recovery actions', () => {
        render(
            <RouteErrorBoundary variant="compact">
                <ThrowingRoute />
            </RouteErrorBoundary>,
        );

        expect(screen.getByRole('alert')).toHaveTextContent('Couldn\'t load this section.');
        expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Go to Home' })).toBeNull();
        expect(screen.queryByRole('heading', { name: 'This screen couldn\'t be shown' })).toBeNull();
    });

    it('draws the Home icon, not the external-link icon, on Go to Home', () => {
        render(
            <RouteErrorBoundary onHome={() => {}}>
                <ThrowingRoute />
            </RouteErrorBoundary>,
        );

        const button = screen.getByRole('button', { name: 'Go to Home' });
        expect(button.querySelector('svg')).not.toBeNull();
        expect(button.querySelector('svg').innerHTML).not.toContain('m20 4-9 9');
    });

    it('offers only Try again when the failing route is Home itself', async () => {
        let failed = true;
        function HomeRoute() {
            if (failed) throw new Error('home failed');
            return <h1>Wallet Home</h1>;
        }
        render(
            <ShellRouteOutlet routeKey="home" onHome={() => {}}>
                <HomeRoute />
            </ShellRouteOutlet>,
        );

        expect(screen.queryByRole('button', { name: 'Go to Home' })).toBeNull();
        failed = false;
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Wallet Home' })).toBeTruthy());
    });

    it('keeps Go to Home on other routes', () => {
        render(
            <ShellRouteOutlet routeKey="history" onHome={() => {}}>
                <ThrowingRoute />
            </ShellRouteOutlet>,
        );

        expect(screen.getByRole('button', { name: 'Go to Home' })).toBeTruthy();
    });

    it('reloads on Try again after a route chunk failed to load', () => {
        const onReload = vi.fn();
        const onRetry = vi.fn();
        function ChunkRoute() {
            throw new TypeError('Failed to fetch dynamically imported module: http://localhost/CreateWallet.jsx');
        }
        render(
            <RouteErrorBoundary onReload={onReload} onRetry={onRetry}>
                <ChunkRoute />
            </RouteErrorBoundary>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(onReload).toHaveBeenCalledOnce();
        expect(onRetry).not.toHaveBeenCalled();
    });

    it('runs a chunk error\'s own retry instead of reloading, and keeps the card when it fails', async () => {
        const onReload = vi.fn();
        const retryLoad = vi.fn().mockRejectedValue(new Error('pin still fails'));
        function RefusedChunkRoute() {
            const error = new Error('Route chunk did not load');
            error.name = 'ChunkLoadError';
            error.retryLoad = retryLoad;
            throw error;
        }
        render(
            <RouteErrorBoundary onReload={onReload}>
                <RefusedChunkRoute />
            </RouteErrorBoundary>,
        );

        expect(screen.getByRole('heading', { name: 'This screen couldn\'t be loaded' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Try Again' }).disabled).toBe(false));
        expect(retryLoad).toHaveBeenCalledOnce();
        expect(onReload).not.toHaveBeenCalled();
        expect(screen.getByRole('heading', { name: 'This screen couldn\'t be loaded' })).toBeTruthy();
    });

    it('retries in place after any other route failure', () => {
        const onReload = vi.fn();
        const onRetry = vi.fn();
        render(
            <RouteErrorBoundary onReload={onReload} onRetry={onRetry}>
                <ThrowingRoute />
            </RouteErrorBoundary>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(onRetry).toHaveBeenCalledOnce();
        expect(onReload).not.toHaveBeenCalled();
    });
});
