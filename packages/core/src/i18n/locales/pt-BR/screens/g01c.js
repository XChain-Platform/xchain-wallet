// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.NativeFeeToggle.paymentChoice': 'Quando ativado, envia o equivalente da taxa de protocolo em {ticker} como uma saída na blockchain; quando desativado, deduz a taxa do seu saldo em XCHAIN. {hint}',

    'screen.NetworkStatusIndicator.unreachable': 'inacessível',
    'screen.NetworkStatusIndicator.someServicesUnavailable': 'alguns serviços estão indisponíveis',
    'screen.NetworkStatusIndicator.servicesUnavailable': '{services} indisponíveis',
    'screen.NetworkStatusIndicator.networkConnected': 'Rede conectada',
    'screen.NetworkStatusIndicator.networkDegraded': 'Rede degradada',
    'screen.NetworkStatusIndicator.networkOffline': 'Rede offline',
    'screen.NetworkStatusIndicator.checkingNetwork': 'Verificando a rede',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}: {networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}: nenhuma rede selecionada está acessível',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}. {explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': 'carregar suas ordens abertas',
    'screen.OpenOrdersPanel.changeAutoPay': 'alterar o pagamento automático desta ordem',
    'screen.OpenOrdersPanel.loadOrders': 'carregar suas ordens',
    'screen.OpenOrdersPanel.yourOrders': 'suas ordens',
    'screen.OpenOrdersPanel.getAddressesMalformed': 'getAddressesByChain: resposta malformada',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': 'getMarketOrders: resposta malformada',

    'screen.PlaceOrderPanel.defaultWindow': 'Prazo padrão',
    'screen.PlaceOrderPanel.priceAndSizeTotal': 'Total do preço e da quantidade',
    'screen.PlaceOrderPanel.placeOrderFailed': 'Não foi possível criar esta ordem. Algo deu errado. Tente novamente.',
    'screen.PlaceOrderPanel.placeThisOrder': 'criar esta ordem',
    'screen.PlaceOrderPanel.priceAndSizeRequired': 'O preço e a quantidade são obrigatórios.',
    'screen.PlaceOrderPanel.priceAndSizePositive': 'O preço e a quantidade devem ser números positivos.',
    'screen.PlaceOrderPanel.pricePrecision': 'O preço pode ter no máximo 18 casas decimais.',
    'screen.PlaceOrderPanel.enterPriceFirst': 'Primeiro, informe um preço.',
    'screen.PlaceOrderPanel.shareTooSmall': 'A este preço, a quantidade avança em incrementos de {step} {tick}, mais do que esta parte permite.',
    'screen.PlaceOrderPanel.orderCounterparty': 'a contraparte da ordem',
    'screen.PlaceOrderPanel.fillsBestAsk': 'Executa agora pela melhor oferta de venda',
    'screen.PlaceOrderPanel.fillsBestBid': 'Executa agora pela melhor oferta de compra',
    'screen.PlaceOrderPanel.waitsAsBid': 'Aguarda no livro como oferta de compra',
    'screen.PlaceOrderPanel.waitsAsAsk': 'Aguarda no livro como oferta de venda',
    'screen.PlaceOrderPanel.atPrice': 'a {price} {tick}',

    'screen.PortfolioChart.twentyFourHours': '24 h',
    'screen.PortfolioChart.sixMonths': '6 meses',
    'screen.PortfolioChart.oneYear': '1 ano',
    'screen.PortfolioChart.yearToDate': 'No ano (YTD)',
    'screen.PortfolioChart.priceHistoryUnavailable': 'O histórico de preços não está disponível.',
    'screen.PortfolioChart.loadPriceHistory': 'carregar o histórico de preços da carteira',

    'screen.PreflightPanel.networkExpectsSuccess': 'A rede verificou esta ação e espera que ela seja bem-sucedida.',
    'screen.PreflightPanel.expirationNotChecked': 'A rede verifica a validade desta negociação quando a transação é confirmada. Ela não foi verificada aqui.',
    'screen.PreflightPanel.noBalanceCheck': 'O que esta negociação oferece não é retirado de um saldo de token, portanto nenhuma verificação de saldo se aplica.',
    'screen.PreflightPanel.noticeFallback': 'As verificações preliminares adicionaram uma observação sobre esta ação.',
    'screen.PreflightPanel.willLikelyFail': 'Provavelmente falhará',
    'screen.PreflightPanel.reviewWarnings': 'Revisar avisos',
    'screen.PreflightPanel.localChecksOnly': 'Somente verificações locais',
    'screen.PreflightPanel.partlyChecked': 'Verificada parcialmente',
    'screen.PreflightPanel.looksGood': 'Tudo certo',

    'screen.RawPsbtViewer.copyFailed': 'Falha ao copiar: área de transferência indisponível',
    'screen.RawPsbtViewer.actionFields': 'Campos da ação',
};

export default messages;
