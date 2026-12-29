// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
    CONTRACT_CALL_GAS_LIMIT,
    CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS,
    contractCallGasLimitAtHeight,
    walletPolicyBlockHeight,
    walletSignedPolicyScheduledHeight,
} from './protocolActivations.js';
import { BRIDGE_OUT_FINDING, BRIDGE_OUT_STATUS } from '../shared/utils/preflightFindingKey.js';

export const CROSS_CHAIN_OFFER_STATUS = 'invalid: GET_COIN (cross-chain not enabled)';
export const CROSS_CHAIN_OFFER_FINDING = 'CROSS_CHAIN_OFFERS_NOT_OPEN';
export const CONTRACT_GAS_LIMIT_FINDING = 'CONTRACT_GAS_LIMIT_EXCEEDED';

function parsedCommands(parsed) {
    if (!parsed?.ok) return [];
    return parsed.action === 'BATCH' && Array.isArray(parsed.commands)
        ? parsed.commands.map((command, commandIndex) => ({ parsed: command, commandIndex }))
        : [{ parsed, commandIndex: null }];
}

function isCrossChainCreate(parsed) {
    if (!parsed?.ok || !['ORDER', 'SWAP'].includes(parsed.action) || Number(parsed.version) !== 0) return false;
    const give = String(parsed.params?.GIVE_COIN || '').trim().toUpperCase();
    const get = String(parsed.params?.GET_COIN || '').trim().toUpperCase();
    return Boolean(give && get && give !== get);
}

/** XBRIDGE 0 and 3 send a token away from its home chain; 1 and 4 bring it back. */
function isBridgeOut(parsed) {
    return Boolean(parsed?.ok) && parsed.action === 'XBRIDGE' && [0, 3].includes(Number(parsed.version));
}

/** The exact error, from the network, the SDK or the wallet, that refuses a transfer to another chain. */
function isBridgeOutFinding(finding) {
    if (finding?.severity !== 'error') return false;
    if ([BRIDGE_OUT_FINDING, 'DRYRUN_INVALID', 'DRYRUN_SUBCOMMAND_INVALID'].includes(finding.code)) {
        return findingStatus(finding) === BRIDGE_OUT_STATUS;
    }
    return finding.code === 'VALIDATOR_SEMANTICS' && ['0', '3'].some((version) => finding.message
        === `XBRIDGE v${version} starts a new cross-chain transfer after this chain closed new cross-chain transfers; `
        + `the indexer rejects this action as ${BRIDGE_OUT_STATUS}.`);
}

/** Keep one overridable refusal of a transfer to another chain for each command. */
function withOneBridgeOutFinding(report, chainId) {
    if (!report?.findings?.some?.(isBridgeOutFinding)) return report;
    const commands = new Set();
    return {
        ...report,
        findings: report.findings.flatMap((finding) => {
            if (!isBridgeOutFinding(finding)) return [finding];
            const commandIndex = finding.data?.commandIndex ?? null;
            if (commands.has(commandIndex)) return [];
            commands.add(commandIndex);
            return [{
                ...finding,
                overridable: true,
                message: BRIDGE_OUT_STATUS,
                data: { ...finding.data, status: BRIDGE_OUT_STATUS, chainId },
            }];
        }),
    };
}

function gasLimitOf(parsed) {
    if (!parsed?.ok || parsed.action !== 'DEPLOY' || ![0, 1, 2, 3].includes(Number(parsed.version))) return null;
    const text = String(parsed.params?.GAS_LIMIT ?? '').trim();
    return /^\d+$/.test(text) ? Number(text) : null;
}

function findingStatus(finding) {
    return String(finding?.data?.status ?? finding?.data?.error ?? finding?.message ?? '').trim();
}

function isCrossChainClosureFinding(finding) {
    if (finding?.severity !== 'error') return false;
    if (finding?.code === 'DRYRUN_INVALID' || finding?.code === 'DRYRUN_SUBCOMMAND_INVALID') return findingStatus(finding) === CROSS_CHAIN_OFFER_STATUS;
    if (finding?.code === CROSS_CHAIN_OFFER_FINDING) return findingStatus(finding) === CROSS_CHAIN_OFFER_STATUS;
    if (finding?.code !== 'VALIDATOR_SEMANTICS' || finding?.data?.field !== 'GET_COIN') return false;
    return String(finding.message || '').endsWith(
        `the indexer rejects this action as ${CROSS_CHAIN_OFFER_STATUS}.`,
    );
}

function keyOf(finding) {
    return `${finding?.code || ''}:${Number.isInteger(finding?.data?.commandIndex) ? finding.data.commandIndex : ''}`;
}

