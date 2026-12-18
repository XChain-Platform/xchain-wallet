// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// @vitest-environment node

// The production web build resolves core's bitcoinjs-lib import from the web
// shell's own dependency and runs the style-guide pass in its own Node process.

import { createRequire } from 'node:module';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const spawnSync = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (importOriginal) => ({
    ...(await importOriginal()),
    spawnSync,
}));

const webConfigModule = await import('../../../packages/web/vite.config.js');
const webConfig = webConfigModule.default;

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB = resolve(REPO, 'packages/web');
const CORE_FLOW = resolve(REPO, 'packages/core/src/flows/txVsize.js');

function plugin(name) {
    return webConfig.plugins.flat(Infinity).find((entry) => entry?.name === name);
}

describe('core bitcoinjs-lib resolution in the web build', () => {
    const resolver = () => plugin('xchain-core-bitcoinjs-resolver');

    it('resolves a core import of bitcoinjs-lib from the web shell', async () => {
        expect(resolver()).toBeDefined();
        const calls = [];
        const ctx = { resolve: async (...args) => { calls.push(args); return { id: 'resolved' }; } };
        const out = await resolver().resolveId.call(ctx, 'bitcoinjs-lib', CORE_FLOW, { isEntry: false });
        expect(out).toEqual({ id: 'resolved' });
        expect(calls).toHaveLength(1);
        const [source, importer, options] = calls[0];
        expect(source).toBe('bitcoinjs-lib');
        expect(dirname(importer)).toBe(WEB);
        expect(options.skipSelf).toBe(true);
    });

    it('lands on the same bitcoinjs-lib the web shell declares', () => {
        const fromWeb = createRequire(resolve(WEB, 'package.json')).resolve('bitcoinjs-lib/package.json');
        expect(createRequire(fromWeb)('./package.json').version).toBe(
            createRequire(resolve(WEB, 'package.json'))('./package.json').dependencies['bitcoinjs-lib'],
        );
    });

    it('leaves the SDK and every other importer on their own resolution', async () => {
        expect(resolver()).toBeDefined();
        const ctx = { resolve: vi.fn() };
        const sdkFile = `${REPO}${sep}node_modules${sep}xchain-sdk${sep}src${sep}cosigner${sep}envelope.js`;
        expect(await resolver().resolveId.call(ctx, 'bitcoinjs-lib', sdkFile, {})).toBeNull();
        expect(await resolver().resolveId.call(ctx, 'bitcoinjs-lib', resolve(WEB, 'src/main.jsx'), {})).toBeNull();
        expect(await resolver().resolveId.call(ctx, 'bip174', CORE_FLOW, {})).toBeNull();
        expect(await resolver().resolveId.call(ctx, 'bitcoinjs-lib', undefined, {})).toBeNull();
        expect(ctx.resolve).not.toHaveBeenCalled();
    });
});

describe('style-guide pass process isolation', () => {
    beforeEach(() => { spawnSync.mockReset(); });

    function runCloseBundle() {
        const sg = plugin('xchain-style-guide-build');
        sg.configResolved({ root: WEB, build: { outDir: 'dist' } });
        return sg.closeBundle();
    }

    it('builds the style guide in a child Node process with its own heap', async () => {
        expect(typeof webConfigModule.styleGuidePassCommand).toBe('function');
        spawnSync.mockReturnValue({ status: 0 });
        await runCloseBundle();
        expect(spawnSync).toHaveBeenCalledTimes(1);
        const [command, args, options] = spawnSync.mock.calls[0];
        expect(command).toBe(process.execPath);
        expect(args[0]).toMatch(/[\\/]vite[\\/]bin[\\/]vite\.js$/);
        expect(args.slice(1)).toEqual([
            'build', WEB,
            '--config', resolve(WEB, 'vite.config.js'),
            '--outDir', resolve(WEB, 'dist'),
        ]);
        expect(options.env.XCHAIN_WEB_STYLE_GUIDE_PASS).toBe('1');
        expect(options.stdio).toBe('inherit');
        expect(process.env.XCHAIN_WEB_STYLE_GUIDE_PASS).toBeUndefined();
    });

    it('fails the build when the style-guide pass fails', async () => {
        expect(typeof webConfigModule.styleGuidePassCommand).toBe('function');
        spawnSync.mockReturnValue({ status: 1 });
        await expect(runCloseBundle()).rejects.toThrow(/style-guide/);
    });
});
