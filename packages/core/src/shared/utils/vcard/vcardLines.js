// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

export const MAX_VCARD_BYTES = 10 * 1024 * 1024;
export const MAX_VCARD_CARDS = 1_000;
export const MAX_VCARD_LINE_BYTES = 1.5 * 1024 * 1024;
export const MAX_VCARD_PROPERTIES = 500;

const encoder = new TextEncoder();

export class VcardParseError extends Error {
    constructor(code, cardNumber, message) {
        super(cardNumber == null ? message : `Card ${cardNumber}: ${message}`);
        this.name = 'VcardParseError';
        this.code = code;
        this.cardNumber = cardNumber;
    }
}

function fail(code, cardNumber, message) {
    throw new VcardParseError(code, cardNumber, message);
}

function byteLength(value) {
    return encoder.encode(value).byteLength;
}

function isQuotedPrintableProperty(line) {
    const colon = delimiterIndex(line, ':');
    const header = colon < 0 ? line : line.slice(0, colon);
    return /(?:^|;)ENCODING\s*=\s*"?QUOTED-PRINTABLE"?(?=;|,|$)/i.test(header);
}

function unfoldedLines(text) {
    const physical = String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    const lines = [];
    let current = null;
    let quotedPrintable = false;

    const flush = () => {
        if (current == null) return;
        lines.push(current);
        current = null;
        quotedPrintable = false;
    };

    for (const physicalLine of physical) {
        const folded = /^[ \t]/.test(physicalLine);
        if (current == null) {
            current = folded ? physicalLine.slice(1) : physicalLine;
            quotedPrintable = isQuotedPrintableProperty(current);
            continue;
        }

        if (folded || (quotedPrintable && current.endsWith('='))) {
            if (quotedPrintable && current.endsWith('=')) current = current.slice(0, -1);
            current += folded ? physicalLine.slice(1) : physicalLine;
            continue;
        }

        flush();
        current = physicalLine;
        quotedPrintable = isQuotedPrintableProperty(current);
    }
    flush();
    return lines;
}

/**
 * Split vCard text into cards. BEGIN and END wrappers are not returned.
 *
 * @param {string} text
 * @returns {string[][]}
 */
export function splitVcards(text) {
    const source = String(text ?? '');
    if (byteLength(source) > MAX_VCARD_BYTES) {
        fail('FILE_TOO_LARGE', null, `vCard data exceeds ${MAX_VCARD_BYTES} bytes.`);
    }

    const cards = [];
    let card = null;
    let cardNumber = 0;
    let properties = 0;

    for (const line of unfoldedLines(source)) {
        const marker = line.trim().toUpperCase();
        if (marker === 'BEGIN:VCARD') {
            if (card) fail('NESTED_CARD', cardNumber, 'nested BEGIN:VCARD is not allowed.');
            cardNumber = cards.length + 1;
            if (cardNumber > MAX_VCARD_CARDS) {
                fail('TOO_MANY_CARDS', cardNumber, `more than ${MAX_VCARD_CARDS} cards are not allowed.`);
            }
            card = [];
            properties = 0;
            continue;
        }
        if (marker === 'END:VCARD') {
            if (!card) fail('UNPAIRED_END', cards.length + 1, 'END:VCARD has no matching BEGIN:VCARD.');
            cards.push(card);
            card = null;
            continue;
        }
        if (!card || line === '') continue;
        if (byteLength(line) > MAX_VCARD_LINE_BYTES) {
            fail('LINE_TOO_LONG', cardNumber, `an unfolded line exceeds ${MAX_VCARD_LINE_BYTES} bytes.`);
        }
        properties += 1;
        if (properties > MAX_VCARD_PROPERTIES) {
            fail('TOO_MANY_PROPERTIES', cardNumber, `more than ${MAX_VCARD_PROPERTIES} properties are not allowed.`);
        }
        card.push(line);
    }

    if (card) fail('UNPAIRED_BEGIN', cardNumber, 'BEGIN:VCARD has no matching END:VCARD.');
    return cards;
}

function delimiterIndex(value, delimiter) {
    let quoted = false;
    let escaped = false;
    for (let index = 0; index < value.length; index += 1) {
        const character = value[index];
        if (escaped) {
            escaped = false;
        } else if (character === '\\') {
            escaped = true;
        } else if (character === '"') {
            quoted = !quoted;
        } else if (!quoted && character === delimiter) {
            return index;
        }
    }
    return -1;
}

