// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import {
    encodingMethodSizes,
    estimateEncodingCosts,
} from '../../../packages/core/src/flows/encodingCosts.js';
import { automaticEncodingForPayload } from '../../../packages/core/src/flows/uploadMethod.js';

const BTC = defaultRegistry().get('bitcoin-mainnet');

describe('encodingCosts', () => {
    it('uses the encoder Standard lane choice at the OP_RETURN boundary', () => {
        expect(automaticEncodingForPayload(41)).toBe('OP_RETURN');
        expect(automaticEncodingForPayload(76)).toBe('OP_RETURN');
        expect(automaticEncodingForPayload(77)).toBe('P2SH');
    });

    it('sizes every carrier locally and includes both transactions for pair methods', () => {
        expect(encodingMethodSizes({ payloadBytes: 41, descriptor: BTC })).toEqual({
            automatic: 166,
            OP_RETURN: 166,
            P2SH: 431,
            P2WSH: 308,
            MULTISIGN: 400,
            TAPROOT: 285,
        });
    });

    it('prices every size at the supplied form rate without changing the size', () => {
        const costs = estimateEncodingCosts({
            payloadBytes: 41,
            descriptor: BTC,
            feeEstimate: { unit: 'sat/vB', rateValue: 8 },
        });
        expect(costs.OP_RETURN).toEqual({ vbytes: 166, sats: 1328, coinAmount: '0.00001328' });
        expect(costs.P2SH).toEqual({ vbytes: 431, sats: 3448, coinAmount: '0.00003448' });
        expect(costs.P2WSH).toEqual({ vbytes: 308, sats: 2464, coinAmount: '0.00002464' });
        expect(costs.MULTISIGN).toEqual({ vbytes: 400, sats: 3200, coinAmount: '0.000032' });
        expect(costs.TAPROOT).toEqual({ vbytes: 285, sats: 2280, coinAmount: '0.0000228' });
    });

    it('retains sizes without a rate and drops an oversized OP_RETURN choice', () => {
        const costs = estimateEncodingCosts({ payloadBytes: 1000, descriptor: BTC });
        expect(costs.automatic).toEqual({ vbytes: 1835 });
        expect(costs.OP_RETURN).toBeNull();
        expect(costs.MULTISIGN).toEqual({ vbytes: 6800 });
        expect(costs.TAPROOT).toEqual({ vbytes: 527 });
    });
});
