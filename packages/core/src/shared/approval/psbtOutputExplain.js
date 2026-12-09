// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { ADDRESS_LABEL, bareValue } from '../utils/confirmStandardModel.js';

function destinationOf(detail) {
    const label = String(detail?.label || '').trim();
    const value = String(detail?.value || '');
    if (ADDRESS_LABEL.test(label)) return bareValue(value);
    if (!/^Recipient \d+$/.test(label)) return '';
    const match = /^\S+\s+\S+\s+to\s+(\S+)(?:$|\s+\(memo:\s)/.exec(value.trim());
    return match?.[1] || '';
}

export function explainedOutputAddresses(details, outputs) {
    const destinations = new Set((Array.isArray(details) ? details : [])
        .map(destinationOf)
        .filter(Boolean));
    return new Set((Array.isArray(outputs) ? outputs : [])
        .map((output) => output?.address)
        .filter((address) => typeof address === 'string' && destinations.has(address)));
}
