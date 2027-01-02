// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// storedFileSize: how many bytes of a picked file reach the chain. It deflates
// with the planners' own library and asks their rule which form is stored:
// another deflater differs by a few bytes, enough to land across the ratio.

import pako from 'pako';
import { storesCompressed } from '../../flows/payloadCompression.js';

// Small enough to deflate at once without a visible pause.
const INLINE_BYTES = 512 * 1024;
// Past this the read itself takes long, so nothing is claimed.
const STREAM_BYTES = 256 * 1024 * 1024;
const SLICE_BYTES = 64 * 1024;
// Work between two pauses stays under one frame.
const BUSY_MS = 8;

const pause = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function* slicesOf(bytes) {
    for (let start = 0; start < bytes.length; start += SLICE_BYTES) {
        yield bytes.subarray(start, start + SLICE_BYTES);
    }
}

async function* chunksOf(blob) {
    const reader = blob.stream().getReader();
    let done = false;
    try {
        for (;;) {
            const next = await reader.read();
            done = next.done;
            if (done) return;
            yield* slicesOf(next.value);
        }
    } finally {
        if (!done) await reader.cancel();
    }
}

async function deflatedSize(chunks, signal) {
    const deflater = new pako.Deflate({ raw: true });
    let total = 0;
    deflater.onData = (chunk) => { total += chunk.length; };
    let since = Date.now();
    for await (const chunk of chunks) {
        if (signal?.aborted) return null;
        deflater.push(chunk, false);
        if (Date.now() - since > BUSY_MS) {
            await pause();
            since = Date.now();
        }
    }
    deflater.push(new Uint8Array(), true);
    return deflater.err ? null : total;
}

/**
 * @param {{ size?: number, file?: Blob | null, bytes?: Uint8Array | null }} picked
 * @param {AbortSignal} [signal]
 * @returns {Promise<number | null>}  null when it cannot be known here
 */
export async function storedFileSize(picked, signal) {
    const size = picked?.bytes?.length ?? picked?.size;
    if (!(size > 0) || size > STREAM_BYTES) return null;
    const stored = (deflated) => (storesCompressed(size, deflated) ? deflated : size);
    if (picked.bytes && size <= INLINE_BYTES) return stored(pako.deflateRaw(picked.bytes).length);
    if (!picked.bytes && typeof picked.file?.stream !== 'function') return null;
    try {
        const deflated = await deflatedSize(picked.bytes ? slicesOf(picked.bytes) : chunksOf(picked.file), signal);
        return deflated === null ? null : stored(deflated);
    } catch {
        return null;
    }
}
