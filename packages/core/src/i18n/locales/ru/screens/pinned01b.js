// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.OracleForm.consumerCheckFailed': 'Не удалось проверить',
    'screen.OracleForm.firstPriceWarning': 'Это первая цена для этой пары. Она не будет использоваться для определения цен в течение 24 часов, и раздатчик, который начнёт ссылаться на неё раньше, не сможет выполнить расчёт.',
    'screen.OracleForm.crossChainConsumerWarning': 'Кошельку не удалось проверить, какие раздатчики используют этот оракул. Публикуйте так, как если бы покупатели следили за ценой; раздатчики, продающие токены {priceCoin}, не видны из этой сети.',
    'screen.OracleForm.consumerWarning': 'Кошельку не удалось проверить, какие раздатчики используют этот оракул. Публикуйте так, как если бы покупатели следили за ценой.',
    'screen.OracleForm.noPublishedPrices': 'С этого адреса ещё не опубликовано ни одной цены. Первая опубликованная вами цена начнёт использоваться через 24 часа.',
};

export default messages;
