// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import {
    decodeWatcherBundle,
    encodeWatcherBundle,
    splitWatcherBundle,
    watcherBundleFromParts,
} from '../../../packages/core/src/flows/watcherPsbtBundle.js';

const COMMIT = '70736274ff0100';
const REVEAL = '70736274ff0101';

function pair() {
    return watcherBundleFromParts({
        carrier: 'P2WSH',
        chainId: 'bitcoin-regtest',
        commitPsbtHex: COMMIT,
        commitTxid: 'ab'.repeat(32),
        revealPsbtHex: REVEAL,
        commitFeeSats: 1240,
        revealFeeSats: 1860,
        carrierOutputSats: 5464,
        carrierScripts: ['0020abcd'],
        recovery: { change: 'bcrt1qchange' },
    });
}

describe('watcher PSBT bundle transport', () => {
    it('round-trips one versioned bundle', () => {
        const bundle = pair();
        expect(decodeWatcherBundle(encodeWatcherBundle(bundle))).toEqual(bundle);
    });

    it('splits commit first and preserves the binding metadata in both files', () => {
        const bundle = pair();
        const files = splitWatcherBundle(bundle);
        expect(files.map((file) => file.phase)).toEqual(['commit', 'reveal']);
        expect(files.map((file) => decodeWatcherBundle(file.contents))).toEqual([
            watcherBundleFromParts({ ...bundle, phase: 'commit' }),
            watcherBundleFromParts({ ...bundle, phase: 'reveal' }),
        ]);
    });

    it('refuses a reveal replacement', () => {
        const bundle = pair();
        const encoded = encodeWatcherBundle(bundle);
        const tampered = encoded.replace(REVEAL, '70736274ff01ff');
        expect(() => decodeWatcherBundle(tampered)).toThrow(/bundle/i);
    });
});
