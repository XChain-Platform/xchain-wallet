// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The key the indexer's index_addresses table compares address spellings by.
// That table is utf8 with utf8_general_ci, which gives each BMP character one
// weight and treats two spellings as one row when their weights match
// position by position. A spelling shares a row with an ASCII address only if
// every character weighs the same as an ASCII character, and no character
// above U+007F weighs as ASCII punctuation, so the table below lists exactly
// the characters whose weight is an ASCII letter and maps each to that
// uppercase letter. Every other character keeps its own spelling and so never
// equals an ASCII one, which keeps distinct rows distinct.
//
// Generated from the simple-weight pages of MariaDB's utf8mb3_general_ci
// casefold table (my_casefold_default), read from a MariaDB 13.0.2 server
// binary, in which the utf8mb3_general_mysql500_ci table differs from this
// one only at sharp s. Compare against the server release the indexer runs
// before regenerating it from another release.
const RUNS = [
    [0x0061, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'],
    [0x00C0, 'AAAAAA'],
    [0x00C7, 'CEEEEIIII'],
    [0x00D1, 'NOOOOO'],
    [0x00D9, 'UUUUY'],
    [0x00DF, 'SAAAAAA'],
    [0x00E7, 'CEEEEIIII'],
    [0x00F1, 'NOOOOO'],
    [0x00F9, 'UUUUY'],
    [0x00FF, 'YAAAAAACCCCCCCCDD'],
    [0x0112, 'EEEEEEEEEEGGGGGGGGHH'],
    [0x0128, 'IIIIIIIIII'],
    [0x0134, 'JJKK'],
    [0x0139, 'LLLLLL'],
    [0x0143, 'NNNNNN'],
    [0x014C, 'OOOOOO'],
    [0x0154, 'RRRRRRSSSSSSSSTTTT'],
    [0x0168, 'UUUUUUUUUUUUWWYYYZZZZZZS'],
    [0x01A0, 'OO'],
    [0x01AF, 'UU'],
    [0x01CD, 'AAIIOOUUUUUUUUUU'],
    [0x01DE, 'AAAA'],
    [0x01E6, 'GGKKOOOO'],
    [0x01F0, 'J'],
    [0x01F4, 'GG'],
    [0x01F8, 'NNAA'],
    [0x0200, 'AAAAEEEEIIIIOOOORRRRUUUUSSTT'],
    [0x021E, 'HH'],
    [0x0226, 'AAEEOOOOOOOOYY'],
    [0x1E00, 'AABBBBBBCCDDDDDDDDDDEEEEEEEEEEFFGGHHHHHHHHHHIIII'],
    [0x1E30, 'KKKKKKLLLLLLLLMMMMMMNNNNNNNNOOOOOOOOPPPPRRRRRRRR'],
    [0x1E60, 'SSSSSSSSSSTTTTTTTTUUUUUUUUUUVVVVWWWWWWWWWWXXXXYY'],
    [0x1E90, 'ZZZZZZHTWY'],
    [0x1E9B, 'S'],
    [0x1EA0, 'AAAAAAAAAAAAAAAAAAAAAAAAEEEEEEEEEEEEEEEEIIIIOOOO'],
    [0x1ED0, 'OOOOOOOOOOOOOOOOOOOOUUUUUUUUUUUUUUYYYYYYYY'],
];

const FOLD = new Map();
for (const [start, letters] of RUNS) {
    for (let i = 0; i < letters.length; i++) FOLD.set(start + i, letters[i]);
}

/**
 * Fold an address spelling to the key utf8_general_ci compares it by, for
 * every character that can share an indexer row with an ASCII address.
 * Characters outside the table, including combining marks and characters
 * beyond the BMP, stay as they are.
 *
 * @param {string} address
 * @returns {string}
 */
export function generalCiAddressKey(address) {
    let key = '';
    for (const ch of address) key += FOLD.get(ch.codePointAt(0)) ?? ch;
    return key;
}
