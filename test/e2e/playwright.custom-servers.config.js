// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { defineConfig, devices } from '@playwright/test';
import { desktopUserAgentForHost } from './host-user-agent.js';
import { HOST_BLOCK_ARG } from './host-block.js';
import { XCHAIN_SERVICE_HOSTS } from './fixtures/outboundGuard.js';

const PREVIEW_PORT = Number(process.env.XC_PREVIEW_PORT) || 4186;

export default defineConfig({
    testDir: './tests/custom-servers',
    testMatch: '**/*.spec.js',
    outputDir: './test-results-custom-servers',
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: 0,
    workers: 1,
    timeout: 600_000,
    expect: { timeout: 30_000 },
    reporter: process.env.CI
        ? [['list'], ['github'], ['html', { open: 'never' }]]
        : 'list',
    use: {
        baseURL: `http://localhost:${PREVIEW_PORT}`,
        ignoreHTTPSErrors: true,
        outboundStubHosts: XCHAIN_SERVICE_HOSTS,
        freshReadsOnLoad: true,
        actionTimeout: 60_000,
        trace: 'retain-on-failure',
        video: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [{
        name: 'chromium',
        use: {
            ...devices['Desktop Chrome'],
            userAgent: desktopUserAgentForHost(),
            channel: 'chromium',
            launchOptions: {
                args: [HOST_BLOCK_ARG],
            },
        },
    }],
    webServer: {
        command: `pnpm -C ../../packages/web build && pnpm -C ../../packages/web preview --port ${PREVIEW_PORT} --strictPort --host 127.0.0.1`,
        url: `http://localhost:${PREVIEW_PORT}`,
        reuseExistingServer: false,
        timeout: 180_000,
        stdout: 'pipe',
        stderr: 'pipe',
    },
});
