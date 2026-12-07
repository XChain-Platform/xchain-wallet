// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { explorerCoinCode } from '../registry/coinTicker.js';

const PROBES = {
    explorer: {
        field: 'explorerUrl',
        path(base, chain) {
            return `${trimSlash(base)}/${explorerCoinCode(chain)}/api/status`;
        },
        classify(body, chain) {
            if (!body?.available || typeof body.available !== 'object') return 'wrong-service';
            return Object.prototype.hasOwnProperty.call(body.available, explorerCoinCode(chain))
                ? null
                : 'wrong-chain';
        },
    },
    encoder: {
        field: 'encoderUrl',
        path(base) {
            return `${trimSlash(base)}/status`;
        },
        classify(body) {
            if (body?.status !== 'healthy') return 'wrong-service';
            if (body.tracker_reachable === false || body.tracker_synced === false) return 'wrong-service';
            return null;
        },
    },
    hub: {
        field: 'hubUrl',
        path(base) {
            return new URL('/api/v1/chain-registry', base).href;
        },
        classify(body) {
            return Array.isArray(body?.descriptors) ? null : 'wrong-service';
        },
    },
};

function trimSlash(value) {
    return String(value).replace(/\/+$/, '');
}

async function probe(which, definition, baseUrl, chain, fetchImpl, timeoutMs) {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(() => {
            controller.abort();
            resolve('timeout');
        }, timeoutMs);
    });

    const request = (async () => {
        try {
            const response = await fetchImpl(definition.path(baseUrl, chain), {
                method: 'GET',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            });
            if (!response?.ok) return 'unreachable';
            let body;
            try {
                body = await response.json();
            } catch {
                return 'wrong-service';
            }
            return definition.classify(body, chain);
        } catch (error) {
            return error?.name === 'AbortError' ? 'timeout' : 'unreachable';
        }
    })();

    const reason = await Promise.race([request, timeout]);
    clearTimeout(timer);
    return reason ? { which, reason } : null;
}

/**
 * Check only the endpoint URLs supplied by the caller.
 *
 * @param {{ explorerUrl?: string, encoderUrl?: string, hubUrl?: string, chain: object }} endpoints
 * @param {{ fetch: typeof globalThis.fetch, timeoutMs?: number }} options
 * @returns {Promise<{ ok: boolean, failures: Array<{ which: string, reason: string }> }>}
 */
export async function checkEndpoints(
    { explorerUrl, encoderUrl, hubUrl, chain },
    { fetch: fetchImpl, timeoutMs = 8000 },
) {
    if (typeof fetchImpl !== 'function') {
        return {
            ok: false,
            failures: Object.entries(PROBES)
                .filter(([, definition]) => ({ explorerUrl, encoderUrl, hubUrl })[definition.field])
                .map(([which]) => ({ which, reason: 'unreachable' })),
        };
    }

    const values = { explorerUrl, encoderUrl, hubUrl };
    const failures = (await Promise.all(Object.entries(PROBES).flatMap(([which, definition]) => {
        const value = values[definition.field];
        return value ? [probe(which, definition, value, chain, fetchImpl, timeoutMs)] : [];
    }))).filter(Boolean);

    return { ok: failures.length === 0, failures };
}
