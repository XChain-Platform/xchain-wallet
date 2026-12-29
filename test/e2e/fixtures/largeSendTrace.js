// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Log what a Large Send job does on the wire, so a stalled run names the stage
// that stopped: relay, mempool, block, indexer verdict, or the job's own state.

import bitcoin from 'bitcoinjs-lib';

import {
    indexedActionsOf, inclusionOf, sendLegVerdictOf,
} from '../../../packages/core/src/flows/txInclusionProbe.js';

const TRACED_METHODS = new Set(['broadcast_tx', 'get_tx_status', 'get_tx_block', 'create_tx', 'spend_p2sh']);
const EXPLORER_READ = /\/api\/(?:transaction\/([0-9a-f]{64})\/tx_hash|action\/(\d+))(?:[/?#]|$)/i;
// Poll fast enough to catch the screen between a carrier verdict and the next
// broadcast; skip unchanged screens.
const UI_POLL_MS = 5_000;

export function txidOfHex(hex) {
    try {
        return bitcoin.Transaction.fromHex(String(hex)).getId();
    } catch {
        return null;
    }
}

function rpcOf(request) {
    if (request.method() !== 'POST') return null;
    try {
        const body = JSON.parse(request.postData() || '');
        return typeof body?.method === 'string' ? body : null;
    } catch {
        return null;
    }
}

function short(value, limit = 240) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return String(text ?? '').replace(/\s+/g, ' ').slice(0, limit);
}

function rpcSummary(method, body) {
    if (!body) return 'no body';
    if (body.error) return `error ${short(body.error)}`;
    const result = body.result;
    if (result && typeof result === 'object' && result.error) return `error ${short(result.error)}`;
    if (method === 'get_tx_status') return `status=${result?.status ?? 'none'}`;
    if (method === 'get_tx_block') {
        const mined = inclusionOf(result);
        return mined ? `block=${mined.blockIndex}` : 'unmined';
    }
    if (method === 'create_tx' || method === 'spend_p2sh') return 'built';
    return `ok ${short(result, 120)}`;
}

function legCounts(record) {
    const data = record?.data && typeof record.data === 'object' ? record.data : record;
    const legs = Array.isArray(data?.sends) && data.sends.length > 0 ? data.sends : [data];
    const counts = {};
    for (const leg of legs) {
        const status = String(leg?.status ?? 'none').split(':')[0].trim() || 'none';
        counts[status] = (counts[status] ?? 0) + 1;
    }
    return counts;
}

function explorerSummary(match, status, body) {
    if (status !== 200) return `http=${status}`;
    if (match[1]) {
        const mined = inclusionOf(body);
        const actions = indexedActionsOf(body);
        return `block=${mined?.blockIndex ?? 'none'} actions=${actions ? actions.join(',') : 'unindexed'}`;
    }
    const verdict = sendLegVerdictOf([body], undefined);
    return `legs=${short(legCounts(body), 160)} verdict=${verdict ? (verdict.valid ? 'valid' : verdict.status) : 'none'}`;
}

async function readUi(page) {
    return page.evaluate(() => {
        const main = document.querySelector('main');
        if (!main) return 'no main';
        const parts = [...main.querySelectorAll('[aria-live="polite"], [role="alert"], [role="status"]')]
            .map((node) => node.innerText.replace(/\s+/g, ' ').trim())
            .filter(Boolean);
        const buttons = [...main.querySelectorAll('button')]
            .filter((button) => /^(Resume|Done)$/.test(button.innerText.trim()))
            .map((button) => `${button.innerText.trim()} button disabled=${button.disabled}`
                + ` busy=${button.getAttribute('aria-busy') ?? 'none'}`);
        return [...parts, ...buttons].join(' | ').slice(0, 500) || 'no status';
    });
}

/**
 * The indexer's own reading of each broadcast transaction, read from the explorer.
 *
 * @param {string[]} txids
 * @param {(path: string) => Promise<unknown>} readJson  an explorer reader rooted at `/api/`
 */
export async function indexerVerdicts(txids, readJson) {
    const verdicts = [];
    for (const txid of txids) {
        let line = `${txid}:`;
        try {
            const record = await readJson(`transaction/${txid}/tx_hash`);
            const mined = inclusionOf(record);
            const actions = indexedActionsOf(record) ?? [];
            line += ` block=${mined?.blockIndex ?? 'none'} actions=${actions.join(',') || 'none'}`;
            for (const index of actions) {
                const action = await readJson(`action/${index}`);
                const data = action?.data && typeof action.data === 'object' ? action.data : action;
                const verdict = sendLegVerdictOf([action], undefined);
                line += ` [${index} ${data?.action ?? data?.type ?? '?'} legs=${short(legCounts(action), 120)}`
                    + ` verdict=${verdict ? (verdict.valid ? 'valid' : verdict.status) : 'none'}]`;
            }
        } catch (error) {
            line += ` unreadable ${short(error?.message, 160)}`;
        }
        verdicts.push(line);
    }
    return verdicts;
}

/**
 * Ties every credited recipient to the carrier that paid it, from the indexer's
 * own SEND legs, so a recipient paid twice (or by no carrier) is named.
 *
 * @param {string[]} txids  every broadcast; non-carriers are skipped
 * @param {(path: string) => Promise<unknown>} readJson  an explorer reader rooted at `/api/`
 * @param {Array<{address: string, amount: string}>} expected  the merged send list
 */
export async function carrierTally(txids, readJson, expected) {
    const want = new Map(expected.map((row) => [row.address, String(row.amount)]));
    const paidBy = new Map();
    const carriers = [];
    const duplicates = [];
    const mismatched = [];
    for (const txid of txids) {
        const record = await readJson(`transaction/${txid}/tx_hash`);
        for (const index of indexedActionsOf(record) ?? []) {
            const action = await readJson(`action/${index}`);
            const data = action?.data && typeof action.data === 'object' ? action.data : action;
            if (String(data?.action ?? '').toUpperCase() !== 'SEND' || !Array.isArray(data?.sends)) continue;
            let sum = 0n;
            let valid = 0;
            for (const leg of data.sends) {
                if (String(leg?.status ?? '').split(':')[0].trim() !== 'valid') continue;
                valid += 1;
                sum += BigInt(leg.amount);
                if (paidBy.has(leg.destination)) duplicates.push(`${leg.destination} by ${paidBy.get(leg.destination)} and ${txid}`);
                else paidBy.set(leg.destination, txid);
                if (want.get(leg.destination) !== String(leg.amount)) {
                    mismatched.push(`${leg.destination}: sent ${leg.amount}, listed ${want.get(leg.destination) ?? 'not listed'}`);
                }
            }
            carriers.push({
                txid, action: Number(index), block: inclusionOf(record)?.blockIndex ?? null,
                legs: data.sends.length, valid, sum: sum.toString(), data,
            });
        }
    }
    const missing = [...want.keys()].filter((address) => !paidBy.has(address));
    return { carriers, credited: paidBy.size, duplicates, mismatched, missing };
}

/**
 * Follows one page's Large Send traffic and screen until `stop()`.
 *
 * @returns {{ txids: () => string[], ui: () => Promise<string>, stop: () => void }}
 */
export function traceLargeSend(page, { log = console.log } = {}) {
    const broadcasts = [];
    const last = new Map();
    const note = (key, text, { always = false } = {}) => {
        if (!always && last.get(key) === text) return;
        last.set(key, text);
        log(`[large-send ${new Date().toISOString()}] ${key} ${text}`);
    };

    const onRequest = (request) => {
        const rpc = rpcOf(request);
        if (rpc?.method !== 'broadcast_tx') return;
        const hex = rpc.params?.tx_hex ?? '';
        const txid = txidOfHex(hex) ?? 'undecodable';
        if (!broadcasts.includes(txid)) broadcasts.push(txid);
        note(`broadcast_tx ${txid}`, `sent bytes=${hex.length / 2}`, { always: true });
        // Read the screen at each broadcast to show whether the prior verdict finished.
        void ui();
    };
    const onRequestFailed = (request) => {
        const rpc = rpcOf(request);
        if (rpc?.method !== 'broadcast_tx') return;
        const txid = txidOfHex(rpc.params?.tx_hex) ?? 'undecodable';
        note(`broadcast_tx ${txid}`, `request failed ${request.failure()?.errorText ?? ''}`, { always: true });
    };
    const onResponse = async (response) => {
        const request = response.request();
        const rpc = rpcOf(request);
        try {
            if (rpc && TRACED_METHODS.has(rpc.method)) {
                const txid = rpc.params?.txid ?? txidOfHex(rpc.params?.tx_hex) ?? '';
                const body = await response.json().catch(() => null);
                note(`${rpc.method} ${txid}`.trim(), `http=${response.status()} ${rpcSummary(rpc.method, body)}`,
                    { always: rpc.method === 'broadcast_tx' || rpc.method === 'create_tx' });
                return;
            }
            const match = EXPLORER_READ.exec(response.url());
            if (!match || request.method() !== 'GET') return;
            const body = await response.json().catch(() => null);
            note(match[1] ? `explorer tx ${match[1]}` : `explorer action ${match[2]}`,
                explorerSummary(match, response.status(), body));
            if (match[2]) void ui();
        } catch (error) {
            note('trace', `unreadable response ${short(error?.message)}`);
        }
    };

    page.on('request', onRequest);
    page.on('requestfailed', onRequestFailed);
    page.on('response', onResponse);
    const ui = async () => {
        try {
            const text = await readUi(page);
            note('screen', text);
            return text;
        } catch {
            return 'unreadable';
        }
    };
    const timer = setInterval(ui, UI_POLL_MS);

    return {
        txids: () => broadcasts.filter((txid) => txid !== 'undecodable'),
        ui,
        stop: () => {
            clearInterval(timer);
            page.off('request', onRequest);
            page.off('requestfailed', onRequestFailed);
            page.off('response', onResponse);
        },
    };
}
