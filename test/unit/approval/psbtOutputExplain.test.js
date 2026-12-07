// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { explainedOutputAddresses } from '../../../packages/core/src/shared/approval/psbtOutputExplain.js';

const A = 'bcrt1qrecipienta';
const B = 'bcrt1qrecipientb';
const C = 'bcrt1qrecipientc';
const outputs = [{ address: A }, { address: B }, { address: C }];

describe('explainedOutputAddresses', () => {
    it('ignores free text and requires an exact destination value', () => {
        expect([...explainedOutputAddresses([{ label: 'Memo', value: `pay ${A}` }], outputs)])
            .toEqual([]);
        expect([...explainedOutputAddresses([{ label: 'Destination', value: `${A}x` }], outputs)])
            .toEqual([]);
    });

    it('accepts a destination value after removing its display annotation', () => {
        expect([...explainedOutputAddresses([
            { label: 'Destination', value: `${A} (contact: Alice)` },
        ], outputs)]).toEqual([A]);
    });

    it('parses only the destination token from a multi-send row', () => {
        expect([...explainedOutputAddresses([
            { label: 'Recipient 2', value: `5 TOKEN to ${B} (memo: "${C}")` },
        ], outputs)]).toEqual([B]);
    });

    it('parses destination rows indented by the batch describer', () => {
        expect([...explainedOutputAddresses([
            { label: '  Destination', value: A },
            { label: '  Recipient 1', value: `5 TOKEN to ${B}` },
        ], outputs)]).toEqual([A, B]);
    });

    it('does not infer a destination from a command row', () => {
        expect([...explainedOutputAddresses([
            { label: 'Command 1', value: `SEND|0|TOKEN|5|${A}` },
        ], outputs)]).toEqual([]);
    });
});
