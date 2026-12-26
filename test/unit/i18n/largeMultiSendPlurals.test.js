// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import '../../../packages/core/src/i18n/locales/en/screens/largeMultiSend.js';

afterEach(async () => { await setLocale('en'); });

describe('Large Send job copy', () => {
    it('uses Russian plural forms for 1, 2, 5, and 21', async () => {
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
        expect(t('screen.LargeMultiSend.stoppedMessage', {
            transaction: 'Отправить группе 2', reason: 'Причина.',
        })).toBe('Операция «Отправить группе 2» остановлена. Причина.');
    });

    it('uses Arabic plural forms for 1, 2, 3, 11, 100, and 200', async () => {
        await setLocale('ar');

        const send = (people) => t('screen.LargeMultiSend.transaction.sendPeople', { people });
        expect(send(1)).toContain('شخص واحد');
        expect(send(2)).toContain('شخصين');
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

    it('uses a grammatical Portuguese operation as the stopped subject', async () => {
        await setLocale('pt-BR');

        expect(t('screen.LargeMultiSend.stoppedMessage', {
            transaction: 'Enviar ao grupo 2', reason: 'Motivo.',
        })).toBe('A operação “Enviar ao grupo 2” foi interrompida. Motivo.');
    });
});
