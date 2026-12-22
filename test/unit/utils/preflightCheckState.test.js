// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The confirm screen said "Checked against the network: this will go
// through" for a report the indexer never answered, because the pass test
// only looked for reasons to refuse. These cases pin the positive rule: a
// pass needs the indexer's own valid verdict, and every other report lands in
// not checked, partly checked, warn or fail.
//
// The network cases are built by the SDK's own producer (applyTier1), so a
// change to the finding shape it pushes fails here rather than in the field.

import { describe, expect, it } from 'vitest';
import {
    DRYRUN_JUDGED_UNVERIFIED_CHECKS,
    isDryRunJudgedUnverified,
    isNetworkApprovalFinding,
    isSettleTimeUnverified,
    networkApprovalIsPartial,
    preflightCheckState,
    uncoveredUnverified,
} from '../../../packages/core/src/shared/utils/preflightCheckState.js';
import { preflightCleanPass } from '../../../packages/core/src/shared/components/ConfirmSummary.jsx';
import { __createDevMockSdkForTests } from '../../../packages/web/src/hostBridge.js';
import { requireSdkDeep, sdkInstalled } from '../../helpers/sdkDeepPaths.js';

const tier1 = sdkInstalled() ? requireSdkDeep('preflightTier1Findings') : null;
const engine = sdkInstalled() ? requireSdkDeep('preflightEngine') : null;

// The SDK's computeVerdict (src/preflight/index.js), restated so the report
// carries the verdict the engine would give these findings.
function verdictOf(findings) {
    if (findings.some((f) => f.severity === 'error')) return 'fail';
    if (findings.some((f) => f.severity === 'warning')) return 'warn';
    return 'pass';
}

// A report as runPreflight assembles it: Tier-2 findings, then Tier-1 precedence.
function sdkReport(tier1Outcome, clientFindings = []) {
    const findings = tier1.applyTier1(clientFindings.map((f) => ({ ...f })), tier1Outcome);
    return {
        schemaVersion: 1, verdict: verdictOf(findings), restricted: false,
        checksRun: [], findings, unverified: [], quote: null, stateHeight: 100,
    };
}

describe.skipIf(!tier1)('preflightCheckState on reports the SDK produces', () => {
    it('gives pass for a valid verdict on one action', () => {
        const report = sdkReport({ kind: 'verdict', valid: true, status: 'valid' });
        expect(preflightCheckState(report)).toBe('pass');
        expect(preflightCleanPass(report)).toBe(true);
    });

    it('gives pass for a batch whose every command the indexer accepted', () => {
        const report = sdkReport({ kind: 'verdict', valid: true, subCommands: [
            { position: 0, action: 'SEND', status: 'valid' },
            { position: 1, action: 'SEND', status: 'valid' },
        ] });
        expect(preflightCheckState(report)).toBe('pass');
    });

    it('gives not checked when no indexer verdict exists at all', () => {
        // applyTier1 with no Tier-1 outcome adds nothing: the report is a
        // clean local pass with no word from the indexer.
        const report = sdkReport(null);
        expect(report.verdict).toBe('pass');
        expect(preflightCheckState(report)).toBe('notChecked');
        expect(preflightCleanPass(report)).toBe(false);
    });

    it('gives not checked on a timeout', () => {
        const report = sdkReport({ kind: 'unavailable', reason: 'tier1 timeout after 4000ms' });
        expect(preflightCheckState(report)).toBe('notChecked');
        expect(preflightCleanPass(report)).toBe(false);
    });

    it('gives not checked on a transport error', () => {
        const report = sdkReport({ kind: 'unavailable', reason: 'fetch failed: ECONNREFUSED' });
        expect(preflightCheckState(report)).toBe('notChecked');
    });

    it('gives not checked when the indexer declined to judge, or was not asked', () => {
        for (const reason of ['denylisted', 'guardInert', 'local-only mode']) {
            expect(preflightCheckState(sdkReport({ kind: 'no-verdict', reason })), reason).toBe('notChecked');
        }
    });

    it('gives partly checked for a batch the indexer only partly judged', () => {
        const report = sdkReport({ kind: 'verdict', valid: true, subCommands: [
            { position: 0, action: 'SEND', status: 'valid' },
            { position: 1, action: 'COINPAY', status: null, refused: null },
        ] });
        expect(report.verdict).toBe('pass');
        expect(preflightCheckState(report)).toBe('partial');
        expect(preflightCleanPass(report)).toBe(false);
    });

    it('gives fail for a negative verdict', () => {
        const report = sdkReport({ kind: 'verdict', valid: false, status: 'invalid: insufficient funds' });
        expect(preflightCheckState(report)).toBe('fail');
        expect(preflightCleanPass(report)).toBe(false);
    });

    it('gives fail when a batch command was rejected under an outer approval', () => {
        const report = sdkReport({ kind: 'verdict', valid: true, subCommands: [
            { position: 0, action: 'SEND', status: 'valid' },
            { position: 1, action: 'SEND', status: 'invalid: insufficient funds' },
        ] });
        expect(preflightCheckState(report)).toBe('fail');
    });

    it('keeps a client warning that a valid verdict demoted to a warning out of pass', () => {
        const report = sdkReport({ kind: 'verdict', valid: true, status: 'valid' }, [{
            code: 'BALANCE_INSUFFICIENT', severity: 'error', source: 'client', overridable: true,
            message: 'reserved', data: { localDeltaApplied: true },
        }]);
        expect(preflightCheckState(report)).toBe('warn');
        expect(preflightCleanPass(report)).toBe(false);
    });
});

