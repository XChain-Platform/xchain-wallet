// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sha256 } from '@noble/hashes/sha2';

export const WATCH_GLYPH = Object.freeze({ kind: 'glyph' });
export const MAX_WATCH_IMAGE_BYTES = 5 * 1024 * 1024;

function exportCanvas(canvas, type, quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob?.size) resolve(blob);
            else reject(new Error('canvas export failed'));
        }, type, quality);
    });
}

function hasAlpha(context, width, height) {
    const pixels = context.getImageData(0, 0, width, height).data;
    for (let index = 3; index < pixels.length; index += 4) {
        if (pixels[index] !== 255) return true;
    }
    return false;
}

function hex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Decode a blob through an image element, which reads SVG where createImageBitmap does not. */
async function loadImageElement(source) {
    const url = globalThis.URL.createObjectURL(source);
    try {
        const image = new globalThis.Image();
        image.src = url;
        await image.decode();
        return {
            image,
            width: image.naturalWidth,
            height: image.naturalHeight,
            release: () => globalThis.URL.revokeObjectURL(url),
        };
    } catch (error) {
        globalThis.URL.revokeObjectURL(url);
        throw error;
    }
}

export async function rasterWatchImage(source, options = {}) {
    const settings = typeof options === 'string' ? { kind: options } : options;
    const kind = settings.kind ?? 'icon';
    const createBitmap = settings.createImageBitmap ?? globalThis.createImageBitmap;
    const loadImage = settings.loadImage ?? loadImageElement;
    const createCanvas = settings.createCanvas
        ?? (() => globalThis.document.createElement('canvas'));
    let bitmap;
    let release;
    try {
        if (kind !== 'icon' && kind !== 'artwork') throw new Error('invalid image kind');
        if (source?.size > MAX_WATCH_IMAGE_BYTES) throw new Error('image too large');
        let drawable;
        let sourceWidth;
        let sourceHeight;
        try {
            bitmap = await createBitmap(source);
            drawable = bitmap;
            sourceWidth = bitmap.width;
            sourceHeight = bitmap.height;
        } catch (error) {
            // createImageBitmap refuses SVG, the format of the demo wallet's token tiles and of
            // many token images, so only those fall through to an image element.
            if (!/svg/i.test(source?.type ?? '')) throw error;
            const loaded = await loadImage(source);
            release = loaded.release;
            drawable = loaded.image;
            // An SVG with only a viewBox has no natural size; an icon is drawn at 96 px anyway.
            sourceWidth = loaded.width || 96;
            sourceHeight = loaded.height || 96;
        }
        if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight)
            || sourceWidth < 1 || sourceHeight < 1) throw new Error('invalid image size');

        const scale = kind === 'icon' ? 1 : 400 / Math.max(sourceWidth, sourceHeight);
        const width = kind === 'icon' ? 96 : Math.max(1, Math.round(sourceWidth * scale));
        const height = kind === 'icon' ? 96 : Math.max(1, Math.round(sourceHeight * scale));
        const canvas = createCanvas();
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('canvas unavailable');
        context.drawImage(drawable, 0, 0, width, height);

        const type = kind === 'artwork' && !hasAlpha(context, width, height)
            ? 'image/jpeg' : 'image/png';
        const blob = await exportCanvas(canvas, type, type === 'image/jpeg' ? 0.8 : undefined);
        const hash = hex(sha256(new Uint8Array(await blob.arrayBuffer())));
        const name = `${hash}.${type === 'image/jpeg' ? 'jpg' : 'png'}`;
        return { kind: 'image', hash, name, blob, width, height };
    } catch {
        return WATCH_GLYPH;
    } finally {
        bitmap?.close?.();
        release?.();
    }
}

export function rasterWatchIcon(source, options) {
    return rasterWatchImage(source, { ...options, kind: 'icon' });
}

export function rasterWatchArtwork(source, options) {
    return rasterWatchImage(source, { ...options, kind: 'artwork' });
}
