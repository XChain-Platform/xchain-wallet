// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { withoutTouchedKeyCap } from '../../../packages/core/src/flows/preflightTouchedKeyCap.js';

const touchedKeyReport = () => ({
    verdict: 'fail',
    checksRun: ['SEND_REQUIRED_FIELDS', 'TOUCHED_KEY_CAP'],
    findings: [
        { code: 'DRYRUN_VALID', severity: 'info' },
        { code: 'TOUCHED_KEY_CAP', severity: 'error', overridable: false },
    ],
    unverified: [{ check: 'TOUCHED_KEY_CAP', reason: 'target height is unavailable' }],
});

describe('withoutTouchedKeyCap', () => {
    it('removes the retired touched-key refusal and restores a pass verdict', () => {
        const report = withoutTouchedKeyCap(touchedKeyReport(), {
            coin: 'bitcoin', networkKind: 'mainnet',
        });

        expect(report).toMatchObject({ verdict: 'pass' });
        expect(report.checksRun).toEqual(['SEND_REQUIRED_FIELDS']);
        expect(report.findings).toEqual([{ code: 'DRYRUN_VALID', severity: 'info' }]);
        expect(report.unverified).toEqual([]);
    });

    it('preserves unrelated failures after removing the retired refusal', () => {
        const report = withoutTouchedKeyCap({
            verdict: 'fail',
            findings: [
                { code: 'TOUCHED_KEY_CAP', severity: 'error' },
                { code: 'BALANCE_INSUFFICIENT', severity: 'error' },
            ],
            unverified: [],
        }, { coin: 'litecoin', networkKind: 'testnet' });

        expect(report.verdict).toBe('fail');
        expect(report.findings).toEqual([{ code: 'BALANCE_INSUFFICIENT', severity: 'error' }]);
    });

    it('removes the SDK validator-semantics shape for the touched-key refusal', () => {
        const report = withoutTouchedKeyCap({
            verdict: 'fail',
            findings: [{
                code: 'VALIDATOR_SEMANTICS',
                severity: 'error',
                source: 'client',
                message: 'This SEND carries 1001 SEND legs; the armed limit is 1000 touched keys per transaction.',
                data: { count: 1001, limit: 1000, verdict: 'invalid: SEND (too many legs)' },
            }],
        }, { coin: 'dogecoin', networkKind: 'mainnet' });

        expect(report).toMatchObject({ verdict: 'pass', findings: [] });
    });

    it('leaves reports with no retired finding unchanged', () => {
        const report = { verdict: 'warn', findings: [{ code: 'FEE', severity: 'warning' }] };
        expect(withoutTouchedKeyCap(report, { coin: 'bitcoin', networkKind: 'mainnet' })).toBe(report);
    });

    it.each([
        ['bitcoin', 'mainnet'],
        ['litecoin', 'mainnet'],
        ['dogecoin', 'mainnet'],
        ['litecoin', 'testnet'],
        ['bitcoin', 'regtest'],
        ['litecoin', 'regtest'],
        ['dogecoin', 'regtest'],
    ])('drops the finding on %s %s', (coin, networkKind) => {
        const report = withoutTouchedKeyCap(touchedKeyReport(), { coin, networkKind });

        expect(report.findings).not.toContainEqual(expect.objectContaining({ code: 'TOUCHED_KEY_CAP' }));
        expect(report.verdict).toBe('pass');
    });

    it.each([
        ['bitcoin', 'testnet'],
        ['dogecoin', 'testnet'],
    ])('keeps the finding on %s %s without an indexer height', (coin, networkKind) => {
        const original = touchedKeyReport();

        expect(withoutTouchedKeyCap(original, { coin, networkKind })).toBe(original);
    });
});
