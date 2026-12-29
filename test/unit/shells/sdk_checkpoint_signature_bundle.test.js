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

// Bundle the SDK checkpoint verifier and light client through each shell's own polyfills
// and check the captured TBTC action 662 proof verifies, and tampered copies fail.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import nodeCheckpoint from 'xchain-sdk/src/checkpoint.js';
import nodePinned from 'xchain-sdk/src/protocol/pinned_checkpoints.js';
import desktopConfig from '../../../packages/desktop/vite.config.js';
import extensionConfig from '../../../packages/extension/vite.config.js';
import webConfig from '../../../packages/web/vite.config.js';
import { verifyAddressAction } from '../../../packages/core/src/flows/verifyBalances.js';
import { verifyActionWithRetry } from '../../../packages/core/src/shared/hooks/useProofVerification.js';
import FIXTURE from '../../fixtures/spv/tbtc-action-662-proof.json';

const SDK_DIR = realpathSync(createRequire(import.meta.url).resolve('xchain-sdk/package.json')).replace(/\/package\.json$/, '');
const SHIM_SUFFIX = '/packages/core/src/shims/crypto-browser.js';
const KEPT_PLUGINS = new Set(['vite-plugin-node-polyfills', 'xchain-polyfill-shim-resolver']);

// The desktop renderer never loads the light client; its main process verifies proofs on Node.
const shells = [
    ['web', webConfig, true],
    ['extension', extensionConfig, true],
    ['desktop', desktopConfig, false],
];

const clone = (value) => JSON.parse(JSON.stringify(value));
const flipNibble = (hex, at) => hex.slice(0, at) + (parseInt(hex[at], 16) ^ 1).toString(16) + hex.slice(at + 1);
const pinnedValidators = nodePinned.getPinnedCheckpoint('TBTC').validators;
const qualified = new Set(pinnedValidators.map((v) => v.pubkey));
const signerSig = FIXTURE.checkpoint.validator_signatures.find((s) => qualified.has(s.pubkey));

function withSignatures(edit) {
    const copy = clone(FIXTURE);
    copy.checkpoint.validator_signatures = copy.checkpoint.validator_signatures.map(edit);
    return copy;
}

function oneSignatureAltered(pubkey = signerSig.pubkey) {
    return withSignatures((s) => (s.pubkey === pubkey ? { ...s, sig: flipNibble(s.sig, 10) } : s));
}

function shellPlugins(config) {
    return (config.plugins || []).flat(Infinity).filter((p) => p && KEPT_PLUGINS.has(p.name));
}

function polyfillAlias(config) {
    const plugin = shellPlugins(config).find((p) => p.name === 'vite-plugin-node-polyfills');
    return plugin.config({}, { command: 'build', mode: 'production' }).resolve.alias;
}

const fixtures = [];

async function buildVerifier(config, withLightClient) {
    const scratch = join(process.cwd(), 'tmp', 'node_modules');
    await mkdir(scratch, { recursive: true });
    // The path carries "node_modules" and "xchain-sdk" so every config's commonjs transform covers the entry.
    const root = await mkdtemp(join(scratch, 'xchain-sdk-checkpoint-signature-'));
    fixtures.push(root);
    const entry = join(root, 'entry.js');
    const outDir = join(root, 'dist');
    await writeFile(entry, [
        `const checkpoint = require(${JSON.stringify(join(SDK_DIR, 'src/checkpoint.js'))});`,
        withLightClient
            ? `const lightClient = require(${JSON.stringify(join(SDK_DIR, 'src/protocol/light_client.js'))});`
            : 'const lightClient = null;',
        'module.exports = { checkpoint, lightClient };',
    ].join('\n'));
    await build({
        ...config,
        configFile: false,
        root,
        logLevel: 'silent',
        plugins: shellPlugins(config),
        build: {
            ...config.build,
            outDir,
            sourcemap: false,
            minify: false,
            lib: { entry, formats: ['es'], fileName: () => 'bundle.js' },
            rollupOptions: {},
        },
    });
    return (await import(pathToFileURL(join(outDir, 'bundle.js')).href)).default;
}

function registryServing(lightClient, body) {
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
    const sdk = {
        light: {
            verifyAction: (opts) => lightClient.verifyAction({ ...opts, fetchImpl }),
            getPinnedCheckpoint: lightClient.getPinnedCheckpoint,
        },
        explorer: { baseUrl: 'https://explorer.invalid', coin: 'TBTC' },
    };
    return { get: () => sdk };
}

