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
    'shell.markets.selectAsset': 'اختر أصلًا',
    'shell.markets.back': 'العودة إلى الأسواق',
    'shell.settings.back': 'العودة إلى الإعدادات',
    'shell.privateKeyQr': 'رمز QR للمفتاح الخاص',
    'shell.messageSent': 'تم إرسال الرسالة',
    'shell.cannotOpenLink': 'لا يمكن فتح الرابط',
    'shell.waitingLinkDropped': 'تم تجاهل رابط الدفع المنتظر.',
    'shell.dismiss': 'تجاهل الإشعار',
    'shell.unknownState': 'حالة غير معروفة "{state}"',
    'shell.reachabilityLine.lastChecked': 'آخر فحص منذ {time}.',
    'shell.reachabilityLine.seconds': '{value} ث',
    'shell.reachabilityLine.minutes': '{value} د',
    'shell.reachabilityLine.hours': '{value} س',
    'shell.reachabilityLine.unknown': 'مجهول',
    'shell.queuedBroadcastBanner.transactionsReady': '{count, plural, one {معاملة واحدة جاهزة للإرسال.} other {{count} معاملات جاهزة للإرسال.}}',
    'shell.queuedBroadcastBanner.review': 'راجع',
    'shell.queuedBroadcastBanner.transactionSent': 'تم إرسال المعاملة.',
    'shell.queuedBroadcastBanner.transactionRemoved': 'أُزيلت المعاملة من قائمة الانتظار.',
    'shell.queuedBroadcastBanner.removeFailed': 'تعذرت إزالة هذه المعاملة. لا تزال تنتظر الإرسال.',
    'shell.queuedBroadcastBanner.removeUnconfirmed': 'تعذر التأكد مما إذا أُزيلت هذه المعاملة. تحقق من قائمة الانتظار مجددًا.',
    'shell.queuedBroadcastBanner.permanentFailureRemoved': 'رفضت الشبكة هذه المعاملة نهائيًا، لذا أُزيلت من قائمة الانتظار. تحقق من سجل نشاطك أولًا: ربما نُفذت بالفعل.',
    'shell.queuedBroadcastBanner.removedWithoutSending': 'لم تعد هذه المعاملة في قائمة الانتظار ولم تُرسل هذه المرة. تحقق من سجل نشاطك لمعرفة ما حدث لها.',
    'shell.queuedBroadcastBanner.sendingElsewhere': 'يجري إرسال هذه المعاملة من نافذة أخرى. انتظر حتى ينتهي ذلك الإرسال.',
    'shell.queuedBroadcastBanner.retryAfter': 'فشل الإرسال، ولا تزال المعاملة في قائمة الانتظار. حاول مجددًا بعد {seconds} {seconds, plural, one {ثانية} other {ثوانٍ}}.',
    'shell.queuedBroadcastBanner.retryWhenReachable': 'فشل الإرسال، ولا تزال المعاملة في قائمة الانتظار. يمكنك محاولة إرسالها مجددًا عندما يصبح الوصول إلى الشبكة ممكنًا.',
    'shell.queuedBroadcastBanner.justNow': 'للتو',
    'shell.queuedBroadcastBanner.secondsAgo': 'منذ {value} ث',
    'shell.queuedBroadcastBanner.minutesAgo': 'منذ {value} د',
    'shell.queuedBroadcastBanner.hoursAgo': 'منذ {value} س',
    'shell.header.appHeader': 'رأس التطبيق',
    'shell.header.notifications': 'الإخطارات',
    'shell.header.notificationsUnread': 'الإخطارات، {count} غير مقروءة',
    'shell.header.notificationsAction': 'الإخطارات، {count} غير مقروءة، {action} تحتاج إلى إجراء من جانبك',
    'shell.settingsButton.noWallet': 'لا محفظة',
    'shell.devVariantBadge.devVariant': 'متغير التطوير: {variant}',
    'shell.devVariantBadge.dragToMove': 'اسحب للتحرك',
    'shell.devVariantBadge.variant': 'البديل',
    'shell.devVariantBadge.thresholdPx': 'العتبة: {THRESHOLD_PX}بكسل',
    'shell.devVariantBadge.pickVariant': 'اختر البديل',
    'shell.devVariantBadge.autoByViewport': 'تلقائي · من خلال منفذ العرض',
    'shell.devVariantBadge.smallMobile': 'صغير · متنقل',
    'shell.devVariantBadge.fullDesktop': 'كامل · سطح المكتب',
    'shell.devVariantBadge.sidebarChromePanel': 'الشريط الجانبي · لوحة Chrome',
    'shell.devVariantBadge.extensionChromePopup': 'إضافة · نافذة Chrome المنبثقة',
};

export default messages;
