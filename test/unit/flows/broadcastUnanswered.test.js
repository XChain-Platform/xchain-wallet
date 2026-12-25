// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Tells a broadcast the node refused from one that ended without its answer,
// and reads the node's own reason from the encoder's error details.

import { describe, it, expect } from 'vitest';
import {
    classifyBroadcastFailure,
    isBroadcastUnanswered,
} from '../../../packages/core/src/flows/broadcastPermanence.js';

const rpc = (message, data, code = -32010) => Object.assign(new Error(`Encoder RPC error: ${message}`), {
    code: 'ENCODER_RPC_ERROR',
    details: { method: 'broadcast_tx', rpcError: { code, message, ...(data ? { data } : {}) }, context: data ?? null },
});
const wrapped = (cause) => Object.assign(new Error(`broadcast failed (phase1): ${cause.message}`), { cause });
const GENERIC = 'Transaction broadcast failed';

describe('isBroadcastUnanswered', () => {
    it.each([
        ['a client timeout', Object.assign(new Error('Encoder request timed out'), { code: 'ENCODER_TIMEOUT' })],
        ['an aborted request', Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })],
        ['a dropped connection', new Error('Encoder request failed: socket hang up')],
        ['a gateway timeout', Object.assign(new Error('Encoder returned HTTP 504'), { details: { status: 504 } })],
        ['the encoder losing its own node call', rpc(GENERIC, null, -32603)],
        ['no error at all', undefined],
    ])('is true for %s', (_name, err) => {
        expect(isBroadcastUnanswered(err)).toBe(true);
        if (err) expect(isBroadcastUnanswered(wrapped(err))).toBe(true);
    });

    it.each([
        ['a node verdict with a code', rpc(GENERIC, { reason: 'NODE_REJECTED', node_code: -26 })],
        ['a named reject from an older encoder', rpc('bad-txns-inputs-missingorspent', null, -32603)],
        ['a node policy refusal in text', new Error('mempool min fee not met')],
        ['a request refused before the node', Object.assign(new Error('Encoder returned HTTP 429'), { details: { status: 429 } })],
    ])('is false for %s', (_name, err) => {
        expect(isBroadcastUnanswered(err)).toBe(false);
        expect(isBroadcastUnanswered(wrapped(err))).toBe(false);
    });
});

describe('the node reason behind a generic encoder message', () => {
    it.each([
        ['INPUTS_MISSING_OR_SPENT', 'permanent'],
        ['DUST', 'permanent'],
        ['MEMPOOL_MIN_FEE', 'transient'],
        ['NODE_WARMING_UP', 'transient'],
        ['SOMETHING_NEW', 'transient'],
    ])('classifies %s as its text would be: %s', (node_reason, expected) => {
        const err = rpc(GENERIC, { reason: 'NODE_REJECTED', node_code: -26, node_reason });
        expect(classifyBroadcastFailure(err)).toBe(expected);
        expect(classifyBroadcastFailure(wrapped(err))).toBe(expected);
    });

    it('leaves a specific message and a bare node code to today\'s verdict', () => {
        expect(classifyBroadcastFailure(rpc('mempool min fee not met', { node_code: -26, node_reason: 'DUST' }))).toBe('transient');
        expect(classifyBroadcastFailure(rpc(GENERIC, { reason: 'NODE_REJECTED', node_code: -26 }))).toBe('transient');
    });
});
