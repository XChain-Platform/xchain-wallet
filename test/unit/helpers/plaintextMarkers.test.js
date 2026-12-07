// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import { validateContactProfile } from '../../../packages/core/src/schemas/contactProfile.js';
import { findMarkerStores, markedProfile } from '../../helpers/plaintextMarkers.js';

describe('markedProfile', () => {
    it('builds a valid contact profile', () => {
        const { profile } = markedProfile();

        expect(validateContactProfile(profile)).toEqual([]);
    });

    it('provides distinct markers that occur once in the profile', () => {
        const { profile, markers } = markedProfile();
        const serialized = JSON.stringify(profile);

        expect(new Set(markers).size).toBe(markers.length);
        for (const marker of markers) {
            expect(marker.length).toBeGreaterThanOrEqual(8);
            expect(serialized.split(marker)).toHaveLength(2);
        }
    });
});

describe('findMarkerStores', () => {
    it('names string, byte and object stores containing markers and leaves clean stores out', () => {
        const { markers } = markedProfile();
        const byteStore = new TextEncoder().encode(`bytes:${markers[1]}`);
        const arrayBufferStore = new TextEncoder().encode(`buffer:${markers[2]}`).buffer;
        const stores = {
            stringStore: `string:${markers[0]}`,
            byteStore,
            arrayBufferStore,
            objectStore: { nested: markers[3] },
            cleanStore: { nested: 'ordinary value' },
        };

        expect(findMarkerStores(stores, markers)).toEqual([
            'arrayBufferStore',
            'byteStore',
            'objectStore',
            'stringStore',
        ]);
    });

    it('returns store names without marker text or stored values', () => {
        const { markers } = markedProfile();
        const storedValue = `private:${markers[0]}`;
        const result = findMarkerStores({ namedStore: storedValue }, markers);
        const serialized = JSON.stringify(result);

        expect(result).toEqual(['namedStore']);
        expect(serialized).not.toContain(markers[0]);
        expect(serialized).not.toContain(storedValue);
    });
});
