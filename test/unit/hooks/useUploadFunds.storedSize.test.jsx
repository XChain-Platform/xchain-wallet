// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { planMultipartFile } from '../../../packages/core/src/flows/multipartFilePlan.js';
import { multipartUploadNeed } from '../../../packages/core/src/flows/uploadFunds.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { useUploadFunds } from '../../../packages/core/src/shared/hooks/useUploadFunds.js';

const descriptor = defaultRegistry().get('bitcoin-mainnet');
const fee = { extraVbytes: 0, priced: true };
// Letters drawn from sixteen, so the file compresses to about half.
const text = (length) => {
    let x = 7;
    return Uint8Array.from({ length }, () => {
        x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
        return 97 + ((x >> 16) & 15);
    });
};

function fundsFor({ bytes, balance, heldForUpload, gated = false }) {
    const upload = {
        method: 'standard',
        multipart: { options: { standard: { multipart: true, pending: false } } },
        request: {
            descriptor,
            fromAddress: { address: 'an-address' },
            feeEstimate: { unit: 'sat/vB', rateValue: 3 },
            file: { bytes, size: bytes.length, name: 'a.bin' },
            metadata: {},
            context: gated ? { gateTicker: 'PASS' } : {},
            compiledBytesFor: () => 0,
        },
    };
    const messaging = {
        getAddressBalances: async () => ({ native: { tick: 'BTC', quantity: String(balance), heldForUpload } }),
        getAddressUtxos: async () => [],
    };
    return renderHook(() => useUploadFunds({ messaging, chainId: 'bitcoin-mainnet', upload, fee, gated }));
}

async function plannedNeed(bytes, gate) {
    const meta = { name: 'a.bin' };
    const plan = await planMultipartFile(bytes, meta, { carrier: 'standard', ...(gate ? { gate } : {}) });
    return multipartUploadNeed({
        method: 'standard', descriptor, perByte: 3, pricedBytes: plan.totalBytes, meta, gate, compression: plan.compression,
    });
}

describe('the cost an upload in parts is held against', () => {
    it('counts a file of zeros whole, because the planner stores it whole', async () => {
        const bytes = new Uint8Array(30_000);
        const hook = fundsFor({ bytes, balance: 1000 });
        await waitFor(() => expect(hook.result.current.short).toBe(true));
        expect(hook.result.current.need).toBe((await plannedNeed(bytes)).need);
    });

    it('names the coins of an unfinished upload only when they would cover it', async () => {
        const bytes = new Uint8Array(30_000);
        for (const [heldForUpload, named] of [['100000000', true], ['1000', false], [undefined, false]]) {
            const hook = fundsFor({ bytes, balance: 1000, heldForUpload });
            await waitFor(() => expect(hook.result.current.short).toBe(true));
            expect(hook.result.current.coinsInUpload).toBe(named);
        }
    });

    it('counts all an encrypted file carries beside its content', async () => {
        const bytes = text(60_000);
        const gate = { ticker: 'PASS', key: new Uint8Array(32).fill(7) };
        const hook = fundsFor({ bytes, balance: 1000, gated: true });
        await waitFor(() => expect(hook.result.current.known).toBe(true));
        expect(hook.result.current.need).toBe((await plannedNeed(bytes, gate)).need);
    });
});
