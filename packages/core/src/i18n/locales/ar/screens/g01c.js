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
    'screen.NativeFeeToggle.paymentChoice': 'عند التشغيل، يُرسل ما يعادل رسوم البروتوكول بعملة {ticker} كمُخرج على السلسلة؛ وعند الإيقاف، تُخصم الرسوم من رصيد XCHAIN. {hint}',

    'screen.NetworkStatusIndicator.unreachable': 'يتعذر الوصول إليها',
    'screen.NetworkStatusIndicator.someServicesUnavailable': 'بعض الخدمات غير متاحة',
    'screen.NetworkStatusIndicator.servicesUnavailable': '{services} غير متاحة',
    'screen.NetworkStatusIndicator.networkConnected': 'الشبكة متصلة',
    'screen.NetworkStatusIndicator.networkDegraded': 'أداء الشبكة متدهور',
    'screen.NetworkStatusIndicator.networkOffline': 'الشبكة غير متصلة',
    'screen.NetworkStatusIndicator.checkingNetwork': 'جارٍ التحقق من الشبكة',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}: {networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}: لا يمكن الوصول إلى أي شبكة محددة',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}. {explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': 'تحميل طلباتك المفتوحة',
    'screen.OpenOrdersPanel.changeAutoPay': 'تغيير الدفع التلقائي لهذا الطلب',
    'screen.OpenOrdersPanel.loadOrders': 'تحميل طلباتك',
    'screen.OpenOrdersPanel.yourOrders': 'طلباتك',
    'screen.OpenOrdersPanel.getAddressesMalformed': 'استجابة جلب العناوين حسب السلسلة غير صالحة',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': 'استجابة جلب طلبات السوق غير صالحة',

    'screen.PlaceOrderPanel.defaultWindow': 'الفترة الافتراضية',
    'screen.PlaceOrderPanel.priceAndSizeTotal': 'إجمالي السعر والحجم',
    'screen.PlaceOrderPanel.placeOrderFailed': 'تعذر تقديم هذا الطلب. حدث خطأ ما. حاول مرة أخرى.',
    'screen.PlaceOrderPanel.placeThisOrder': 'تقديم هذا الطلب',
    'screen.PlaceOrderPanel.priceAndSizeRequired': 'السعر والحجم مطلوبان.',
    'screen.PlaceOrderPanel.priceAndSizePositive': 'يجب أن يكون السعر والحجم عددين موجبين.',
    'screen.PlaceOrderPanel.pricePrecision': 'يمكن أن يحتوي السعر على 18 منزلة عشرية كحد أقصى.',
    'screen.PlaceOrderPanel.enterPriceFirst': 'أدخل السعر أولًا.',
    'screen.PlaceOrderPanel.shareTooSmall': 'عند هذا السعر، تتغير الكمية بخطوات قدرها {step} {tick}، وهي أكبر مما تغطيه هذه الحصة.',
    'screen.PlaceOrderPanel.orderCounterparty': 'الطرف المقابل للطلب',
    'screen.PlaceOrderPanel.fillsBestAsk': 'يُنفَّذ الآن بأفضل سعر طلب بيع',
    'screen.PlaceOrderPanel.fillsBestBid': 'يُنفَّذ الآن بأفضل سعر عرض شراء',
    'screen.PlaceOrderPanel.waitsAsBid': 'يبقى في دفتر الطلبات كعرض شراء',
    'screen.PlaceOrderPanel.waitsAsAsk': 'يبقى في دفتر الطلبات كطلب بيع',
    'screen.PlaceOrderPanel.atPrice': 'بسعر {price} {tick}',

    'screen.PortfolioChart.twentyFourHours': '٢٤ س',
    'screen.PortfolioChart.sixMonths': '6M (٦ أشهر)',
    'screen.PortfolioChart.oneYear': '1Y (سنة واحدة)',
    'screen.PortfolioChart.yearToDate': 'YTD (منذ بداية السنة)',
    'screen.PortfolioChart.priceHistoryUnavailable': 'سجل الأسعار غير متاح.',
    'screen.PortfolioChart.loadPriceHistory': 'تحميل سجل أسعار المحفظة',

    'screen.PreflightPanel.networkExpectsSuccess': 'تحققت الشبكة من هذا الإجراء وتتوقع نجاحه.',
    'screen.PreflightPanel.expirationNotChecked': 'تتحقق الشبكة من انتهاء صلاحية هذه الصفقة عند تأكيد المعاملة. لم يُتحقق منه هنا.',
    'screen.PreflightPanel.noBalanceCheck': 'ما تقدمه هذه الصفقة لا يُسحب من رصيد رمز مميز، ولذلك لا ينطبق عليه فحص الرصيد.',
    'screen.PreflightPanel.noticeFallback': 'أضافت فحوص ما قبل الإرسال ملاحظة حول هذا الإجراء.',
    'screen.PreflightPanel.willLikelyFail': 'من المرجح أن يفشل',
    'screen.PreflightPanel.reviewWarnings': 'راجع التحذيرات',
    'screen.PreflightPanel.localChecksOnly': 'فحوص محلية فقط',
    'screen.PreflightPanel.partlyChecked': 'تم التحقق جزئيًا',
    'screen.PreflightPanel.looksGood': 'يبدو سليمًا',

    'screen.RawPsbtViewer.copyFailed': 'فشل النسخ: الحافظة غير متاحة',
    'screen.RawPsbtViewer.actionFields': 'حقول الإجراء',
};

export default messages;
