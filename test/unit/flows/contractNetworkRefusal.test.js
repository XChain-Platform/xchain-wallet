// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it, vi } from 'vitest';
import sdkModule from 'xchain-sdk';
import {
    contractValidate,
    deploySourceRefusal,
} from '../../../packages/core/src/flows/contractUtilities.js';
import { indexerWatermark } from '../../../packages/core/src/flows/balances.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { humanizeDeployDiagnostic } from '../../../packages/core/src/shared/utils/deployDiagnostic.js';

const START = { 'bitcoin-mainnet': 982272, 'litecoin-mainnet': 3238988, 'dogecoin-mainnet': 6520420 };
const CHAINS = Object.keys(START);

const base64 = (code) => Buffer.from(code, 'utf8').toString('base64');
const contract = (line) => `module.exports = {
    meta: { name: 'Counter', description: 'Counts calls.', version: '2.3.0' },
    add(value) {
        var pair = { a: 1, b: Number(value) };
        ${line}
        return pair.a + pair.b;
    }
};
`;
const ORDINARY = contract('pair.a = pair.b;');
const REFUSED = [
    ['debugger', contract('debugger;'), /`debugger`/],
    ['new.target', contract('if (new.target) return 0;'), /`new\.target`/],
    ['a swap written into an object', contract('[pair.a, pair.b] = [pair.b, pair.a];'), /unpacking values/],
];

const sdkRegistry = new SDKRegistry({
    chainRegistry: defaultRegistry(),
    sdkFactory: adaptXChainSDK(sdkModule.XChainSDK),
});

const atTip = (chainId, tip, others = {}) => {
    const real = sdkRegistry.get(chainId);
    const status = { last_block: { ...others, [real.explorer.coin]: tip } };
    const sdk = new Proxy(real, {
        get(target, prop) {
            if (prop === 'getStatus') return async () => status;
            const member = Reflect.get(target, prop, target);
            return typeof member === 'function' ? member.bind(target) : member;
        },
    });
    return { get: () => sdk };
};

