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
    'screen.AdvancedSection.unknownTransaction': 'معاملة غير معروفة',
    'screen.GiveGetQuick.amountWithTicker': '{label} ({tick})',
    'screen.GiveGetQuick.asset': '{label}: {tick}',
    'screen.GiveGetQuick.assetOnChain': '{label}: {tick} على {chain}',
    'screen.GiveGetQuick.assetPlaceholder': '{label}: {placeholder}',
    'screen.GiveGetQuick.edit': 'تعديل',
    'screen.GiveGetQuick.editSummary': '{editLabel} {title}: {summary}',
    'screen.GiveGetQuick.editTitle': '{editLabel} {title}:',
    'screen.HardwareFirstRun.createWalletFailed': 'تعذر إنشاء المحفظة. حاول مرة أخرى.',
    'screen.HardwareFirstRun.hardwareWalletUnavailable': 'لا يمكن لهذا التطبيق إنشاء محفظة لجهاز توقيع هنا.',
    'screen.HardwareFirstRun.passwordHelp': 'تفتح كلمة مرورك هذا التطبيق على هذا الجهاز. تظل مفاتيحك على جهاز التوقيع الخاص بمحفظتك، لذا يمكنك توصيله مرة أخرى إذا نسيت كلمة المرور. يجب ألا تقل كلمة المرور عن {minLength} حرفًا.',
    'screen.HardwareFirstRun.setPassword': 'تعيين كلمة المرور',
    'screen.HwFirmwareBanner.checkInstalledVersion': 'تحقق من الإصدار المثبت في تطبيق الجهة المصنّعة قبل التوقيع. بعد أي تحديث، أعد توصيل الجهاز وألغ قفله.',
    'screen.HwFirmwareBanner.doNotSignLatestFirmware': 'لا توقّع بعد. ثبّت أحدث برنامج ثابت باستخدام أداة التحديث التابعة للجهة المصنّعة، ثم أعد توصيل الجهاز وألغ قفله.',
    'screen.HwFirmwareBanner.firmwareStatusUnknown': 'حالة البرنامج الثابت غير معروفة',
    'screen.HwFirmwareBanner.firmwareUpdateRecommended': 'يوصى بتحديث البرنامج الثابت',
    'screen.HwFirmwareBanner.installLatestFirmware': 'ثبّت أحدث برنامج ثابت باستخدام أداة التحديث التابعة للجهة المصنّعة، ثم أعد توصيل الجهاز وألغ قفله.',
    'screen.HwFirmwareBanner.installRecommendedVersion': 'ثبّت الإصدار {recommended} أو إصدارًا أحدث باستخدام أداة التحديث التابعة للجهة المصنّعة، ثم أعد توصيل الجهاز وألغ قفله.',
    'screen.HwFirmwareBanner.unsupportedFirmware': 'برنامج ثابت غير مدعوم',
    'screen.HwFirmwareBanner.updateFirmwareBeforeSigning': 'حدّث البرنامج الثابت قبل التوقيع',
    'screen.HwSignBlock.connectionAdvice': 'تحقق من اتصاله، وألغ قفله، ثم حاول مرة أخرى.',
    'screen.HwSignBlock.deviceLocked': 'الجهاز مقفل. ألغ قفله وحاول مرة أخرى.',
    'screen.HwSignBlock.deviceNotDetected': 'لم يتم اكتشاف الجهاز. تحقق من اتصاله، وألغ قفله، ثم حاول مرة أخرى.',
    'screen.HwSignBlock.deviceNotDetectedDetail': 'لم يتم اكتشاف الجهاز. {detail}',
    'screen.HwSignBlock.openCorrectLedgerApp': 'افتح التطبيق الصحيح على جهاز Ledger وحاول مرة أخرى.',
    'screen.HwSignBlock.openLedgerApp': 'افتح تطبيق {app} على جهاز Ledger وحاول مرة أخرى.',
    'screen.HwSignBlock.reachDevice': 'تعذر الوصول إلى الجهاز.',
    'screen.HwSignBlock.reachDeviceAdvice': 'تحقق من الاتصال وحاول مرة أخرى.',
    'screen.HwSignBlock.reachDeviceDetail': 'تعذر الوصول إلى الجهاز. {detail}',
    'screen.HwSignBlock.ready': 'جاهز. 1. اختر زر التوقيع أدناه. 2. راجع كل التفاصيل على جهازك. 3. وافق على الجهاز فقط إذا تطابق كل شيء. للإلغاء، ارفض على الجهاز؛ ولن يتم توقيع أي شيء.',
    'screen.HwSignBlock.signingCancelled': 'أُلغي التوقيع على جهازك. لم يتم توقيع أي شيء. راجع التفاصيل وحاول مرة أخرى عندما تكون مستعدًا.',
    'screen.HwSignBlock.trezorLocked': 'الجهاز مقفل. أدخل رمز PIN على جهاز Trezor.',
    'screen.HwSignBlock.unsupportedNetwork': 'لا يمكن لهذا الجهاز التوقيع على شبكة {network}. استخدم عنوانًا من محفظة برمجية بدلاً منه.',
    'screen.HwSignBlock.unsupportedUnknownNetwork': 'لا يمكن لهذا الجهاز التوقيع على هذه الشبكة. استخدم عنوانًا من محفظة برمجية بدلاً منه.',
    'screen.LearnNote.actionBody': 'تحقق من المبالغ والعناوين قبل الموافقة على الشبكة، لأن المعاملة التي تم بثها لا يمكن استرجاعها.',
    'screen.LearnNote.actionNetworkBody': 'تحقق من المبالغ والعناوين قبل الموافقة على شبكة {chainLabel}، لأن المعاملة التي تم بثها لا يمكن استرجاعها.',
    'screen.LearnNote.dismissLearnNote': 'إغلاق ملاحظة التعلّم',
    'screen.LearnNote.learnMore': 'معرفة المزيد',
    'screen.LearnNote.messageBody': 'لا توقّع إلا نصًا تفهمه، لأن توقيعه يثبت موافقتك من دون نقل عملات أو دفع رسوم.',
    'screen.LearnNote.psbtBody': 'تحقق من كل مدخل ومخرج قبل الموافقة، لأن تطبيقًا آخر، وليس محفظتك، هو الذي أنشأ هذه المعاملة.',
    'screen.MarketLifecycleTimeline.edited': 'تم التعديل',
    'screen.MarketLifecycleTimeline.filledMatched': 'تم التنفيذ / المطابقة',
    'screen.MarketLifecycleTimeline.loadTimelineFailed': 'تعذر تحميل التسلسل الزمني.',
    'screen.MarketLifecycleTimeline.timelineUnavailable': 'التسلسل الزمني غير متاح.',
    'screen.MultipartUploadPanel.allPartsUploaded': 'تم رفع جميع الأجزاء وعددها {totalParts}. في انتظار اكتمال تجميع الملف.',
    'screen.MultipartUploadPanel.paidTransactions': '{count} {count, plural, one {معاملة مدفوعة بالفعل} other {معاملات مدفوعة بالفعل}}',
    'screen.MultipartUploadPanel.uploadingPart': 'جارٍ رفع الجزء {currentPart} من {totalParts}',
    'screen.MultipartUploadPanel.waitingForFileAssembly': 'في انتظار تجميع الملف',
};

export default messages;
