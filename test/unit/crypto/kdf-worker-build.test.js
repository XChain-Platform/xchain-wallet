// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import webConfig from '../../../packages/web/vite.config.js';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const KDF_ENTRY = resolve(REPO, 'packages/core/src/crypto/kdf.js');

async function buildKdf(resolveOptions = {}) {
    const result = await build({
        root: REPO,
        configFile: false,
        logLevel: 'silent',
        resolve: resolveOptions,
        build: {
            write: false,
            minify: false,
            rollupOptions: { input: KDF_ENTRY },
        },
    });
    return (Array.isArray(result) ? result : [result])
        .flatMap((buildResult) => buildResult.output);
}

describe('web KDF worker build policy', () => {
    it('does not emit a worker asset when the web build disables the path', async () => {
        const workerAlias = webConfig.resolve.alias.find(({ find }) => (
            find instanceof RegExp && find.test('./kdf.worker-client.js')
        ));
        expect(workerAlias).toBeDefined();
        const outputs = await buildKdf({
            alias: [workerAlias],
        });

        expect(outputs.map((output) => output.fileName).join('\n')).not.toMatch(/kdf\.worker/i);
        expect(outputs.filter((output) => output.type === 'chunk')
            .map((output) => output.code).join('\n')).not.toContain('xchain-kdf');
    });

    it('retains the worker asset for packaged shell builds', async () => {
        const outputs = await buildKdf();

        expect(outputs.map((output) => output.fileName).join('\n')).toMatch(/kdf\.worker/i);
    });
});