describe('preflightCheckState on reports with no indexer answer', () => {
    it('gives not checked for no report (a thrown or failed pre-flight)', () => {
        expect(preflightCheckState(null)).toBe('notChecked');
        expect(preflightCheckState(undefined)).toBe('notChecked');
        expect(preflightCheckState({ verdict: 'pass' })).toBe('notChecked');
        expect(preflightCleanPass(null)).toBe(false);
    });

    it('gives not checked for an empty pass report', () => {
        expect(preflightCheckState({ verdict: 'pass', findings: [], unverified: [] })).toBe('notChecked');
    });

    it('gives not checked for the dev mock finding', async () => {
        const sdk = __createDevMockSdkForTests({ network: 'bitcoin-regtest' });
        const source = await sdk.wallet.deriveAddress(`02${'11'.repeat(32)}`);
        const report = await sdk.preflight('SEND|0|BTC|1|dest', { source });
        expect(report.verdict).toBe('pass');
        expect(report.findings.some((f) => f.code === 'DRYRUN_VALID')).toBe(true);
        expect(preflightCheckState(report)).toBe('notChecked');
        expect(preflightCleanPass(report)).toBe(false);
    });

    it('gives not checked for an approval-looking finding missing its source or data', () => {
        const bare = { code: 'DRYRUN_VALID', severity: 'info', message: 'ok' };
        const cases = [
            bare,
            { ...bare, source: 'dryrun' },
            { ...bare, data: {} },
            { ...bare, source: 'client', data: {} },
            { ...bare, source: 'dryrun', data: null },
            { ...bare, source: 'dryrun', data: [] },
            { ...bare, source: 'dryrun', data: {}, severity: 'warning' },
        ];
        for (const f of cases) {
            expect(isNetworkApprovalFinding(f), JSON.stringify(f)).toBe(false);
        }
        for (const f of cases.slice(0, 6)) {
            expect(preflightCheckState({ verdict: 'pass', findings: [f] }), JSON.stringify(f)).toBe('notChecked');
        }
    });

    it('gives not checked when an approval sits beside a timeout', () => {
        const report = { verdict: 'pass', findings: [
            { code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data: {} },
            { code: 'DRYRUN_UNAVAILABLE', severity: 'info', source: 'dryrun', message: 'timeout', data: {} },
        ] };
        expect(preflightCheckState(report)).toBe('notChecked');
    });

    it('gives not checked for an approval under a verdict it does not know', () => {
        const report = { verdict: 'maybe', findings: [
            { code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data: {} },
        ] };
        expect(preflightCheckState(report)).toBe('notChecked');
    });
});

