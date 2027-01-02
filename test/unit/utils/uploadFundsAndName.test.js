// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import pako from 'pako';
import { describe, expect, it, vi } from 'vitest';
import { AES_GCM_ENVELOPE_BYTES } from '../../../packages/core/src/flows/fileSizeLimits.js';
import { planMultipartFile } from '../../../packages/core/src/flows/multipartFilePlan.js';
import { planMultipartStream } from '../../../packages/core/src/flows/multipartStreamPlan.js';
import { COMPRESSION_MAX_RATIO } from '../../../packages/core/src/flows/payloadCompression.js';
import { spendableCoinCount, spendableCoins } from '../../../packages/core/src/shared/hooks/useUploadFunds.js';
import { fileNameEnding, fileNameShown, onChainNameError } from '../../../packages/core/src/shared/utils/onChainFileName.js';
import { storedFileSize } from '../../../packages/core/src/shared/utils/storedFileSize.js';
import { uploadShortageHelp, uploadShortageMessage, uploadShortageText } from '../../../packages/core/src/shared/utils/uploadShortage.js';

describe('onChainNameError', () => {
    it('takes what the chain takes', () => {
        for (const name of ['', '   ', 'art.png', `  ${'n'.repeat(250)}  `, 'Füße 図 🎨.png', '"quotes", & <tags>']) {
            expect(onChainNameError(name)).toBeUndefined();
        }
    });

    it('counts like the chain, in UTF-16 units', () => {
        expect(onChainNameError('🎨'.repeat(125))).toBeUndefined();
        expect(onChainNameError('🎨'.repeat(126))).toBe("File name can't be longer than 250 characters.");
    });

    it('refuses half an emoji, which the encoder cannot write', () => {
        expect(onChainNameError('art\ud83c.png')).toMatch(/broken character/);
    });

    it('shows a trimmed name or says there is none, and reads endings', () => {
        expect(fileNameShown(' a.png ')).toBe('a.png');
        expect(fileNameShown('  ')).toBe('No file name');
        expect(['a.PNG', 'a.tar.gz', '.env', 'plain', 'a. b'].map(fileNameEnding)).toEqual(['png', 'gz', '', '', '']);
    });
});

describe('the balance an upload is held against', () => {
    const native = { tick: 'BTC', quantity: '5000' };

    it('is known only when the reading is complete', () => {
        expect(spendableCoins({ native }, 'BTC')).toBe(5000);
        expect(spendableCoins({ native: { ...native, quantity: 0 } }, 'BTC')).toBe(0);
        expect(spendableCoins({ native }, 'LTC')).toBeNull();
        expect(spendableCoins({ native: { ...native, pendingUnknown: true } }, 'BTC')).toBeNull();
        expect(spendableCoins({ native, unavailable: ['native'] }, 'BTC')).toBeNull();
        expect(spendableCoins({ native: { ...native, quantity: undefined } }, 'BTC')).toBeNull();
        expect(spendableCoins(null, 'BTC')).toBeNull();
    });

    it('counts coins only when they add up to it, without the ones set aside', () => {
        const coins = [{ value: 3000 }, { value: 2000 }, { value: 900, setAside: true }];
        expect(spendableCoinCount({ utxos: coins }, 5000)).toBe(2);
        expect(spendableCoinCount(coins, 5900)).toBeNull();
        expect(spendableCoinCount({}, 5000)).toBeNull();
    });
});

