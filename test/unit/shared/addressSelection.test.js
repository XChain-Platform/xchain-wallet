// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Unit: from-address (SOURCE) selection for action forms. The point of
// interest is that the change/index tail is read END-relative, so both a
// BIP44 path (m/purpose'/coin'/account'/change/index) and a
// counterwallet-legacy path (m/0'/change/index) resolve. Reading change at
// the fixed position [4] matched nothing on a legacy wallet, which made
// every action form report "No address on this chain" for a wallet that was
// funded and had three addresses.

import { describe, it, expect } from 'vitest';
import {
    externalIndexOf,
    newestHdExternalId,
    newestDerivedExternalId,
    activeSourceId,
    noSigningAddressMessage,
    preferredSourceId,
    signingAddressesByChain,
    WATCH_ONLY_SIGNING_MESSAGE,
} from '../../../packages/core/src/shared/addressSelection.js';

import { UNLINKED_DEVICE_ADDRESS_MESSAGE } from '../../../packages/core/src/schemas/constants.js';

const hd = (id, derivationPath, over = {}) => ({
    id, address: `addr_${id}`, source: 'hd', derivationPath, ...over,
});

describe('externalIndexOf', () => {
    it('reads the index off a BIP44 external path', () => {
        expect(externalIndexOf("m/84'/0'/0'/0/7")).toBe(7);
    });

    it('reads the index off a counterwallet-legacy external path', () => {
        expect(externalIndexOf("m/0'/0/3")).toBe(3);
    });

    it('rejects internal (change=1) paths in both shapes', () => {
        expect(externalIndexOf("m/84'/0'/0'/1/7")).toBeNull();
        expect(externalIndexOf("m/0'/1/3")).toBeNull();
    });

    it('rejects missing, short and non-numeric paths', () => {
        expect(externalIndexOf(undefined)).toBeNull();
        expect(externalIndexOf('')).toBeNull();
        expect(externalIndexOf('m/0')).toBeNull();
        expect(externalIndexOf("m/0'/0/notanumber")).toBeNull();
    });
});

describe('newestHdExternalId', () => {
    it('picks the highest index on a BIP44 wallet', () => {
        const id = newestHdExternalId([
            hd('a', "m/84'/0'/0'/0/0"),
            hd('c', "m/84'/0'/0'/0/2"),
            hd('b', "m/84'/0'/0'/0/1"),
        ]);
        expect(id).toBe('c');
    });

    it('picks the highest index on a counterwallet-legacy wallet', () => {
        // Before this returned null: no path had a segment at [4],
        // so the whole set was filtered away and the form showed the
        // "no address on this chain" error on a funded wallet.
        const id = newestHdExternalId([
            hd('legacy0', "m/0'/0/0"),
            hd('legacy1', "m/0'/0/1"),
        ]);
        expect(id).toBe('legacy1');
    });

    it('ignores internal addresses and non-hd sources', () => {
        expect(newestHdExternalId([
            hd('change', "m/0'/1/9"),
            hd('imported', "m/0'/0/5", { source: 'imported-wif' }),
        ])).toBeNull();
    });

    it('returns null on an empty or missing set', () => {
        expect(newestHdExternalId([])).toBeNull();
        expect(newestHdExternalId(null)).toBeNull();
    });
});

describe('preferredSourceId', () => {
    const addrs = [hd('legacy0', "m/0'/0/0"), hd('legacy1', "m/0'/0/1")];

    it('prefers the active address when it is in the set', () => {
        expect(preferredSourceId(addrs, { id: 'legacy0' })).toBe('legacy0');
    });

    it('falls back to the newest external address on a legacy wallet', () => {
        expect(preferredSourceId(addrs, undefined)).toBe('legacy1');
    });

    it('matches an active entry by address string too', () => {
        expect(activeSourceId(addrs, { address: 'addr_legacy0' })).toBe('legacy0');
    });

    it('falls back to the newest device address on a hardware-only wallet', () => {
        const device = [
            hd('tz0', "m/84'/0'/0'/0/0", { source: 'trezor', signerId: 'signer-1' }),
            hd('tz1', "m/84'/0'/0'/0/1", { source: 'trezor', signerId: 'signer-1' }),
        ];
        expect(preferredSourceId(device, undefined)).toBe('tz1');
        expect(preferredSourceId(device, { id: 'tz0' })).toBe('tz0');
    });
});

describe('device addresses with no linked device', () => {
    const unlinked = { id: 'old', address: 'ltc1qold', source: 'ledger', signerId: null, derivationPath: "m/84'/2'/0'/0/5" };
    const linked = { id: 'new', address: 'ltc1qnew', source: 'ledger', signerId: 'signer-1', derivationPath: "m/84'/2'/0'/0/1" };

    it('leaves them out of the signing map, and a chain that holds only them with it', () => {
        expect(signingAddressesByChain({ a: [unlinked, linked], b: [unlinked] })).toEqual({ a: [linked] });
    });

    it('keeps everything for a watch-only wallet, which signs nothing', () => {
        expect(signingAddressesByChain({ a: [unlinked] }, 'watcher')).toEqual({ a: [unlinked] });
    });

    it('never defaults a source to one, even when it is the active address', () => {
        expect(preferredSourceId([unlinked, linked], { id: 'old' })).toBe('new');
    });

    it('says why nothing can sign', () => {
        expect(noSigningAddressMessage({ a: [unlinked] })).toBe(UNLINKED_DEVICE_ADDRESS_MESSAGE);
        expect(noSigningAddressMessage({ a: [{ source: 'watch-only' }] })).toBe(WATCH_ONLY_SIGNING_MESSAGE);
        expect(noSigningAddressMessage({ a: [unlinked, { source: 'watch-only' }] })).toBe(UNLINKED_DEVICE_ADDRESS_MESSAGE);
    });
});

describe('newestDerivedExternalId', () => {
    it('prefers an HD address over a device address with a higher index', () => {
        expect(newestDerivedExternalId([
            hd('seed', "m/84'/0'/0'/0/0"),
            hd('tz', "m/84'/0'/1'/0/9", { source: 'trezor' }),
        ])).toBe('seed');
    });

    it.each(['trezor', 'ledger'])('picks the newest %s external address when no HD one exists', (source) => {
        expect(newestDerivedExternalId([
            hd('d0', "m/84'/0'/0'/0/0", { source }),
            hd('d2', "m/84'/0'/0'/0/2", { source }),
            hd('d1', "m/84'/0'/0'/0/1", { source }),
        ])).toBe('d2');
    });

    it('never picks an imported, watch-only or internal device address', () => {
        expect(newestDerivedExternalId([
            hd('imported', "m/0'/0/5", { source: 'imported-wif' }),
            hd('watch', "m/0'/0/6", { source: 'watch-only' }),
            hd('change', "m/84'/0'/0'/1/3", { source: 'trezor' }),
        ])).toBeNull();
        expect(newestDerivedExternalId([])).toBeNull();
        expect(newestDerivedExternalId(null)).toBeNull();
    });
});
