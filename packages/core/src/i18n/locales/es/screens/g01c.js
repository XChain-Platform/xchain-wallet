// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.NativeFeeToggle.paymentChoice': 'Al activarlo, envía el equivalente en {ticker} de la comisión del protocolo como una salida en cadena; al desactivarlo, la comisión se descuenta de tu saldo de XCHAIN. {hint}',

    'screen.NetworkStatusIndicator.unreachable': 'inaccesible',
    'screen.NetworkStatusIndicator.someServicesUnavailable': 'algunos servicios no están disponibles',
    'screen.NetworkStatusIndicator.servicesUnavailable': 'Servicios no disponibles: {services}',
    'screen.NetworkStatusIndicator.networkConnected': 'Red conectada',
    'screen.NetworkStatusIndicator.networkDegraded': 'Red degradada',
    'screen.NetworkStatusIndicator.networkOffline': 'Red sin conexión',
    'screen.NetworkStatusIndicator.checkingNetwork': 'Comprobando la red',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}: {networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}: no se puede acceder a ninguna red seleccionada',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}. {explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': 'cargar tus órdenes abiertas',
    'screen.OpenOrdersPanel.changeAutoPay': 'cambiar el pago automático de esta orden',
    'screen.OpenOrdersPanel.loadOrders': 'cargar tus órdenes',
    'screen.OpenOrdersPanel.yourOrders': 'tus órdenes',
    'screen.OpenOrdersPanel.getAddressesMalformed': 'getAddressesByChain: respuesta con formato incorrecto',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': 'getMarketOrders: respuesta con formato incorrecto',

    'screen.PlaceOrderPanel.defaultWindow': 'Periodo predeterminado',
    'screen.PlaceOrderPanel.priceAndSizeTotal': 'Total de precio y cantidad',
    'screen.PlaceOrderPanel.placeOrderFailed': 'No se pudo realizar esta orden. Algo salió mal. Inténtalo de nuevo.',
    'screen.PlaceOrderPanel.placeThisOrder': 'realizar esta orden',
    'screen.PlaceOrderPanel.priceAndSizeRequired': 'El precio y la cantidad son obligatorios.',
    'screen.PlaceOrderPanel.priceAndSizePositive': 'El precio y la cantidad deben ser números positivos.',
    'screen.PlaceOrderPanel.pricePrecision': 'El precio puede tener como máximo 18 decimales.',
    'screen.PlaceOrderPanel.enterPriceFirst': 'Introduce primero un precio.',
    'screen.PlaceOrderPanel.shareTooSmall': 'A este precio, la cantidad se ajusta en incrementos de {step} {tick}, más de lo que cubre esta proporción.',
    'screen.PlaceOrderPanel.orderCounterparty': 'la contraparte de la orden',
    'screen.PlaceOrderPanel.fillsBestAsk': 'Se ejecuta ahora a la mejor oferta de venta',
    'screen.PlaceOrderPanel.fillsBestBid': 'Se ejecuta ahora a la mejor oferta de compra',
    'screen.PlaceOrderPanel.waitsAsBid': 'Espera en el libro como oferta de compra',
    'screen.PlaceOrderPanel.waitsAsAsk': 'Espera en el libro como oferta de venta',
    'screen.PlaceOrderPanel.atPrice': 'a {price} {tick}',

    'screen.PortfolioChart.twentyFourHours': '24 h',
    'screen.PortfolioChart.sixMonths': '6 meses',
    'screen.PortfolioChart.oneYear': '1 año',
    'screen.PortfolioChart.yearToDate': 'YTD',
    'screen.PortfolioChart.priceHistoryUnavailable': 'El historial de precios no está disponible.',
    'screen.PortfolioChart.loadPriceHistory': 'cargar el historial de precios de la cartera',

    'screen.PreflightPanel.networkExpectsSuccess': 'La red comprobó esta acción y espera que se complete correctamente.',
    'screen.PreflightPanel.expirationNotChecked': 'La red comprueba la caducidad de esta operación cuando se confirma la transacción. No se comprobó aquí.',
    'screen.PreflightPanel.noBalanceCheck': 'Lo que entrega esta operación no se extrae del saldo de un token, por lo que no corresponde comprobar el saldo.',
    'screen.PreflightPanel.noticeFallback': 'Las comprobaciones previas añadieron una nota sobre esta acción.',
    'screen.PreflightPanel.willLikelyFail': 'Probablemente fallará',
    'screen.PreflightPanel.reviewWarnings': 'Revisar advertencias',
    'screen.PreflightPanel.localChecksOnly': 'Solo comprobaciones locales',
    'screen.PreflightPanel.partlyChecked': 'Comprobado parcialmente',
    'screen.PreflightPanel.looksGood': 'Todo parece correcto',

    'screen.RawPsbtViewer.copyFailed': 'Error al copiar: el portapapeles no está disponible',
    'screen.RawPsbtViewer.actionFields': 'Campos de la acción',
};

export default messages;
