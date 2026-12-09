// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { scaleImportPhotos } from '../../../../packages/core/src/shared/utils/contactImportPhotos.js';

const row = (index, photo, include = true) => ({ index, include, candidate: { photo } });
const photo = (type, bytes) => ({ type, base64: Buffer.from(bytes).toString('base64') });

describe('scaleImportPhotos', () => {
    it('scales included photos serially in plan order', async () => {
        let settleFirst;
        const first = new Promise((resolve) => { settleFirst = resolve; });
        const scale = vi.fn()
            .mockImplementationOnce(() => first)
            .mockResolvedValueOnce('scaled-second');
        const pending = scaleImportPhotos([
            row(2, photo('image/png', [1])),
            row(0, photo('image/jpeg', [2])),
        ], scale);

        await vi.waitFor(() => expect(scale).toHaveBeenCalledTimes(1));
        settleFirst('scaled-first');
        await expect(pending).resolves.toEqual(['scaled-second', undefined, 'scaled-first']);
        expect(scale.mock.calls.map(([blob]) => blob.type)).toEqual(['image/png', 'image/jpeg']);
    });

    it('passes a Blob with the decoded type and byte length', async () => {
        const scale = vi.fn().mockResolvedValue('scaled');
        await scaleImportPhotos([row(0, photo('image/webp', [0, 127, 255]))], scale);
        expect(scale.mock.calls[0][0]).toBeInstanceOf(Blob);
        expect(scale.mock.calls[0][0]).toMatchObject({ type: 'image/webp', size: 3 });
    });

    it('drops a rejected or unusable photo without stopping later rows', async () => {
        const scale = vi.fn()
            .mockRejectedValueOnce(new Error('failed'))
            .mockResolvedValueOnce('scaled-second')
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce('');
        const result = await scaleImportPhotos([
            row(0, photo('image/png', [1])),
            row(1, photo('image/png', [2])),
            row(2, photo('image/png', [3])),
            row(3, photo('image/png', [4])),
            row(4, { type: 'image/png', base64: '%' }),
        ], scale);
        expect(result).toEqual([undefined, 'scaled-second']);
        expect(result[2]).toBeUndefined();
        expect(result[3]).toBeUndefined();
        expect(result[4]).toBeUndefined();
        expect(scale).toHaveBeenCalledTimes(4);
    });

    it('does not scale excluded rows or rows without photos', async () => {
        const scale = vi.fn();
        await expect(scaleImportPhotos([
            row(0, photo('image/png', [1]), false),
            row(1, undefined),
        ], scale)).resolves.toEqual([]);
        expect(scale).not.toHaveBeenCalled();
    });

    it('returns an empty array for an empty or missing plan', async () => {
        await expect(scaleImportPhotos([], vi.fn())).resolves.toEqual([]);
        await expect(scaleImportPhotos(undefined, vi.fn())).resolves.toEqual([]);
    });
});
