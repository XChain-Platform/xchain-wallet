// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// PreflightPanel signer copy for warnings and the "Could not verify" list
// (§5.2.4). The SDK writes both in wire field names and protocol terms for a
// report reader; the panel must lead with a plain line for the person about to
// sign and keep the SDK's own sentence beneath it as the detail.

import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { requireSdkDeep, sdkInstalled } from '../../helpers/sdkDeepPaths.js';
import { PreflightPanel } from '../../../packages/core/src/shared/components/PreflightPanel.jsx';
import {
    UNVERIFIED_COPY,
    WARNING_COPY,
    WARNING_KEYS,
    errorText,
    unverifiedText,
    warningText,
} from '../../../packages/core/src/shared/utils/preflightFindingCopy.js';
import { t } from '../../../packages/core/src/i18n/index.js';
import preflightCopyMessages from '../../../packages/core/src/i18n/locales/en/preflightCopy.js';

const preflightConstants = sdkInstalled() ? requireSdkDeep('preflightConstants') : null;

afterEach(cleanup);

const reportWith = ({ verdict = 'warn', findings = [], unverified = [] } = {}) => ({
    schemaVersion: 1,
    verdict,
    restricted: false,
    checksRun: [],
    findings,
    unverified,
    quote: null,
    stateHeight: 100,
    elapsedMs: 5,
});

const mount = (report) =>
    render(<PreflightPanel report={report} acknowledged={new Set()} onAcknowledge={() => {}} />);

// Wire field names and code names, read case-sensitively.
const CODE_SHAPED = /\b[A-Z]{2,}(?:_[A-Z0-9]+)+\b|\b[A-Z]+_[A-Z]+=/;
// Terms only someone who knows the protocol internals can read.
const INTERNAL_TERMS = /indexer|activation|\btier\b|dry-?run|server-side|flag[- ]day|feeExempt/i;

// The sentence amount_rules.js writes for a balance dispenser created with no
// give amount, verbatim.
const DISPENSER_GIVE_AMOUNT = {
    code: 'AMOUNT_NOT_POSITIVE',
    severity: 'warning',
    source: 'client',
    message: 'GIVE_AMOUNT is required and must be greater than 0 for a balance dispenser '
        + '(GIVE_OWNERSHIP=0); at or above the activation the indexer rejects this create, '
        + 'and below it the dispenser opens but credits nothing while absorbing payments.',
    data: { giveAmount: null, giveOwnership: '0' },
};

