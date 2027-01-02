// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'uploadFunds.short': 'Недостаточно {ticker} для этого файла. Чтобы отправить всю загрузку, на этом адресе должно быть около {need} {ticker}; неиспользованное вернётся. Сейчас на нём {have} {ticker}.',
    'uploadFunds.shortLeast': 'Недостаточно {ticker} для этого файла. Вся загрузка резервирует примерно до {need} {ticker}, неиспользованное вернётся. На этом адресе должно быть не менее {least} {ticker}. Сейчас на нём {have} {ticker}.',
    'uploadFunds.help': 'Выберите файл поменьше или более низкую комиссию либо пополните {ticker}.',
    'uploadFunds.helpSize': 'На этот баланс поместится файл примерно до {size}. Выберите файл поменьше или более низкую комиссию либо пополните {ticker}.',
};

export default messages;
