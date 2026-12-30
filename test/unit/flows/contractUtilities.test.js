// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Unit: flows/contractUtilities. Pure wrappers over the SDK contract tools used
// by the DEPLOY authoring tools (validate / code-size / suggest-gas).
// They resolve the chain-scoped SDK from the registry, forward the code,
// and guard required args.

import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import sdkModule from 'xchain-sdk';
import {
    contractValidate,
    contractCheckCodeSize,
    contractSuggestGasLimit,
} from '../../../packages/core/src/flows/contractUtilities.js';
import { CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';

const require = createRequire(import.meta.url);
const BTC_START = CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS['bitcoin-mainnet'];

function mkRegistry(contracts) {
    const get = vi.fn(() => ({ contracts }));
    return { get };
}

describe('flows/contractUtilities contractValidate', () => {
    it('preserves rich lint findings from the SDK validation surface', async () => {
        const result = {
            valid: true,
            errors: [],
            warnings: [{ rule: 'float-literal', message: 'decimal literal', line: 3, severity: 'warning' }],
            authoritative: false,
        };
        const validateContract = vi.fn(() => result);
        const contracts = { validate: vi.fn() };
        const allocationSyntaxEnforced = vi.fn(() => true);
        const reg = { get: vi.fn(() => ({ validateContract, allocationSyntaxEnforced, contracts })) };

        await expect(contractValidate({
            sdkRegistry: reg,
            chainId: 'bitcoin-regtest',
            code: 'return 0.5;',
            targetHeight: 101,
            gasLimit: '50000',
        }))
            .resolves.toBe(result);
        expect(validateContract).toHaveBeenCalledWith(
            'return 0.5;',
            { allocationMeter: true, enforceAllocationSyntax: true, gasLimit: '50000' },
        );
        expect(allocationSyntaxEnforced).toHaveBeenCalledWith(101);
        expect(contracts.validate).not.toHaveBeenCalled();
    });

    it('resolves the chain SDK and forwards the code to validate', async () => {
        const contracts = { validate: vi.fn(async () => ({ valid: true, warnings: [] })) };
        const reg = mkRegistry(contracts);
        const res = await contractValidate({ sdkRegistry: reg, chainId: 'bitcoin-regtest', code: 'export function main(){}' });
        expect(res).toEqual({ valid: true, warnings: [] });
        expect(reg.get).toHaveBeenCalledWith('bitcoin-regtest');
        expect(contracts.validate).toHaveBeenCalledWith('export function main(){}');
    });

    it('passes through a validation failure verbatim', async () => {
        const contracts = { validate: async () => ({ valid: false, error: 'unexpected token' }) };
        const res = await contractValidate({ sdkRegistry: mkRegistry(contracts), chainId: 'c', code: 'bad(' });
        expect(res).toEqual({ valid: false, error: 'unexpected token' });
    });

    it('guards each required arg', async () => {
        const reg = mkRegistry({ validate: async () => ({}) });
        await expect(contractValidate({ chainId: 'c', code: '' })).rejects.toThrow(/sdkRegistry is required/);
        await expect(contractValidate({ sdkRegistry: reg, code: '' })).rejects.toThrow(/chainId is required/);
        await expect(contractValidate({ sdkRegistry: reg, chainId: 'c' })).rejects.toThrow(/code is required/);
        await expect(contractValidate({ sdkRegistry: reg, chainId: 'c', code: 123 })).rejects.toThrow(/code is required/);
    });

    it('treats an empty-string code as present (still validated)', async () => {
        const contracts = { validate: vi.fn(async () => ({ valid: false })) };
        await contractValidate({ sdkRegistry: mkRegistry(contracts), chainId: 'c', code: '' });
        expect(contracts.validate).toHaveBeenCalledWith('');
    });
});

describe('flows/contractUtilities contractCheckCodeSize', () => {
    it('forwards to sdk.contracts.checkCodeSize', async () => {
        const contracts = { checkCodeSize: vi.fn(async () => ({ bytes: 42, withinLimit: true })) };
        const res = await contractCheckCodeSize({ sdkRegistry: mkRegistry(contracts), chainId: 'c', code: 'abc' });
        expect(res).toEqual({ bytes: 42, withinLimit: true });
        expect(contracts.checkCodeSize).toHaveBeenCalledWith('abc');
    });

    it('guards required args', async () => {
        const reg = mkRegistry({ checkCodeSize: async () => ({}) });
        await expect(contractCheckCodeSize({ chainId: 'c', code: '' })).rejects.toThrow(/sdkRegistry is required/);
        await expect(contractCheckCodeSize({ sdkRegistry: reg, code: '' })).rejects.toThrow(/chainId is required/);
        await expect(contractCheckCodeSize({ sdkRegistry: reg, chainId: 'c' })).rejects.toThrow(/code is required/);
    });
});

describe('flows/contractUtilities contractSuggestGasLimit', () => {
    it('forwards to sdk.contracts.suggestGasLimit and passes through its { suggested, rationale } shape', async () => {
        // D-20: the real SDK returns an OBJECT, not a scalar; the passthrough
        // must surface it unchanged so the Deploy form can read .suggested
        // (rendering the whole object as a React child white-screened the form).
        const shape = { suggested: 70000, rationale: '159 bytes, 1 functions, 0 loops' };
        const contracts = { suggestGasLimit: vi.fn(async () => shape) };
        const res = await contractSuggestGasLimit({ sdkRegistry: mkRegistry(contracts), chainId: 'c', code: 'abc' });
        expect(res).toEqual(shape);
        expect(res.suggested).toBe(70000);
        expect(contracts.suggestGasLimit).toHaveBeenCalledWith('abc');
    });

    it('guards required args', async () => {
        const reg = mkRegistry({ suggestGasLimit: async () => 0 });
        await expect(contractSuggestGasLimit({ chainId: 'c', code: '' })).rejects.toThrow(/sdkRegistry is required/);
        await expect(contractSuggestGasLimit({ sdkRegistry: reg, code: '' })).rejects.toThrow(/chainId is required/);
        await expect(contractSuggestGasLimit({ sdkRegistry: reg, chainId: 'c' })).rejects.toThrow(/code is required/);
    });

    it('caps a stale SDK suggestion at 250000 from the start height only', async () => {
        const contracts = { suggestGasLimit: vi.fn(async () => ({ suggested: 900000, rationale: 'old ceiling' })) };
        const sdkRegistry = mkRegistry(contracts);
        await expect(contractSuggestGasLimit({
            sdkRegistry,
            chainId: 'bitcoin-mainnet',
            code: 'abc',
            targetHeight: BTC_START - 1,
        })).resolves.toMatchObject({ suggested: 900000 });
        await expect(contractSuggestGasLimit({
            sdkRegistry,
            chainId: 'bitcoin-mainnet',
            code: 'abc',
            targetHeight: BTC_START,
        })).resolves.toMatchObject({ suggested: 250000, rationale: 'old ceiling' });
    });
});

describe('flows/contractUtilities contract gas ceiling', () => {
    it('lets the network cap a publish over 250000 instead of rejecting it locally', async () => {
        const validateContract = vi.fn(async () => ({ valid: true }));
        const sdkRegistry = { get: vi.fn(() => ({ validateContract, contracts: {} })) };
        await expect(contractValidate({
            sdkRegistry,
            chainId: 'bitcoin-mainnet',
            code: 'abc',
            gasLimit: '250001',
            targetHeight: BTC_START,
        })).resolves.toEqual({ valid: true });
        expect(validateContract).toHaveBeenCalledWith('abc', { gasLimit: '250001' });
        await contractValidate({
            sdkRegistry,
            chainId: 'bitcoin-mainnet',
            code: 'abc',
            gasLimit: '900000',
            targetHeight: BTC_START - 1,
        });
        expect(validateContract).toHaveBeenCalledTimes(2);
    });
});

describe('flows/contractUtilities allocation-meter handoff', () => {
    it('derives the meter at a known height for validation and gas suggestion', async () => {
        const validateContract = vi.fn(() => ({ valid: true }));
        const suggestGasLimit = vi.fn(() => ({ suggested: 70000 }));
        const allocationSyntaxEnforced = vi.fn((height) => height >= 20);
        const sdkRegistry = { get: vi.fn(() => ({
            validateContract,
            allocationSyntaxEnforced,
            contracts: { suggestGasLimit },
        })) };

        await contractValidate({
            sdkRegistry, chainId: 'bitcoin-mainnet', code: 'code', targetHeight: 19, gasLimit: 123,
        });
        await contractSuggestGasLimit({
            sdkRegistry, chainId: 'bitcoin-mainnet', code: 'code', targetHeight: 20,
        });

        expect(validateContract).toHaveBeenCalledWith('code', { allocationMeter: false, gasLimit: 123 });
        expect(suggestGasLimit).toHaveBeenCalledWith('code', { allocationMeter: true });
        expect(allocationSyntaxEnforced.mock.calls).toEqual([[19], [20]]);
    });

    it('omits an unknown meter state but still passes the current gas limit', async () => {
        const validateContract = vi.fn(() => ({ valid: true }));
        const suggestGasLimit = vi.fn(() => ({ suggested: 70000 }));
        const allocationSyntaxEnforced = vi.fn(() => true);
        const sdkRegistry = { get: vi.fn(() => ({
            validateContract,
            allocationSyntaxEnforced,
            contracts: { suggestGasLimit },
        })) };

        await contractValidate({ sdkRegistry, chainId: 'c', code: 'code', gasLimit: '90000' });
        await contractSuggestGasLimit({ sdkRegistry, chainId: 'c', code: 'code' });

        expect(validateContract).toHaveBeenCalledWith('code', { gasLimit: '90000' });
        expect(suggestGasLimit).toHaveBeenCalledWith('code');
        expect(allocationSyntaxEnforced).not.toHaveBeenCalled();
    });

    it('sends no meter option to an SDK without the resolver', async () => {
        expect(require('xchain-sdk/package.json').version).toBe('1.0.14');
        const contracts = new sdkModule.ContractUtils();
        const packedSuggestGasLimit = contracts.suggestGasLimit.bind(contracts);
        const suggestGasLimit = vi.fn((...args) => packedSuggestGasLimit(...args));
        contracts.suggestGasLimit = suggestGasLimit;
        const validateContract = vi.fn((...args) => (
            sdkModule.XChainSDK.prototype.validateContract.call({}, ...args)
        ));
        const sdk = { validateContract, contracts };
        const sdkRegistry = { get: vi.fn(() => sdk) };
        const code = 'module.exports = function main() { return 1; };';

        await expect(contractValidate({ sdkRegistry, chainId: 'bitcoin-mainnet', code }))
            .resolves.toMatchObject({ valid: true });
        await expect(contractSuggestGasLimit({ sdkRegistry, chainId: 'bitcoin-mainnet', code }))
            .resolves.toMatchObject({ suggested: expect.any(Number) });
        expect(validateContract).toHaveBeenCalledWith(code);
        expect(suggestGasLimit).toHaveBeenCalledWith(code);
    });
});