describe.each(CHAINS)('source the network refuses on %s, with the installed SDK', (chainId) => {
    const start = START[chainId];
    const validate = (code, targetHeight) => contractValidate({
        sdkRegistry, chainId, code, targetHeight, gasLimit: '100000',
    });

    it.each(REFUSED)('%s is not valid from the start block on', async (_name, code, sentence) => {
        for (const height of [start, start + 1]) {
            const result = await validate(code, height);
            expect(result.valid, `block ${height}`).toBe(false);
            expect(result.errors).toHaveLength(1);
            const { message } = humanizeDeployDiagnostic(result.errors[0]);
            expect(message).toMatch(sentence);
            expect(message).not.toMatch(/meter|syntax|VM_|Expression|Statement/i);
        }
    });

    it.each(REFUSED)('%s keeps its answer just below the start block', async (_name, code) => {
        const result = await validate(code, start - 1);
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
        expect(result).toEqual(sdkRegistry.get(chainId).validateContract(code, {
            allocationMeter: false, gasLimit: '100000',
        }));
    });

    it.each(REFUSED)('%s keeps its answer while the height is not known', async (_name, code) => {
        expect((await contractValidate({ sdkRegistry, chainId, code })).valid).toBe(true);
    });

    it('an ordinary source is valid below, at and above the start block', async () => {
        for (const height of [start - 1, start, start + 1]) {
            expect(await validate(ORDINARY, height)).toMatchObject({ valid: true, errors: [], warnings: [] });
        }
    });

    it('every template and pattern of the SDK stays valid at the start block', async () => {
        const sdk = sdkRegistry.get(chainId);
        const listed = sdk.listTemplates();
        const names = [...listed.templates, ...listed.patterns];
        expect(names.length).toBeGreaterThan(5);
        for (const name of names) {
            expect((await validate(sdk.scaffold(name), start)).errors, name).toEqual([]);
        }
    });

    it.each(REFUSED)('a website deployment with %s is refused only once it can land at the start block', async (_name, code) => {
        const refusal = (tip, codeEncoding = base64(code)) => deploySourceRefusal({
            sdkRegistry: atTip(chainId, tip), chainId, codeEncodings: [codeEncoding],
        });
        await expect(refusal(start - 4)).resolves.toBeNull();
        for (const tip of [start - 3, start, start + 1]) {
            await expect(refusal(tip), `tip ${tip}`).resolves.toMatchObject({ rule: 'allocation-syntax' });
        }
        await expect(refusal(null)).resolves.toBeNull();
        await expect(refusal(start, 'not base64!')).resolves.toBeNull();
        await expect(refusal(start, base64(ORDINARY))).resolves.toBeNull();
    });

    it('a website deployment is judged on every source it carries, with one height read', async () => {
        const registry = atTip(chainId, start);
        const read = vi.fn(registry.get().getStatus);
        const sdk = new Proxy(registry.get(), {
            get: (target, prop) => (prop === 'getStatus' ? read : Reflect.get(target, prop)),
        });
        const refusal = (...codeEncodings) => deploySourceRefusal({
            sdkRegistry: { get: () => sdk }, chainId, codeEncodings,
        });
        const good = base64(ORDINARY);
        const bad = base64(contract('debugger;'));
        for (const sources of [[bad, good], [good, bad], [undefined, bad], [[bad]]]) {
            await expect(refusal(...sources)).resolves.toMatchObject({ rule: 'allocation-syntax' });
        }
        expect(read).toHaveBeenCalledTimes(4);
        await expect(refusal(good, good)).resolves.toBeNull();
        read.mockClear();
        await expect(refusal()).resolves.toBeNull();
        await expect(refusal(undefined, null)).resolves.toBeNull();
        expect(read).not.toHaveBeenCalled();
    });

    it.each(REFUSED)('%s is not refused on the height of another coin', async (_name, code) => {
        const registry = atTip(chainId, null, { OTHER: start + 1000000 });
        await expect(deploySourceRefusal({
            sdkRegistry: registry, chainId, codeEncodings: [base64(code)],
        })).resolves.toBeNull();

        const { watermark, ownCoinHeight } = await indexerWatermark({ sdkRegistry: registry, chainId });
        expect(watermark).toBe(start + 1000000);
        const result = await contractValidate({
            sdkRegistry, chainId, code, targetHeight: watermark, ownCoinHeight, gasLimit: '100000',
        });
        expect(result).toMatchObject({ valid: true, errors: [] });
        // Everything but the refusal still reads that height.
        expect(result).toEqual(sdkRegistry.get(chainId).validateContract(code, {
            allocationMeter: true, gasLimit: '100000',
        }));
    });
});

describe('metered size', () => {
    const stub = (sizeFrom) => {
        const validateContract = vi.fn(() => ({ valid: true, errors: [], warnings: [] }));
        return {
            validateContract,
            registry: { get: () => ({
                validateContract,
                allocationSyntaxEnforced: (height) => height >= 100,
                ...(sizeFrom === null ? {} : { meteredSizeLimitEnforced: (height) => height >= sizeFrom }),
            }) },
        };
    };
    const optsAt = async (sizeFrom, targetHeight, extra = {}) => {
        const { validateContract, registry } = stub(sizeFrom);
        await contractValidate({ sdkRegistry: registry, chainId: 'c', code: 'x', targetHeight, ...extra });
        expect(validateContract).toHaveBeenCalledTimes(1);
        return validateContract.mock.calls[0][1];
    };

    it('is enforced from its own start block, in the one existing check', async () => {
        expect(await optsAt(50, 49)).toEqual({ allocationMeter: false });
        expect(await optsAt(50, 50)).toEqual({ allocationMeter: false, enforceMeteredSize: true });
        expect(await optsAt(50, 100)).toEqual({
            allocationMeter: true, enforceAllocationSyntax: true, enforceMeteredSize: true,
        });
    });

    it('is not enforced on the height of another coin', async () => {
        expect(await optsAt(50, 100, { ownCoinHeight: false })).toEqual({ allocationMeter: true });
    });

    it('is not asked of an SDK that does not know it', async () => {
        expect(await optsAt(null, 100)).toEqual({ allocationMeter: true, enforceAllocationSyntax: true });
    });
});