afterAll(async () => {
    await Promise.all(fixtures.splice(0).map((path) => rm(path, { recursive: true })));
});

const bundles = new Map();
async function bundleFor(name, config, withLightClient) {
    if (!bundles.has(name)) bundles.set(name, buildVerifier(config, withLightClient));
    return bundles.get(name);
}

describe.each(shells)('checkpoint signatures in the %s bundle', (name, config, withLightClient) => {
    let bundled;

    beforeAll(async () => {
        bundled = await bundleFor(name, config, withLightClient);
    }, 120_000);

    it('resolves crypto and node:crypto to the browser crypto shim', () => {
        const alias = polyfillAlias(config);
        expect(alias.crypto.replace(/\\/g, '/').endsWith(SHIM_SUFFIX)).toBe(true);
        expect(alias['node:crypto']).toBe(alias.crypto);
    });

    it('counts every genuine 662 signature that Node counts and reaches quorum', () => {
        const native = nodeCheckpoint.verifyCheckpoint(FIXTURE.checkpoint, pinnedValidators);
        const result = bundled.checkpoint.verifyCheckpoint(FIXTURE.checkpoint, pinnedValidators);
        expect(native.valid).toBe(true);
        expect(result).toMatchObject({ valid: true, validSigs: native.validSigs, quorum: native.quorum });
    });

    it('rejects a pinned signer\'s signature with one altered byte and fails quorum', () => {
        const canonical = bundled.checkpoint.canonicalCheckpoint(FIXTURE.checkpoint);
        expect(bundled.checkpoint.verifySignature(canonical, signerSig.sig, signerSig.pubkey)).toBe(true);
        expect(bundled.checkpoint.verifySignature(canonical, flipNibble(signerSig.sig, 10), signerSig.pubkey)).toBe(false);
        const genuine = bundled.checkpoint.verifyCheckpoint(FIXTURE.checkpoint, pinnedValidators);
        const result = bundled.checkpoint.verifyCheckpoint(oneSignatureAltered().checkpoint, pinnedValidators);
        expect(result).toMatchObject({ valid: false, validSigs: genuine.validSigs - 1 });
    });

    it('matches Node on every single-signature alteration of the 662 checkpoint', () => {
        for (const { pubkey } of FIXTURE.checkpoint.validator_signatures) {
            const altered = oneSignatureAltered(pubkey).checkpoint;
            const native = nodeCheckpoint.verifyCheckpoint(altered, pinnedValidators);
            const result = bundled.checkpoint.verifyCheckpoint(altered, pinnedValidators);
            expect({ pubkey, valid: result.valid, validSigs: result.validSigs })
                .toEqual({ pubkey, valid: native.valid, validSigs: native.validSigs });
        }
    });
});

describe.each(shells.filter(([, , withLightClient]) => withLightClient))('action proofs in the %s bundle', (name, config) => {
    let bundled;

    beforeAll(async () => {
        bundled = await bundleFor(name, config, true);
    }, 120_000);

    it('verifies the genuine 662 action proof on the pinned tier', async () => {
        const registry = registryServing(bundled.lightClient, FIXTURE);
        const res = await verifyAddressAction({ sdkRegistry: registry, chainId: 'bitcoin-testnet', actionIndex: '662' });
        expect(res).toMatchObject({ status: 'verified', reason: null, height: 167228, trust: 'pinned' });
    });

    it('fails quorum for a proof with one altered signature byte', async () => {
        const registry = registryServing(bundled.lightClient, oneSignatureAltered());
        const res = await verifyAddressAction({ sdkRegistry: registry, chainId: 'bitcoin-testnet', actionIndex: '662' });
        expect(res.reason).toBe('CHECKPOINT_QUORUM_FAILED');
    });

    it('fails a tampered tx_index at once without a retry wait', async () => {
        const tampered = clone(FIXTURE);
        tampered.proof.tx_index = 514;
        const registry = registryServing(bundled.lightClient, tampered);
        const verify = vi.fn((request) => verifyAddressAction({ sdkRegistry: registry, ...request }));
        const wait = vi.fn(async () => {});
        const res = await verifyActionWithRetry(verify, { chainId: 'bitcoin-testnet', actionIndex: '662' }, wait);
        expect(res).toMatchObject({ status: 'failed', reason: 'LEAF_MISMATCH' });
        expect(verify).toHaveBeenCalledTimes(1);
        expect(wait).not.toHaveBeenCalled();
    });
});
