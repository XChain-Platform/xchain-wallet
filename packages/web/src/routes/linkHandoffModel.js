// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const KNOWN_ACTIONS = new Set(['send', 'receive', 'execute', 'request']);

// Controls, line breaks, bidi and zero-width characters, blank glyphs, and any
// space other than a single plain one: a reader cannot see these in the request.
const HIDDEN_CHARACTERS = / {2,}| $|(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/gu;

const spellOut = (run) => Array.from(
    run,
    (ch) => `[U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`,
).join('');

export function linkHandoffModel(search) {
    if (typeof search !== 'string') return null;

    const payload = new URLSearchParams(search).get('uri');
    if (!payload || !/^xchain:/i.test(payload)) return null;

    const envelope = payload.split('?', 1)[0];
    const parts = envelope.split('/');
    const parsedAction = (parts[1] ?? parts[0].slice('xchain:'.length)).toLowerCase();
    const action = KNOWN_ACTIONS.has(parsedAction) ? parsedAction : 'other';

    return {
        payload,
        shownPayload: payload.replace(HIDDEN_CHARACTERS, spellOut),
        action,
        appHref: payload,
        webHref: `/?uri=${encodeURIComponent(payload)}`,
        getHref: 'https://xchain.io/wallet/download/',
    };
}