function splitOutsideQuotes(value, delimiter) {
    const parts = [];
    let start = 0;
    let quoted = false;
    let escaped = false;
    for (let index = 0; index < value.length; index += 1) {
        const character = value[index];
        if (escaped) {
            escaped = false;
        } else if (character === '\\') {
            escaped = true;
        } else if (character === '"') {
            quoted = !quoted;
        } else if (!quoted && character === delimiter) {
            parts.push(value.slice(start, index));
            start = index + 1;
        }
    }
    parts.push(value.slice(start));
    return parts;
}

function paramValues(value) {
    return splitOutsideQuotes(value, ',').map((part) => {
        const trimmed = part.trim();
        const unquoted = trimmed.startsWith('"') && trimmed.endsWith('"')
            ? trimmed.slice(1, -1)
            : trimmed;
        return unquoted.replace(/\\([\\"])/g, '$1');
    });
}

function decodeQuotedPrintable(value, charset) {
    const bytes = [];
    for (let index = 0; index < value.length;) {
        const hex = value.slice(index + 1, index + 3);
        if (value[index] === '=' && /^[0-9a-f]{2}$/i.test(hex)) {
            bytes.push(Number.parseInt(hex, 16));
            index += 3;
            continue;
        }
        const codePoint = value.codePointAt(index);
        const character = String.fromCodePoint(codePoint);
        const encoded = encoder.encode(character);
        bytes.push(...encoded);
        index += character.length;
    }

    let decoder;
    try {
        decoder = new TextDecoder(charset || 'utf-8');
    } catch {
        decoder = new TextDecoder('utf-8');
    }
    return decoder.decode(Uint8Array.from(bytes));
}

/**
 * Parse one unfolded property line. Parameter names and property names are
 * upper-case; parameter values retain their source case.
 *
 * @param {string} line
 */
export function parseProperty(line) {
    const source = String(line ?? '');
    const colon = delimiterIndex(source, ':');
    if (colon < 0) fail('INVALID_PROPERTY', null, 'a property has no value delimiter.');

    const parts = splitOutsideQuotes(source.slice(0, colon), ';');
    const qualifiedName = parts.shift() || '';
    const dot = qualifiedName.indexOf('.');
    const group = dot < 0 ? null : qualifiedName.slice(0, dot);
    const name = (dot < 0 ? qualifiedName : qualifiedName.slice(dot + 1)).toUpperCase();
    if (!name) fail('INVALID_PROPERTY', null, 'a property has no name.');

    const params = {};
    for (const parameter of parts) {
        if (!parameter) continue;
        const equals = delimiterIndex(parameter, '=');
        const key = (equals < 0 ? 'TYPE' : parameter.slice(0, equals)).trim().toUpperCase();
        const rawValue = equals < 0 ? parameter.trim() : parameter.slice(equals + 1);
        if (!key) continue;
        params[key] ||= [];
        for (const valuePart of paramValues(rawValue)) params[key].push(valuePart);
    }

    let value = source.slice(colon + 1);
    if ((params.ENCODING || []).some((encoding) => encoding.toUpperCase() === 'QUOTED-PRINTABLE')) {
        value = decodeQuotedPrintable(value, params.CHARSET?.[0]);
    }
    return { group, name, params, value };
}

export function unescapeText(value) {
    const source = String(value ?? '');
    const firstEscape = source.indexOf('\\');
    if (firstEscape < 0 || firstEscape + 1 >= source.length) return source;

    const parts = [];
    let start = 0;
    for (let index = firstEscape; index >= 0 && index + 1 < source.length;) {
        parts.push(source.slice(start, index));
        const escaped = source[index + 1];
        parts.push(escaped === 'n' || escaped === 'N' ? '\n' : escaped);
        start = index + 2;
        index = source.indexOf('\\', start);
    }
    parts.push(source.slice(start));
    return parts.join('');
}

function splitEscaped(value, delimiter) {
    const source = String(value ?? '');
    const parts = [];
    let start = 0;
    for (let index = 0; index < source.length; index += 1) {
        if (source[index] === '\\' && index + 1 < source.length) {
            index += 1;
        } else if (source[index] === delimiter) {
            parts.push(unescapeText(source.slice(start, index)));
            start = index + 1;
        }
    }
    parts.push(unescapeText(source.slice(start)));
    return parts;
}

export function splitStructured(value) {
    return splitEscaped(value, ';');
}

export function splitList(value) {
    return splitEscaped(value, ',');
}

export const unescapeVcard = unescapeText;