/** The wallet-owned gas-cap warning shared by preflight and multipart review. */
export function walletContractGasLimitFinding({ chainId, requestedGas, stateHeight, commandIndex = null }) {
    const limit = contractCallGasLimitAtHeight(chainId, stateHeight);
    const requested = Number(requestedGas);
    if (limit !== CONTRACT_CALL_GAS_LIMIT || !Number.isFinite(requested) || requested <= limit) return null;
    return {
        code: CONTRACT_GAS_LIMIT_FINDING,
        severity: 'warning',
        source: 'client',
        message: `Gas limit ${requested} exceeds ${limit}.`,
        data: {
            limit,
            requested,
            ...(Number.isInteger(commandIndex) ? { commandIndex } : {}),
        },
    };
}

function withVerdict(report, findings, stateHeight) {
    const errors = findings.some((finding) => finding?.severity === 'error');
    const warnings = findings.some((finding) => finding?.severity === 'warning');
    return {
        ...(report || { schemaVersion: 1, checksRun: [], unverified: [], elapsedMs: 0 }),
        verdict: errors ? 'fail' : warnings ? 'warn' : (report?.verdict || 'pass'),
        findings,
        ...(Number.isFinite(stateHeight) ? { stateHeight } : {}),
    };
}

/** Add wallet-owned height rules after the SDK report. Exact closure refusals
 * are made explicitly overridable so a scheduled public-network limitation never
 * removes the action itself; the confirm screen still requires Sign anyway. */
export async function applyWalletPreflightPolicy({
    sdk, chainId, actionString, report, allowHeightRequest = true,
}) {
    if (!sdk || typeof actionString !== 'string' || !actionString) return report;
    let parsed = null;
    try { parsed = sdk.decoder?.parse?.(actionString); } catch { return report; }
    const commands = parsedCommands(parsed);
    if (commands.length === 0) return report;

    report = withOneBridgeOutFinding(report, chainId);
    let stateHeight = Number.isFinite(report?.stateHeight) ? Number(report.stateHeight) : null;
    if (stateHeight === null && allowHeightRequest) stateHeight = await walletPolicyBlockHeight(sdk);

    const closureCommands = new Set();
    const findings = (Array.isArray(report?.findings) ? report.findings : []).flatMap((finding) => {
        if (!isCrossChainClosureFinding(finding)) return [finding];
        const commandIndex = Number.isInteger(finding?.data?.commandIndex) ? finding.data.commandIndex : null;
        if (closureCommands.has(commandIndex)) return [];
        closureCommands.add(commandIndex);
        return [{
            ...finding,
            overridable: true,
            data: { ...finding.data, status: CROSS_CHAIN_OFFER_STATUS, chainId },
        }];
    });
    const existing = new Set(findings.map(keyOf));
    const crossStart = walletSignedPolicyScheduledHeight(chainId, CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS);
    // A closure notice is true only at a known height on or after the boundary.
    // When the tip is unavailable, the existing local-checks notice describes
    // the uncertainty without claiming that the scheduled rule has started.
    const crossClosed = Number.isFinite(crossStart)
        && Number.isFinite(stateHeight) && stateHeight >= Number(crossStart);
    for (const { parsed: command, commandIndex } of commands) {
        if (crossClosed && isCrossChainCreate(command)) {
            const finding = {
                code: CROSS_CHAIN_OFFER_FINDING,
                severity: 'error',
                source: 'client',
                overridable: true,
                message: CROSS_CHAIN_OFFER_STATUS,
                data: {
                    status: CROSS_CHAIN_OFFER_STATUS,
                    chainId,
                    ...(Number.isInteger(commandIndex) ? { commandIndex } : {}),
                },
            };
            if (!findings.some((current) => findingStatus(current) === CROSS_CHAIN_OFFER_STATUS
                && current?.data?.commandIndex === finding.data.commandIndex)) findings.push(finding);
        }
        // Transfers to another chain close with cross-chain offers. Transfers home stay open.
        if (crossClosed && isBridgeOut(command) && !findings.some((current) => (
            findingStatus(current) === BRIDGE_OUT_STATUS && (current.data?.commandIndex ?? null) === commandIndex
        ))) {
            findings.push({
                code: BRIDGE_OUT_FINDING,
                severity: 'error',
                source: 'client',
                overridable: true,
                message: BRIDGE_OUT_STATUS,
                data: {
                    status: BRIDGE_OUT_STATUS,
                    chainId,
                    ...(Number.isInteger(commandIndex) ? { commandIndex } : {}),
                },
            });
        }
        const finding = walletContractGasLimitFinding({
            chainId,
            requestedGas: gasLimitOf(command),
            stateHeight: Number.isFinite(stateHeight) ? stateHeight + 1 : stateHeight,
            commandIndex,
        });
        if (finding && !existing.has(keyOf(finding))) findings.push(finding);
    }
    if (findings.length === 0 && !report) return null;
    return withVerdict(report, findings, stateHeight);
}
