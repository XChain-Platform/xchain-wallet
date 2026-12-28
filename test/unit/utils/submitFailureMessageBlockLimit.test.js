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
    recordedContractBlockLimitMessage,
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
            `${OPENER} The network fee is already spent. If its contract fee was paid in BTC/LTC/DOGE, that fee is already spent too. You can send it again.`,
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
            'The block had no room left for this contract, so it did not run. '
            + 'The network fee is already spent. If its contract fee was paid in BTC/LTC/DOGE, '
            + 'that fee is already spent too. You can send it again.',
        );
        expect(contractBlockLimitMessage(refusal(), { refusedBeforeSigning: true })).toBe('');
    });

    it('recognizes the exact status the SDK reports for a mined action', () => {
        const wrapped = Object.assign(new Error('Action was indexed but marked invalid: invalid: BLOCK_LIMIT'), {
            name: 'SDKActionError',
            code: 'ACTION_REJECTED',
        });
        expect(contractBlockLimitMessage(wrapped, {
            action: 'DEPLOY', coinTicker: 'LTC', contractFeePaidInNativeCoin: true,
        })).toContain('contract fee you paid in LTC');
        expect(contractBlockLimitMessage(Object.assign(
            new Error('Action was indexed but marked invalid: invalid: BLOCK_LIMIT reached'),
            { name: 'SDKActionError', code: 'ACTION_REJECTED' },
        ))).toBe('');
    });

    it('says multipart publish fees stay spent without claiming no XCHAIN was charged', () => {
        const message = submitFailureMessage(refusal(), {
            action: 'DEPLOY', multipartPublish: true, contractFeePaidInNativeCoin: false,
        });
        expect(message).toBe(
            "The block had no room left for this contract, so it did not run. The network fee is already spent, and the parts' own fees stay spent. Its parts are used up. To publish again, change the code or use another address.",
        );
        expect(message).not.toContain('No XCHAIN was charged');
    });

    it('names the native contract fee on a multipart final-part status', () => {
        const message = submitFailureMessage(refusal(), {
            action: 'DEPLOY', multipartPublish: true,
            coinTicker: 'DOGE', contractFeePaidInNativeCoin: true,
        });
        expect(message).toContain('contract fee you paid in DOGE');
        expect(message).toContain("parts' own fees");
    });

    it.each([
        ['BTC', false], ['BTC', true], ['LTC', true], ['DOGE', true],
    ])('says how to publish again after a multipart publish on %s, coin fee %s', (coinTicker, contractFeePaidInNativeCoin) => {
        const message = submitFailureMessage(refusal(), {
            action: 'DEPLOY', multipartPublish: true, coinTicker, contractFeePaidInNativeCoin,
        });
        expect(message).toMatch(/Its parts are used up\. To publish again, change the code or use another address\.$/);
        expect(message).not.toContain('send it again');
    });

    it.each([
        ['DEPLOY', true], ['DEPLOY', false], ['DEPLOY', undefined],
        ['EXECUTE', true], ['EXECUTE', false], ['EXECUTE', undefined],
    ])('keeps "send it again" for a one-part %s, coin fee %s', (action, contractFeePaidInNativeCoin) => {
        const message = submitFailureMessage(refusal(), {
            action, multipartPublish: false, coinTicker: 'BTC', contractFeePaidInNativeCoin,
        });
        expect(message).toMatch(/You can send it again\.$/);
        expect(message).not.toMatch(/used up|another address/);
    });

    describe('a recorded multipart publish', () => {
        const recorded = (chainId, coinTicker, blockIndex, extra = {}) => recordedContractBlockLimitMessage({
            action: 'DEPLOY', chainId, blockIndex, raw: { status: 'invalid: BLOCK_LIMIT', action_format: 2, ...extra },
        }, { coinTicker });

        it.each([
            ['bitcoin-mainnet', 'BTC', 981_500],
            ['litecoin-mainnet', 'LTC', 3_235_500],
            ['dogecoin-mainnet', 'DOGE', 6_512_500],
            ['bitcoin-testnet', 'BTC', 166_300],
            ['litecoin-testnet', 'LTC', 5_162_100],
            ['dogecoin-testnet', 'DOGE', 68_166_900],
        ])('uses the words that hold at its block on %s', (chainId, coinTicker, height) => {
            for (const fee of [{ fee_payment_mode: 1 }, { fee_payment_mode: 2 }, {}]) {
                expect(recorded(chainId, coinTicker, height - 1, fee)).toMatch(/You can send it again\.$/);
                expect(recorded(chainId, coinTicker, height, fee)).toMatch(/Its parts are used up\. To publish again, change the code or use another address\.$/);
                expect(recorded(chainId, coinTicker, String(height), fee)).not.toContain('send it again');
            }
        });

        it.each(['bitcoin-regtest', 'some-other-chain', undefined])('says the parts are used up on %s at any block', (chainId) => {
            expect(recorded(chainId, 'BTC', 1)).toMatch(/Its parts are used up\./);
        });

        it('keeps "send it again" for a one-part publish and a call at any block', () => {
            for (const [action, format] of [['DEPLOY', 0], ['DEPLOY', 1], ['EXECUTE', 0]]) {
                const message = recordedContractBlockLimitMessage({
                    action, chainId: 'bitcoin-mainnet', blockIndex: 990_000,
                    raw: { status: 'invalid: BLOCK_LIMIT', action_format: format },
                }, { coinTicker: 'BTC' });
                expect(message).toMatch(/You can send it again\.$/);
            }
        });
    });

    it.each([
        ['ar', 'استُخدمت أجزاؤه بالفعل. للنشر مرة أخرى، غيّر الرمز أو استخدم عنوانًا آخر.', 'يمكنك إرساله مرة أخرى'],
        ['es', 'Sus partes ya se usaron. Para volver a publicarlo, cambia el código o usa otra dirección.', 'Puedes enviarlo de nuevo'],
        ['ja', 'パートは使用済みです。もう一度公開するには、コードを変更するか別のアドレスを使用してください。', 'もう一度送信できます'],
        ['ko', '파트는 이미 사용되었습니다. 다시 게시하려면 코드를 변경하거나 다른 주소를 사용하세요.', '다시 보낼 수 있습니다'],
        ['pt-BR', 'As partes já foram usadas. Para publicar de novo, altere o código ou use outro endereço.', 'Você pode enviar novamente'],
        ['ru', 'Его части уже использованы. Чтобы опубликовать его снова, измените код или используйте другой адрес.', 'Можно отправить контракт снова'],
        ['zh-CN', '各部分已被使用。要再次发布，请更改代码或使用其他地址。', '你可以再次发送'],
    ])('says how to publish a multipart contract again in %s', async (locale, ending, sendAgain) => {
        await setLocale(locale);
        for (const contractFeePaidInNativeCoin of [true, false]) {
            const live = { action: 'DEPLOY', coinTicker: 'BTC', contractFeePaidInNativeCoin };
            const many = submitFailureMessage(refusal(), { ...live, multipartPublish: true });
            expect(many.endsWith(ending)).toBe(true);
            expect(many).not.toContain(sendAgain);
            expect(submitFailureMessage(refusal(), live)).toContain(sendAgain);
        }
    });

    it.each([
        ['LTC', 'contract fee you paid in LTC'],
        ['BTC', 'If its contract fee was paid in BTC, that fee is already spent too.'],
    ])('explains a mined call inside a batch on %s', (coinTicker, fee) => {
        const message = recordedContractBlockLimitMessage({
            action: 'EXECUTE', blockIndex: 100,
            raw: { status: 'invalid: BLOCK_LIMIT', parent_batch_action_index: 11 },
        }, { coinTicker });
        expect(message).toContain('contract call');
        expect(message).toContain(fee);
    });

    it.each([
        ['bitcoin-mainnet', 'BTC', {}, 'If its contract fee was paid in BTC, that fee is already spent too.', false],
        ['bitcoin-mainnet', 'BTC', { fee_payment_mode: 1 }, 'the contract fee you paid in BTC', false],
        ['bitcoin-mainnet', 'BTC', { fee_payment_mode: 2 }, 'No XCHAIN was charged.', true],
        ['litecoin-mainnet', 'LTC', {}, 'the contract fee you paid in LTC', false],
        ['dogecoin-mainnet', 'DOGE', {}, 'the contract fee you paid in DOGE', false],
        ['litecoin-testnet', 'LTC', {}, 'the contract fee you paid in LTC', false],
    ])('names the coin a mined call or publish on %s was paid in, for %s %j', (chainId, coinTicker, fee, words, namesXchain) => {
        for (const action of ['EXECUTE', 'DEPLOY']) {
            const message = recordedContractBlockLimitMessage({
                action, chainId, blockIndex: 100, raw: { status: 'invalid: BLOCK_LIMIT', ...fee },
            }, { coinTicker });
            expect(message).toContain(words);
            expect(message.includes('XCHAIN')).toBe(namesXchain);
            expect(message).not.toMatch(/BTC, LTC or DOGE|BTC\/LTC\/DOGE/);
        }
    });

    it.each(['ar', 'en', 'es', 'ja', 'ko', 'pt-BR', 'ru', 'zh-CN'])('names one coin and no XCHAIN when the payer is not known, in %s', async (locale) => {
        await setLocale(locale);
        for (const action of ['EXECUTE', 'DEPLOY']) {
            const message = submitFailureMessage(refusal(), { action, coinTicker: 'BTC' });
            expect(message).toContain('BTC');
            expect(message).not.toMatch(/XCHAIN|LTC|DOGE|\{/);
        }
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
