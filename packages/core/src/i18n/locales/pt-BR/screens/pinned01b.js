// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.OracleForm.consumerCheckFailed': 'Não foi possível verificar',
    'screen.OracleForm.firstPriceWarning': 'Este é o primeiro preço deste par. Ele não definirá o preço de nada por 24 horas, e um distribuidor que o use antes disso não poderá concluir a liquidação.',
    'screen.OracleForm.crossChainConsumerWarning': 'A carteira não conseguiu verificar quais distribuidores usam este oráculo. Trate a publicação como se os compradores estivessem observando; distribuidores que vendem tokens {priceCoin} não são visíveis nesta rede.',
    'screen.OracleForm.consumerWarning': 'A carteira não conseguiu verificar quais distribuidores usam este oráculo. Trate a publicação como se os compradores estivessem observando.',
    'screen.OracleForm.noPublishedPrices': 'Este endereço ainda não publicou nenhum preço. O primeiro que você publicar começará a definir preços 24 horas depois.',
};

export default messages;
