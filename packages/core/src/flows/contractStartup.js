// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// contractStartup: the one answer to "does the network run start-up code when
// this contract is published?". The network runs it when the module exports
// `initialize` or when the publish carries constructor parameters. A source that
// cannot be read for certain answers yes.

const STARTUP_EXPORT = 'initialize';
const ID_START = /[\p{ID_Start}$_\\]/u;
const ID_PART = /[\p{ID_Continue}$\u200c\u200d\\]/u;
const REGEX_AFTER_WORD = new Set([
    'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof',
]);
const SIMPLE_ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };

class UnreadableSource extends Error {}

// A character and its length from the escape that starts at `at` (the backslash).
function readEscape(text, at) {
    const next = text[at + 1];
    if (next === undefined) throw new UnreadableSource();
    if (next === 'x') {
        const hex = text.slice(at + 2, at + 4);
        if (!/^[0-9a-f]{2}$/i.test(hex)) throw new UnreadableSource();
        return { char: String.fromCharCode(parseInt(hex, 16)), length: 4 };
    }
    if (next === 'u') {
        const braced = /^\{([0-9a-f]{1,6})\}/i.exec(text.slice(at + 2, at + 10));
        const hex = braced ? braced[1] : text.slice(at + 2, at + 6);
        const code = parseInt(hex, 16);
        if (!/^[0-9a-f]+$/i.test(hex) || (!braced && hex.length !== 4) || code > 0x10ffff) {
            throw new UnreadableSource();
        }
        return { char: String.fromCodePoint(code), length: braced ? braced[0].length + 2 : 6 };
    }
    if (next === '\r' && text[at + 2] === '\n') return { char: '', length: 3 };
    if (/[\n\r\u2028\u2029]/.test(next)) return { char: '', length: 2 };
    return { char: SIMPLE_ESCAPES[next] ?? next, length: 2 };
}

function readWord(text, start) {
    let at = start;
    let word = '';
    while (at < text.length) {
        const char = String.fromCodePoint(text.codePointAt(at));
        if (!ID_PART.test(char)) break;
        if (char === '\\') {
            const escape = readEscape(text, at);
            word += escape.char;
            at += escape.length;
        } else {
            word += char;
            at += char.length;
        }
    }
    return { word, end: at };
}

function readRegex(text, start) {
    let inClass = false;
    for (let at = start + 1; at < text.length; at += 1) {
        const char = text[at];
        if (/[\n\r]/.test(char)) break;
        if (char === '\\') at += 1;
        else if (char === '[') inClass = true;
        else if (char === ']') inClass = false;
        else if (char === '/' && !inClass) return readWord(text, at + 1).end;
    }
    throw new UnreadableSource();
}

