// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const RETIRED_CHECK = 'TOUCHED_KEY_CAP';
const CAPPED_TESTNET_COINS = new Set(['bitcoin', 'dogecoin']);

function carriesRetiredCheck(value) {
    return value === RETIRED_CHECK || value?.code === RETIRED_CHECK || value?.check === RETIRED_CHECK;
}

function isTouchedKeyCapFinding(value) {
    if (carriesRetiredCheck(value)) return true;
    const data = value?.data;
    return value?.code === 'VALIDATOR_SEMANTICS'
        && value?.source === 'client'
        && data?.limit === 1_000
        && Number(data?.count) > data.limit
        && /^invalid: (SEND|BATCH) \(too many legs\)$/.test(data?.verdict);
}

/** Remove the SDK recipient-cap mirror where the indexer no longer enforces it. */
export function withoutTouchedKeyCap(report, descriptor) {
    if (!report || typeof report !== 'object') return report;
    if (!descriptor || typeof descriptor !== 'object') return report;
    if (descriptor.networkKind === 'testnet' && CAPPED_TESTNET_COINS.has(descriptor.coin)) {
        return report;
    }
    const findings = Array.isArray(report.findings)
        ? report.findings.filter((finding) => !isTouchedKeyCapFinding(finding))
        : report.findings;
    const unverified = Array.isArray(report.unverified)
        ? report.unverified.filter((entry) => !carriesRetiredCheck(entry))
        : report.unverified;
    const checksRun = Array.isArray(report.checksRun)
        ? report.checksRun.filter((entry) => !carriesRetiredCheck(entry))
        : report.checksRun;
    const removedFinding = Array.isArray(report.findings)
        && findings.length !== report.findings.length;
    const changed = removedFinding
        || (Array.isArray(report.unverified) && unverified.length !== report.unverified.length)
        || (Array.isArray(report.checksRun) && checksRun.length !== report.checksRun.length);
    if (!changed) return report;

    let verdict = report.verdict;
    if (removedFinding) {
        if (findings.some((finding) => finding?.severity === 'error')) verdict = 'fail';
        else if (findings.some((finding) => finding?.severity === 'warning')) verdict = 'warn';
        else verdict = 'pass';
    }
    return { ...report, verdict, findings, unverified, checksRun };
}
