// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { wordlist as englishWordlist } from '@scure/bip39/wordlists/english';
import { COUNTERWALLET_WORDLIST } from '../../crypto/counterwallet-wordlist.js';

const BIP39_WORDS = new Set(englishWordlist);
const COUNTERWALLET_WORDS = new Set(COUNTERWALLET_WORDLIST);
const RECOVERY_PHRASE_LENGTHS = [24, 21, 18, 15, 12];

function phraseRange(text, words, start, length) {
    const end = start + length;
    if (end > words.length) return null;
    const slice = words.slice(start, end);
    const contiguous = slice.every((word, index) => index === 0
        || /^\s+$/.test(text.slice(
            slice[index - 1].index + slice[index - 1][0].length,
            word.index,
        )));
    if (!contiguous) return null;
    const phraseWords = slice.map((word) => word[0].toLowerCase());
    const isRecoveryPhrase = phraseWords.every((word) => BIP39_WORDS.has(word))
        || (length === 12 && phraseWords.every((word) => COUNTERWALLET_WORDS.has(word)));
    if (!isRecoveryPhrase) return null;
    return [slice[0].index, slice[length - 1].index + slice[length - 1][0].length];
}

/**
 * Redact whitespace-separated recovery phrases without relying on checksums.
 * Counterwallet phrases use exactly 12 words; BIP39 uses every standard size.
 */
export function redactRecoveryPhrases(text, marker) {
    const words = [...text.matchAll(/\b[a-z]{3,12}\b/gi)];
    const ranges = [];
    for (let start = 0; start < words.length; start += 1) {
        for (const length of RECOVERY_PHRASE_LENGTHS) {
            const range = phraseRange(text, words, start, length);
            if (!range) continue;
            ranges.push(range);
            start += length - 1;
            break;
        }
    }
    for (let index = ranges.length - 1; index >= 0; index -= 1) {
        const [start, end] = ranges[index];
        text = `${text.slice(0, start)}${marker}${text.slice(end)}`;
    }
    return text;
}
