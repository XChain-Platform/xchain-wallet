// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// One person, one contact. A contact already holds any number of addresses
// (`entries`), but every save-as-contact path created a fresh record, so a
// tester's three addresses for one person became three rows named alike.
// These helpers let the screens add an address to the contact the name
// already belongs to, and fold the duplicates an older wallet left behind.
// They stay out of `flows/contacts.js` on purpose: its `saveContact({input})`
// always creates, and a merge belongs where the screen can say it happened.

import { cleanContactName } from '../../schemas/contact.js';
import { CONTACT_PROFILE_LIMITS } from '../../schemas/contactProfile.js';

export const nameKey = (name) => cleanContactName(name).toLowerCase();

// Same address on the same chain, compared the way findContactByAddress does
// (trimmed, case-insensitive: bech32 is case-insensitive by spec).
export const entryKey = (e) => `${e?.chain || ''}|${String(e?.address || '').trim().toLowerCase()}`;

const POSTAL_KEY_PARTS = ['street', 'extended', 'locality', 'region', 'postalCode', 'country', 'countryCode'];

/** Postal identity: every part but label and recipient, cleaned and lowercased. */
export const postalKey = (address) => POSTAL_KEY_PARTS
    .map((part) => cleanContactName(address?.[part]).toLowerCase())
    .join('|');

export const phoneKey = (phone) => String(phone?.value ?? '').replace(/\D/g, '');

export const emailKey = (email) => String(email?.value ?? '').trim().toLowerCase();

/**
 * Order contacts by name, ignoring case and accents, so "alice" and "Alice"
 * sit together and the list reads like an address book.
 *
 * @param {{ name?: string }} a
 * @param {{ name?: string }} b
 */
export function compareContactsByName(a, b) {
    return String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' });
}

/**
 * Newest first, by `createdAt` (ISO strings sort as dates).
 *
 * @param {{ createdAt?: string }} a
 * @param {{ createdAt?: string }} b
 */
export function compareContactsByNewest(a, b) {
    return String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''));
}

/**
 * The saved contact whose name matches, ignoring case and surrounding
 * spaces, or null.
 *
 * @param {any[] | null | undefined} contacts
 * @param {string} name
 */
export function findContactByName(contacts, name) {
    const key = nameKey(name);
    if (!key || !Array.isArray(contacts)) return null;
    return contacts.find((c) => nameKey(c?.name) === key) || null;
}

/**
 * The contact with `entries` appended, skipping any already present.
 *
 * @param {any} contact
 * @param {Array<{ chain: string, address: string, label: string }>} entries
 */
export function withEntriesAdded(contact, entries) {
    const existing = Array.isArray(contact?.entries) ? contact.entries : [];
    const seen = new Set(existing.map(entryKey));
    const added = [];
    for (const e of entries || []) {
        const k = entryKey(e);
        if (seen.has(k)) continue;
        seen.add(k);
        added.push(e);
    }
    return { ...contact, entries: [...existing, ...added] };
}

function addPoints(existing, incoming, keyOf, cap, counts) {
    const base = Array.isArray(existing) ? existing : [];
    const seen = new Set(base.map(keyOf));
    const list = [...base];
    let added = 0;
    for (const item of Array.isArray(incoming) ? incoming : []) {
        const key = keyOf(item);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (list.length >= cap) {
            counts.overCap += 1;
            continue;
        }
        list.push(item);
        added += 1;
    }
    return { list, added };
}

/**
 * The contact with whatever the incoming card holds and it lacks: never an
 * overwrite, lists stop at their caps, and a website, birthday or note the
 * contact holds with another value is named in `conflicts`.
 *
 * @param {any} contact
 * @param {any} incoming
 */
export function withProfileAdded(contact, incoming) {
    const withEntries = withEntriesAdded(contact, incoming?.entries);
    const entries = withEntries.entries.slice(Array.isArray(contact?.entries) ? contact.entries.length : 0);
    const record = { ...withEntries };
    const added = { phones: 0, emails: 0, postalAddresses: 0, entries, website: false, birthday: false, notes: false, photo: false, overCap: 0 };
    const conflicts = [];

    const lists = [
        ['phones', phoneKey, CONTACT_PROFILE_LIMITS.phones],
        ['emails', emailKey, CONTACT_PROFILE_LIMITS.emails],
        ['postalAddresses', postalKey, CONTACT_PROFILE_LIMITS.postalAddresses],
    ];
    for (const [name, keyOf, cap] of lists) {
        const result = addPoints(contact?.[name], incoming?.[name], (item) => (name === 'postalAddresses' && !postalKey(item).replace(/\|/g, '') ? '' : keyOf(item)), cap, added);
        if (result.added > 0) record[name] = result.list;
        added[name] = result.added;
    }

    for (const name of ['website', 'birthday']) {
        const have = String(contact?.[name] ?? '').trim();
        const next = String(incoming?.[name] ?? '').trim();
        if (!next) continue;
        if (!have) {
            record[name] = incoming[name];
            added[name] = true;
        } else if (have.toLowerCase() !== next.toLowerCase()) conflicts.push(name);
    }

    const haveNote = String(contact?.notes ?? '').trim();
    const nextNote = String(incoming?.notes ?? '').trim();
    if (nextNote && !haveNote) {
        record.notes = incoming.notes;
        added.notes = true;
    } else if (nextNote && haveNote !== nextNote) conflicts.push('notes');

    const image = incoming?.look?.image;
    if (image && !contact?.look?.image) {
        record.look = { ...contact?.look, image };
        added.photo = true;
    }

    return { record, added, conflicts };
}

/**
 * Groups of two or more contacts that share a name.
 *
 * @param {any[] | null | undefined} contacts
 * @returns {any[][]}
 */
export function duplicateNameGroups(contacts) {
    const byName = new Map();
    for (const c of contacts || []) {
        const key = nameKey(c?.name);
        if (!key) continue;
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push(c);
    }
    return [...byName.values()].filter((g) => g.length > 1);
}

/**
 * Fold one group into its oldest contact: every address once, every
 * distinct non-empty note kept. Returns the record to save and the ids to
 * delete afterwards.
 *
 * @param {any[]} group
 * @returns {{ keep: any, dropIds: string[] }}
 */
export function mergeContactGroup(group) {
    const ordered = [...group].sort((a, b) => String(a?.createdAt || '').localeCompare(String(b?.createdAt || '')));
    const [first, ...rest] = ordered;
    let keep = first;
    for (const c of rest) keep = withProfileAdded(keep, c).record;
    const notes = [...new Set(ordered.map((c) => String(c?.notes || '').trim()).filter(Boolean))];
    return { keep: { ...keep, notes: notes.join('\n') }, dropIds: rest.map((c) => c.id) };
}
