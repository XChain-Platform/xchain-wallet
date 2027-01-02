// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Broadcast-failure permanence classifier (§5.3.4).

import { describe, it, expect } from 'vitest';
import {
    classifyBroadcastFailure,
    isAlreadyOnNetworkRejection,
    isFeeTooLowRejection,
    isSpendConflictRejection,
    broadcastFailureKindFromError,
    BROADCAST_FAILED_PERMANENT_NAME,
    BROADCAST_FAILED_TRANSIENT_NAME,
} from '../../../packages/core/src/flows/broadcastPermanence.js';
import {
    BROADCAST_FAILED_PERMANENT_NAME as EXPORTED_PERMANENT_NAME,
    BROADCAST_FAILED_TRANSIENT_NAME as EXPORTED_TRANSIENT_NAME,
} from '../../../packages/core/src/flows/index.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

it('exports broadcast failure names through the flows entry point', () => {
    expect([EXPORTED_PERMANENT_NAME, EXPORTED_TRANSIENT_NAME]).toEqual([
        'BroadcastFailedPermanentError',
        'BroadcastFailedTransientError',
    ]);
});

describe('classifyBroadcastFailure', () => {

    it('classifies spent/missing inputs as PERMANENT', () => {
        expect(classifyBroadcastFailure(new Error('bad-txns-inputs-missingorspent'))).toBe('permanent');
        expect(classifyBroadcastFailure('missing or spent')).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('txn-already-known'))).toBe('permanent');
    });

    it('classifies a dust rejection as PERMANENT, not a retryable blip', () => {
        // Measured live: a DIVIDEND to one holder priced its protocol fee at 2 sats, the
        // encoder answered `Transaction broadcast failed: dust`, and the transient default
        // queued it for a rebroadcast that can never succeed - the same bytes are dust on
        // every node - while the form rendered a terminal "Dividend sent".
        expect(classifyBroadcastFailure(new Error('dust'))).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('Transaction broadcast failed: dust'))).toBe('permanent');
        expect(classifyBroadcastFailure({ cause: { message: 'dust' } })).toBe('permanent');
        // Not a substring match on any word containing "dust".
        expect(classifyBroadcastFailure(new Error('industrial node error'))).toBe('transient');
    });

    it('classifies connection/mempool issues as TRANSIENT', () => {
        expect(classifyBroadcastFailure(new Error('ECONNREFUSED 127.0.0.1:8332'))).toBe('transient');
        expect(classifyBroadcastFailure(new Error('too-long-mempool-chain'))).toBe('transient');
        expect(classifyBroadcastFailure(new Error('min relay fee not met'))).toBe('transient');
        expect(classifyBroadcastFailure('request timed out')).toBe('transient');
    });

    it('reads the nested cause of a BroadcastFailedError-shaped object', () => {
        const err = { name: 'BroadcastFailedError', message: 'broadcast failed', cause: { message: 'bad-txns-inputs-missingorspent' } };
        expect(classifyBroadcastFailure(err)).toBe('permanent');
    });

    it('reads a nested RPC response error', () => {
        const err = { cause: { response: { data: { error: 'mempool full' } } } };
        expect(classifyBroadcastFailure(err)).toBe('transient');
        const conflict = { cause: { response: { data: { error: 'txn-mempool-conflict' } } } };
        expect(classifyBroadcastFailure(conflict)).toBe('permanent');
    });

    it('refuses for good a spend of coins another transaction holds, in the mempool or confirmed', () => {
        expect(classifyBroadcastFailure(new Error('txn-mempool-conflict: conflicts with unconfirmed tx'))).toBe('permanent');
        expect(classifyBroadcastFailure({
            message: 'broadcast failed (phase1): Encoder RPC error',
            cause: { response: { data: { error: 'txn-mempool-conflict (conflicts with an unconfirmed transaction)' } } },
        })).toBe('permanent');
        expect(classifyBroadcastFailure(new Error(
            'insufficient fee, rejecting replacement 4f2a; new feerate 2.00 sat/vB <= old feerate',
        ))).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('replacement-adds-unconfirmed'))).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('min relay fee not met'))).toBe('transient');
        expect(classifyBroadcastFailure(new Error('mempool min fee not met'))).toBe('transient');
        expect(classifyBroadcastFailure(new Error('conflicting transaction already confirmed'))).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('conflict-confirmed'))).toBe('permanent');
        expect(classifyBroadcastFailure(new Error('conflict with unconfirmed tx; conflicting tx is now confirmed'))).toBe('permanent');
        expect(classifyBroadcastFailure('conflict '.repeat(20000) + 'unconfirmed '.repeat(20000))).toBe('transient');
    });

    it('names a refusal over spent or held coins and nothing else', () => {
        expect(isSpendConflictRejection(new Error('broadcast failed (phase1): txn-mempool-conflict'))).toBe(true);
        expect(isSpendConflictRejection(new Error('broadcast failed (phase1): bad-txns-inputs-missingorspent'))).toBe(true);
        expect(isSpendConflictRejection(new Error('broadcast failed (phase1): dust'))).toBe(false);
        expect(isSpendConflictRejection(new Error('broadcast failed (phase1): ECONNREFUSED'))).toBe(false);
    });

    it('prefers an explicit structured rejectReason', () => {
        const err = { rejectReason: 'bad-txns-inputs-missingorspent', message: 'generic' };
        expect(classifyBroadcastFailure(err)).toBe('permanent');
    });

    it('defaults ambiguous failures to TRANSIENT (keep the signed tx recoverable)', () => {
        expect(classifyBroadcastFailure(new Error('something weird happened'))).toBe('transient');
        expect(classifyBroadcastFailure(null)).toBe('transient');
    });
});

