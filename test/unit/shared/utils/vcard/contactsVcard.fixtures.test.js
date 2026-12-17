// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { contactsToVcard } from '../../../../../packages/core/src/shared/utils/vcard/contactsToVcard.js';
import { contactsFromVcard } from '../../../../../packages/core/src/shared/utils/vcard/contactsVcard.js';

const FIXTURES = ['apple-3.0', 'google-3.0', 'outlook-2.1', 'xchain-3.0', 'generic-4.0'];
const fixture = (name) => readFileSync(resolve(
    process.cwd(),
    `test/unit/fixtures/vcard/${name}.vcf`,
), 'utf8');
const card = (...lines) => `${[
    'BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD',
].join('\r\n')}\r\n`;

function comparable(candidate) {
    return {
        name: candidate.name,
        notes: candidate.notes,
        entries: candidate.entries,
        phones: candidate.phones,
        emails: candidate.emails,
        website: candidate.website,
        birthday: candidate.birthday,
        postalAddresses: candidate.postalAddresses,
        photo: candidate.photo,
    };
}

function contactFrom(candidate) {
    return {
        ...comparable(candidate),
        look: candidate.photo
            ? { image: `data:${candidate.photo.type};base64,${candidate.photo.base64}` }
            : undefined,
    };
}

function parseOne(text) {
    const result = contactsFromVcard(text);
    expect(result.refused).toEqual([]);
    expect(result.candidates).toHaveLength(1);
    return result.candidates[0];
}

function section(text, name, next) {
    const start = text.indexOf(`--- ${name} ---`) + `--- ${name} ---`.length;
    const end = next ? text.indexOf(`--- ${next} ---`, start) : text.length;
    return text.slice(start, end);
}

function minimumCpuUsage(input, parse) {
    const results = [parse(input)];
    let minimum = Number.POSITIVE_INFINITY;
    for (let attempt = 0; attempt < 7; attempt += 1) {
        const started = process.cpuUsage();
        const result = parse(input);
        const elapsed = process.cpuUsage(started);
        results.push(result);
        minimum = Math.min(minimum, elapsed.user + elapsed.system);
    }
    return { minimum, results };
}

function expectParseScaling(buildInput, parse, expectedName) {
    const smallInput = buildInput(350 * 1024);
    const largeInput = buildInput(1_400 * 1024);
    const small = minimumCpuUsage(smallInput, parse);
    const large = minimumCpuUsage(largeInput, parse);
    for (const result of [...small.results, ...large.results]) {
        expect(result.refused).toEqual([]);
        expect(result.candidates).toHaveLength(1);
        expect(result.candidates[0].name).toBe(expectedName);
    }
    expect(large.minimum / Math.max(small.minimum, 1)).toBeLessThan(10);
}

describe('vendor vCard fixtures', () => {
    it('reads the Apple 3.0 export', () => {
        expect(parseOne(fixture('apple-3.0'))).toMatchObject({
            name: 'Tessa Quill Marrow',
            notes: 'Met at the clockwork fair.',
            phones: [{ label: 'mobile', value: '+1 202 555 0114' }],
            emails: [{ label: 'other', value: 'tessa.marrow@example.com' }],
            birthday: '--04-12',
            postalAddresses: [{
                label: 'shipping',
                extended: 'Suite 4',
                street: '18 Lantern Way',
                locality: 'Alder Bay',
                region: 'OR',
                postalCode: '97035',
                country: 'United States',
                countryCode: 'US',
            }],
            photo: { type: 'image/jpeg' },
        });
    });

    it('reads the Google 3.0 export', () => {
        expect(parseOne(fixture('google-3.0'))).toMatchObject({
            name: 'Orin Vale',
            phones: [{ label: 'mobile', value: '+1 202 555 0127' }],
            emails: [
                { label: 'home', value: 'orin.vale@example.com' },
                { label: 'work', value: 'orin.vale@example.org' },
            ],
            postalAddresses: [{
                label: 'home',
                street: '42 Juniper Loop',
                locality: 'North Fern',
                region: 'WA',
                postalCode: '98104',
                country: 'United States',
                countryCode: 'US',
            }],
        });
    });

    it('reads the Outlook 2.1 export with bare parameters and soft breaks', () => {
        expect(parseOne(fixture('outlook-2.1'))).toMatchObject({
            name: 'Zoë Alder',
            notes: 'Café planning session',
            phones: [{ label: 'mobile', value: '+1 202 555 0138' }],
            emails: [{ label: 'other', value: 'zoe.alder@example.com' }],
            postalAddresses: [{
                label: 'home',
                street: '7 Cedar Mews',
                locality: 'Port Mica',
                region: 'ME',
                postalCode: '04101',
                country: 'United States',
                countryCode: 'US',
            }],
        });
    });

    it('reads the wallet 3.0 export and recipient extension', () => {
        expect(parseOne(fixture('xchain-3.0'))).toMatchObject({
            name: 'Rian Copper',
            entries: [{
                chain: 'bitcoin',
                address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
                label: 'Cold storage',
            }],
            postalAddresses: [{
                label: 'shipping',
                recipient: 'Mara Copper',
                street: '91 Paper Birch Road',
            }],
        });
    });

    it('reads the generic 4.0 export', () => {
        expect(parseOne(fixture('generic-4.0'))).toMatchObject({
            name: 'Ivo Lark',
            phones: [{ label: 'mobile', value: '+1 202 555 0166' }],
            website: 'https://example.org/profile',
            birthday: '--04-12',
            photo: {
                type: 'image/png',
                base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
            },
        });
    });

    it.each(FIXTURES)('round trips the %s candidate through the wallet writer', (name) => {
        const original = parseOne(fixture(name));
        const reread = parseOne(contactsToVcard([contactFrom(original)]));
        expect(comparable(reread)).toEqual(comparable(original));
    });

    it('round trips a stored contact with a postal recipient', () => {
        const stored = {
            name: 'Nila Frost',
            notes: 'Leave with the recipient.',
            entries: [],
            postalAddresses: [{
                label: 'shipping',
                recipient: 'Peren Frost',
                street: '25 Moonstone Walk',
                locality: 'Wintermere',
                region: 'MN',
                postalCode: '55401',
                country: 'United States',
                countryCode: 'US',
            }],
        };
        const reread = parseOne(contactsToVcard([stored]));
        expect(comparable(reread)).toEqual({
            ...stored,
            phones: [],
            emails: [],
            website: null,
            birthday: null,
            photo: null,
        });
    });
});

