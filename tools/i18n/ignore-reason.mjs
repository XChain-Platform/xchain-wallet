// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const testPathPattern = /(?<![A-Za-z0-9_./-])(?:test\/[A-Za-z0-9_./-]*[A-Za-z0-9_-]|(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:test|spec|smoke)\.[A-Za-z0-9_.-]*[A-Za-z0-9_-])(?![A-Za-z0-9_./-])/g;

export function parseIgnoreReason(line) {
    const markerIndex = line.indexOf('i18n-ignore');
    if (markerIndex === -1) return null;

    let remainder = line.slice(markerIndex + 'i18n-ignore'.length);
    const closerIndex = remainder.indexOf('*/');
    if (closerIndex !== -1) remainder = remainder.slice(0, closerIndex);

    const reason = remainder.replace(/^\s*:?\s*/, '').trim();
    const matches = [...reason.matchAll(testPathPattern)];
    return {
        reason,
        testPaths: matches.map((match) => match[0]),
        testPinned: matches[0]?.index === 0,
    };
}
