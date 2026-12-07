// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Contact CRUD flows: §41.7.4 contact integration + §11.3.4 address
// book. The Contact schema + vault collection already exist
// (packages/core/src/schemas/contact.js + Vault.contacts); these are
// the flow-layer primitives that the shared routes call.
//
// Read-only; `saveContact` / `deleteContact` mutate the vault but
// don't require a password (no signing; contacts are local-only
// metadata). Persistence is whatever backs the vault (encrypted blob
// on the extension's local storage for the popup, browser-backed
// IndexedDB wrapper for the web shell, etc.).

import { cleanContactName, createContact, isContactLook, validateContact } from '../schemas/contact.js';
import {
    CONTACT_PROFILE_KEYS,
    normalizeContactProfile,
    validateContactProfile,
} from '../schemas/contactProfile.js';

const contactMutationTails = new WeakMap();

/**
 * List every contact in the wallet. Contacts aren't scoped to a
 * specific wallet record; they're shared across all wallets in the
 * vault, same as `Settings` / `Signers`.
 *
 * @param {{ vault: import('../storage/Vault.js').Vault }} opts
 */
export async function listContacts({ vault }) {
    if (!vault) throw new Error('listContacts: vault is required');
    const rows = await vault.contacts.list();
    if (!Array.isArray(rows)) return [];
    // A damaged row must not take down every address-book consumer. Writes are
    // schema-checked, but older or externally restored storage can still hold
    // malformed data. Keep valid contacts available and leave repair of the
    // damaged rows to an explicit recovery path.
    return rows
        .map(withoutBadLook)
        .map(withoutBadProfile)
        .filter((row) => validateContact(row).ok)
        .map(withCleanName);
}

// A damaged tile look (a stored or restored row whose `look` fails the
// schema) only costs the contact its look: it reads with the default tile
// instead of dropping out of the address book. The stored row is left as
// it is until the user saves the contact.
function withoutBadLook(row) {
    if (!row || typeof row !== 'object' || row.look === undefined || isContactLook(row.look)) return row;
    const { look: _bad, ...rest } = row;
    return rest;
}

export function withoutBadProfile(row) {
    if (!row || typeof row !== 'object') return row;
    let repaired = row;
    for (const key of CONTACT_PROFILE_KEYS) {
        if (row[key] === undefined || validateContactProfile({ [key]: row[key] }).length === 0) continue;
        if (repaired === row) repaired = { ...row };
        delete repaired[key];
    }
    return repaired;
}

// A record saved before names were cleaned can still carry invisible or
// bidirectional characters. Every read hands out the cleaned name, so such a
// contact displays as what it says, and the stored record is left as it is
// until the user saves it.
function withCleanName(contact) {
    if (!contact || typeof contact.name !== 'string') return contact;
    const name = cleanContactName(contact.name);
    return name === contact.name ? contact : { ...contact, name };
}

/**
 * Look up a single contact by the exact address on a chain. Used by
 * the messaging inbox to auto-label incoming senders. Returns null
 * when no contact has an entry matching the (chain, address) pair.
 *
 * `chain` matches `ContactEntry.chain` (the human form,
 * 'bitcoin' / 'litecoin' / 'dogecoin', not a chainId).
 *
 * @param {{ vault: import('../storage/Vault.js').Vault, chain: string, address: string }} opts
 */
export async function findContactByAddress({ vault, chain, address }) {
    if (!vault) throw new Error('findContactByAddress: vault is required');
    if (typeof chain !== 'string' || chain.length === 0) {
        throw new Error('findContactByAddress: chain is required');
    }
    if (typeof address !== 'string' || address.length === 0) {
        throw new Error('findContactByAddress: address is required');
    }
    const rows = await vault.contacts.list();
    const needle = normalizedEntryKey({ chain, address });
    for (const c of Array.isArray(rows) ? rows : []) {
        for (const e of Array.isArray(c?.entries) ? c.entries : []) {
            if (normalizedEntryKey(e) === needle) return withCleanName(c);
        }
    }
    return null;
}

/**
 * Persist a contact. Accepts either an existing Contact record
 * (updates in place, bumping `updatedAt`) or the `createContact`
 * input shape (creates a new one).
 *
 * @param {{ vault: import('../storage/Vault.js').Vault, record?: object, input?: object, replaceIds?: string[], expectedUpdatedAt?: string | null }} opts
 */
