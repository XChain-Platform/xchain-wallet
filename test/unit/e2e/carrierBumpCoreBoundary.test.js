// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync('test/e2e/regtest-node/carrier-bump.regtest.mjs', 'utf8');
const hostSource = fs.readFileSync('packages/extension/src/background/createBackgroundHost.js', 'utf8');
const replacementSource = fs.readFileSync('packages/core/src/flows/replacementBuild.js', 'utf8');
const cpfpSource = fs.readFileSync('packages/core/src/flows/cpfpBuild.js', 'utf8');

function section(start, end) {
    return source.slice(source.indexOf(start), source.indexOf(end));
}

describe('carrier bump regtest core boundaries', () => {
    it('keeps host build and audit logic in exported core modules', () => {
        expect(hostSource).toContain("@xchain-wallet/core/flows/replacementBuild.js");
        expect(hostSource).toContain("@xchain-wallet/core/flows/cpfpBuild.js");
        expect(hostSource).not.toContain('export function assertReplacementPsbt');
        expect(hostSource).not.toContain('function assertCpfpChildPsbt');
        expect(replacementSource).toContain('export function assertReplacementPsbt');
        expect(replacementSource).toContain('export async function buildReplacementPsbt');
        expect(cpfpSource).toContain('export function assertCpfpChildPsbt');
        expect(cpfpSource).toContain('export function buildCpfpChildPsbt');
    });

    it('uses the exported replacement and CPFP builders without copied host steps', () => {
        expect(source).toContain("core('flows/replacementBuild.js')");
        expect(source).toContain("core('flows/cpfpBuild.js')");
        expect(source).not.toContain('RESERVATION_WAIT_MS');

        const speedUp = section('async function speedUp', 'async function cpfp');
        expect(speedUp).toContain('replacementBuild.buildReplacementPsbt');
        expect(speedUp).toContain('replacementBuild.assertReplacementPsbt');
        expect(speedUp).not.toContain('sdk.encoder.createTx');

        const cpfp = section('async function cpfp', 'async function rebuildReveal');
        expect(cpfp).toContain('cpfpBuild.buildCpfpChildPsbt');
        expect(cpfp).toContain('cpfpBuild.assertCpfpChildPsbt');
        expect(cpfp).not.toContain('sdk.encoder.createTx');

        const reveal = section('async function rebuildReveal', 'async function buildOriginals');
        expect(reveal).toContain('replacementBuild.rebuildRevealPsbt');
        expect(reveal).not.toContain('sdk.encoder.spendP2sh');
    });

    it('feeds the stored unsigned PSBTs and shared helpers the host uses, never finalized bytes', () => {
        const speedUp = section('async function speedUp', 'async function cpfp');
        expect(speedUp).toContain('replacementBuild.recoverReplacementActionString');
        expect(speedUp).not.toContain('signedPsbtHex');

        const cpfp = section('async function cpfp', 'async function rebuildReveal');
        expect(cpfp).toContain('cpfpPlan.pendingSpentOutpoints');
        expect(cpfp).toContain('cpfpPlan.cpfpAncestor');
        expect(cpfp).not.toContain('signedPsbtHex');

        const reveal = section('async function rebuildReveal', 'function failCell');
        expect(reveal).not.toContain('signedPsbtHex');
    });

    it('plans with the exports the host routes call and fails a cell that took another path', () => {
        const speedUp = section('async function speedUp', 'async function cpfp');
        expect(speedUp).toContain('rbfPlan.planRbfReplacement');
        const cpfp = section('async function cpfp', 'async function rebuildReveal');
        expect(cpfp).toContain('cpfpPlan.planCpfpChild');
        expect(source).not.toContain('planSpeedUp');
        expect(hostSource).toContain('plan = planRbfReplacement({');
        expect(hostSource).toContain('plan = planCpfpChild(planArgs)');

        expect(source).toContain('cell.expectPath && cell.path !== cell.expectPath');
        const plan = section('function planCells', 'const session');
        expect(plan).toContain("label: 'speedup-funded', revealSats: FUNDED_REVEAL_SATS, expectPath: 'replacement'");
        expect(plan).toContain("'speedup-commit', commitOnly: true");
    });
});