describe('preflightCheckState partial and held-back reports', () => {
    const approval = (data = {}) => ({ code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data });

    it('reads malformed batch counts as partly judged', () => {
        expect(networkApprovalIsPartial(approval({ subCommandCount: 3 }))).toBe(true);
        expect(networkApprovalIsPartial(approval({ accepted: 3 }))).toBe(true);
        expect(networkApprovalIsPartial(approval({ subCommandCount: 3, accepted: 4 }))).toBe(true);
        expect(networkApprovalIsPartial(approval({ subCommandCount: '3', accepted: '3' }))).toBe(true);
        expect(networkApprovalIsPartial(approval({ subCommandCount: 3, accepted: 3 }))).toBe(false);
        expect(networkApprovalIsPartial(approval({}))).toBe(false);
    });

    it('gives partly checked for a restricted report or unverified checks', () => {
        expect(preflightCheckState({ verdict: 'pass', restricted: true, findings: [approval()] })).toBe('partial');
        expect(preflightCheckState({
            verdict: 'pass', findings: [approval()], unverified: [{ check: 'balance', reason: 'timeout' }],
        })).toBe('partial');
    });

    it('gives partly checked when a command was left unjudged', () => {
        expect(preflightCheckState({ verdict: 'pass', findings: [approval(), {
            code: 'DRYRUN_SUBCOMMAND_UNJUDGED', severity: 'info', source: 'dryrun', message: 'unjudged',
            data: { commandIndex: 1 },
        }] })).toBe('partial');
    });

    it('gives fail for a fail verdict even with an approval in the findings', () => {
        expect(preflightCheckState({ verdict: 'fail', findings: [approval()] })).toBe('fail');
    });
});

