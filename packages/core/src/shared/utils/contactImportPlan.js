// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BLANK_GLYPHS } from './textHardening.js';
import { entryKey, nameKey, withProfileAdded } from './contactMerge.js';
import { CURRENT_VERSION } from '../../schemas/contact.js';
import { normalizeContactProfile } from '../../schemas/contactProfile.js';
import { randomUUID } from '../../util/uuid.js';

const JOINERS = /[\u200C\u200D]/g;
const OCCUPIED_NAMES = Symbol('occupiedNames');
const PHOTO_TEXT_LIMIT = 3 * 1024 * 1024;
const RECORDS_TEXT_LIMIT = 6 * 1024 * 1024;

const matchNameKey = (name) => nameKey(
    String(name ?? '').normalize('NFKC').replace(BLANK_GLYPHS, '').replace(JOINERS, ''),
);

const hasAdditions = (added) => added.entries.length > 0
    || added.phones > 0
    || added.emails > 0
    || added.postalAddresses > 0
    || added.website
    || added.birthday
    || added.notes
    || added.photo;

function shiftedCounts(candidate, extraDropped) {
    return {
        kept: Math.max(0, Number(candidate?.kept ?? 0) - extraDropped),
        dropped: Number(candidate?.dropped ?? 0) + extraDropped,
    };
}

export function planContactImport(existing, candidates) {
    const byEntry = new Map();
    const byName = new Map();
    const occupiedNames = new Set((existing ?? []).map((contact) => matchNameKey(contact?.name)).filter(Boolean));
    const addToMaps = (state, contact) => {
        const name = matchNameKey(contact?.name);
        if (name && !byName.has(name)) byName.set(name, state);
        for (const entry of contact?.entries ?? []) {
            const key = entryKey(entry);
            if (key !== '|' && !byEntry.has(key)) byEntry.set(key, state);
        }
    };

    for (const contact of existing ?? []) {
        const state = { target: contact, record: contact, saved: true, hasPhoto: Boolean(contact?.look?.image) };
        addToMaps(state, contact);
    }

    const plan = [];
    for (const [index, candidate] of (candidates ?? []).entries()) {
        let state = null;
        for (const entry of candidate?.entries ?? []) {
            state = byEntry.get(entryKey(entry)) ?? null;
            if (state) break;
        }
        const matchedBy = state ? 'address' : 'name';
        if (!state) state = byName.get(matchNameKey(candidate?.name)) ?? null;

        if (!state) {
            const { added } = withProfileAdded({ entries: [] }, candidate);
            added.photo = Boolean(candidate?.photo);
            const row = {
                [OCCUPIED_NAMES]: occupiedNames,
                index,
                candidate,
                status: 'New',
                target: null,
                matchedBy: null,
                include: true,
                choice: 'new',
                canKeepBoth: false,
                added,
                conflicts: [],
                droppedAddresses: 0,
                addsAddress: false,
                ...shiftedCounts(candidate, added.overCap),
            };
            plan.push(row);
            state = { target: candidate, record: candidate, saved: false, hasPhoto: Boolean(candidate?.photo) };
            addToMaps(state, candidate);
            continue;
        }

        let droppedAddresses = 0;
        const entries = [];
        for (const entry of candidate?.entries ?? []) {
            const owner = byEntry.get(entryKey(entry));
            if (owner && owner !== state) droppedAddresses += 1;
            else entries.push(entry);
        }
        const { record, added, conflicts } = withProfileAdded(state.record, { ...candidate, entries });
        added.photo = Boolean(candidate?.photo) && !state.hasPhoto;
        const extraDropped = droppedAddresses + conflicts.length + added.overCap;
        const addsAddress = state.saved && added.entries.length > 0;
        const status = hasAdditions(added) || extraDropped > 0 ? 'Merge' : 'Duplicate';
        const row = {
            [OCCUPIED_NAMES]: occupiedNames,
            index,
            candidate,
            status,
            target: state.target,
            matchedBy,
            include: status !== 'Duplicate' && !addsAddress,
            choice: 'merge',
            canKeepBoth: matchedBy === 'name',
            added,
            conflicts,
            droppedAddresses,
            addsAddress,
            ...shiftedCounts(candidate, extraDropped),
        };
        plan.push(row);
        state.record = record;
        state.hasPhoto ||= Boolean(candidate?.photo);
        addToMaps(state, { ...candidate, entries });
    }
    return plan;
}

