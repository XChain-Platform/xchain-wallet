// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../../packages/core/src/i18n/index.js';
import {
    contractBlockLimitMessage,
    submitFailureMessage,
} from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const OPENER = 'The block had no room left for this contract call, so it did not run.';

afterEach(async () => { await setLocale('en'); });

function refusal(reason = 'invalid: BLOCK_LIMIT') {
    return Object.assign(new Error(`Encoder RPC error: ${reason}`), {
        name: 'SDKEncoderError',
        code: 'ENCODER_RPC_ERROR',
    });
}

describe('submitFailureMessage contract block limit', () => {
    it('uses the conservative fee copy when the caller does not know the contract fee lane', () => {
        expect(submitFailureMessage(refusal())).toBe(
            `${OPENER} No XCHAIN was charged. The network fee is already spent. If its contract fee was paid in BTC, LTC or DOGE, that fee is already spent too. You can send it again.`,
        );
    });

    it('says only the network fee was spent when the contract fee lane was XCHAIN', () => {
        expect(submitFailureMessage(refusal(), {
            coinTicker: 'BTC',
            contractFeePaidInNativeCoin: false,
        })).toBe(
            `${OPENER} No XCHAIN was charged. The network fee is already spent. You can send it again.`,
        );
    });

    it.each(['BTC', 'LTC', 'DOGE'])(
        'names the already spent %s contract fee when the native fee lane was selected',
        (coinTicker) => {
            expect(submitFailureMessage(refusal(), {
                coinTicker,
                contractFeePaidInNativeCoin: true,
            })).toBe(
                `${OPENER} The network fee, and the contract fee you paid in ${coinTicker}, are already spent. You can send it again.`,
            );
        },
    );

    it.each([
        'BLOCK_LIMIT',
        'invalid: block limit',
        'invalid: BLOCK_LIMIT reached',
        'invalid: GAS_LIMIT',
        'the block is full',
    ])('does not guess from a loose full-block phrase: %s', (reason) => {
        expect(contractBlockLimitMessage(refusal(reason))).toBe('');
    });

    it('uses contract wording for a mined publish and suppresses mined-cost copy before signing', () => {
        expect(submitFailureMessage(refusal(), { action: 'DEPLOY' })).toBe(
            'The block had no room left for this contract, so it did not run. No XCHAIN was charged. '
            + 'The network fee is already spent. If its contract fee was paid in BTC, LTC or DOGE, '
            + 'that fee is already spent too. You can send it again.',
        );
        expect(contractBlockLimitMessage(refusal(), { refusedBeforeSigning: true })).toBe('');
    });

    it('says multipart publish fees stay spent without claiming no XCHAIN was charged', () => {
        const message = submitFailureMessage(refusal(), {
            action: 'DEPLOY', multipartPublish: true, contractFeePaidInNativeCoin: false,
        });
        expect(message).toBe(
            "The block had no room left for this contract, so it did not run. The network fee is already spent, and the parts' own fees stay spent. You can send it again.",
        );
        expect(message).not.toContain('No XCHAIN was charged');
    });

    it.each([
        ['ja', '支払われていた場合'],
        ['ko', '지불된 경우'],
    ])('keeps the unknown native-fee statement conditional in %s', async (locale, conditional) => {
        await setLocale(locale);
        const message = submitFailureMessage(refusal());
        expect(message).toContain(conditional);
    });

    it('uses the locale entry instead of fixed English copy', async () => {
        await setLocale('es');
        expect(submitFailureMessage(refusal(), {
            coinTicker: 'BTC',
            contractFeePaidInNativeCoin: true,
        })).toBe(
            'El bloque no tenía espacio para esta llamada de contrato, por lo que no se ejecutó. '
            + 'La comisión de red y la comisión del contrato que pagaste en BTC ya se gastaron. '
            + 'Puedes enviarla de nuevo.',
        );
    });
});
