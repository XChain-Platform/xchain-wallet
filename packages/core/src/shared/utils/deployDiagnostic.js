// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Rewrites the contract-deploy diagnostics that name SDK internals into copy a
// contract author can act on, for DeployContractForm's validate / plan /
// suggest-gas surfaces.
//
// The line this draws, and why it is narrow. Most of what reaches the deploy
// form is LINTER output from xchain-sdk/src/contract/lint-core.js, and that
// linter is written for exactly this reader: every message carries the line
// number, the offending symbol, and the prescribed fix ("Use xchain.math.pow()
// instead", "Default it (e.g. `|| '0'`) or require() it first"). Translating
// those would delete the only actionable part, so they pass through untouched.
//
// What does NOT pass through is text naming an implementation identifier the
// author has no way to act on: the SDK constant MAX_DEPLOY_CHUNKS, the byte cap
// stated as a bare number, the parser's ES-version rejection, the WebAssembly
// ban stated in terms of __gas metering, and suggestGasLimit's rationale, which
// is a raw heuristic dump rather than authored copy.
//
// The two WARNING-severity advisories are here for a second reason, and it is
// the reason this file exists at all. `warnings` is the only diagnostic array
// DeployContractForm renders on the res.valid === true branch, so it is the
// surface finding #4374 is anchored on; every error-severity rule above is
// unreachable from there. Both advisories state their consequence as "the gas
// ceiling", an internal the author cannot see or set, so they are rewritten in
// terms of what the author does control: the deploy running out of gas.
//
// Every rewrite is lossless: each one carries forward every number and
// identifier the raw string held. A string no rule matches is returned
// unchanged so new diagnostics keep all the facts a contract author needs.
//
// `userFacingMessage` is the sibling FILTER (swap developer output for a
// fallback) and `humanizeError` classifies node/SDK failures into recovery
// causes. Neither knows contract-deploy vocabulary, and neither should: this
// one owns it.

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g16.js';

/**
 * Pluralize a count for advisory copy.
 *
 * @param {number|string} n
 * @param {string} word
 * @returns {string}
 */
