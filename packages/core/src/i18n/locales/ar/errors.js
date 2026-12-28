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
    'offline.empty.title': 'أنت غير متصل بالإنترنت',
    'reachability.notice.offline': 'أنت غير متصل بالإنترنت. قد تكون بعض المعلومات قديمة.',
    'loading.opening': 'جارٍ فتح محفظتك',
    'loading.failure.title': 'المحفظة غير متاحة',
    'loading.error.body': 'بيانات محفظتك آمنة ولم تتغير. حاول مرة أخرى، أو أعد تشغيل التطبيق.',
    'routeNotFound.title': 'لم يتم العثور على الصفحة',
    'routeNotFound.emptyTitle': 'تلك الصفحة ليست هنا',
    'routeNotFound.body': 'هذه الصفحة غير موجودة أو لم تعد متوفرة.',
    'vaultUnavailable.title': 'لا يمكن فتح محفظتك',
    'vaultUnavailable.locked.body': 'لا تزال محفظتك مخزنة على هذا الجهاز، ولكن لا يمكن قراءتها لأن مساحة التخزين الآمنة للجهاز تظل مقفلة حتى تقوم بإلغاء قفل الجهاز نفسه.',
    'vaultUnavailable.corrupt.body': 'لا تزال محفظتك مخزنة على هذا الجهاز، ولكن لا يمكن قراءتها لأن ملف المحفظة المخزن تالف، ولن تؤدي المحاولة مرة أخرى إلى إصلاحه.',
    'vaultUnavailable.unavailable.body': 'لا تزال محفظتك مخزنة على هذا الجهاز ولكن لا يمكن قراءتها نظرًا لتعذر الوصول إلى وحدة التخزين الآمنة للجهاز. هذا عادة ما يكون مؤقتا.',
    'vaultUnavailable.evicted.body': 'لم تعد بيانات محفظتك المشفرة مخزنة في هذا المتصفح لأن المتصفح قام بإزالتها. لم تقم المحفظة بإزالتها: يمكن للمتصفحات مسح بيانات الموقع عند انخفاض سعة التخزين، أو عند تشغيل إعداد المسح عند الخروج أو الخصوصية، أو عند تشغيل أداة التنظيف، ويقوم Safari بمسحها بعد سبعة أيام دون زيارة. قم بتثبيت تطبيق المحفظة أو أضف هذا الموقع إلى شاشتك الرئيسية للمساعدة في منع حدوث ذلك مرة أخرى.',
    'vaultUnavailable.recoverySafe': 'لا تزال عبارة الاسترداد الخاصة بك تتيح الوصول إلى كل شيء.',
    'vaultUnavailable.blockchainSafe': 'عملاتك موجودة على سلسلة الكتل، وليس في هذا التطبيق. أي شيء مخزّن هنا هو مجرد نسخة، وعبارة الاسترداد الخاصة بك تستعيده على هذا الجهاز أو أي جهاز آخر.',
    'vaultUnavailable.actions.label': 'إجراءات الاسترداد',
    'vaultUnavailable.actions.retry.title': 'حاول مرة أخرى',
    'vaultUnavailable.actions.retry.description': 'افتح المحفظة على هذا الجهاز مرة أخرى',
    'vaultUnavailable.actions.restore.title': 'استعادة من عبارة الاسترداد أو النسخة الاحتياطية',
    'vaultUnavailable.actions.restore.description': 'امسح البيانات غير القابلة للقراءة، ثم قم باستيراد محفظتك مرة أخرى',
    'vaultUnavailable.actions.reset.title': 'إعادة ضبط هذه المحفظة',
    'vaultUnavailable.actions.reset.description': 'قم بإنهاء عملية إعادة التعيين، ثم قم باستيراد محفظتك مرة أخرى',
    'vaultUnavailable.wipeWarning': 'لا تفعل ذلك إلا إذا كان لديك عبارة الاسترداد أو ملف النسخ الاحتياطي المشفر في متناول يدك.',
    'vaultUnavailable.wipeConfirm': 'اكتب WIPE للتأكيد',
    'vaultUnavailable.removeDamagedDataRegion': 'إزالة بيانات المحفظة التالفة',
    'vaultUnavailable.removeDamagedDataBody': 'يؤدي هذا إلى إزالة بيانات المحفظة التالفة من هذا الجهاز حتى تتمكن من استيراد محفظتك مرة أخرى. لا يغير شيئًا على سلسلة الكتل. لا يمكن التراجع عن هذا الإجراء من دون عبارة الاسترداد الخاصة بك.',
    'vaultUnavailable.removeDamagedDataAction': 'إزالة البيانات التالفة',
    'vaultUnavailable.removeDamagedDataFailed': 'تعذرت إزالة بيانات المحفظة التالفة. حاول مرة أخرى، أو أعد تشغيل التطبيق وحاول مرة أخرى.',
    'vaultUnavailable.clearOldWalletRegion': 'مسح ما تبقى من المحفظة القديمة',
    'vaultUnavailable.clearOldWalletBody': 'يؤدي هذا إلى مسح السجل المتبقي للمحفظة القديمة على هذا الجهاز حتى تتمكن من استيراد محفظتك مرة أخرى باستخدام عبارة الاسترداد الخاصة بها. لا يغير شيئًا على سلسلة الكتل. إذا كنت تفضل التحقق أولًا مما إذا كانت البيانات ستعود، فاستخدم «حاول مرة أخرى».',
    'vaultUnavailable.clearOldWalletAction': 'امسح وابدأ من جديد',
    'vaultUnavailable.clearOldWalletFailed': 'تعذر مسح بيانات المحفظة القديمة. حاول مرة أخرى، أو أعد تشغيل التطبيق وحاول مرة أخرى.',
    'vaultUnavailable.incomplete.title': 'بيانات هذه المحفظة غير كاملة',
    'vaultUnavailable.incomplete.body': 'جزء من المحفظة المخزنة على هذا الجهاز مفقود، لذا لا يمكن فتح المحفظة، ولا يمكن إعداد محفظة جديدة فوق ما تبقى. تؤدي إعادة التعيين التي توقفت في منتصفها إلى هذه الحالة.',
    'vaultUnavailable.incomplete.nextStep': 'قم بإعادة ضبط هذه المحفظة، ثم استعادتها من عبارة الاسترداد أو من نسخة احتياطية مشفرة.',
    'vaultUnavailable.incomplete.reset': 'إعادة ضبط هذه المحفظة',
    'vaultUnavailable.incomplete.region': 'امسح ما تبقى من هذه المحفظة',
    'vaultUnavailable.incomplete.note': 'يؤدي هذا إلى مسح ما تبقى من المحفظة على هذا الجهاز حتى تتمكن من استعادتها من عبارة الاسترداد أو النسخة الاحتياطية المشفرة. لا يغير شيئًا على سلسلة الكتل.',
    'vaultUnavailable.incomplete.failed': 'تعذرت إعادة ضبط هذه المحفظة. حاول مرة أخرى، أو أعد تشغيل التطبيق وحاول مرة أخرى.',
    'encoder.trackerNotReady':
        'الخدمة التي تتابع رصيدك القابل للإنفاق ما زالت تلحق بآخر البيانات؛ هذا التأخير من جانبنا، وليس مشكلة في محفظتك أو عنوانك. لم يتم توقيع أي شيء أو إرساله، ولم يتم إنفاق أي شيء. انتظر لحظة ثم حاول مرة أخرى.',
    'encoder.trackerCatchingUp':
        'الخدمة التي تتابع رصيدك القابل للإنفاق ما زالت تلحق بآخر البيانات. هذا التأخير من جانبنا، وليس مشكلة في محفظتك أو عنوانك. انتظر لحظة ثم حاول مرة أخرى.',
};

export default messages;