// Operator 2026-11-17: an approved edition mint whose only gaps are checks the
// network makes at settlement is a calm note, not "Only partly checked". Every
// other cause of a partial check keeps the partial state.
describe('preflightCheckState settle-time checks', () => {
    const approval = (data = {}) => ({ code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data });
    // The SDK's entry verbatim (xchain-sdk src/preflight/checks/mint.js).
    const HEADROOM = {
        check: 'MINT_ADDRESS_HEADROOM',
        reason: 'per-address minted headroom, allow/block lists, and mint-guard outcome are server-side only',
    };

    it('gives settleChecks when every unverified item is a settle-time check', () => {
        const report = { verdict: 'pass', findings: [approval()], unverified: [HEADROOM] };
        expect(preflightCheckState(report)).toBe('settleChecks');
        // Still not a clean pass: the green line stays the full approval's.
        expect(preflightCleanPass(report)).toBe(false);
    });

    // PRICE_STATE is declared on every PRICE (xchain-sdk misc.js); a PRICE v1 has
    // no authority rule at all. The other per-action notes here name state no full
    // approval answers, so they stay partial.
    it('settles a PRICE publish, and keeps the rest of the per-action notes partial', () => {
        const price = { check: 'PRICE_STATE', reason: 'oracle authority (capability stake) resolves server-side' };
        expect(preflightCheckState({ verdict: 'pass', findings: [approval()], unverified: [price] })).toBe('settleChecks');
        for (const check of [
            'VOTE_FINALIZE_STATE', 'EXECUTE_STATE', 'COINPAY_STATE', 'LINK_STATE', 'SWEEP_STATE',
        ]) {
            expect(preflightCheckState({ verdict: 'pass', findings: [approval()], unverified: [{ check, reason: 'declared' }] })).toBe('partial');
        }
    });

    it('stays partial when a settle-time item sits beside any other', () => {
        expect(preflightCheckState({
            verdict: 'pass', findings: [approval()],
            unverified: [HEADROOM, { check: 'AMOUNT_REPRESENTABILITY', reason: 'declared' }],
        })).toBe('partial');
    });

    it('stays partial for a partly judged batch with only settle-time items', () => {
        expect(preflightCheckState({
            verdict: 'pass', findings: [approval({ subCommandCount: 3, accepted: 2 })], unverified: [HEADROOM],
        })).toBe('partial');
    });

    it('stays partial for a command left unjudged with only settle-time items', () => {
        expect(preflightCheckState({ verdict: 'pass', unverified: [HEADROOM], findings: [approval(), {
            code: 'DRYRUN_SUBCOMMAND_UNJUDGED', severity: 'info', source: 'dryrun', message: 'unjudged',
            data: { commandIndex: 1 },
        }] })).toBe('partial');
    });

    it('stays partial for a restricted report with only settle-time items', () => {
        expect(preflightCheckState({
            verdict: 'pass', restricted: true, findings: [approval()], unverified: [HEADROOM],
        })).toBe('partial');
    });

    it('matches the check code, never the reason text', () => {
        expect(isSettleTimeUnverified(HEADROOM)).toBe(true);
        expect(isSettleTimeUnverified({ check: 'TOKEN_LOOKUP', reason: HEADROOM.reason })).toBe(false);
        expect(isSettleTimeUnverified({ reason: HEADROOM.reason })).toBe(false);
        expect(isSettleTimeUnverified(null)).toBe(false);
    });

    // Operator 2026-11-18: every fixed declaration for a rule the network decides at
    // settlement counts; failed reads and states the SDK could not judge never do.
    it('counts the fixed settle-time declarations and nothing read-driven', () => {
        for (const check of ['LEG_AMOUNT_CONSOLIDATION', 'SEND_RESTRICTIONS', 'GATED_HANDOFF_REF',
            'DESTROY_RESTRICTIONS', 'AIRDROP_TOTAL_VS_BALANCE', 'DIVIDEND_DEBIT_TOTAL', 'DISPENSER_RESTRICTIONS',
            'DISPENSE_SETTLEMENT_MATCH', 'ORDER_RESTRICTIONS', 'SWAP_RESTRICTIONS', 'ISSUE_LOCK_RATCHETS',
            'ISSUE_BRIDGE_POLICY_EXCLUSION']) {
            expect(isSettleTimeUnverified({ check, reason: 'x' }), check).toBe(true);
        }
        for (const check of ['AMOUNT_REPRESENTABILITY', 'TOKEN_LOOKUP', 'BALANCE_LOOKUP', 'NATIVE_BALANCE_LOOKUP',
            'BALANCE_INSUFFICIENT', 'AMOUNT_FORMAT_INVALID', 'MINT_OVER_MAX', 'SUPPLY_EXCEEDED', 'NOT_OWNER',
            'LIST_REFERENCE_VALIDITY', 'ORDER_REFERENCE', 'DISPENSER_MAX_REFILLS', 'DISPENSER_ORIGIN_STANDING',
            'ISSUE_BRIDGE_ACTIVATION', 'CARET_REF_UNRESOLVABLE', 'STAKE_STATE']) {
            expect(isSettleTimeUnverified({ check, reason: 'x' }), check).toBe(false);
        }
    });

    it('lets warn, fail and not checked outrank settle-time items', () => {
        expect(preflightCheckState({ verdict: 'fail', findings: [approval()], unverified: [HEADROOM] })).toBe('fail');
        expect(preflightCheckState({ verdict: 'warn', findings: [approval()], unverified: [HEADROOM] })).toBe('warn');
        expect(preflightCheckState({ verdict: 'pass', findings: [], unverified: [HEADROOM] })).toBe('notChecked');
    });
});

