// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import '../../../packages/core/src/i18n/locales/en/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/ar/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/es/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/ja/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/ko/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/pt-BR/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/ru/preflightCopy.js';
import '../../../packages/core/src/i18n/locales/zh-CN/preflightCopy.js';

const COPY = {
    en: 'The protocol fee went up after you approved it. Nothing was sent. Ask the site to try again.',
    ar: 'ارتفعت رسوم البروتوكول بعد موافقتك. لم يتم إرسال أي شيء. اطلب من الموقع المحاولة مرة أخرى.',
    es: 'La comisión del protocolo subió después de que la aprobaras. No se envió nada. Pide al sitio que lo intente de nuevo.',
    ja: '承認後にプロトコル手数料が上がりました。何も送信されていません。サイトにもう一度試すよう依頼してください。',
    ko: '승인한 후 프로토콜 수수료가 올랐습니다. 아무것도 전송되지 않았습니다. 사이트에 다시 시도해 달라고 요청하세요.',
    'pt-BR': 'A taxa do protocolo aumentou depois da sua aprovação. Nada foi enviado. Peça ao site para tentar novamente.',
    ru: 'Комиссия протокола выросла после вашего подтверждения. Ничего не было отправлено. Попросите сайт повторить попытку.',
    'zh-CN': '协议费在您批准后上涨了。没有发送任何内容。请让网站重试。',
};

afterEach(async () => setLocale('en'));

describe('protocol fee increase copy', () => {
    it.each(Object.entries(COPY))('is translated in %s', async (locale, expected) => {
        await setLocale(locale);
        expect(t('preflightCopy.nativeFee.increasedAfterApproval')).toBe(expected);
    });
});