describe('PreflightPanel warning copy (§5.2.4)', () => {
    it('keeps every mapped error reason to one sentence under 60 characters', () => {
        const fieldNames = Object.entries(preflightCopyMessages)
            .filter(([key]) => key.startsWith('preflightCopy.fieldName.'))
            .map(([, value]) => value);
        const longestField = fieldNames.reduce((longest, field) => (
            field.length > longest.length ? field : longest
        ), '');
        const reasons = Object.entries(preflightCopyMessages)
            .filter(([key]) => key.startsWith('preflightCopy.error.'))
            .map(([, value]) => value.replace('{field}', longestField));

        expect(reasons).toHaveLength(8);
        for (const reason of reasons) {
            expect(reason.length, reason).toBeLessThan(60);
            expect(reason, reason).toMatch(/^[^.!?]+[.!?]$/);
        }
    });

    it('keeps SDK validation diagnostics beneath signer-facing error copy', () => {
        const finding = {
            code: 'VALIDATOR_SEMANTICS', severity: 'error',
            message: 'FEE is 12 characters, wider than the 11-character column that stores it; the indexer can halt.',
            data: { field: 'FEE', width: 12, limit: 11, verdict: 'invalid: FEE (length)', haltClass: true },
        };
        expect(errorText(finding)).toEqual({
            headline: 'The fee is too long for the network.',
            detail: finding.message,
        });
        mount(reportWith({ verdict: 'fail', findings: [finding] }));
        const row = screen.getByText(errorText(finding).headline).closest('li');
        expect(row.querySelectorAll('span')[1].textContent).toBe(finding.message);
    });

    it('maps required and prefixed validation shapes without exposing wire field names', () => {
        expect(errorText({
            code: 'VALIDATOR_SEMANTICS', severity: 'error', message: 'SIGNING_PUBKEY is missing',
            data: { field: 'SIGNING_PUBKEY', value: '', haltClass: true },
        }).headline).toBe('The signing public key is required.');
        expect(errorText({
            code: 'VALIDATOR_SEMANTICS', severity: 'error', message: 'OUTCOME (0x10) uses a prefix',
            data: { field: 'OUTCOME', value: '0x10', haltClass: true },
        }).headline).toBe('The outcome number must use decimal digits.');
    });

    it('keeps consensus error copy unchanged and hides its duplicate detail', () => {
        const finding = {
            code: 'DRYRUN_INVALID', severity: 'error', message: 'technical duplicate',
            data: { status: 'invalid: trailing data after batch signatures' },
        };
        expect(errorText(finding)).toEqual({
            headline: 'The price batch has extra data after its signatures.',
            detail: null,
        });
    });

    it('maps the cross-chain refusal even after advisory mode removes its status field', () => {
        expect(errorText({
            code: 'CONSENSUS_INVALID',
            severity: 'error',
            message: 'invalid: GET_COIN (cross-chain not enabled)',
            data: {},
        })).toEqual({
            headline: "Trades between two chains aren't open on mainnet yet.",
            detail: null,
        });
    });

    it('uses the current-network sentence away from mainnet', () => {
        expect(errorText({
            code: 'CONSENSUS_INVALID',
            severity: 'error',
            message: 'invalid: GET_COIN (cross-chain not enabled)',
            data: { chainId: 'bitcoin-testnet' },
        })).toEqual({
            headline: "Trades between two chains aren't open on this network yet.",
            detail: null,
        });
    });

    it('presents the gas cap as a warning with no failure wording or raw detail', () => {
        const finding = {
            code: 'CONTRACT_GAS_LIMIT_EXCEEDED',
            severity: 'warning',
            message: 'Gas limit 900000 exceeds 250000.',
            data: { limit: 250000, requested: 900000 },
        };
        expect(warningText(finding)).toEqual({
            headline: 'A contract publish or call is capped at 250,000 gas.',
            detail: null,
        });
        mount(reportWith({ verdict: 'warn', findings: [finding] }));
        expect(screen.getByTestId('preflight-chip')).toHaveTextContent('Review warnings');
        expect(screen.queryByText('Will likely fail')).toBeNull();
    });

    it('explains why a non-Bitcoin attestation call is refused', () => {
        const finding = {
            code: 'ATTESTATION_BITCOIN_ONLY',
            severity: 'error',
            message: 'An EXECUTE call emitted ATTEST on litecoin-mainnet.',
        };
        expect(errorText(finding)).toEqual({
            headline: 'This contract call requests an external answer, which is available only on Bitcoin.',
            detail: 'On this network the call spends its protocol fee without an answer. Send it on Bitcoin or use a method that needs no external answer.',
        });
    });

    it('uses the approved words for a request that has no answer yet', () => {
        expect(warningText({ code: 'ATTESTATION_UNANSWERED', severity: 'warning' }).headline).toBe(
            'This contract call requests an external answer that is unavailable for now.'
            + ' The call is accepted and spends its protocol fee, but the request expires.'
            + ' Use a different request or wait for an answer to become available.',
        );
    });

    it.each([
        ['ATTESTATION_BITCOIN_ONLY', /available only on Bitcoin/],
        ['ATTESTATION_UNANSWERED', /unavailable for now/],
    ])('shows %s as a warning with a next step', (code, words) => {
        const finding = { code, severity: 'warning', message: 'producer detail' };
        const copy = warningText(finding);
        expect(copy.headline).toMatch(words);
        expect(copy.detail).toBe('producer detail');
        mount(reportWith({ verdict: 'warn', findings: [finding] }));
        expect(screen.getByTestId(`preflight-warning-${code}`)).toHaveTextContent(copy.headline);
        expect(screen.queryByRole('checkbox', { name: 'Sign anyway' })).toBeNull();
    });

    it('shows an unsafe batched contract call as an overridable error with the effective next step', () => {
        const finding = {
            code: 'EXECUTE_NATIVE_GAS_UNSAFE', severity: 'error', overridable: true,
            message: 'A fresh exact quote did not disclose the simulated gas need.',
        };
        expect(errorText(finding)).toEqual({
            headline: 'Send this call on its own.',
            detail: 'In this batch, the protocol fee may not cover the work this contract call needs.',
        });
        mount(reportWith({ verdict: 'fail', findings: [finding] }));
        expect(screen.getByText(errorText(finding).headline)).toBeTruthy();
        expect(screen.getByRole('checkbox', { name: 'Sign anyway' })).toBeTruthy();
    });

    it('shows the checked block height ungrouped (G123)', () => {
        mount({ ...reportWith(), stateHeight: 1234567 });
        expect(screen.getByText('Checked at block 1234567')).toBeTruthy();
    });

    it('groups the unverified check count', () => {
        mount(reportWith({ unverified: Array.from({ length: 1234 }, (_, index) => (
            { check: 'dispenser_state', reason: `Dispenser ${index} was not checked.` }
        )) }));
        expect(screen.getByText('Couldn\'t verify (1,234)')).toBeTruthy();
    });

    it('counts repeated unverified lines once', () => {
        mount(reportWith({ unverified: Array(1234) }));
        expect(screen.getByText('Couldn\'t verify (1)')).toBeTruthy();
    });

    it('leads a warning with plain copy and keeps the SDK sentence as the detail', () => {
        mount(reportWith({ findings: [DISPENSER_GIVE_AMOUNT] }));
        const row = screen.getByTestId('preflight-warning-AMOUNT_NOT_POSITIVE');
        const [headline, detail] = row.querySelectorAll('span');
        expect(headline.textContent).toBe(WARNING_COPY.AMOUNT_NOT_POSITIVE);
        expect(headline.textContent).not.toMatch(CODE_SHAPED);
        expect(headline.textContent).not.toMatch(INTERNAL_TERMS);
        expect(detail.textContent).toBe(DISPENSER_GIVE_AMOUNT.message);
        expect(row.textContent).toBe(`${headline.textContent} ${detail.textContent}`);
    });

    it('keys the not-owner warning on the wire value the finding carries', () => {
        mount(reportWith({ findings: [{
            code: 'DISPENSER_NOT_OWNER', severity: 'warning', source: 'client',
            message: 'Source is neither the dispenser owner (bc1qowner) nor its GET_ADDRESS; the chain will reject this.',
            data: {},
        }] }));
        const row = screen.getByTestId('preflight-warning-DISPENSER_NOT_OWNER');
        expect(within(row).getByText(WARNING_COPY.DISPENSER_NOT_OWNER)).toBeTruthy();
    });

    it('never promotes an unmapped warning message to the headline', () => {
        const f = { code: 'SOME_FUTURE_CODE', severity: 'warning', message: 'FUTURE_FIELD=1 isn\'t supported yet.' };
        mount(reportWith({ findings: [f] }));
        const [headline, detail] = screen.getByTestId('preflight-warning-SOME_FUTURE_CODE').querySelectorAll('span');
        expect(headline.textContent).not.toContain('FUTURE_FIELD');
        expect(detail.textContent).toBe(f.message);
    });

    it('shows the Issue protocol-fee forfeiture finding once', () => {
        mount(reportWith({ findings: [{
            code: 'NATIVE_FEE_FORFEIT', severity: 'warning', source: 'client',
            message: 'This action charges a protocol fee. If the chain rejects the action, any attached native-coin fee output is forfeited.',
            data: { action: 'ISSUE' },
        }] }));
        const row = screen.getByTestId('preflight-warning-NATIVE_FEE_FORFEIT');
        expect(row.querySelectorAll('span')).toHaveLength(1);
        expect(within(row).getByText(WARNING_COPY.NATIVE_FEE_FORFEIT)).toBeTruthy();
        expect(row.textContent.match(/protocol fee/g)).toHaveLength(1);
    });

    // Tier 1 demotes a balance error to a warning when the network accepted the
    // action and only a projection over other unconfirmed actions still flags
    // it; copy keyed on the code alone would contradict that acceptance.
    it('does not contradict a network acceptance on a locally demoted balance warning', () => {
        const { headline } = warningText({
            code: 'BALANCE_INSUFFICIENT', severity: 'warning', source: 'client',
            _downgradedBy: 'dryrun-valid-local-delta',
            message: 'Insufficient JDOG balance: have 5, need 9 after pending.',
        });
        expect(headline).toMatch(/network accepted/i);
        expect(headline).not.toBe(WARNING_COPY.BALANCE_INSUFFICIENT);
    });

    // The SDK keeps these as warnings because the rule binds only past an
    // activation height pre-flight cannot read, so the network may still accept.
    it('words a height-gated rule as a possible rejection, never a certain one', () => {
        const gated = ['AMOUNT_NOT_POSITIVE', 'AMOUNT_FORMAT_INVALID', 'BATCH_LIMIT_EXCEEDED',
            'CARET_REF_UNRESOLVABLE', 'DISPENSER_OWNERSHIP_ESCROW', 'TICK_FORMAT'];
        for (const code of gated) {
            expect(WARNING_COPY[code], code).toMatch(/\bmay\b/);
            expect(WARNING_COPY[code], code).not.toMatch(/\bwill\b|\brejects\b|\bis rejected\b|\bcannot resolve\b/);
        }
    });

    it('keeps a zero dispenser price and the coin it can cost in the headline', () => {
        const { headline, detail } = warningText({
            code: 'AMOUNT_NOT_POSITIVE', severity: 'warning', source: 'client',
            message: 'Dispenser #3 prices at GET_AMOUNT 0, which is not a positive amount; '
                + 'at or above the activation every dispense against it is rejected at settlement, '
                + 'AFTER your native coin moves.',
        });
        expect(headline).toMatch(/price it pays against/);
        expect(headline).toMatch(/coin you send with it may not come back/);
        expect(headline).not.toMatch(/amount in this action/i);
        expect(detail).toMatch(/AFTER your native coin moves/);
    });

    it('writes every mapped warning headline without code names or internal terms', () => {
        const entries = [
            ...Object.entries(WARNING_COPY),
            ...Object.entries(WARNING_KEYS).map(([code, key]) => [code, t(key)]),
        ];
        expect(entries.length).toBeGreaterThan(5);
        for (const [code, line] of entries) {
            expect(line, code).not.toMatch(CODE_SHAPED);
            expect(line, code).not.toMatch(INTERNAL_TERMS);
        }
    });
});