// Pass an approved ballot: the dry-run runs the ballot handler, and weight is set at the poll's close.
describe('preflightCheckState for an approved ballot', () => {
    const approval = (data = {}) => ({ code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data });
    const BALLOT = { check: 'VOTE_STATE', reason: 'poll state, ballot validity, and vote weight resolve server-side; re-voting is legal (overwrite)' };
    const HEADROOM = { check: 'MINT_ADDRESS_HEADROOM', reason: 'declared' };

    it('gives a clean pass when the ballot note is the only gap', () => {
        const report = { verdict: 'pass', findings: [approval()], unverified: [BALLOT] };
        expect(isDryRunJudgedUnverified(BALLOT)).toBe(true);
        expect(preflightCheckState(report)).toBe('pass');
        expect(preflightCleanPass(report)).toBe(true);
        expect(uncoveredUnverified(report)).toEqual([]);
    });

    it('keeps every other gap beside the ballot note', () => {
        const lookup = { check: 'TOKEN_LOOKUP', reason: 'timeout' };
        const partial = { verdict: 'pass', findings: [approval()], unverified: [BALLOT, lookup] };
        expect(preflightCheckState(partial)).toBe('partial');
        expect(uncoveredUnverified(partial)).toEqual([lookup]);
        expect(preflightCheckState({ verdict: 'pass', findings: [approval()], unverified: [BALLOT, HEADROOM] })).toBe('settleChecks');
    });

    it('stays partial when the approval did not judge all of it', () => {
        const unjudged = { code: 'DRYRUN_SUBCOMMAND_UNJUDGED', severity: 'info', source: 'dryrun', message: 'unjudged', data: { commandIndex: 1 } };
        const reports = [
            { verdict: 'pass', findings: [approval({ subCommandCount: 2, accepted: 1 })], unverified: [BALLOT] },
            { verdict: 'pass', findings: [approval(), unjudged], unverified: [BALLOT] },
            { verdict: 'pass', restricted: true, findings: [approval()], unverified: [BALLOT] },
        ];
        for (const report of reports) {
            expect(preflightCheckState(report)).toBe('partial');
            expect(uncoveredUnverified(report)).toEqual([BALLOT]);
        }
    });

    it('never passes a ballot the network did not answer', () => {
        expect(preflightCheckState({ verdict: 'pass', findings: [], unverified: [BALLOT] })).toBe('notChecked');
        expect(preflightCheckState({ verdict: 'pass', findings: [approval(), {
            code: 'DRYRUN_UNAVAILABLE', severity: 'info', source: 'dryrun', message: 'down', data: {},
        }], unverified: [BALLOT] })).toBe('notChecked');
        expect(uncoveredUnverified({ verdict: 'pass', findings: [], unverified: [BALLOT] })).toEqual([BALLOT]);
    });

    it('leaves the finalize and unknown vote phases and their reasons alone', () => {
        for (const check of ['VOTE_FINALIZE_STATE', 'VOTE_UNKNOWN_STATE']) {
            expect(isDryRunJudgedUnverified({ check, reason: 'x' }), check).toBe(false);
        }
        expect(isDryRunJudgedUnverified({ reason: BALLOT.reason })).toBe(false);
        expect(isDryRunJudgedUnverified(null)).toBe(false);
    });
});

describe.skipIf(!engine)('preflightCheckState on the SDK report for an approved ballot', () => {
    it('carries only the ballot note and gives a clean pass', async () => {
        const sdk = {
            config: { network: 'regtest' },
            _preflightCoalescer: { run: (_key, producer) => producer() },
            explorer: {
                coin: 'BTC',
                getPreflight: async () => ({ supported: true, valid: true, status: 'valid' }),
            },
        };
        const report = await engine.runPreflight(sdk, 'VOTE|1|653|0|', { source: 'bcrt1qballotfixture' });
        expect(report.unverified.map((u) => u.check)).toEqual(['VOTE_STATE']);
        expect(preflightCheckState(report)).toBe('pass');
    });

    it('stays not checked when the dry run never answers', async () => {
        const sdk = {
            config: { network: 'regtest' },
            _preflightCoalescer: { run: (_key, producer) => producer() },
            explorer: {
                coin: 'BTC',
                getPreflight: async () => { throw new Error('Explorer request failed: Network Error'); },
            },
        };
        const report = await engine.runPreflight(sdk, 'VOTE|1|653|0|', { source: 'bcrt1qballotfixture' });
        expect(preflightCheckState(report)).toBe('notChecked');
    });
});