describe('isFeeTooLowRejection', () => {
    it.each([
        ['min relay fee not met, 100 < 200', true],
        ['mempool min fee not met', true],
        ['feePerKb 1000 base units/kB produces fee 400, below the node relay minimum 800 base units for a ~400-byte transaction', true],
        ['bad-txns-inputs-missingorspent', false],
        ['socket hang up', false],
    ])('%s: %s', (message, expected) => {
        expect(isFeeTooLowRejection(new Error(message))).toBe(expected);
    });
});

describe('isAlreadyOnNetworkRejection', () => {
    const sdkEncoderError = (details) => Object.assign(
        new Error('Encoder RPC error: Transaction broadcast failed'),
        { name: 'SDKEncoderError', code: 'ENCODER_RPC_ERROR', details },
    );

    it('matches both already-known rejects, nested causes included', () => {
        expect(isAlreadyOnNetworkRejection(new Error('txn-already-known'))).toBe(true);
        expect(isAlreadyOnNetworkRejection('txn-already-in-mempool')).toBe(true);
        expect(isAlreadyOnNetworkRejection({
            message: 'Encoder RPC error', cause: { response: { data: { error: 'txn-already-in-mempool' } } },
        })).toBe(true);
    });

    it('matches both Bitcoin Core wordings for a txid that already confirmed', () => {
        expect(isAlreadyOnNetworkRejection(new Error('Transaction already in block chain'))).toBe(true);
        expect(isAlreadyOnNetworkRejection(Object.assign(
            new Error('Encoder RPC error: Transaction outputs already in utxo set'),
            { name: 'SDKEncoderError', code: 'ENCODER_RPC_ERROR' },
        ))).toBe(true);
        expect(classifyBroadcastFailure(new Error('Transaction outputs already in utxo set'))).toBe('permanent');
    });

    it('matches SDKEncoderError details for TX_ALREADY_IN_CHAIN', () => {
        expect(isAlreadyOnNetworkRejection(sdkEncoderError({
            rpcError: {
                code: -32010,
                message: 'Transaction broadcast failed',
                data: { reason: 'TX_ALREADY_IN_CHAIN', node_code: -27 },
            },
            context: { reason: 'TX_ALREADY_IN_CHAIN', node_code: -27 },
        }))).toBe(true);
    });

    it('matches RPC_VERIFY_ALREADY_IN_CHAIN node_code -27 with another reason', () => {
        expect(isAlreadyOnNetworkRejection(sdkEncoderError({
            rpcError: { code: -32010, data: { reason: 'NODE_REJECTED', node_code: -27 } },
        }))).toBe(true);
        expect(isAlreadyOnNetworkRejection({
            data: { reason: 'TX_ALREADY_IN_CHAIN' },
        })).toBe(true);
    });

    it('reads structured already-in-chain details from a nested cause', () => {
        expect(isAlreadyOnNetworkRejection({
            message: 'wrapped',
            cause: sdkEncoderError({ context: { reason: 'TX_ALREADY_IN_CHAIN' } }),
        })).toBe(true);
    });

    it('does not treat NODE_REJECTED node_code -26 as delivered', () => {
        expect(isAlreadyOnNetworkRejection(sdkEncoderError({
            rpcError: { code: -32010, data: { reason: 'NODE_REJECTED', node_code: -26 } },
            context: { reason: 'NODE_REJECTED', node_code: -26 },
        }))).toBe(false);
    });

    it('does not match a dead or an unreachable transaction', () => {
        expect(isAlreadyOnNetworkRejection(new Error('bad-txns-inputs-missingorspent'))).toBe(false);
        expect(isAlreadyOnNetworkRejection(new Error('ETIMEDOUT'))).toBe(false);
        expect(isAlreadyOnNetworkRejection(null)).toBe(false);
    });
});

