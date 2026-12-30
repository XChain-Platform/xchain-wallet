// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { parse } from '@babel/parser';
import babelTraverse from '@babel/traverse';
import { assertRevealInputsBound } from 'xchain-sdk/src/carrier/bind_reveal_inputs.js';
import { describe, expect, it } from 'vitest';
import {
    jobProgressView,
    resumeBannerJob,
    stopKindOf,
} from '../../../../packages/core/src/flows/largeMultiSend/jobProgressView.js';
import runnerSource from '../../../../packages/core/src/flows/largeMultiSend/runJob.js?raw';

const traverse = babelTraverse.default ?? babelTraverse;
const REASON_STATE = {
    stopReason: 'stopped', failedReason: 'failed', attentionReason: 'needs-attention',
};

// Every reason runJob.js can store, read from its source: the value of each
// stopReason, failedReason and attentionReason it writes. A value passed in as
// a parameter is followed to every call of that function, and a value held in
// a local to its initializer. Anything the walk cannot follow is thrown, so a
// new way to store a reason fails here until it is covered.
function storedReasons(source) {
    const ast = parse(source, { sourceType: 'module' });
    const text = (node) => source.slice(node.start, node.end);
    const calls = new Map();
    const errorCodes = [];
    const writes = [];
    traverse(ast, {
        CallExpression(path) {
            const name = path.node.callee.name;
            if (name) calls.set(name, [...(calls.get(name) ?? []), path]);
        },
        AssignmentExpression({ node }) {
            if (text(node.left) === 'error.code') errorCodes.push(node.right.value);
            const name = node.left.property?.name;
            if (REASON_STATE[name]) throw new Error(`unread reason write: ${text(node)}`);
        },
        ObjectProperty(path) {
            const state = REASON_STATE[path.node.key.name ?? path.node.key.value];
            if (state) writes.push({ state, value: path.get('value') });
        },
    });
    const found = [];
    const follow = (state, path) => {
        const { node } = path;
        if (node.type === 'StringLiteral') return found.push({ state, reason: node.value });
        if (node.type === 'MemberExpression' && text(node) === 'error.code') {
            return found.push({ state, from: 'error.code' });
        }
        if (node.type === 'CallExpression' && node.callee.name === 'refusalReason') {
            return found.push({ state, from: 'refusalReason' });
        }
        if (node.type === 'BinaryExpression') return follow(state, path.get('left'));
        if (node.type === 'TemplateLiteral' && node.quasis[0].value.raw === '') {
            return follow(state, path.get('expressions.0'));
        }
        const binding = node.type === 'Identifier' ? path.scope.getBinding(node.name) : null;
        if (binding?.kind === 'param') {
            const owner = binding.scope.block;
            const position = owner.params.findIndex((param) => param.name === node.name);
            const callers = calls.get(owner.id?.name) ?? [];
            if (callers.length === 0) throw new Error(`no caller of ${owner.id?.name}`);
            return callers.forEach((call) => follow(state, call.get(`arguments.${position}`)));
        }
        if (binding?.path.isVariableDeclarator()) return follow(state, binding.path.get('init'));
        throw new Error(`unread reason: ${text(node)}`);
    };
    writes.forEach(({ state, value }) => follow(state, value));
    return { found, errorCodes };
}

function sdkRevealCode() {
    try {
        assertRevealInputsBound({ encoding: 'none' });
    } catch (error) {
        return error.code;
    }
    throw new Error('the SDK accepted a reveal with no encoding');
}

function deepFreeze(value) {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
}

function status(overrides = {}) {
    return deepFreeze({
        jobId: 'job-1',
        state: 'running',
        batchIndex: 0,
        batchCount: 1,
        batches: [{ index: 0, state: 'pending', txids: [] }],
        stoppedReason: null,
        ...overrides,
    });
}