// Pass an approved poll or delegation: the dry-run runs the poll-creation and delegation handlers at the tip.
describe('preflightCheckState for an approved poll or delegation', () => {
    const approval = (data = {}) => ({ code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data });
    const JUDGED = ['VOTE_CREATE_STATE', 'VOTE_DELEGATION_STATE'];

    it.each(JUDGED)('gives a clean pass for an approved action whose only gap is %s', (check) => {
        const note = { check, reason: 'declared' };
        const report = { verdict: 'pass', findings: [approval()], unverified: [note] };
        expect(isDryRunJudgedUnverified(note)).toBe(true);
        expect(preflightCheckState(report)).toBe('pass');
        expect(preflightCleanPass(report)).toBe(true);
    });

    it.each(JUDGED)('keeps %s open when the approval did not judge all of it', (check) => {
        const note = { check, reason: 'declared' };
        for (const report of [
            { verdict: 'pass', findings: [approval({ subCommandCount: 2, accepted: 1 })], unverified: [note] },
            { verdict: 'pass', restricted: true, findings: [approval()], unverified: [note] },
        ]) {
            expect(preflightCheckState(report)).toBe('partial');
            expect(uncoveredUnverified(report)).toEqual([note]);
        }
        expect(preflightCheckState({ verdict: 'pass', findings: [], unverified: [note] })).toBe('notChecked');
    });

    it('never treats a failed read beside a poll note as judged', () => {
        const lookup = { check: 'BALANCE_INSUFFICIENT', reason: 'balance lookup unavailable for XCHAIN' };
        const report = { verdict: 'pass', findings: [approval()], unverified: [{ check: 'VOTE_CREATE_STATE', reason: 'x' }, lookup] };
        expect(preflightCheckState(report)).toBe('partial');
        expect(uncoveredUnverified(report)).toEqual([lookup]);
    });
});

// Read the SDK's own report for the poll a user created on TBTC, approved by the indexer.
describe.skipIf(!engine)('preflightCheckState on the SDK report for an approved poll', () => {
    const POLL = 'VOTE|0|XCHAIN|123456789|Big Mac,Filet of Fish,Quarter Punder|1|approval|balance|0.20|2|1||Welcome';
    // Name a callback contract, whose method the public dry-run will not probe.
    const BINDING = 'VOTE|0|XCHAIN|123456789|Yes,No|1|approval|balance|||||Ship it?|0|7|onResult||pass|1|';
    const sdkWith = (getPreflight) => ({
        config: { network: 'regtest' },
        _preflightCoalescer: { run: (_key, producer) => producer() },
        explorer: {
            coin: 'BTC',
            getPreflight,
            getToken: async (tick) => ({ tick, info: { tick, decimals: 8 }, supply: { max: '0', current: '1000', decimals: 8 } }),
        },
    });

    it('carries only the poll note and gives a clean pass', async () => {
        const sdk = sdkWith(async () => ({ supported: true, valid: true, status: 'valid' }));
        const report = await engine.runPreflight(sdk, POLL, { source: 'bcrt1qpollfixture' });
        expect(report.unverified.map((u) => u.check)).toEqual(['VOTE_CREATE_STATE']);
        expect(preflightCheckState(report)).toBe('pass');
    });

    it('gives a clean pass for an approved delegation', async () => {
        const sdk = sdkWith(async () => ({ supported: true, valid: true, status: 'valid' }));
        const report = await engine.runPreflight(sdk, 'VOTE|3|XCHAIN|bcrt1qdelegatefixture|', { source: 'bcrt1qpollfixture' });
        expect(report.unverified.map((u) => u.check)).toEqual(['VOTE_DELEGATION_STATE']);
        expect(preflightCheckState(report)).toBe('pass');
    });

    it('keeps the poll note on a binding poll the dry-run would not probe', async () => {
        const sdk = sdkWith(async () => ({
            supported: true, valid: false, guardInert: true,
            status: 'invalid: FEE_QUOTE_CONTROLLER_UNSUPPORTED (contract 7 as a VOTE binding-poll callback)',
        }));
        const report = await engine.runPreflight(sdk, BINDING, { source: 'bcrt1qpollfixture' });
        expect(preflightCheckState(report)).not.toBe('pass');
        expect(uncoveredUnverified(report).map((u) => u.check)).toContain('VOTE_CREATE_STATE');
    });

    it('stays not checked when the dry run never answers', async () => {
        const sdk = sdkWith(async () => { throw new Error('Explorer request failed: Network Error'); });
        const report = await engine.runPreflight(sdk, POLL, { source: 'bcrt1qpollfixture' });
        expect(preflightCheckState(report)).toBe('notChecked');
    });
});

