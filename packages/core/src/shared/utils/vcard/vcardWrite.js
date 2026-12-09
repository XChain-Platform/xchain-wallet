// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** @param {unknown} value */
export function escapeText(value) {
    return String(value ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;');
}

/** @param {unknown} value */
export function escapeParam(value) {
    const text = String(value ?? '').replace(/"/g, '');
    return /[:;, ]/.test(text) ? `"${text}"` : text;
}

/** @param {unknown} value */
export function foldLine(value) {
    const bytes = encoder.encode(String(value ?? ''));
    const chunks = [];
    let offset = 0;
    let limit = 75;

    while (bytes.length - offset > limit) {
        let end = offset + limit;
        while ((bytes[end] & 0xc0) === 0x80) end -= 1;
        chunks.push(decoder.decode(bytes.subarray(offset, end)));
        offset = end;
        limit = 74;
    }
    chunks.push(decoder.decode(bytes.subarray(offset)));
    return chunks.join('\r\n ');
}

/**
 * @param {string} name
 * @param {Record<string, unknown> | null | undefined} params
 * @param {unknown} value
 * @param {string} [group]
 */
export function property(name, params, value, group) {
    const prefix = group ? `${group}.` : '';
    const parameters = Object.entries(params || {})
        .map(([key, parameter]) => `;${key}=${escapeParam(parameter)}`)
        .join('');
    return foldLine(`${prefix}${name}${parameters}:${String(value ?? '')}`);
}
