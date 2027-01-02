// Copyright © 2025–2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Each token's own icon. The host reads one short list per network from the explorer
// the wallet already uses, and only a token named in that list has its picture loaded,
// so a token without an icon is never asked for by name. Pictures arrive as data: URLs,
// which every shell's image policy already allows. Nothing happens until a shell calls
// startTokenIcons(), and any failure leaves the screens as they are without icons.

import { useEffect, useSyncExternalStore } from 'react';
import { isDemoWallet } from '../flows/demoMode.js';
import { readActiveWallet } from './utils/activeWalletMemory.js';

const FRESH_MS = 5 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const TELL_MS = 30;
export const PICTURES_AT_ONCE = 4;
export const PICTURES_KEPT = 600;

/** @type {null | ((type: string, request: object) => Promise<any>)} */
let sendMessage = null;
let run = 0;
let loading = 0;
let telling = null;
let resuming = null;
let quietUntil = 0;
const lists = new Map();
const pictures = new Map();
const wanted = new Map();
const queue = new Set();
const watchers = new Set();

// Pictures land one by one; the screens hear about them in small groups.
function tell() {
    telling ??= setTimeout(() => {
        telling = null;
        for (const watcher of [...watchers]) watcher();
    }, TELL_MS);
}

const keyOf = (chainId, tick, large) => JSON.stringify([chainId, tick, large]);

function whenIdle(work) {
    if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(work, { timeout: 1000 });
    else setTimeout(work, 0);
}

// The demo wallet's holdings are made up, so no list is read for them.
function inDemo() {
    try { return isDemoWallet(readActiveWallet()); } catch { return false; }
}

function askList(chainId) {
    const known = lists.get(chainId);
    if (!sendMessage || known?.reading || Date.now() < (known?.nextAt ?? 0) || inDemo()) return;
    const entry = known ?? { marks: new Map(), source: null };
    const turn = {};
    entry.reading = turn;
    lists.set(chainId, entry);
    whenIdle(async () => {
        if (entry.reading !== turn) return;
        let reply = null;
        try { reply = await sendMessage('tokenIcons.index', { chainId }); } catch { /* today's look stays */ }
        if (entry.reading !== turn) return;
        entry.reading = null;
        entry.nextAt = Date.now() + (reply?.ok ? FRESH_MS : RETRY_MS);
        if (!reply?.ok || !Array.isArray(reply.icons)) return;
        // Another explorer's pictures never stand in for this one's.
        if (entry.source !== null && entry.source !== reply.source) {
            for (const [key, kept] of pictures) if (kept.chainId === chainId) pictures.delete(key);
            tell();
        }
        entry.source = reply.source;
        entry.marks = new Map(reply.icons);
        for (const [key, want] of wanted) if (want.chainId === chainId) askPicture(key, want);
    });
}

function askPicture(key, want) {
    const mark = lists.get(want.chainId)?.marks.get(want.tick);
    const kept = pictures.get(key);
    if (!mark) {
        if (pictures.delete(key)) tell();
        return;
    }
    if (kept) {
        // Moved to the end, as the one used last.
        pictures.delete(key);
        pictures.set(key, kept);
        if (kept.mark === mark && (kept.src || Date.now() < kept.nextAt)) return;
    }
    queue.add(key);
    loadNext();
}

function loadNext() {
    while (sendMessage && loading < PICTURES_AT_ONCE && queue.size > 0) {
        const pause = quietUntil - Date.now();
        if (pause > 0) {
            resuming ??= setTimeout(() => { resuming = null; loadNext(); }, pause);
            return;
        }
        const [key] = queue;
        queue.delete(key);
        const want = wanted.get(key);
        const mark = want && lists.get(want.chainId)?.marks.get(want.tick);
        if (mark) void loadPicture(key, want, mark);
    }
}

async function loadPicture(key, { chainId, tick, large }, mark) {
    const mine = run;
    const source = lists.get(chainId).source;
    loading += 1;
    let reply = null;
    try { reply = await sendMessage('tokenIcons.picture', { chainId, tick, mark, large }); } catch { /* the letter stays */ }
    if (mine !== run) return;
    loading -= 1;
    if (reply?.status === 429) quietUntil = Date.now() + RETRY_MS;
    if (lists.get(chainId)?.source === source) {
        const src = reply?.ok && reply.source === source && typeof reply.src === 'string' ? reply.src : null;
        // A picture that failed to load leaves the last good one of the same token.
        pictures.set(key, { chainId, mark, src: src ?? pictures.get(key)?.src ?? null, nextAt: src ? Infinity : Date.now() + RETRY_MS });
        for (const old of pictures.keys()) {
            if (pictures.size <= PICTURES_KEPT) break;
            if (!wanted.has(old)) pictures.delete(old);
        }
        if (src) tell();
    }
    loadNext();
}

function want(key, chainId, tick, large) {
    const held = wanted.get(key) ?? { chainId, tick, large, users: 0 };
    held.users += 1;
    wanted.set(key, held);
    askList(chainId);
    if (lists.get(chainId)?.source) askPicture(key, held);
    return () => {
        held.users -= 1;
        if (held.users === 0 && wanted.get(key) === held) wanted.delete(key);
    };
}

// A saved explorer address or an unlock can change the answer, so the lists in use are read again.
function askAgain() {
    // An answer still on its way may come from the explorer used before, so it no longer counts.
    for (const entry of lists.values()) Object.assign(entry, { nextAt: 0, reading: null });
    for (const chainId of new Set([...wanted.values()].map((held) => held.chainId))) askList(chainId);
}

/**
 * Turn the icons on. A shell calls this once at boot with the transport to its host.
 * Called with nothing, it turns them off again.
 *
 * @param {null | ((type: string, request: object) => Promise<any>)} [send]
 */
export function startTokenIcons(send = null) {
    run += 1;
    loading = 0;
    quietUntil = 0;
    sendMessage = typeof send === 'function' ? send : null;
    for (const entry of lists.values()) entry.reading = null;
    for (const held of [lists, pictures, queue]) held.clear();
    if (typeof window === 'undefined') return;
    for (const name of ['xc:settings-changed', 'xc:session-changed']) {
        window.removeEventListener(name, askAgain);
        if (sendMessage) window.addEventListener(name, askAgain);
    }
}

function watch(watcher) {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
}

const nothing = () => null;

/** True for a picture that is already on this device. */
export function isInlineImage(src) {
    return typeof src === 'string' && /^(?:data:|blob:)/i.test(src);
}

/**
 * The picture of a token's own icon, or null while there is none to show.
 * The name is matched exactly, on its own chain only.
 *
 * @param {string | null | undefined} chainId
 * @param {string | null | undefined} tick
 * @param {{ large?: boolean, skip?: boolean }} [options] large: the 256 pixel file, for a hero;
 *   skip: a coin, or a token that already shows artwork of this device
 * @returns {string | null}
 */
export function useTokenIcon(chainId, tick, { large = false, skip = false } = {}) {
    const key = !skip && chainId && typeof tick === 'string' && tick ? keyOf(chainId, tick, large) : null;
    useEffect(() => (key ? want(key, chainId, tick, large) : undefined), [key, chainId, tick, large]);
    return useSyncExternalStore(watch, key ? () => pictures.get(key)?.src ?? null : nothing, nothing);
}