/** The tokens of a script with comments dropped and names and strings decoded. */
function tokenize(text) {
    const tokens = [];
    // One entry per open brace: true for the brace of a template substitution.
    const braces = [];
    let at = 0;
    const readTemplate = (from) => {
        let value = '';
        for (let i = from; i < text.length;) {
            if (text[i] === '\\') {
                const escape = readEscape(text, i);
                value += escape.char;
                i += escape.length;
            } else if (text[i] === '`') {
                return { value, end: i + 1, open: false };
            } else if (text[i] === '$' && text[i + 1] === '{') {
                return { value, end: i + 2, open: true };
            } else {
                value += text[i];
                i += 1;
            }
        }
        throw new UnreadableSource();
    };
    const pushTemplate = (from, whole) => {
        const part = readTemplate(from);
        tokens.push(whole && !part.open ? { type: 'string', value: part.value }
            : { type: 'template', value: part.value, part: whole ? 'head' : (part.open ? 'middle' : 'tail') });
        if (part.open) braces.push(true);
        at = part.end;
    };
    while (at < text.length) {
        const char = text[at];
        const previous = tokens.at(-1);
        if (/\s/.test(char)) {
            at += 1;
        } else if (char === '/' && text[at + 1] === '/') {
            while (at < text.length && !/[\n\r\u2028\u2029]/.test(text[at])) at += 1;
        } else if (char === '/' && text[at + 1] === '*') {
            const end = text.indexOf('*/', at + 2);
            if (end === -1) throw new UnreadableSource();
            at = end + 2;
        } else if (char === "'" || char === '"') {
            let value = '';
            at += 1;
            while (text[at] !== char) {
                if (at >= text.length || /[\n\r]/.test(text[at])) throw new UnreadableSource();
                if (text[at] === '\\') {
                    const escape = readEscape(text, at);
                    value += escape.char;
                    at += escape.length;
                } else {
                    value += text[at];
                    at += 1;
                }
            }
            at += 1;
            tokens.push({ type: 'string', value });
        } else if (char === '`') {
            pushTemplate(at + 1, true);
        } else if (char === '/') {
            const division = previous && (previous.type === 'number' || previous.type === 'string'
                || previous.type === 'template'
                || (previous.type === 'word' && !REGEX_AFTER_WORD.has(previous.value))
                || (previous.type === 'mark' && [')', ']', '}'].includes(previous.value)));
            if (division) {
                tokens.push({ type: 'mark', value: '/' });
                at += 1;
            } else {
                at = readRegex(text, at);
                tokens.push({ type: 'regex', value: '' });
            }
        } else if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(text[at + 1] || ''))) {
            const number = /^(?:0[xob][0-9a-f_]+|[0-9_]*\.?[0-9_]*(?:e[+-]?[0-9_]+)?)n?/i.exec(text.slice(at, at + 400))[0];
            tokens.push({ type: 'number', value: number });
            at += Math.max(1, number.length);
        } else if (ID_START.test(String.fromCodePoint(text.codePointAt(at)))) {
            const { word, end } = readWord(text, at);
            tokens.push({ type: 'word', value: word });
            at = end;
        } else {
            if (char === '}' && braces.pop() === true) {
                pushTemplate(at + 1, false);
                continue;
            }
            if (char === '{') braces.push(false);
            const mark = /^(?:=>|[=!]==?|[<>+\-*%&|^?]+=|\*\*)/.exec(text.slice(at, at + 5))?.[0] || char;
            tokens.push({ type: 'mark', value: mark });
            at += mark.length;
        }
    }
    return tokens;
}

function matchBrackets(tokens) {
    const pairs = new Map();
    const open = [];
    const closers = { ')': '(', ']': '[', '}': '{' };
    tokens.forEach((token, index) => {
        if (token.type !== 'mark') return;
        if (['(', '[', '{'].includes(token.value)) open.push(index);
        else if (closers[token.value]) {
            const start = open.pop();
            if (start === undefined || tokens[start].value !== closers[token.value]) throw new UnreadableSource();
            pairs.set(start, index);
        }
    });
    if (open.length > 0) throw new UnreadableSource();
    return pairs;
}

/**
 * Can a computed name never be the start-up name? True only for texts joined by
 * `+` or a template when one of the written parts is not in that name.
 */
function neverStartupName(name) {
    let depth = 0;
    const inner = name.map((token) => {
        if (token.type === 'template' && token.part !== 'head') depth -= 1;
        if (token.type === 'mark' && [')', ']', '}'].includes(token.value)) depth -= 1;
        const at = depth;
        if (token.type === 'template' && token.part !== 'tail') depth += 1;
        if (token.type === 'mark' && ['(', '[', '{'].includes(token.value)) depth += 1;
        return at;
    });
    const top = name.filter((_token, index) => inner[index] === 0);
    if (top.some((token) => token.type === 'mark' && !['+', '.', '(', ')', '[', ']'].includes(token.value))) return false;
    const joined = (token) => token === undefined || (token.type === 'mark' && token.value === '+');
    return name.some((token, from) => {
        if (inner[from] !== 0 || !(token.type === 'string' || token.part === 'head')) return false;
        const to = token.type === 'string' ? from
            : name.findIndex((item, index) => index > from && inner[index] === 0 && item.part === 'tail');
        if (!joined(name[from - 1]) || !joined(name[to + 1])) return false;
        return name.slice(from, to + 1).some((part, index) => inner[from + index] === 0
            && (part.type === 'string' || part.type === 'template') && !STARTUP_EXPORT.includes(part.value));
    });
}

/**
 * Could this source export the start-up function? Its name anywhere outside
 * comments and longer strings counts, and so does an export name the wallet
 * cannot read.
 */
