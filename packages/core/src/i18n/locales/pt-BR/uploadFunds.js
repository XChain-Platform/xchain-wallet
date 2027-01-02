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
    'uploadFunds.short': 'Não há {ticker} suficiente para este arquivo. Para enviar tudo, este endereço precisa ter cerca de {need} {ticker}; o que não for usado volta. Ele tem {have} {ticker}.',
    'uploadFunds.shortLeast': 'Não há {ticker} suficiente para este arquivo. O envio completo reserva até cerca de {need} {ticker}, e o que não for usado volta. Este endereço precisa ter pelo menos {least} {ticker}. Ele tem {have} {ticker}.',
    'uploadFunds.help': 'Escolha um arquivo menor ou uma taxa mais baixa, ou adicione {ticker}.',
    'uploadFunds.helpSize': 'Um arquivo de até cerca de {size} cabe neste saldo. Escolha um arquivo menor ou uma taxa mais baixa, ou adicione {ticker}.',
};

export default messages;