// Pass each action whose handler refuses the named state at the tip, using the SDK's own report.
const JUDGED_ACTIONS = [
    ['STAKE_STATE', `STAKE|3|1|${'ab'.repeat(32)}|7|XCP|${'cd'.repeat(64)}`],
    ['UNSTAKE_STATE', `UNSTAKE|0|${'ab'.repeat(32)}`],
    ['DELEGATE_STATE', `DELEGATE|2|${'ab'.repeat(32)}`],
    ['COLLECT_STATE', 'COLLECT|0'],
    ['DEPOSIT_STATE', 'DEPOSIT|0|7|XCP|1'],
    ['WITHDRAW_STATE', 'WITHDRAW|0|7|XCP|1'],
    ['FILE_STATE', 'FILE|0|note.txt|text/plain|Note'],
    ['ADDRESS_STATE', 'ADDRESS|1|7|transfer|10'],
    ['SLEEP_STATE', 'SLEEP|1|-1|XCP'],
    ['ORDER_REFERENCE', 'ORDER|1|653'],
    ['SWAP_REFERENCE', 'SWAP|1|653'],
];

describe('preflightCheckState for the other actions the dry-run judges', () => {
    const approval = (data = {}) => ({ code: 'DRYRUN_VALID', severity: 'info', source: 'dryrun', message: 'ok', data });
    const CODES = JUDGED_ACTIONS.map(([code]) => code);

    it('judges exactly the listed checks', () => {
        expect([...DRYRUN_JUDGED_UNVERIFIED_CHECKS].sort())
            .toEqual(['VOTE_STATE', 'VOTE_CREATE_STATE', 'VOTE_DELEGATION_STATE', ...CODES].sort());
    });

    it.each(CODES)('gives a clean pass for an approved action whose only gap is %s', (check) => {
        const report = { verdict: 'pass', findings: [approval()], unverified: [{ check, reason: 'declared' }] };
        expect(preflightCheckState(report)).toBe('pass');
        expect(preflightCleanPass(report)).toBe(true);
    });

    it.each(CODES)('keeps %s open when the approval did not judge all of it', (check) => {
        const note = { check, reason: 'declared' };
        const guarded = { code: 'DRYRUN_SUBCOMMAND_UNJUDGED', severity: 'info', source: 'dryrun', message: 'guarded', data: { commandIndex: 0 } };
        for (const report of [
            { verdict: 'pass', findings: [approval({ subCommandCount: 2, accepted: 1 })], unverified: [note] },
            { verdict: 'pass', findings: [approval(), guarded], unverified: [note] },
            { verdict: 'pass', restricted: true, findings: [approval()], unverified: [note] },
        ]) {
            expect(preflightCheckState(report)).toBe('partial');
            expect(uncoveredUnverified(report)).toEqual([note]);
        }
        expect(preflightCheckState({ verdict: 'pass', findings: [], unverified: [note] })).toBe('notChecked');
    });

    // Keep a cross-chain link target and a coin-paid sweep fee open: neither is judged by the dry-run.
    it.each(['LINK_STATE', 'SWEEP_STATE'])('leaves %s partial beside a full approval', (check) => {
        const note = { check, reason: 'declared' };
        const report = { verdict: 'pass', findings: [approval()], unverified: [note] };
        expect(preflightCheckState(report)).toBe('partial');
        expect(uncoveredUnverified(report)).toEqual([note]);
    });
});