export function sourceMayExportStartup(source) {
    try {
        const tokens = tokenize(String(source));
        const pairs = matchBrackets(tokens);
        const is = (index, value) => tokens[index]?.type === 'mark' && tokens[index].value === value;
        // A function body that is not called where it is written cannot name an export while loading.
        const deferred = [];
        for (const [start, end] of pairs) {
            if (!is(start, '{') || !(is(start - 1, ')') || is(start - 1, '=>'))) continue;
            const calledHere = is(end + 1, '(') || is(end + 1, '.') || (is(end + 1, ')') && is(end + 2, '('));
            if (!calledHere) deferred.push([start, end]);
        }
        const isDeferred = (index) => deferred.some(([start, end]) => index > start && index < end);
        return tokens.some((token, index) => {
            if ((token.type === 'word' || token.type === 'string') && token.value === STARTUP_EXPORT) return true;
            if (token.type === 'word' && ['fromEntries', 'defineProperty', 'defineProperties'].includes(token.value)
                && !isDeferred(index)) {
                if (token.value === 'fromEntries') return true;
                const inside = tokens.slice(index + 2, pairs.get(index + 1));
                const comma = inside.findIndex((item) => item.type === 'mark' && item.value === ',');
                return inside[comma + 1]?.type !== 'string' && inside[comma + 1]?.value !== '{';
            }
            if (!is(index, '[')) return false;
            const end = pairs.get(index);
            const name = tokens.slice(index + 1, end);
            if (name.length === 0) return false;
            if (name.length === 1 && (name[0].type === 'string' || name[0].type === 'number')) return false;
            if (neverStartupName(name)) return false;
            const before = tokens[index - 1];
            const isKey = before
                && (['{', ',', ';', '}', '*'].includes(before.type === 'mark' ? before.value : '')
                    || (before.type === 'word' && ['get', 'set', 'async', 'static'].includes(before.value)))
                && (is(end + 1, ':') || is(end + 1, '('));
            const isAssigned = is(end + 1, '=') && before
                && (before.type === 'word' || [')', ']'].includes(before.value));
            if (!isKey && !isAssigned) return false;
            if (!isDeferred(index)) return true;
            return (before.type === 'word' && before.value === 'exports')
                || name.some((item) => item.type === 'string' || item.type === 'template');
        });
    } catch {
        return true;
    }
}

/** Whether the network runs start-up code for this source when it is published. */
export function contractHasStartup(sdk, sourceCode) {
    if (typeof sourceCode !== 'string' || !sourceCode.trim()) return true;
    if (sourceMayExportStartup(sourceCode)) return true;
    try {
        const names = sdk?.contracts?.getExportedMethodNames?.(sourceCode);
        return Array.isArray(names) && names.includes(STARTUP_EXPORT);
    } catch {
        return true;
    }
}

function decodeCode(encoded) {
    try {
        const bytes = Uint8Array.from(atob(String(encoded)), (char) => char.charCodeAt(0));
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return null;
    }
}

/** The publish fields that decide start-up, read from a built DEPLOY action string. */
function fieldsOfActionString(actionString) {
    const [, version, body, , ...rest] = String(actionString).split('|');
    // Versions 1 and 3 end in the two staking fields; 0 and 2 repeat the parameters.
    const constructorParams = version === '1' || version === '3' ? rest.slice(0, 1) : rest;
    return {
        version,
        constructorParams,
        sourceCode: version === '0' || version === '1' ? decodeCode(body) : null,
    };
}

/**
 * Does this DEPLOY pay for start-up code? Decided from the params or from the
 * built action string, so every step of a publish reaches the same answer. A
 * code part never does; a final part names only a hash, so its caller says so.
 *
 * @param {{ sdk?: any, params?: Record<string, any>, actionString?: string,
 *   sourceCode?: string }} args
 */
export function deployRunsStartup({ sdk, params, actionString, sourceCode } = {}) {
    const fields = actionString !== undefined ? fieldsOfActionString(actionString) : {
        version: String(params?.VERSION ?? (params?.CODE_PART !== undefined ? '4' : '0')),
        constructorParams: [params?.CONSTRUCTOR_PARAMS ?? ''].flat(),
        sourceCode: params?.CODE,
    };
    if (fields.version === '4') return false;
    if (fields.constructorParams.some((value) => String(value ?? '').trim() !== '')) return true;
    return contractHasStartup(sdk, sourceCode ?? fields.sourceCode);
}