describe('storedFileSize', () => {
    const noise = (length) => {
        const bytes = new Uint8Array(length);
        let x = 0x2545f491;
        for (let i = 0; i < length; i += 1) {
            x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
            bytes[i] = x & 0xff;
        }
        return bytes;
    };
    const text = (length) => noise(length).map((byte) => 97 + (byte % 16));
    // Noise, then zeros: the more noise, the lower the compression ratio.
    const padded = (length, noisy) => {
        const bytes = new Uint8Array(length);
        bytes.set(noise(noisy));
        return bytes;
    };
    const ratioOf = (bytes) => bytes.length / pako.deflateRaw(bytes).length;
    // The two neighbours on either side of the greatest ratio.
    const edge = (length) => {
        let under = length;
        let over = 0;
        while (under - over > 1) {
            const middle = Math.floor((under + over) / 2);
            if (ratioOf(padded(length, middle)) > COMPRESSION_MAX_RATIO) over = middle;
            else under = middle;
        }
        return { under: padded(length, under), over: padded(length, over) };
    };
    const SMALL = 30_000;
    const LARGE = 700_000;
    const small = edge(SMALL);
    const large = edge(LARGE);
    const files = [
        ['small text', text(SMALL), true],
        ['small zeros', new Uint8Array(SMALL), false],
        ['small random', noise(SMALL), false],
        ['small, just under the ratio', small.under, true],
        ['small, just over the ratio', small.over, false],
        ['large text', text(LARGE), true],
        ['large zeros', new Uint8Array(LARGE), false],
        ['large random', noise(LARGE), false],
        ['large, just under the ratio', large.under, true],
        ['large, just over the ratio', large.over, false],
    ];
    const byReference = (bytes) => ({ size: bytes.length, file: { stream: () => new Response(bytes).body } });

    it.each(files)('is what the planners store: %s', async (_name, bytes, compressed) => {
        const plan = await planMultipartFile(bytes, {}, { carrier: 'envelope' });
        const streamed = await planMultipartStream({
            size: bytes.length, name: 'a.bin', type: '', readSlice: async (start, end) => bytes.slice(start, end),
        }, {}, { carrier: 'envelope' });
        expect(plan.compressed).toBe(compressed);
        expect(streamed.totalBytes).toBe(plan.totalBytes);
        expect(await storedFileSize({ bytes })).toBe(plan.totalBytes);
        expect(await storedFileSize(byReference(bytes))).toBe(plan.totalBytes);
    });

    it.each(files)('is what the encrypted plan stores before its envelope: %s', async (_name, bytes) => {
        const plan = await planMultipartFile(bytes, {}, {
            carrier: 'envelope', gate: { ticker: 'PASS', key: new Uint8Array(32).fill(7) },
        });
        expect(await storedFileSize({ bytes }) + AES_GCM_ENVELOPE_BYTES).toBe(plan.totalBytes);
    });

    it('keeps a file as it is when its compressed form is not smaller', async () => {
        expect(await storedFileSize({ bytes: Uint8Array.of(1, 2, 3) })).toBe(3);
    });

    it('stays unknown where the file cannot be read, or nobody waits for it', async () => {
        expect(await storedFileSize({ size: LARGE, file: {} })).toBeNull();
        const abort = new AbortController();
        abort.abort();
        expect(await storedFileSize(byReference(large.under), abort.signal)).toBeNull();
    });

    it('does not read a file past the size worth reading', async () => {
        const stream = vi.fn();
        expect(await storedFileSize({ size: 300 * 1024 * 1024, file: { stream } })).toBeNull();
        expect(stream).not.toHaveBeenCalled();
    });
});

describe('uploadShortageMessage', () => {
    const refusal = new Error('insufficient funds: selected inputs total 1000 but 2000 is required (outputs 1500 + fee 500)');

    it('names the larger of the whole need and the refused sum', () => {
        expect(uploadShortageMessage(refusal, { ticker: 'BTC', need: 9000 }))
            .toBe('Not enough BTC for this file. The whole upload sets aside up to about 0.00009 BTC, and what is left over comes back. This address must hold at least 0.00002 BTC. It holds 0.00001 BTC. Choose a smaller file or a lower fee, or add BTC. Nothing was signed.');
        expect(uploadShortageMessage(refusal, { ticker: 'BTC', need: null })).toContain('0.00002 BTC');
    });

    it('does not say nothing was signed when parts may be on the chain', () => {
        expect(uploadShortageMessage(refusal, { ticker: 'BTC' }, { parts: true })).not.toContain('Nothing was signed');
    });

    it('leaves reserved coins and every other error to their own words', () => {
        expect(uploadShortageMessage(new Error(`${refusal.message}; 2 candidate input(s) are reserved by a transaction`), { ticker: 'BTC' })).toBeNull();
        expect(uploadShortageMessage(new Error('Encoder offline'), { ticker: 'BTC', need: 9000, balance: 1 })).toBeNull();
        expect(uploadShortageMessage(null, { ticker: 'BTC' })).toBeNull();
    });

    it('names the unfinished upload that holds the coins instead of asking for more', () => {
        const funds = { ticker: 'BTC', need: 9000, balance: 1000, coinsInUpload: true };
        expect(uploadShortageText(funds)).toBe('This is more than the free coins at this address. The other coins are set aside for an unfinished upload. Open Publish File and choose Continue or Discard, then try again.');
        expect(uploadShortageText({ ...funds, balance: 0 })).toBe('Every coin at this address is set aside for an unfinished upload. Open Publish File and choose Continue or Discard, then try again.');
        expect(uploadShortageHelp({ ...funds, covers: 20_480 })).toBe('');
    });

    it('names a size only when one is known', () => {
        expect(uploadShortageHelp({ ticker: 'BTC', covers: 20_480 })).toBe('A file of up to about 20 KB fits this balance. Choose a smaller file or a lower fee, or add BTC.');
        expect(uploadShortageHelp({ ticker: 'BTC', covers: null })).toBe('Choose a smaller file or a lower fee, or add BTC.');
    });
});