describe.skipIf(!engine)('the SDK report for the other actions the dry-run judges', () => {
    const GUARD_STATUS = 'invalid: FEE_QUOTE_CONTROLLER_UNSUPPORTED (contract 7 controls transfer for token XCP)';
    const run = (action, answer) => engine.runPreflight({
        config: { network: 'regtest' },
        _preflightCoalescer: { run: (_key, producer) => producer() },
        explorer: {
            coin: 'BTC',
            getPreflight: async () => answer,
            getToken: async (tick) => ({ tick, info: { tick, decimals: 8 }, supply: { max: '0', current: '1000', decimals: 8 } }),
            getBalances: async () => ({ data: [{ tick: 'XCP', quantity: '1000', divisibility: 8 }] }),
        },
    }, action, { source: 'bcrt1qjudgedfixture' });

    it.each(JUDGED_ACTIONS)('declares only %s and leaves nothing open once approved', async (check, action) => {
        const report = await run(action, { supported: true, valid: true, status: 'valid' });
        expect(report.unverified.map((u) => u.check)).toEqual([check]);
        // Drop the fee-forfeit warning, as the Approve page does, to read the approval itself.
        const findings = report.findings.filter((f) => f.code !== 'NATIVE_FEE_FORFEIT');
        expect(preflightCheckState({ ...report, findings, verdict: verdictOf(findings) })).toBe('pass');
    });

    it.each(JUDGED_ACTIONS)('keeps %s open on a controller guard the dry-run would not enter', async (check, action) => {
        const report = await run(action, { supported: true, valid: null, guardInert: true, status: GUARD_STATUS });
        expect(preflightCheckState(report)).not.toBe('pass');
        expect(uncoveredUnverified(report).map((u) => u.check)).toContain(check);
    });

    // Expect warn here: the SDK puts its not-atomic warning on every batch, and warn outranks partial.
    it('keeps the note open on a batch with a guarded deposit', async () => {
        const report = await run('BATCH|0|DEPOSIT|0|7|XCP|1;SLEEP|1|-1|XCP', {
            supported: true, valid: true, status: 'valid',
            subCommands: [
                { position: 0, action: 'DEPOSIT', status: null, refused: 'a bound controller gates this action' },
                { position: 1, action: 'SLEEP', status: 'valid', refused: null },
            ],
        });
        expect(uncoveredUnverified(report).map((u) => u.check)).toContain('DEPOSIT_STATE');
        expect(preflightCheckState(report)).toBe('warn');
        const findings = report.findings.filter((f) => f.code !== 'BATCH_NOT_ATOMIC');
        expect(preflightCheckState({ ...report, findings, verdict: verdictOf(findings) })).toBe('partial');
    });
});

// The report the wallet's own SDK builds for a capped mint the indexer
// approves. If the SDK starts declaring another gap here, this fails, because
// the calm note would then stop showing on edition mints.
describe.skipIf(!engine)('preflightCheckState on the SDK report for a capped mint', () => {
    it('carries only the settle-time item and gives settleChecks', async () => {
        const token = { tick: 'EDITION', info: { tick: 'EDITION', decimals: 0 }, supply: { max: '100', current: '40', decimals: 0 }, max_mint: '1' };
        const sdk = {
            config: { network: 'regtest' },
            _preflightCoalescer: { run: (_key, producer) => producer() },
            explorer: {
                coin: 'BTC',
                getToken: async () => token,
                getPreflight: async () => ({ supported: true, valid: true, status: 'valid' }),
            },
        };
        const report = await engine.runPreflight(sdk, 'MINT|0|EDITION|1', { source: 'bcrt1qsettlecheckfixture' });
        expect(report.verdict).toBe('pass');
        expect(report.unverified.map((u) => u.check)).toEqual(['MINT_ADDRESS_HEADROOM']);
        expect(preflightCheckState(report)).toBe('settleChecks');
    });
});