// Permanence has to survive the messaging boundary, whose envelope carries
// ONLY { name, message } - so it rides in the error NAME.
describe('broadcastFailureKindFromError', () => {

    it('recovers permanence from the stamped name', () => {
        expect(broadcastFailureKindFromError({ name: BROADCAST_FAILED_PERMANENT_NAME })).toBe('permanent');
        expect(broadcastFailureKindFromError({ name: BROADCAST_FAILED_TRANSIENT_NAME })).toBe('transient');
    });

    it('survives a boundary crossing that keeps only name + message', () => {
        const wire = { name: BROADCAST_FAILED_TRANSIENT_NAME, message: 'broadcast failed (phase1): ECONNREFUSED' };
        expect(broadcastFailureKindFromError(wire)).toBe('transient');
    });

    it('returns null for anything that is not a broadcast failure', () => {
        expect(broadcastFailureKindFromError(new Error('nope'))).toBe(null);
        expect(broadcastFailureKindFromError({ name: 'InvalidPasswordError' })).toBe(null);
        expect(broadcastFailureKindFromError(null)).toBe(null);
    });
});

describe('the sentence for a send the node refused over spent coins', () => {
    const SENTENCE = 'The network refused this transaction for good, so it was removed from the queue. Check your activity first: it may already have gone through.';
    const refused = (reason, phase = 'phase1') => ({
        name: BROADCAST_FAILED_PERMANENT_NAME,
        message: `broadcast failed (${phase}): ${reason}`,
    });

    it('says to check activity first, not that nothing was sent or the network was unreachable', () => {
        expect(submitFailureMessage(refused('txn-mempool-conflict'), { verb: 'send' })).toBe(SENTENCE);
        expect(submitFailureMessage(
            refused('insufficient fee, rejecting replacement 4f2a; new feerate 2.00 sat/vB <= old feerate'),
            { verb: 'send' },
        )).toBe(SENTENCE);
        expect(submitFailureMessage(refused('bad-txns-inputs-missingorspent'), { verb: 'send' })).toBe(SENTENCE);
    });

    it('keeps its own copy for a refused second phase, whose commit did go out', () => {
        expect(submitFailureMessage(refused('txn-mempool-conflict', 'phase2'), { verb: 'send' })).not.toBe(SENTENCE);
    });
});
