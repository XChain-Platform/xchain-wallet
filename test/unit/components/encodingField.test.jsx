// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import ar from '../../../packages/core/src/i18n/locales/ar/encoding.js';
import en from '../../../packages/core/src/i18n/locales/en/encoding.js';
import es from '../../../packages/core/src/i18n/locales/es/encoding.js';
import ja from '../../../packages/core/src/i18n/locales/ja/encoding.js';
import ko from '../../../packages/core/src/i18n/locales/ko/encoding.js';
import ptBR from '../../../packages/core/src/i18n/locales/pt-BR/encoding.js';
import ru from '../../../packages/core/src/i18n/locales/ru/encoding.js';
import zhCN from '../../../packages/core/src/i18n/locales/zh-CN/encoding.js';
import iconSelectStyles from '../../../packages/core/src/ui/IconSelect.module.css';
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
    it('renders the six methods in the approved order with a fee for every usable method', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={41}
                feeEstimate={{ unit: 'sat/vB', rateValue: 8 }}
                coinTicker="BTC"
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        const options = screen.getAllByRole('option');
        const labels = ['Automatic', 'Data output', 'P2SH', 'SegWit (P2WSH)', 'Multisig', 'Taproot'];
        expect(options.map((option, index) => option.textContent?.startsWith(labels[index])))
            .toEqual([true, true, true, true, true, true]);
        expect(options.map((option) => option.querySelector('[data-encoding-description]')?.textContent))
            .toEqual([
                'The wallet picks, as today (now Data output)',
                'One transaction, up to 80 bytes. (this send is 41)',
                'Two transactions.',
                'Two transactions, smaller than P2SH.',
                'One transaction, a little bigger than the 80-byte method.',
                'Two transactions, cheapest for large actions.',
            ]);
        for (const option of options) {
            expect(option.querySelector('[data-encoding-cost]')).toHaveTextContent(/ BTC$/);
        }
    });

    it('names the method Automatic will use for the current payload', () => {
        const { rerender } = render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={41}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        expect(screen.getByRole('option', { name: /^Automatic/ }))
            .toHaveTextContent('The wallet picks, as today (now Data output)');

        rerender(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={77}
            />,
        );
        expect(screen.getByRole('option', { name: /^Automatic/ }))
            .toHaveTextContent('The wallet picks, as today (now P2SH)');
    });

    it('keeps the closed cost complete and opens all six methods without the shared cap', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={41}
                feeEstimate={{ unit: 'sat/vB', rateValue: 8 }}
                coinTicker="BTC"
                formatFeeFiat={() => '~$0.86'}
            />,
        );

        const trigger = screen.getByRole('button', { name: 'Encoding: Automatic' });
        expect(trigger).toHaveClass(iconSelectStyles.triggerWrap);
        expect(trigger.querySelector('[data-encoding-cost]'))
            .toHaveTextContent('0.00001328 BTC (~$0.86)');

        fireEvent.click(trigger);
        const listbox = screen.getByRole('listbox', { name: 'Encoding' });
        expect(listbox).toHaveClass(iconSelectStyles.popoverFull);
        expect(screen.getAllByRole('option')).toHaveLength(6);
    });

    it('joins Automatic to its choice without sentence punctuation in every locale', () => {
        for (const messages of [ar, en, es, ja, ko, ptBR, ru, zhCN]) {
            expect(messages['encoding.automaticDescription']).not.toMatch(/[.!?。！？]$/u);
        }
    });

    it('shows the current action byte count on Data output', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={41}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        expect(screen.getByRole('option', { name: /^Data output/ }))
            .toHaveTextContent('One transaction, up to 80 bytes. (this send is 41)');
    });

    it('adds the fiat value to every priced encoding when the fee has a price', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={41}
                feeEstimate={{ unit: 'sat/vB', rateValue: 8 }}
                coinTicker="BTC"
                formatFeeFiat={(amount) => amount === '0.00001328' ? '~$0.86' : '~$1.00'}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        expect(screen.getByRole('option', { name: /^Automatic/ }).querySelector('[data-encoding-cost]'))
            .toHaveTextContent('0.00001328 BTC (~$0.86)');
        for (const option of screen.getAllByRole('option')) {
            expect(option.querySelector('[data-encoding-cost]')).toHaveTextContent(/ BTC \(~\$[\d.]+\)$/);
        }
    });

    it('shows each method sigop-adjusted size while the fee rate is unknown', () => {
        render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={() => {}}
                descriptor={descriptor}
                fromAddress={SOFTWARE}
                payloadBytes={41}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        for (const option of screen.getAllByRole('option')) {
            expect(option.querySelector('[data-encoding-cost]')).toHaveTextContent(/^Estimated size: [\d,]+ vB$/);
        }
    });

    it('names Ledger and Trezor in unavailable reasons and stays generic otherwise', () => {
        const onChange = vi.fn();
        const { rerender } = render(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={onChange}
                descriptor={descriptor}
                fromAddress={{ ...SOFTWARE, source: 'ledger' }}
                payloadBytes={41}
                feeEstimate={{ unit: 'sat/vB', rateValue: 8 }}
                coinTicker="BTC"
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        const p2sh = screen.getByRole('option', { name: /^P2SH/ });
        expect(p2sh).toHaveAttribute('aria-disabled', 'true');
        expect(p2sh).toHaveTextContent("Needs a signer for a second transaction; your Ledger can't.");
        expect(p2sh.querySelector('[data-encoding-cost]')).toBeNull();
        fireEvent.click(p2sh);
        expect(onChange).not.toHaveBeenCalled();

        rerender(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={onChange}
                descriptor={descriptor}
                fromAddress={{ ...SOFTWARE, source: 'trezor' }}
                payloadBytes={41}
            />,
        );
        expect(screen.getByRole('option', { name: /^P2SH/ }))
            .toHaveTextContent("Needs a signer for a second transaction; your Trezor can't.");

        rerender(
            <EncodingField
                value={ENCODING_AUTOMATIC}
                onChange={onChange}
                descriptor={descriptor}
                fromAddress={{ ...SOFTWARE, source: 'watch-only' }}
                payloadBytes={41}
            />,
        );
        expect(screen.getByRole('option', { name: /^P2SH/ }))
            .toHaveTextContent("Needs a signer for a second transaction; this account can't.");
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
        expect(encodingUnavailableReason('OP_RETURN', { payloadBytes: 77 })).toBe('payloadLimit');
        expect(encodingUnavailableReason('OP_RETURN', { payloadBytes: 81 })).toBe('payloadLimit');
        expect(encodingUnavailableReason('MULTISIGN', { fromAddress: SOFTWARE, payloadBytes: 61 }))
            .toBe('payloadLimit');
        expect(encodingUnavailableReason('P2WSH', { fromAddress: SOFTWARE, payloadBytes: 8193 }))
            .toBe('payloadLimit');
    });
});