describe('PreflightPanel "Could not verify" copy (§5.2.4)', () => {
    // Operator 2026-11-18: the SDK note is report-reader text and is never drawn.
    it('names what was not checked and leaves the SDK note off the screen', () => {
        const note = 'obligation existence/match/expiry resolve server-side; Tier 1 gives NO verdict (feeExempt)';
        mount(reportWith({ verdict: 'pass', unverified: [{ check: 'COINPAY_STATE', reason: note }] }));
        const row = screen.getByTestId('preflight-unverified-COINPAY_STATE');
        expect(row.textContent).toBe(t(UNVERIFIED_COPY.COINPAY_STATE));
        expect(row.textContent).not.toMatch(INTERNAL_TERMS);
        expect(row.textContent).not.toContain(note);
    });

    it('keeps the fee a failed contract call still charges in the headline', () => {
        expect(unverifiedText({ check: 'EXECUTE_STATE', reason: 'x' }).headline).toMatch(/still charges its fee/);
    });

    it.each([
        ['ATTESTATION_BITCOIN_ONLY', /requests an external answer/],
        ['ATTESTATION_UNANSWERED', /needs an external answer that isn't available yet/],
        ['EXECUTE_NATIVE_GAS_UNSAFE', /protocol fee covers the work/],
    ])('names what %s could not verify', (check, words) => {
        expect(unverifiedText({ check, reason: 'lookup failed' }).headline).toMatch(words);
    });

    it('shows the same could-not-verify line only once', () => {
        mount(reportWith({ unverified: [
            { check: 'ATTESTATION_BITCOIN_ONLY', reason: 'first lookup failed' },
            { check: 'ATTESTATION_BITCOIN_ONLY', reason: 'second lookup failed' },
            { check: 'ATTESTATION_UNANSWERED', reason: 'simulation failed' },
        ] }));
        expect(screen.getAllByTestId('preflight-unverified-ATTESTATION_BITCOIN_ONLY')).toHaveLength(1);
        expect(screen.getByText("Couldn't verify (2)")).toBeTruthy();
    });

    it('uses version-specific copy for each known VOTE action', () => {
        expect(UNVERIFIED_COPY).toMatchObject({
            VOTE_CREATE_STATE: 'preflightCopy.unverified.voteCreateState',
            VOTE_STATE: 'preflightCopy.unverified.voteState',
            VOTE_FINALIZE_STATE: 'preflightCopy.unverified.voteFinalizeState',
            VOTE_DELEGATION_STATE: 'preflightCopy.unverified.voteDelegationState',
        });
        expect(unverifiedText({ check: 'VOTE_CREATE_STATE' }).headline)
            .toBe('Whether you can create this poll and how its rules are applied');
        expect(unverifiedText({ check: 'VOTE_STATE' }).headline)
            .toBe('Whether the poll is open, your ballot is valid, and how much your vote counts');
        expect(unverifiedText({ check: 'VOTE_FINALIZE_STATE' }).headline)
            .toBe('Whether the poll can be closed and how its result is counted');
        expect(unverifiedText({ check: 'VOTE_DELEGATION_STATE' }).headline)
            .toBe('Whether this token can be used for voting and how much voting power your delegation moves');
    });

    it('falls back to an honest generic line for an unmapped check', () => {
        const { headline, detail } = unverifiedText({
            check: 'VOTE_FUTURE_STATE', reason: 'no client-side state checks are certified for this action',
        });
        expect(headline).toBe(t('preflightCopy.unverified.fallback'));
        expect(headline).not.toBe(t(UNVERIFIED_COPY.VOTE_STATE));
        expect(headline).not.toMatch(INTERNAL_TERMS);
        expect(detail).toBeNull();
    });

    it('keeps the wallet\'s own dispenser note as the headline', () => {
        const reason = 'Only your payment-token balance was checked. The dispenser can still close or sell out before your payment confirms.';
        expect(unverifiedText({ check: 'dispenser_state', reason })).toEqual({ headline: reason, detail: null });
    });

    it('writes every mapped check headline without code names or internal terms', () => {
        const entries = Object.entries(UNVERIFIED_COPY).map(([check, key]) => [check, t(key)]);
        expect(entries.length).toBeGreaterThan(20);
        for (const [check, line] of entries) {
            expect(line, check).not.toMatch(/^preflightCopy\./);
            expect(line, check).not.toMatch(CODE_SHAPED);
            expect(line, check).not.toMatch(INTERNAL_TERMS);
        }
    });
});

describe('PreflightPanel warning copy <-> xchain-sdk registry', () => {
    if (preflightConstants === null) {
        it('warning copy guard requires the xchain-sdk package', (ctx) => {
            if (process.env.XCHAIN_REQUIRE_SIBLINGS === '1') {
                throw new Error('xchain-sdk could not be resolved; this block pins the warning copy keys against its registry.');
            }
            ctx.skip();
        });
        return;
    }

    // Codes that never reach the warnings list under their own name. The
    // Tier-2 error codes reach it only through the local-delta demotion, which
    // has its own headline; the rest are info-only, unverified-only, emitted
    // by nothing, or free-form validator text that takes the generic line.
    const NEVER_A_NAMED_WARNING = new Set([
        'PARSE_INVALID', 'DEST_ADDRESS_INVALID', 'ENCODING_TOO_LARGE', 'TOKEN_NOT_FOUND',
        'NOT_OWNER', 'SUPPLY_EXCEEDED', 'MINT_OVER_MAX', 'LIST_NOT_FOUND',
        'DISPENSER_NOT_FOUND', 'DISPENSER_NOT_OPEN', 'DISPENSER_TERMS_MISMATCH', 'DISPENSER_EMPTY',
        'EXPIRY_IN_PAST', 'GIVE_NOT_BALANCE_MODE',
        'DISPENSER_MAX_REFILLS', 'DISPENSER_ORACLE_FEE',
        'STALE_STATE', 'EMPTY_NO_OP', 'METHOD_NOT_IN_MANIFEST',
        'VALIDATOR_SEMANTICS',
    ]);

    it('maps only codes the SDK registers', () => {
        const registry = Object.values(preflightConstants.FINDING_CODES);
        const mapped = [...Object.keys(WARNING_COPY), ...Object.keys(WARNING_KEYS)];
        expect(new Set(mapped).size).toBe(mapped.length);
        for (const code of mapped) expect(registry, code).toContain(code);
    });

    it('accounts for every code the SDK registers', () => {
        const registry = Object.values(preflightConstants.FINDING_CODES)
            .filter((code) => !code.startsWith('DRYRUN_'));
        expect(registry.length).toBeGreaterThan(20);
        const unaccounted = registry.filter((code) => !(code in WARNING_COPY)
            && !(code in WARNING_KEYS) && !NEVER_A_NAMED_WARNING.has(code));
        expect(unaccounted).toEqual([]);
    });

    // warningText matches the SDK's `_downgradedBy` VALUE as a literal, so run
    // the installed producer rather than repeating the literal back to itself.
    it('gives the local balance headline to the demotion the SDK producer stamps', () => {
        const { applyTier1 } = requireSdkDeep('preflightTier1Findings');
        const findings = [{
            code: preflightConstants.FINDING_CODES.BALANCE_INSUFFICIENT,
            severity: 'error', source: 'client', overridable: true,
            message: 'Insufficient JDOG balance: have 5, need 9 after pending.',
            data: { localDeltaApplied: true },
        }];
        applyTier1(findings, { kind: 'verdict', valid: true });
        const demoted = findings.find((f) => f.source === 'client');
        expect(demoted.severity).toBe('warning');
        const { headline } = warningText(demoted);
        expect(headline).toMatch(/network accepted/i);
        expect(headline).not.toBe(WARNING_COPY.BALANCE_INSUFFICIENT);

        mount(reportWith({ verdict: 'warn', findings }));
        expect(screen.getByTestId('preflight-warning-BALANCE_INSUFFICIENT').textContent)
            .toMatch(/network accepted/i);
    });
});