describe('jobProgressView', () => {
    it('reads a running job at batch 2 of 3', () => {
        expect(jobProgressView(status({ batchIndex: 1, batchCount: 3 }))).toEqual({
            jobId: 'job-1',
            state: 'running',
            batchNumber: 2,
            batchCount: 3,
            hasGroupNumbers: true,
            payments: null,
            leftOut: 0,
            onlyLeftOut: false,
            left: null,
            done: false,
            onlyChecks: false,
            canEnd: false,
            coinTaken: false,
            paidElsewhere: null,
            stopped: null,
            transactions: [{
                key: 'send:1:pending',
                kind: 'send',
                batchNumber: 1,
                people: null,
                transactionNumber: 1,
                transactionCount: 1,
                txid: null,
                state: 'notSent',
            }],
        });
    });

    it('reads a complete job as done', () => {
        expect(jobProgressView(status({ state: 'complete' })).done).toBe(true);
    });

    it('uses the first stopped batch instead of the top-level batch index', () => {
        const view = jobProgressView(status({
            state: 'stopped',
            batchIndex: 1,
            batchCount: 4,
            stoppedReason: 'INPUTS_SPENT',
            batches: [
                { index: 0, state: 'confirmed', txids: [] },
                { index: 1, state: 'pending', txids: [] },
                { index: 2, state: 'stopped', txids: [] },
                { index: 3, state: 'stopped', txids: [] },
            ],
        }));

        expect(view.stopped).toEqual({ batchNumber: 3, kind: 'unknownStopped', reason: 'INPUTS_SPENT' });
        expect(view.batchNumber).toBe(2);
    });

    it('shows an indexer refusal in the stop banner and never as done', () => {
        const view = jobProgressView(status({
            state: 'failed',
            batchIndex: 1,
            batchCount: 3,
            failedReason: 'invalid: SEND (too many legs)',
            batches: [
                { index: 0, state: 'confirmed', txids: [] },
                { index: 1, state: 'failed', txids: [] },
                { index: 2, state: 'planned', txids: [] },
            ],
        }));

        expect(view.state).toBe('failed');
        expect(view.done).toBe(false);
        expect(view.stopped).toEqual({
            batchNumber: 2, kind: 'refused', reason: 'invalid: SEND (too many legs)',
        });
    });

    it('shows a batch with no indexer verdict in the stop banner and never as done', () => {
        const reason = 'LARGE_MULTI_SEND_INDEXER_VERDICT_TIMEOUT: no indexer verdict 30 minutes after the carrier was mined';
        const view = jobProgressView(status({
            state: 'needs-attention',
            batchIndex: 0,
            batchCount: 2,
            attentionReason: reason,
            batches: [
                { index: 0, state: 'needs-attention', txids: [] },
                { index: 1, state: 'planned', txids: [] },
            ],
        }));

        expect(view.state).toBe('needs-attention');
        expect(view.done).toBe(false);
        expect(view.stopped).toEqual({ batchNumber: 1, kind: 'unconfirmed', reason });
    });

    it('falls back to the top-level batch number for an unmarked stop', () => {
        const view = jobProgressView(status({
            state: 'stopped',
            batchIndex: 1,
            batchCount: 3,
            batches: [{ index: 0, state: 'confirmed', txids: [] }],
        }));

        expect(view.stopped).toEqual({ batchNumber: 2, kind: 'noReason', reason: null });
    });

    it('clamps a batch index past the last batch', () => {
        const view = jobProgressView(status({ batchIndex: 12, batchCount: 3 }));

        expect(view.batchNumber).toBe(3);
    });

    it('reads zero batches as batch 0 of 0 with no transactions', () => {
        const view = jobProgressView(status({
            batchIndex: 4,
            batchCount: 0,
            batches: [],
        }));

        expect(view.batchNumber).toBe(0);
        expect(view.batchCount).toBe(0);
        expect(view.transactions).toEqual([]);
    });

    it('numbers transactions by batch and drops empty and repeated txids', () => {
        const view = jobProgressView(status({
            batchCount: 2,
            batches: [
                { index: 0, state: 'confirmed', txids: ['tx-a', '', 'tx-b'] },
                { index: 1, state: 'broadcast', txids: ['tx-b', 'tx-c'] },
            ],
        }));

        expect(view.transactions).toEqual([
            expect.objectContaining({ batchNumber: 1, txid: 'tx-a', transactionNumber: 1, transactionCount: 2 }),
            expect.objectContaining({ batchNumber: 1, txid: 'tx-b', transactionNumber: 2, transactionCount: 2 }),
            expect.objectContaining({ batchNumber: 2, txid: 'tx-c', transactionNumber: 1, transactionCount: 1 }),
        ]);
    });

    it('lists the coin preparation and every send transaction in send order with saved states', () => {
        const view = jobProgressView(status({
            batchCount: 2,
            batches: [
                {
                    index: 0,
                    state: 'confirmed',
                    fundingTxid: 'funding-a',
                    rowCount: 200,
                    peopleCount: 200,
                    mined: true,
                    txids: ['send-a-1', 'send-a-2'],
                },
                {
                    index: 1,
                    state: 'planned',
                    fundingTxid: 'funding-b',
                    rowCount: 1,
                    peopleCount: 1,
                    mined: false,
                    txids: [],
                },
            ],
        }));

        expect(view.payments).toBe(201);
        expect(view.transactions).toEqual([
            expect.objectContaining({ kind: 'prepare', txid: 'funding-a', state: 'confirmed', transactionNumber: 1, transactionCount: 2 }),
            expect.objectContaining({ kind: 'send', batchNumber: 1, people: 200, txid: 'send-a-1', state: 'confirmed', transactionNumber: 1, transactionCount: 2 }),
            expect.objectContaining({ kind: 'send', batchNumber: 1, people: 200, txid: 'send-a-2', state: 'confirmed', transactionNumber: 2, transactionCount: 2 }),
            expect.objectContaining({ kind: 'prepare', txid: 'funding-b', state: 'sent', transactionNumber: 2, transactionCount: 2 }),
            expect.objectContaining({ kind: 'send', batchNumber: 2, people: 1, txid: null, state: 'notSent' }),
        ]);
    });

    it('uses the first unconfirmed group even when the saved cursor moved ahead', () => {
        const view = jobProgressView(status({
            batchIndex: 12,
            batchCount: 30,
            batches: Array.from({ length: 30 }, (_, index) => ({
                index,
                state: index < 11 ? 'confirmed' : index === 11 ? 'broadcast' : 'planned',
                mined: index < 11,
                txids: index <= 11 ? [`send-${index + 1}`] : [],
            })),
        }));

        expect(view.batchNumber).toBe(12);
        expect(view.transactions.find(({ batchNumber }) => batchNumber === 12))
            .toMatchObject({ state: 'sent' });
    });

    it('marks signed funding and send transactions as maybe sent', () => {
        const view = jobProgressView(status({
            batches: [{
                index: 0,
                state: 'signed',
                fundingState: 'signed',
                fundingTxid: 'funding',
                txids: ['send'],
            }],
        }));

        expect(view.transactions).toEqual([
            expect.objectContaining({ kind: 'prepare', txid: 'funding', state: 'maySent' }),
            expect.objectContaining({ kind: 'send', txid: 'send', state: 'maySent' }),
        ]);
    });

    it('never names a row count as people and says not sent only for a row with no transaction', () => {
        const states = ['planned', 'signed', 'broadcast', 'confirmed', 'stopped', 'failed', 'needs-attention'];
        for (const state of states) {
            for (const txids of [[], ['send'], ['commit', 'reveal']]) {
                const { transactions } = jobProgressView(status({
                    batches: [{ index: 0, state, rowCount: 3, peopleCount: 2, fundingTxid: 'funding', fundingState: 'signed', txids }],
                }));
                for (const entry of transactions) {
                    if (entry.kind === 'send') expect(entry.people).toBe(2);
                    expect(entry.state === 'notSent').toBe(entry.txid === null);
                }
            }
        }
        expect(jobProgressView(status({ batches: [{ index: 0, state: 'planned', rowCount: 3, txids: [] }] })))
            .toMatchObject({ payments: 3, transactions: [{ people: null }] });
    });

    it('only checks a running job whose batches are all in a block', () => {
        const done = { index: 0, state: 'confirmed', mined: true, txids: ['send-a'] };
        const next = { index: 1, state: 'confirmed', mined: true, txids: ['send-b'] };
        const only = (second, extra = {}) => jobProgressView(status({
            batchCount: 2, batches: [done, { ...next, ...second }], ...extra,
        })).onlyChecks;

        expect(only({})).toBe(true);
        expect(only({ state: 'broadcast' })).toBe(true);
        expect(only({ state: 'broadcast', mined: false })).toBe(false);
        expect(only({ state: 'signed', mined: false })).toBe(false);
        expect(only({ state: 'planned', mined: false, txids: [] })).toBe(false);
        // The first of two transactions is in a block and the second is not built yet.
        expect(only({ state: 'awaiting-reveal', mined: false, commitConfirmed: true })).toBe(false);
        expect(only({}, { batchCount: 3 })).toBe(false);
        for (const state of ['complete', 'stopped', 'failed', 'needs-attention']) {
            expect(only({}, { state })).toBe(false);
        }
        expect(jobProgressView(status({ batchCount: 0, batches: [] })).onlyChecks).toBe(false);
    });

    it('lets an explicit current unmined state override an older confirmed state', () => {
        const view = jobProgressView(status({
            batches: [{ index: 0, state: 'confirmed', mined: false, txids: ['send'] }],
        }));

        expect(view.batchNumber).toBe(1);
        expect(view.transactions[0]).toMatchObject({ txid: 'send', state: 'sent' });
    });

    it('marks the refused transaction and keeps an old numberless job readable', () => {
        const failed = jobProgressView(status({
            state: 'failed',
            failedReason: 'invalid: refused',
            batches: [{ index: 0, state: 'failed', txids: ['commit', 'reveal'] }],
        }));

        expect(failed.payments).toBeNull();
        expect(failed.transactions).toEqual([
            expect.objectContaining({ txid: 'commit', state: 'sent' }),
            expect.objectContaining({ txid: 'reveal', state: 'refused' }),
        ]);
        expect(failed.stopped).toMatchObject({ batchNumber: 1, kind: 'refused' });
    });

    it('reads an unknown state as running', () => {
        const view = jobProgressView(status({ state: 'unknown' }));

        expect(view.state).toBe('running');
        expect(view.done).toBe(false);
        expect(view.stopped).toBeNull();
    });

    it.each([null, undefined, 3, 'status', []])('rejects non-object status %j', (value) => {
        expect(() => jobProgressView(value)).toThrow(TypeError);
        expect(() => jobProgressView(value)).toThrow(/jobProgressView/);
    });
});