describe('hostile vCard fixture', () => {
    const hostile = fixture('hostile');

    it('cleans hidden text, contains an escaped injection, and never fetches a URL photo', () => {
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        try {
            const candidate = parseOne(section(hostile, 'DROPPED', 'NESTED'));
            expect(candidate).toMatchObject({
                name: 'Safe Harbor',
                notes: 'Before\nEND:VCARD\nBEGIN:VCARD:Injected',
                phones: [{ label: 'mobile', value: '+1 202 555 0199' }],
                photo: null,
                dropped: 1,
            });
            expect(fetch).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('refuses a nested card', () => {
        expect(() => contactsFromVcard(section(hostile, 'NESTED', 'LONG-LINE')))
            .toThrow(expect.objectContaining({ code: 'NESTED_CARD', cardNumber: 1 }));
    });

    it('refuses the fixture 2 MB unfolded line', () => {
        const longLineCard = section(hostile, 'LONG-LINE');
        const note = longLineCard.split(/\r?\n/).find((line) => line.startsWith('NOTE:'));
        expect(Buffer.byteLength(note) - Buffer.byteLength('NOTE:')).toBe(2 * 1024 * 1024);
        expect(() => contactsFromVcard(longLineCard))
            .toThrow(expect.objectContaining({ code: 'LINE_TOO_LONG', cardNumber: 1 }));
    });

    it('refuses 1,001 generated cards', () => {
        const many = card('FN:Generated Person').repeat(1_001);
        expect(() => contactsFromVcard(many))
            .toThrow(expect.objectContaining({ code: 'TOO_MANY_CARDS', cardNumber: 1_001 }));
    });
});

describe('vCard parser complexity bounds', () => {
    it('scales a parameter run from 350 KB to 1.4 MB', () => {
        expectParseScaling(
            (size) => card(`FN${';a='.repeat(Math.floor(size / 3))}:Parameter Runner`),
            contactsFromVcard,
            'Parameter Runner',
        );
    }, 20_000);

    it('scales escaped commas from 350 KB to 1.4 MB', () => {
        expectParseScaling(
            (size) => card('FN:Escape Runner', `NOTE:${'\\,'.repeat(Math.floor(size / 2))}`),
            contactsFromVcard,
            'Escape Runner',
        );
    }, 20_000);

    const full = card('FN:Property Runner', ...Array(498).fill('X-UNKNOWN:value'));
    const propertyRuns = {
        small: { input: full.repeat(250), count: 250, minimum: Number.POSITIVE_INFINITY },
        large: { input: full.repeat(1_000), count: 1_000, minimum: Number.POSITIVE_INFINITY },
    };
    const sampleProperties = (run, attempts) => {
        for (let attempt = 0; attempt < attempts; attempt += 1) {
            const started = process.cpuUsage();
            const result = contactsFromVcard(run.input);
            const elapsed = process.cpuUsage(started);
            expect(result.candidates).toHaveLength(run.count);
            run.minimum = Math.min(run.minimum, elapsed.user + elapsed.system);
        }
    };

    it('warms and samples 250 and 1,000 cards of 500 properties', () => {
        expect(contactsFromVcard(propertyRuns.small.input).candidates).toHaveLength(250);
        expect(contactsFromVcard(propertyRuns.large.input).candidates).toHaveLength(1_000);
        sampleProperties(propertyRuns.small, 3);
        sampleProperties(propertyRuns.large, 3);
    }, 20_000);

    it('scales from 250 to 1,000 cards of 500 properties', () => {
        sampleProperties(propertyRuns.small, 4);
        sampleProperties(propertyRuns.large, 4);
        expect(propertyRuns.large.minimum / Math.max(propertyRuns.small.minimum, 1)).toBeLessThan(10);
    }, 20_000);
});
