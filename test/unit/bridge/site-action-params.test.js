// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import sdkModule from 'xchain-sdk';
import {
    normalizeSiteActionField,
    screenSiteActionParams,
    uniformSiteActionParams,
} from '../../../packages/extension/src/bridge/siteActionParams.js';

describe('screenSiteActionParams', () => {
    it.each([null, undefined, true, 42, 'params', Symbol('params'), () => ({})])(
        'refuses non-object input %#',
        (params) => {
            expect(screenSiteActionParams(params)).toEqual({
                ok: false,
                code: 'INVALID_PARAMS',
                fields: [],
            });
        },
    );

    it('reports every present refused field in contract order', () => {
        const params = {
            encoding: undefined,
            utxos: [],
            legs: [],
            customOutputs: null,
            prebuiltPsbt: false,
        };

        expect(screenSiteActionParams(params)).toEqual({
            ok: false,
            code: 'INVALID_PARAMS',
            fields: ['legs', 'prebuiltPsbt', 'utxos', 'customOutputs', 'encoding'],
        });
    });

    it.each(['LEGS', 'Legs', 'PREBUILT_PSBT', 'CustomOutputs', 'Encoding'])(
        'refuses SDK-normalized field spelling %s',
        (field) => {
            const result = screenSiteActionParams({ [field]: [] });
            expect(result).toMatchObject({ ok: false, code: 'INVALID_PARAMS', fields: [field] });
        },
    );

    it('refuses a forbidden field inherited from the prototype', () => {
        const params = Object.create({ utxos: [] });
        params.action = 'SEND';

        expect(screenSiteActionParams(params)).toEqual({
            ok: false,
            code: 'INVALID_PARAMS',
            fields: ['utxos'],
        });
    });

    it('returns a null-prototype shallow copy without fee controls', () => {
        const nested = { tick: 'BTC' };
        const marker = Symbol('marker');
        const params = {
            action: 'SEND',
            nested,
            fee: 1,
            feePerKb: 2,
            rbf: true,
            [marker]: 'kept',
        };

        const result = screenSiteActionParams(params);

        expect(result.ok).toBe(true);
        expect(Object.getPrototypeOf(result.params)).toBe(null);
        expect(Reflect.ownKeys(result.params)).toEqual(['action', 'nested', marker]);
        expect(result.params.action).toBe('SEND');
        expect(result.params.nested).toBe(nested);
        expect(result.params[marker]).toBe('kept');
        expect(params).toEqual({
            action: 'SEND',
            nested,
            fee: 1,
            feePerKb: 2,
            rbf: true,
            [marker]: 'kept',
        });
    });

    it('does not copy an inherited __proto__ key', () => {
        const prototype = Object.create(null);
        Object.defineProperty(prototype, '__proto__', {
            value: { polluted: true },
            enumerable: true,
        });
        const params = Object.create(prototype);
        params.action = 'SEND';

        const result = screenSiteActionParams(params);

        expect(result.ok).toBe(true);
        expect(Object.getPrototypeOf(result.params)).toBe(null);
        expect(Object.hasOwn(result.params, '__proto__')).toBe(false);
        expect(result.params.polluted).toBeUndefined();
        expect(result.params.action).toBe('SEND');
    });

    it('copies an own __proto__ key as inert data', () => {
        const params = JSON.parse('{"action":"SEND","__proto__":{"polluted":true}}');

        const result = screenSiteActionParams(params);

        expect(result.ok).toBe(true);
        expect(Object.getPrototypeOf(result.params)).toBe(null);
        expect(Object.hasOwn(result.params, '__proto__')).toBe(true);
        expect(result.params.__proto__).toEqual({ polluted: true });
        expect(result.params.polluted).toBeUndefined();
    });
});

describe('the names of the fields', () => {
    const SDK = sdkModule.XChainSDK || sdkModule.default || sdkModule;
    const { util } = new SDK({ network: 'bitcoin-regtest' });

    it('are spelled as the SDK spells them', () => {
        for (const name of [
            'TICK', 'tick', 'Tick', 'tICK', 'maxSupply', 'MaxSupply', 'max_supply', 'MAX_SUPPLY', 'MAXSupply', 'maxsupply',
            'coin1ActionIndex', 'COIN1_ACTION_INDEX', 'coin1actionIndex', 'a__b', '_tick', 'tick ', 'tick-1', 'ti.ck', '1', '', 'straße',
        ]) {
            expect(Object.keys(util.normalizeFields({ [name]: 1 }))).toEqual([normalizeSiteActionField(name)]);
        }
    });

    it('are handed on in capitals', () => {
        expect({ ...uniformSiteActionParams({ maxSupply: '1', TICK: 'GOLD', lock_mint: 1 }) })
            .toEqual({ MAX_SUPPLY: '1', TICK: 'GOLD', LOCK_MINT: 1 });
    });
});