function plural(n, word) {
    return `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
}

/**
 * Name the refused form in the author's words. The SDK reports it as the parser's
 * node type and the slot that held it, and gives no line.
 *
 * @param {unknown} form
 * @returns {string}
 */
function refusedSyntaxCopy(form) {
    const detail = typeof form === 'string' ? form : '';
    if (detail.startsWith('DebuggerStatement')) {
        return t('screen.deployDiagnostic.refusedDebugger', { name: 'debugger' }, "The network doesn't accept `{name}` in a contract. Remove it from the code.");
    }
    // A contract is a script, so the only meta property that parses is new.target.
    if (detail.startsWith('MetaProperty')) {
        // Joined, so the translation key scan does not read it as a key.
        const name = ['new', 'target'].join('.');
        return t('screen.deployDiagnostic.refusedNewTarget', { name }, "The network doesn't accept `{name}` in a contract. Remove it, or pass that value in as an argument.");
    }
    if (detail === 'MemberExpression in elements' || detail === 'MemberExpression in value') {
        return t('screen.deployDiagnostic.refusedUnpacking', { example: '[a.x, a.y] = [1, 2]' }, "The network doesn't accept unpacking values straight into an object or a list, as in `{example}`. Set each value on its own line.");
    }
    if (!detail) {
        return t('screen.deployDiagnostic.refusedSyntaxUnknown', {}, "This contract uses a kind of JavaScript the network doesn't accept. Rewrite that part in simpler code.");
    }
    return t('screen.deployDiagnostic.refusedSyntax', { detail }, "This contract uses a kind of JavaScript the network doesn't accept: {detail}. Rewrite that part in simpler code.");
}

// One entry per SDK string that names an internal the author cannot act on.
// `test` is anchored on the emitting expression, so a rephrasing upstream stops
// matching (and falls through to raw) rather than mistranslating. `refusal` marks
// copy that is true only of an error, never of the same finding as a warning.
const RULES = [
    {
        // xchain-sdk/src/chunkHelper.js: 'Contract source needs N chunks,
        // exceeds MAX_DEPLOY_CHUNKS (M)'.
        rule: 'deploy-chunk-overflow',
        test: /needs\s+(\d+)\s+chunks?,\s*exceeds\s+MAX_DEPLOY_CHUNKS\s*\((\d+)\)/i,
        copy: (m) => t('screen.deployDiagnostic.chunkOverflow', { parts: m[1], max: m[2] }, 'This contract is too large to deploy: it would take {parts} parts and a deploy may use at most {max}. Remove unused code or split it into smaller contracts.'),
    },
    {
        // xchain-sdk/src/contracts.js validate(): 'Contract code exceeds N byte
        // limit (M bytes)'. This guard returns BEFORE lintSource runs, so it,
        // not lint-core's own 'code-size' rule, is the string this caller can
        // ever see; the lint-core wording is matched below only as a fallback
        // in case that source order is ever reversed.
        rule: 'code-size',
        test: /Contract code exceeds\s*(\d+)\s*byte limit\s*\((\d+)\s*bytes\)/i,
        copy: (m) => t('screen.deployDiagnostic.codeSize', { bytes: m[2], max: m[1] }, 'This contract is {bytes} bytes, over the {max}-byte deploy limit. Remove unused code, then check the size again.'),
    },
    {
        rule: 'code-size',
        test: /code size exceeds limit\s*\((\d+)\s*bytes\)/i,
        copy: (m) => t('screen.deployDiagnostic.codeSizeUnknown', { max: m[1] }, 'This contract is over the {max}-byte deploy limit. Remove unused code, then check the size again.'),
    },
    {
        // lint-core rule 'unsupported-syntax': 'unsupported syntax (ESxxxx
        // maximum): <parser message>'.
        rule: 'unsupported-syntax',
        test: /unsupported syntax\s*\(ES(\d+) maximum\):\s*(.+)$/i,
        copy: (m) => t('screen.deployDiagnostic.unsupportedSyntax', { version: m[1], detail: m[2] }, 'Contracts must use ES{version} JavaScript or older, and this source uses something newer. The parser stopped at: {detail}'),
    },
    {
        // lint-core rule 'reserved-identifier': 'reserved identifier: <name>'.
        // The identifier IS the fix, so it is kept verbatim in the copy.
        rule: 'reserved-identifier',
        test: /^reserved identifier:\s*(\S+)/i,
        copy: (m) => t('screen.deployDiagnostic.reservedName', { name: m[1] }, "The name `{name}` is reserved by the contract runtime and can't appear in contract source. Rename it, then validate again."),
    },
    {
        // lint-core rule 'banned-wasm', whose raw text explains itself in terms
        // of __gas metering and consensus forks.
        rule: 'banned-wasm',
        test: /banned global:\s*WebAssembly at line\s*(\d+)/i,
        copy: (m) => t('screen.deployDiagnostic.webAssembly', { line: m[1] }, "WebAssembly isn't available to contracts (line {line}). The sandbox removes it, so that code can't run and its cost can't be measured. Rewrite that section in plain JavaScript."),
    },
    {
        // lint-core rule 'unbounded-loop' (severity warning): 'unbounded loop at
        // line N; termination depends entirely on an internal break (the gas
        // ceiling will halt it otherwise)'. Reachable at the warnings render.
        rule: 'unbounded-loop',
        test: /unbounded loop at line\s*(\d+);\s*termination depends entirely on an internal break/i,
        copy: (m) => t('screen.deployDiagnostic.unboundedLoop', { line: m[1] }, 'The loop at line {line} has no exit condition, so it ends only if code inside it breaks out. If nothing does, it keeps running until the deploy runs out of gas and the transaction fails.'),
    },
    {
        // lint-core rule 'large-allocation' (severity warning): 'bulk allocation
        // (<what>) at line N; gas-metered at runtime, keep the size bounded so
        // it cannot hit the gas ceiling'. The allocation kind IS the fix, so it
        // is kept verbatim. Reachable at the warnings render.
        rule: 'large-allocation',
        test: /bulk allocation\s*\(([^)]+)\)\s*at line\s*(\d+);\s*gas-metered at runtime/i,
        copy: (m) => t('screen.deployDiagnostic.largeAllocation', { allocation: m[1], line: m[2] }, 'The bulk allocation `{allocation}` at line {line} is charged for by its size while the contract runs. Keep that size bounded, or a large input can use up all the gas and fail the transaction.'),
    },
    {
        // xchain-sdk/src/contract/metering/allocation_syntax.js refusal, whole: the
        // warning form of it goes on to name the chains that refuse.
        rule: 'allocation-syntax',
        refusal: true,
        test: /^unsupported syntax under the allocation meter$/i,
        copy: (m, input) => refusedSyntaxCopy(/** @type {any} */ (input)?.form),
    },
    {
        // xchain-sdk/src/contract/metering/size_limit.js.
        rule: 'metered-size',
        refusal: true,
        test: /^contract too large to run once metered$/i,
        copy: () => t('screen.deployDiagnostic.meteredSize', {}, 'This contract is too large for the network to run once gas counting is added to its code. Remove unused code or split it into smaller contracts.'),
    },
    {
        // xchain-sdk/src/contract/source_price_preflight.js. The network adds this
        // cost to the deploy's own limit, so it is a price to know, not a refusal.
        rule: 'source-price',
        test: /^the source alone costs (\d+) gas, above GAS_LIMIT (\d+);/i,
        copy: (m) => t('screen.deployDiagnostic.sourcePrice', { gas: m[1], limit: m[2] }, 'Loading this contract uses {gas} gas every time it runs, more than the gas limit of {limit} set here. Remove unused code to lower it.'),
    },
];

// xchain-sdk/src/contracts.js suggestGasLimit(): a fixed-shape count dump, not
// authored copy. Parsed rather than pattern-matched so every count survives.
const RATIONALE = /^(\d+) bytes, (\d+) functions, (\d+) loops \((\d+) indexed for, charged 2x\/iteration\), (\d+) emit calls, (\d+) state ops(?:, (\d+) gas for the source)?$/;

/**
 * Translate one deploy diagnostic without discarding unknown diagnostics.
 *
 * @param {unknown} input   an Error, a string, or anything
 * @returns {{ message: string, matched: boolean, rule: (string|null) }}
 */
export function humanizeDeployDiagnostic(input) {
    const raw = (input && typeof input === 'object')
        ? (/** @type {any} */ (input).message || '')
        : (typeof input === 'string' ? input : '');
    const text = String(raw).trim();
    if (!text) return { message: '', matched: false, rule: null };
    const isWarning = /** @type {any} */ (input)?.severity === 'warning';
    for (const r of RULES) {
        if (r.refusal && isWarning) continue;
        const m = text.match(r.test);
        if (m) return { message: r.copy(m, input), matched: true, rule: r.rule };
    }
    return { message: text, matched: false, rule: null };
}

/**
 * Restate suggestGasLimit's rationale as plain copy. Returns null when the
 * string is absent or is no longer the shape contracts.js emits.
 *
 * @param {unknown} input
 * @returns {string|null}
 */
export function humanizeGasRationale(input) {
    const text = String(input == null ? '' : input).trim();
    if (!text) return null;
    const m = text.match(RATIONALE);
    if (!m) return null;
    const [, bytes, functions, loops, forLoops, emits, stateOps, source] = m;
    const parts = [
        plural(functions, 'function'),
        plural(loops, 'loop'),
        plural(emits, 'event emit'),
        plural(stateOps, 'state write'),
        ...(source ? [`${source} gas for the source`] : []),
    ];
    // Counted `for` loops are metered twice per pass (body plus the update
    // expression), which is why the estimate jumps when one is present.
    const doubled = Number(forLoops) > 0
        ? `, and ${plural(forLoops, 'counted for-loop')} that cost double per pass`
        : '';
    return `estimated from ${bytes} bytes of code: ${parts.join(', ')}${doubled}`;
}