export async function saveContact({ vault, record, input, replaceIds = [], expectedUpdatedAt }) {
    if (!vault) throw new Error('saveContact: vault is required');
    if (!record && !input) throw new Error('saveContact: record or input is required');
    const inputHasProfile = CONTACT_PROFILE_KEYS.some((key) => input?.[key] !== undefined);
    if (input && (!input.name || ((!input.entries || input.entries.length === 0) && !inputHasProfile))) {
        throw new Error('saveContact: input.name and input.entries[] are required');
    }
    return withContactMutationLock(vault, async () => {
        const existing = await vault.contacts.list();
        const current = record ? existing.find((contact) => contact.id === record.id) : null;
        assertExpectedVersion(current, expectedUpdatedAt);

        /** @type {any} */
        let rec;
        if (record) {
            rec = { ...record, updatedAt: nextUpdatedAt(current?.updatedAt || record.updatedAt) };
        } else if (input) {
            rec = createContact(input);
        }
        rec = normalizeContactProfile({ ...rec, name: cleanContactName(rec.name) });
        const validation = validateContact(rec);
        if (!validation.ok) {
            throw new Error(`saveContact: invalid contact: ${validation.errors.join('; ')}`);
        }
        const replaced = new Set(Array.isArray(replaceIds) ? replaceIds : []);
        const duplicateName = existing.find((contact) => (
            contact.id !== rec.id
            && !replaced.has(contact.id)
            && normalizedName(contact.name) === normalizedName(rec.name)
        ));
        if (duplicateName) {
            throw new Error(`A contact named "${cleanContactName(duplicateName.name)}" already exists.`);
        }
        const seen = new Set();
        for (const entry of rec.entries) {
            const key = normalizedEntryKey(entry);
            if (seen.has(key)) {
                throw new Error(`This address appears more than once for ${rec.name}: ${entry.address}`);
            }
            seen.add(key);
        }
        for (const contact of existing) {
            if (contact.id === rec.id || replaced.has(contact.id)) continue;
            const duplicate = (contact.entries || []).find((entry) => seen.has(normalizedEntryKey(entry)));
            if (duplicate) {
                throw new Error(`This address is already saved for ${cleanContactName(contact.name)}: ${duplicate.address}`);
            }
        }
        await vault.contacts.put(rec);
        return rec;
    });
}

/**
 * Save many full contact records in one vault write, as an import does.
 * Each record gets the same checks and messages as `saveContact({ record })`,
 * judged against the stored contacts plus the records accepted before it, so
 * the outcome matches saving them one by one. A record that fails is
 * reported by its index and skipped; the rest are written together.
 *
 * @param {{ vault: import('../storage/Vault.js').Vault, records: object[], expectedUpdatedAt?: Array<string | null | undefined> }} opts
 * @returns {Promise<{ saved: object[], failures: Array<{ index: number, message: string }>, previous: Array<object | null> }>}
 */
