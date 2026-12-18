// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import {
    ENCODING_AUTOMATIC,
    EncodingField,
    encodingEncoderOpts,
    encodingUnavailableReason,
} from '../../../packages/core/src/shared/components/EncodingField.jsx';

const descriptor = defaultRegistry().get('bitcoin-mainnet');
const SOFTWARE = {
    address: 'bc1qencodingencodingencodingencodingenc0',
    publicKey: '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
    source: 'hd',
};

describe('EncodingField', () => {
    it('renders the six methods in the approved order with their cost or reason lines', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        const options = screen.getAllByRole('option');
        expect(options.map((option) => option.textContent)).toEqual([
            'AutomaticThe wallet picks, as today.',
            'OP_RETURNOne transaction, up to 80 bytes.',
            'P2SHTwo transactions.',
            'SegWit (P2WSH)Two transactions, smaller than P2SH.',
            'MultisigOne transaction, a little bigger than OP_RETURN.',
            'TaprootTwo transactions, cheapest for large payloads.',
        ]);
    });

    it('keeps unavailable methods listed and prevents choosing one', () => {
        const onChange = vi.fn();
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={onChange}
                descriptor={descriptor}
                fromAddress={{ ...SOFTWARE, source: 'ledger' }}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        const p2sh = screen.getByRole('option', { name: /^P2SH/ });
        expect(p2sh).toHaveAttribute('aria-disabled', 'true');
        expect(p2sh).toHaveTextContent("Needs a signer for a second transaction; this account can't.");
        fireEvent.click(p2sh);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('explains the compressed-key requirement for Multisig and Taproot', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={{ ...SOFTWARE, publicKey: null }}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        for (const name of [/^Multisig/, /^Taproot/]) {
            const option = screen.getByRole('option', { name });
            expect(option).toHaveAttribute('aria-disabled', 'true');
            expect(option).toHaveTextContent('Needs a compressed public key.');
        }
    });

    it('sends no explicit encoding for Automatic and the exact value for every explicit pick', () => {
        expect(encodingEncoderOpts(ENCODING_AUTOMATIC, SOFTWARE)).toEqual({});
        for (const encoding of ['OP_RETURN', 'P2SH', 'P2WSH', 'MULTISIGN', 'TAPROOT']) {
            expect(encodingEncoderOpts(encoding, SOFTWARE)).toMatchObject({ encoding });
        }
    });

    it('uses the shared carrier limits to reject oversized explicit choices', () => {
        expect(encodingUnavailableReason('OP_RETURN', { payloadBytes: 81 })).toBe('payloadLimit');
        expect(encodingUnavailableReason('MULTISIGN', { fromAddress: SOFTWARE, payloadBytes: 61 }))
            .toBe('payloadLimit');
        expect(encodingUnavailableReason('P2WSH', { fromAddress: SOFTWARE, payloadBytes: 8193 }))
            .toBe('payloadLimit');
    });
});