describe('stopKindOf', () => {
    const { found, errorCodes } = storedReasons(runnerSource);

    it('reads the runner\'s stored reasons from its source', () => {
        const reasons = found.map(({ reason, from }) => reason ?? from);

        expect(new Set(reasons)).toEqual(new Set([
            'reconcile-stop',
            'error.code',
            'evicted-resend-limit',
            'evicted-input-spent',
            'evicted-funding-missing',
            'evicted-input-unchecked',
            'set-aside-coin-taken',
            'refusalReason',
            'LARGE_MULTI_SEND_INDEXER_CAUGHT_UP_NO_VERDICT',
            'LARGE_MULTI_SEND_INDEXER_STALLED',
        ]));
        expect(errorCodes).toEqual(['LARGE_MULTI_SEND_ACTION_MISMATCH']);
    });

    it('knows every reason the runner can store', () => {
        const literal = found.filter(({ reason }) => reason);
        const coded = [...errorCodes, sdkRevealCode()].map((reason) => ({ state: 'stopped', reason }));

        for (const { state, reason } of [...literal, ...coded]) {
            expect(stopKindOf(state, reason), `${state}: ${reason}`).not.toMatch(/^unknown|^noReason$/);
        }
    });

    it.each([
        ['stopped', 'evicted-input-spent', 'coinsSpent'],
        ['stopped', 'reconcile-stop', 'coinsSpent'],
        ['stopped', 'set-aside-coin-taken', 'coinTaken'],
        ['stopped', 'ended-by-owner', 'ended'],
        ['stopped', 'evicted-funding-missing', 'fundingMissing'],
        ['stopped', 'evicted-resend-limit', 'dropped'],
        ['stopped', 'evicted-input-unchecked', 'unchecked'],
        ['stopped', 'LARGE_MULTI_SEND_ACTION_MISMATCH', 'notSigned'],
        ['stopped', 'REVEAL_INPUTS_REFUSED', 'notSigned'],
        ['stopped', 'SOMETHING_NEW', 'unknownStopped'],
        ['stopped', undefined, 'noReason'],
        ['failed', 'invalid: insufficient funds', 'refused'],
        ['failed', '2 of 40 legs refused (invalid: destination); 38 credited', 'partlyRefused'],
        ['failed', 'LARGE_MULTI_SEND_BATCH_OVER_SEND_CAP: batch carries 900 legs', 'notSigned'],
        ['failed', 'something new', 'unknownFailed'],
        ['failed', null, 'unknownFailed'],
        ['needs-attention', 'LARGE_MULTI_SEND_INDEXER_STALLED: processed tip 9 did not advance', 'delayed'],
        ['needs-attention', 'LARGE_MULTI_SEND_INDEXER_CAUGHT_UP_NO_VERDICT: processed tip 9', 'unconfirmed'],
        ['needs-attention', 'LARGE_MULTI_SEND_INDEXER_VERDICT_TIMEOUT: no indexer verdict', 'unconfirmed'],
        ['needs-attention', 'something new', 'unknownHeld'],
        ['needs-attention', null, 'unknownHeld'],
    ])('reads a %s batch with %j as %s', (state, reason, kind) => {
        expect(stopKindOf(state, reason)).toBe(kind);
    });
});

describe('resumeBannerJob', () => {
    it('picks the first unfinished entry with a job id', () => {
        const jobs = deepFreeze([
            { jobId: 'complete-job', state: 'complete', batchIndex: 0, batchCount: 1 },
            { state: 'running', batchIndex: 0, batchCount: 1 },
            { jobId: 'resume-job', state: 'stopped', running: true, batchIndex: 1, batchCount: 3 },
            { jobId: 'later-job', state: 'running', batchIndex: 0, batchCount: 2 },
        ]);

        expect(resumeBannerJob(jobs)).toMatchObject({
            jobId: 'resume-job',
            state: 'stopped',
            running: true,
            batchNumber: 2,
            batchCount: 3,
        });
    });

    it('answers null when there is no resumable job', () => {
        expect(resumeBannerJob(deepFreeze([]))).toBeNull();
        expect(resumeBannerJob(deepFreeze([
            { jobId: 'complete-job', state: 'complete' },
        ]))).toBeNull();
        expect(resumeBannerJob(deepFreeze({ jobId: 'job-1', state: 'running' }))).toBeNull();
    });
});
