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
    'uploadFunds.short': 'No hay suficiente {ticker} para este archivo. Para enviar la subida completa, esta dirección debe tener unos {need} {ticker}; lo que no se use vuelve. Tiene {have} {ticker}.',
    'uploadFunds.shortLeast': 'No hay suficiente {ticker} para este archivo. La subida completa reserva hasta unos {need} {ticker}, y lo que no se use vuelve. Esta dirección debe tener al menos {least} {ticker}. Tiene {have} {ticker}.',
    'uploadFunds.help': 'Elige un archivo más pequeño o una comisión más baja, o añade {ticker}.',
    'uploadFunds.helpSize': 'Con este saldo cabe un archivo de hasta {size} aproximadamente. Elige un archivo más pequeño o una comisión más baja, o añade {ticker}.',
};

export default messages;
