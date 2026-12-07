// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.OracleForm.consumerCheckFailed': 'No se pudo comprobar',
    'screen.OracleForm.firstPriceWarning': 'Este es el primer precio de este par. No fijará el precio de nada durante 24 horas, y un dispensador que lo use antes de entonces no podrá completar la liquidación.',
    'screen.OracleForm.crossChainConsumerWarning': 'La cartera no pudo comprobar qué dispensadores usan este oráculo. Trata la publicación como si los compradores estuvieran observando; los dispensadores que venden tokens {priceCoin} no son visibles desde esta red.',
    'screen.OracleForm.consumerWarning': 'La cartera no pudo comprobar qué dispensadores usan este oráculo. Trata la publicación como si los compradores estuvieran observando.',
    'screen.OracleForm.noPublishedPrices': 'Esta dirección todavía no ha publicado ningún precio. El primero que publiques empezará a fijar precios 24 horas después.',
};

export default messages;
