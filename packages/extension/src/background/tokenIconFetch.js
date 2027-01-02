// Copyright © 2025–2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// tokenIcons.index and tokenIcons.picture read a token's icon from the explorer the
// wallet already uses for that chain. A page names a chain and a token, never an
// address, so neither route is a general-purpose fetch, and no token owner's server
// is ever contacted.

import { endpointOverridesFromSettings, joinEndpoint } from '../../../core/src/sdk/SDKRegistry.js';
import { isProtocolCoinTicker, tickerForCoin } from '../../../core/src/registry/coinTicker.js';
import { safeHttpUrl } from '../../../core/src/shared/utils/externalUrl.js';

export const TOKEN_ICON_INDEX_MAX_BYTES = 4 * 1024 * 1024;
export const TOKEN_ICON_MAX_BYTES = 320 * 1024;
const TOKEN_ICON_TIMEOUT_MS = 8000;
const SMALL = 64;
const LARGE = 256;
const NETWORKS = new Set(['mainnet', 'testnet', 'regtest']);
const MARK = /^[0-9a-f]{12}$/;
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const refused = (error, status = 0) => ({ ok: false, status, error });

async function readCapped(response, maxBytes) {
    if (Number(response.headers?.get?.('content-length')) > maxBytes) return null;
    if (typeof response.body?.getReader !== 'function') {
        const whole = new Uint8Array(await response.arrayBuffer());
        return whole.length <= maxBytes ? whole : null;
    }
    const reader = response.body.getReader();
    const parts = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            return null;
        }
        parts.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        bytes.set(part, at);
        at += part.byteLength;
    }
    return bytes;
}

// A PNG no larger than asked for, read from its header, so a small file cannot unpack into a huge picture.
function isIconPicture(bytes, side) {
    if (bytes.length < 33 || PNG_START.some((byte, at) => bytes[at] !== byte)) return false;
    const numberAt = (at) => bytes[at] * 2 ** 24 + bytes[at + 1] * 2 ** 16 + bytes[at + 2] * 2 ** 8 + bytes[at + 3];
    const width = numberAt(16);
    const height = numberAt(20);
    return width > 0 && height > 0 && width <= side && height <= side;
}

function pngDataUrl(bytes) {
    let text = '';
    for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
    return `data:image/png;base64,${btoa(text)}`;
}

/**
 * @param {{ fetch?: typeof globalThis.fetch, timeoutMs?: number }} [deps]
 */
export function createTokenIconHandlers({ fetch = (...args) => globalThis.fetch(...args), timeoutMs = TOKEN_ICON_TIMEOUT_MS } = {}) {
    // The explorer in force. Unreadable settings name none, so a custom one is never bypassed.
    async function iconPlace(chainId, { vault, chainRegistry }) {
        const descriptor = typeof chainId === 'string' ? chainRegistry.get(chainId) : null;
        const base = tickerForCoin(descriptor?.coin);
        if (!descriptor || !isProtocolCoinTicker(base) || !NETWORKS.has(descriptor.networkKind)) return null;
        const settings = await vault.settings.get();
        if (!settings) return null;
        const explorer = endpointOverridesFromSettings(settings, chainRegistry)[chainId]?.explorerUrl
            || joinEndpoint(descriptor.explorer);
        const source = safeHttpUrl(explorer)?.replace(/\/+$/, '');
        return source ? { source, folder: `${source}/icon/${base}/${descriptor.networkKind}` } : null;
    }

    async function read(url, maxBytes) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, {
                method: 'GET',
                redirect: 'error',
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                signal: controller.signal,
            });
            if (!response?.ok) return refused('icon unavailable', Number(response?.status) || 0);
            const bytes = await readCapped(response, maxBytes);
            return bytes ? { ok: true, bytes } : refused('icon too large', response.status);
        } catch (err) {
            return refused(err?.message ? String(err.message) : String(err));
        } finally {
            clearTimeout(timer);
        }
    }

    return {
        /** Which tokens of a chain have an icon, as pairs of the exact name and the mark of its picture. */
        async index(req, deps) {
            const place = await iconPlace(req?.chainId, deps).catch(() => null);
            if (!place) return refused('no explorer for this chain');
            const answer = await read(`${place.folder}/index.json`, TOKEN_ICON_INDEX_MAX_BYTES);
            if (!answer.ok) return answer;
            let doc = null;
            try { doc = JSON.parse(new TextDecoder().decode(answer.bytes)); } catch { /* an explorer without icons */ }
            if (doc?.v !== 1 || !Array.isArray(doc.icons)) return refused('not an icon list');
            return {
                ok: true,
                source: place.source,
                icons: doc.icons.filter((pair) => Array.isArray(pair) && typeof pair[0] === 'string' && MARK.test(pair[1]))
                    .map(([tick, mark]) => [tick, mark]),
            };
        },

        /** One picture the list named, 64 or 256 pixels wide, as a data: URL. */
        async picture(req, deps) {
            const { chainId, tick, mark, large } = /** @type {any} */ (req ?? {});
            if (typeof tick !== 'string' || !tick || typeof mark !== 'string' || !MARK.test(mark)) return refused('not an icon');
            const place = await iconPlace(chainId, deps).catch(() => null);
            if (!place) return refused('no explorer for this chain');
            let url;
            try {
                // Many web servers refuse a slash in a path, even an encoded one, so such a name goes behind the "?".
                const slash = tick.includes('/');
                url = `${place.folder}/${slash ? '_' : encodeURIComponent(tick)}.png?v=${mark}`
                    + `${large === true ? '' : `&s=${SMALL}`}${slash ? `&t=${encodeURIComponent(tick)}` : ''}`;
            } catch {
                return refused('not an icon');
            }
            const answer = await read(url, TOKEN_ICON_MAX_BYTES);
            if (!answer.ok) return answer;
            if (!isIconPicture(answer.bytes, large === true ? LARGE : SMALL)) return refused('not an icon picture');
            return { ok: true, source: place.source, src: pngDataUrl(answer.bytes) };
        },
    };
}