export async function saveContacts({ vault, records, expectedUpdatedAt }) {
    if (!vault) throw new Error('saveContacts: vault is required');
    if (!Array.isArray(records)) throw new Error('saveContacts: records[] is required');
    return withContactMutationLock(vault, async () => {
        const working = new Map();
        const stored = new Map();
        const nameOwners = new Map();
        const entryOwners = new Map();
        const own = (index, key, id) => {
            if (!index.has(key)) index.set(key, new Set());
            index.get(key).add(id);
        };
        const disown = (index, key, id) => index.get(key)?.delete(id);
        const entriesOf = (contact) => (Array.isArray(contact?.entries) ? contact.entries : []);
        const track = (contact) => {
            working.set(contact.id, contact);
            own(nameOwners, normalizedName(contact.name), contact.id);
            for (const entry of entriesOf(contact)) own(entryOwners, normalizedEntryKey(entry), contact.id);
        };
        const untrack = (contact) => {
            disown(nameOwners, normalizedName(contact.name), contact.id);
            for (const entry of entriesOf(contact)) disown(entryOwners, normalizedEntryKey(entry), contact.id);
        };
        const ownedByOther = (index, key, id) => [...(index.get(key) || [])].some((owner) => owner !== id);

        for (const contact of await vault.contacts.list()) {
            stored.set(contact.id, contact);
            track(contact);
        }

        const saved = [];
        const failures = [];
        const previous = [];
        records.forEach((record, index) => {
            try {
                if (!record) throw new Error('saveContact: record or input is required');
                const current = working.get(record.id) || null;
                const prior = stored.get(record.id) || null;
                assertExpectedVersion(prior, expectedUpdatedAt?.[index]);
                let rec = { ...record, updatedAt: nextUpdatedAt(current?.updatedAt || record.updatedAt) };
                rec = normalizeContactProfile({ ...rec, name: cleanContactName(rec.name) });
                const validation = validateContact(rec);
                if (!validation.ok) {
                    throw new Error(`saveContact: invalid contact: ${validation.errors.join('; ')}`);
                }
                if (ownedByOther(nameOwners, normalizedName(rec.name), rec.id)) {
                    const duplicateName = [...working.values()].find((contact) => (
                        contact.id !== rec.id && normalizedName(contact.name) === normalizedName(rec.name)
                    ));
                    throw new Error(`A contact named "${cleanContactName(duplicateName.name)}" already exists.`);
                }
                const seen = new Set();
                for (const entry of rec.entries) {
                    const key = normalizedEntryKey(entry);
                    if (seen.has(key)) {
                        throw new Error(`This address appears more than once for ${rec.name}: ${entry.address}`);
                    }
                    seen.add(key);
                }
                if ([...seen].some((key) => ownedByOther(entryOwners, key, rec.id))) {
                    for (const contact of working.values()) {
                        if (contact.id === rec.id) continue;
                        const duplicate = entriesOf(contact).find((entry) => seen.has(normalizedEntryKey(entry)));
                        if (duplicate) {
                            throw new Error(`This address is already saved for ${cleanContactName(contact.name)}: ${duplicate.address}`);
                        }
                    }
                }
                if (current) untrack(current);
                track(rec);
                saved.push(rec);
                previous.push(prior);
            } catch (err) {
                failures.push({ index, message: err instanceof Error ? err.message : String(err) });
            }
        });

        // A record saved twice in one batch keeps only its last version.
        const latest = [...new Map(saved.map((rec) => [rec.id, rec])).values()];
        await vault.contacts.putMany(latest);
        return { saved, failures, previous };
    });
}

function normalizedName(name) {
    return cleanContactName(name).toLowerCase();
}

function normalizedEntryKey(entry) {
    return `${String(entry?.chain || '').trim().toLowerCase()}|${normalizedAddress(entry?.address)}`;
}

function normalizedAddress(address) {
    const trimmed = String(address || '').trim();
    const lower = trimmed.toLowerCase();
    return /^(bc|tb|bcrt|ltc|tltc|rltc)1/.test(lower) ? lower : trimmed;
}

function nextUpdatedAt(previous) {
    const previousMs = Date.parse(previous);
    const timestamp = Number.isFinite(previousMs) ? Math.max(Date.now(), previousMs + 1) : Date.now();
    return new Date(timestamp).toISOString();
}

function assertExpectedVersion(current, expectedUpdatedAt) {
    if (expectedUpdatedAt === undefined) return;
    if (expectedUpdatedAt === null ? current : current?.updatedAt !== expectedUpdatedAt) {
        throw new Error('Contact changed since this screen loaded. Reopen it and try again.');
    }
}

async function withContactMutationLock(vault, mutation) {
    const previous = contactMutationTails.get(vault) || Promise.resolve();
    const run = previous.then(mutation);
    const tail = run.catch(() => {});
    contactMutationTails.set(vault, tail);
    try {
        return await run;
    } finally {
        if (contactMutationTails.get(vault) === tail) contactMutationTails.delete(vault);
    }
}

/**
 * Delete a contact by id. When supplied, `expectedUpdatedAt` prevents a
 * confirmation opened for an older revision from deleting a newer edit.
 *
 * @param {{ vault: import('../storage/Vault.js').Vault, id: string, expectedUpdatedAt?: string | null }} opts
 */
export async function deleteContact({ vault, id, expectedUpdatedAt }) {
    if (!vault) throw new Error('deleteContact: vault is required');
    if (typeof id !== 'string' || id.length === 0) {
        throw new Error('deleteContact: id is required');
    }
    return withContactMutationLock(vault, async () => {
        const existing = await vault.contacts.list();
        const current = existing.find((contact) => contact.id === id);
        assertExpectedVersion(current, expectedUpdatedAt);
        return vault.contacts.delete(id);
    });
}