function newRecord(candidate, name, now, makeId, entries = candidate?.entries ?? []) {
    return normalizeContactProfile({
        schemaVersion: CURRENT_VERSION,
        id: makeId(),
        name,
        notes: candidate?.notes ?? '',
        entries,
        avatarSeed: entries[0]?.address ?? '',
        createdAt: now,
        updatedAt: now,
        postalAddresses: candidate?.postalAddresses,
        phones: candidate?.phones,
        emails: candidate?.emails,
        website: candidate?.website,
        birthday: candidate?.birthday,
    });
}

function nextFreeName(name, occupied) {
    let suffix = 2;
    let next = `${name} (${suffix})`;
    while (occupied.has(matchNameKey(next))) next = `${name} (${++suffix})`;
    return next;
}

/** Build the full records for one saveContacts call from an edited import plan. */
export function recordsForImport(plan, options = {}) {
    const now = options.now ?? new Date().toISOString();
    const makeId = options.makeId ?? randomUUID;
    const photos = options.photos ?? [];
    const occupied = new Set(plan?.[0]?.[OCCUPIED_NAMES] ?? []);
    const candidateRows = new Map((plan ?? []).map((row) => [row.candidate, row]));
    const states = new Map();
    const records = [];
    const expectedUpdatedAt = [];
    let photoText = 0;
    let photosDropped = 0;

    const addPhoto = (record, row) => {
        const photo = photos[row.index];
        if (record?.look?.image || typeof photo !== 'string' || !photo) return record;
        if (photoText + photo.length > PHOTO_TEXT_LIMIT) {
            photosDropped += 1;
            return record;
        }
        photoText += photo.length;
        return { ...record, look: { ...record.look, image: photo } };
    };
    const append = (state) => {
        records.push(state.record);
        expectedUpdatedAt.push(state.expected);
        occupied.add(matchNameKey(state.record.name));
    };

    for (const row of plan ?? []) {
        if (!row.include) continue;
        const keepBoth = row.target && row.choice !== 'merge';
        if (!row.target || keepBoth) {
            const name = keepBoth ? nextFreeName(row.candidate.name, occupied) : row.candidate.name;
            const state = {
                record: addPhoto(newRecord(row.candidate, name, now, makeId), row),
                expected: null,
            };
            if (!row.target) states.set(row.candidate, state);
            append(state);
            continue;
        }

        let state = states.get(row.target);
        if (!state) {
            if (candidateRows.has(row.target)) {
                state = {
                    record: newRecord(row.candidate, row.candidate.name, now, makeId, row.added?.entries ?? []),
                    expected: null,
                };
            } else {
                state = { record: row.target, expected: row.target.updatedAt };
            }
            states.set(row.target, state);
        }
        const incoming = {
            ...row.candidate,
            entries: row.added?.entries ?? [],
            look: photos[row.index] ? { image: photos[row.index] } : undefined,
        };
        const merged = withProfileAdded(state.record, incoming).record;
        state.record = merged.look?.image === state.record.look?.image ? merged : addPhoto(
            { ...merged, look: state.record.look },
            row,
        );
        append(state);
    }

    if (JSON.stringify(records).length > RECORDS_TEXT_LIMIT) {
        const error = new Error('Contact import is too large.'); // i18n-ignore: rejection reason, the screen shows copy chosen by error.code
        error.code = 'tooLarge';
        throw error;
    }
    return { records, expectedUpdatedAt, photosDropped };
}
