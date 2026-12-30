// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import largeMultiSendEnglish from '../../../packages/core/src/i18n/locales/en/screens/largeMultiSend.js';

afterEach(async () => { await setLocale('en'); });

describe('Large Send job copy', () => {
    it('uses curly apostrophes in both fallback notices', () => {
        const fallback = largeMultiSendEnglish['screen.LargeMultiSend.feeQuoteUnavailable'];
        const fallbackCheck = largeMultiSendEnglish['screen.LargeMultiSend.feeQuoteFallback'];
        const copy = Object.values(largeMultiSendEnglish).join('\n');
        expect(copy).not.toMatch(/[A-Za-z]'[A-Za-z]/);
        expect(copy).toContain('isn’t');
        expect(fallback).toBe('The network fee couldn’t be read. The lowest fee is used, so this may take longer.');
        expect(fallbackCheck).toBe('The network fee couldn’t be read. Check the fee before you continue.');
    });

    it.each([
        ['en', 'The network fee couldn’t be read. The lowest fee is used, so this may take longer.'],
        ['es', 'No se pudo leer la comisión de red. Se usa la comisión más baja, por lo que puede tardar más.'],
        ['pt-BR', 'Não foi possível ler a taxa da rede. A taxa mais baixa é usada, então pode demorar mais.'],
        ['ru', 'Не удалось получить комиссию сети. Используется минимальная комиссия, поэтому отправка может занять больше времени.'],
        ['ar', 'تعذرت قراءة رسوم الشبكة. تُستخدم أدنى رسوم، لذلك قد يستغرق الأمر وقتًا أطول.'],
        ['ja', 'ネットワーク手数料を取得できませんでした。最低手数料を使用するため、時間がかかる場合があります。'],
        ['ko', '네트워크 수수료를 읽지 못했습니다. 가장 낮은 수수료를 사용하므로 시간이 더 걸릴 수 있습니다.'],
        ['zh-CN', '无法读取网络费用。将使用最低费用，因此可能需要更长时间。'],
    ])('uses the lowest-fee fallback notice in %s', async (locale, expected) => {
        await setLocale(locale);
        expect(t('screen.LargeMultiSend.feeQuoteUnavailable')).toBe(expected);
    });

    it.each([
        ['en', 'Transaction', 'Transactions'],
        ['es', 'Transacción', 'Transacciones'],
        ['pt-BR', 'Transação', 'Transações'],
        ['ru', 'Транзакция', 'Транзакции'],
        ['ar', 'معاملة', 'معاملتان'],
        ['ja', 'トランザクション', 'トランザクション'],
        ['ko', '거래', '거래'],
        ['zh-CN', '交易', '交易'],
    ])('pluralizes review people, tokens, and transactions in %s', async (locale, oneTransaction, twoTransactions) => {
        await setLocale(locale);

        const onePerson = t('screen.LargeMultiSend.sendOneToken', {
            amount: '1', tick: 'XCHAIN', people: 1,
        });
        const twoPeople = t('screen.LargeMultiSend.sendOneToken', {
            amount: '1', tick: 'XCHAIN', people: 2,
        });
        const oneToken = t('screen.LargeMultiSend.sendManyTokens', { tokens: 1, people: 2 });
        const threeTokens = t('screen.LargeMultiSend.sendManyTokens', { tokens: 3, people: 2 });

        expect(onePerson).toContain('XCHAIN');
        expect(twoPeople).toContain('XCHAIN');
        expect(onePerson).not.toBe(twoPeople);
        expect(oneToken).not.toBe(threeTokens);
        expect(t('screen.LargeMultiSend.transactions', { count: 1 })).toBe(oneTransaction);
        expect(t('screen.LargeMultiSend.transactions', { count: 2 })).toBe(twoTransactions);
    });

    it('keeps each Russian review count in every plural category', async () => {
        await setLocale('ru');

        expect(t('screen.LargeMultiSend.transaction.sendPeople', { people: 1 }))
            .toBe('Отправить 1 получателю');
        expect(t('screen.LargeMultiSend.transaction.sendPeople', { people: 2 }))
            .toBe('Отправить 2 получателям');
        expect(t('screen.LargeMultiSend.waitingForRecords', { people: 5 }))
            .toContain('5 платежей');
        for (const people of [21, 201]) {
            expect(t('screen.LargeMultiSend.pausedCheck', { people }))
                .toContain(`проверить ${people} платёж`);
            expect(t('screen.LargeMultiSend.recorded', { people }))
                .toContain(`${people} платёж зарегистрирован`);
            expect(t('screen.LargeMultiSend.transaction.sendPeople', { people }))
                .toContain(`${people} получателю`);
            expect(t('screen.LargeMultiSend.waitingForRecords', { people }))
                .toContain(`зарегистрирует ${people} платёж`);
        }
        for (const count of [1, 2, 5, 11, 21, 101, 16_341]) {
            for (const [key, vars] of [
                ['screen.LargeMultiSend.duplicatesTitle', { count }],
                ['screen.LargeMultiSend.mistakesTitle', { count }],
                ['screen.LargeMultiSend.moreMistakes', { count }],
                ['screen.LargeMultiSend.sendOneToken', { amount: '1', tick: 'XCHAIN', people: count }],
                ['screen.LargeMultiSend.sendManyTokens', { tokens: count, people: count }],
            ]) {
                expect(t(key, vars)).toContain(new Intl.NumberFormat('ru').format(count));
            }
        }
        expect(t('screen.LargeMultiSend.stoppedMessage', {
            transaction: 'Отправить группе 2', reason: 'Причина.',
        })).toBe('Операция «Отправить группе 2» остановлена. Причина.');
    });

    it('uses Arabic plural forms for 1, 2, 3, 11, 100, and 200', async () => {
        await setLocale('ar');

        const send = (people) => t('screen.LargeMultiSend.transaction.sendPeople', { people });
        expect(send(1)).toContain('1 شخص');
        expect(send(2)).toContain('2 شخصين');
        expect(send(3)).toContain('أشخاص');
        expect(send(11)).toContain('شخصًا');
        expect(send(100)).toMatch(/شخص$/);
        expect(t('screen.LargeMultiSend.pausedCheck', { people: 200 })).toMatch(/دفعة\.$/);
        for (const key of [
            'screen.LargeMultiSend.pausedCheck',
            'screen.LargeMultiSend.recorded',
            'screen.LargeMultiSend.transaction.sendPeople',
            'screen.LargeMultiSend.waitingForRecords',
        ]) {
            for (const people of [3, 11, 100, 200]) {
                expect(t(key, { people })).toContain(String(people));
            }
        }
        expect(t('screen.LargeMultiSend.stoppedMessage', {
            transaction: 'إرسال إلى المجموعة 2', reason: 'السبب.',
        })).toBe('توقفت العملية «إرسال إلى المجموعة 2». السبب.');
    });

    it('renders every screen plural at the requested counts in all locales', async () => {
        const cases = [
            ['screen.LargeMultiSend.alreadyPaid', (count) => ({ count })],
            ['screen.LargeMultiSend.othersUnpaid', (count) => ({ count })],
            ['screen.LargeMultiSend.unclearPaid', (count) => ({ count })],
            ['screen.LargeMultiSend.leftOutCount', (count) => ({ count })],
            ['screen.LargeMultiSend.group.payments', (count) => ({ count })],
            ['screen.LargeMultiSend.confirmDetail', (count) => ({ count, transactions: String(count), feeState: 'known', fee: '$1.00' })],
            ['screen.LargeMultiSend.confirmManyTokens', (count) => ({ tokens: count, people: count })],
            ['screen.LargeMultiSend.confirmOneToken', (count) => ({ amount: '1', tick: 'XCHAIN', people: count })],
            ['screen.LargeMultiSend.duplicatesTitle', (count) => ({ count })],
            ['screen.LargeMultiSend.fixMistakes', (count) => ({ count })],
            ['screen.LargeMultiSend.mistakesTitle', (count) => ({ count })],
            ['screen.LargeMultiSend.moreMistakes', (count) => ({ count })],
            ['screen.LargeMultiSend.pausedCheck', (count) => ({ people: count })],
            ['screen.LargeMultiSend.recorded', (count) => ({ people: count })],
            ['screen.LargeMultiSend.sendManyTokens', (count) => ({ tokens: count, people: count })],
            ['screen.LargeMultiSend.sendOneToken', (count) => ({ amount: '1', tick: 'XCHAIN', people: count })],
            ['screen.LargeMultiSend.transactions', (count) => ({ count })],
            ['screen.LargeMultiSend.transaction.sendPeople', (count) => ({ people: count })],
            ['screen.LargeMultiSend.waitingForRecords', (count) => ({ people: count })],
        ];
        for (const locale of ['en', 'es', 'pt-BR', 'ru', 'ar', 'ja', 'ko', 'zh-CN']) {
            await setLocale(locale);
            for (const count of [1, 2, 5, 11, 21, 101, 16_341]) {
                for (const [key, vars] of cases) {
                    const value = t(key, vars(count));
                    expect(value).not.toMatch(/\{[^}]+\}/);
                    expect(value.trim()).not.toBe('');
                }
            }
        }
    });

    it.each([
        ['en', 'About 1 transaction.', 'About 5 transactions.', ' Network fee about $1.'],
        ['es', 'Aproximadamente 1 transacción.', 'Aproximadamente 5 transacciones.', ' Comisión de red aproximada: $1.'],
        ['pt-BR', 'Cerca de 1 transação.', 'Cerca de 5 transações.', ' Taxa de rede de cerca de $1.'],
        ['ru', 'Примерно 1 транзакция.', 'Примерно 5 транзакций.', ' Комиссия сети около $1.'],
        ['ar', 'نحو 1 معاملة.', 'نحو 5 معاملات.', ' رسوم الشبكة حوالي $1.'],
        ['ja', 'トランザクションは約1件です。', 'トランザクションは約5件です。', 'ネットワーク手数料は約$1です。'],
        ['ko', '거래는 약 1건입니다.', '거래는 약 5건입니다.', ' 네트워크 수수료는 약 $1입니다.'],
        ['zh-CN', '大约 1 笔交易。', '大约 5 笔交易。', '网络费用约为 $1。'],
    ])('names the transactions and, when known, the fee in %s', async (locale, one, five, fee) => {
        await setLocale(locale);
        const detail = (transactions, feeState) => t('screen.LargeMultiSend.confirmDetail', {
            count: transactions, transactions, feeState, fee: feeState === 'known' ? '$1' : '',
        });

        expect(detail(1, 'unknown')).toBe(one);
        expect(detail(5, 'unknown')).toBe(five);
        expect(detail(1, 'known')).toBe(`${one}${fee}`);
        expect(detail(5, 'known')).toBe(`${five}${fee}`);
        for (const key of ['confirmOneToken', 'confirmManyTokens']) {
            const vars = { amount: '1', tick: 'XCHAIN', tokens: 3, people: 1 };
            const question = t(`screen.LargeMultiSend.${key}`, vars);
            expect(question).toMatch(/[?？؟]$/);
            expect(question).not.toBe(t(`screen.LargeMultiSend.${key}`, { ...vars, people: 2 }));
        }
    });

    it('keeps the grouped people count and noun together', async () => {
        await setLocale('en');
        expect(t('screen.LargeMultiSend.sendOneToken', {
            amount: '1', tick: 'XCHAIN', people: 16_343,
        })).toContain('16,343\u00a0people');
        await setLocale('ar');
        expect(t('screen.LargeMultiSend.sendOneToken', {
            amount: '1', tick: 'XCHAIN', people: 16_343,
        })).toMatch(/16,343\u00a0شخص/);
    });

    it('uses a grammatical Portuguese operation as the stopped subject', async () => {
        await setLocale('pt-BR');

        expect(t('screen.LargeMultiSend.stoppedMessage', {
            transaction: 'Enviar ao grupo 2', reason: 'Motivo.',
        })).toBe('A operação “Enviar ao grupo 2” foi interrompida. Motivo.');
    });
});
