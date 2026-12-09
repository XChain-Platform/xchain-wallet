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
    'onboarding.carousel.getStarted': 'ابدأ',
    'onboarding.demo.walletExists': 'يحتوي هذا الجهاز على محفظة بالفعل. افتح قفلها للمتابعة.',
    'onboarding.demo.unlock': 'فتح',
    'onboarding.carousel.skip': 'تخطي',
    'onboarding.carousel.steps': 'خطوات الإعداد',
    'onboarding.carousel.stepLabel': 'الخطوة {current} من {count}: {title}',
    'onboarding.carousel.next': 'التالي',
    'onboarding.backToWallets': 'العودة إلى المحافظ',
    'onboarding.leaveTheDemo': 'اترك العرض التوضيحي',
    'onboarding.licenseAgreement': 'اتفاقية الترخيص',
    'onboarding.acceptAndContinue': 'قبول ومتابعة',
    'onboarding.licenseTerms': 'شروط الترخيص',
    'onboarding.iHaveReadAndAgree': 'لقد قرأت ووافقت على هذه الشروط.',
    'onboarding.scrollToTheEndTo': 'مرّر إلى النهاية لمراجعة جميع الشروط.',
    'onboarding.licenseAckHelp': 'شروط استخدام تطبيق المحفظة هذا. يتم تشغيل المربع بمجرد وصولك إلى نهاية الشروط، ويتيح لك تحديده متابعة إعداد المحفظة.',
    'onboarding.leaveTheDemoFirst': 'اترك العرض التوضيحي أولاً',
    'onboarding.clearDemoCreateNewWallet': 'مسح العرض التوضيحي وإنشاء محفظة جديدة',
    'onboarding.clearDemoImportWallet': 'مسح العرض التوضيحي واستيراد محفظة',
    'onboarding.keepExploringTheDemo': 'استمر في استكشاف العرض التوضيحي',
    'onboarding.theDemoUsesATemporary': 'يستخدم العرض التوضيحي كلمة مرور مؤقتة لهذا الجهاز.',
    'onboarding.clearTheDemoBeforeYou': 'امسح العرض التوضيحي قبل إنشاء المحفظة أو استيرادها. يمكن لمحفظتك بعد ذلك استخدام كلمة المرور التي تختارها.',
    'onboarding.demoBalancesAndActivityAre': 'الأرصدة والنشاط في العرض التوضيحي مجرد أمثلة، لذا لا يؤثر مسح العرض التوضيحي في الأموال الحقيقية.',
    'onboarding.walletSetup': 'إعداد المحفظة',
    'onboarding.welcomeTagline': 'محفظة متعددة السلاسل لمنصة XChain.',
    'onboarding.createNewWallet': 'إنشاء محفظة جديدة',
    'onboarding.connectHardwareWallet': 'ربط محفظة الأجهزة',
    'onboarding.settingUpDemo': 'إعداد العرض التوضيحي...',
    'onboarding.tryInDemoMode': 'جرب العرض التوضيحي',
    'onboarding.OnboardingYourWallet': 'محفظتك',
    'onboarding.OnboardingYourWalletBody': 'تمنحك منصة XChain محفظة ذاتية الحفظ. تبقى أصولك على سلاسل الكتل الخاصة بها، وتُجيز مفاتيحك كل معاملة. لا تستطيع منصة XChain الوصول إلى أموالك أو تجميدها.',
    'onboarding.OnboardingRecoveryPhraseBody': 'يمنحك إنشاء محفظة عبارة الاسترداد. احتفظ بها في مكان غير متصل بالإنترنت ولا تشاركها أبداً. يمكنك استخدامها لاستعادة محفظتك على جهاز جديد.',
    'onboarding.OnboardingReviewFirst': 'راجع أولاً',
    'onboarding.OnboardingReviewFirstBody': 'لا يمكن التراجع عن معاملة مؤكدة على سلسلة الكتل. تحقق من الشبكة والعنوان والمبلغ قبل الموافقة على الإرسال.',
    'onboarding.OnboardingSupportedNetworks': 'الشبكات المدعومة',
    'onboarding.OnboardingSupportedNetworksBody': 'استخدم منصة XChain على شبكات Bitcoin وLitecoin وDogecoin المدعومة حالياً. لكل شبكة عناوينها الخاصة هنا، وتظل منفصلة كي تعرف دائماً الشبكة التي تُجري عليها عملياتك.',
    'onboarding.OnboardingReviewTermsError': 'راجع جميع شروط الترخيص للمتابعة.',
    'onboarding.OnboardingAcceptTermsError': 'حدّد "لقد قرأت ووافقت على هذه الشروط" للمتابعة.',
    'onboarding.OnboardingDemoUnavailableError': 'الوضع التجريبي غير متاح في واجهة التطبيق هذه.',
    'onboarding.OnboardingStartDemoError': 'تعذّر بدء الوضع التجريبي.',
    'onboarding.OnboardingConfirmDemoClearedError': 'تعذّر التأكد من مسح المحفظة التجريبية. أعد التحميل وحاول مرة أخرى.',
    'onboarding.OnboardingClearDemoError': 'تعذّر مسح المحفظة التجريبية.',
    'onboarding.importWalletAcknowledgeBackupWarning':
        'أقرّ بتحذير النسخ الاحتياطي قبل استيراد هذا المفتاح الخاص.',
    'onboarding.importWalletCouldntAllocateDrawingContext':
        'تعذّر تخصيص سياق رسم ثنائي الأبعاد (2D).',
    'onboarding.importWalletCouldntImportPrivateKey':
        'تعذّر استيراد ذلك المفتاح الخاص. تحقق من المفتاح والشبكة، ثم {tryAgain}.',
    'onboarding.importWalletTryAgainLower': 'حاول مرة أخرى',
    'onboarding.importWalletCouldntLoadDroppedImage': 'تعذّر تحميل الصورة التي تم إفلاتها.',
    'onboarding.importWalletCouldntReadFile':
        'تعذّرت قراءة ذلك الملف. اختر ملفًا آخر وحاول مرة أخرى.',
    'onboarding.importWalletCouldntReadQrCode':
        'تعذّرت قراءة رمز QR من تلك الصورة. اختر صورة أخرى أو استخدم مسح QR.',
    'onboarding.importWalletDroppedImageHasNoDimensions':
        'لا تحتوي الصورة التي تم إفلاتها على أبعاد قابلة لفك الترميز.',
    'onboarding.importWalletEnterRecoveryPhrase': 'أدخل عبارة الاسترداد.',
    'onboarding.importWalletImageQrRequiresBarcodeDetector':
        'يتطلب فك ترميز QR من صورة متصفحًا يدعم BarcodeDetector. جرّب Chrome أو Edge، أو استخدم زر مسح QR بدلاً من ذلك.',
    'onboarding.importWalletImportedWallet': 'محفظة مستوردة',
    'onboarding.importWalletNoQrCodeInDroppedImage':
        'لم يتم العثور على رمز QR في الصورة التي تم إفلاتها. اختر صورة أخرى أو استخدم مسح QR.',
    'onboarding.importWalletPasswordMinimumLength':
        'يجب ألا تقل كلمة المرور عن {minimum} أحرف.',
    'onboarding.importWalletPrivateKeyImportUnavailable':
        'استيراد المفتاح الخاص غير متاح في واجهة التطبيق هذه.',
    'onboarding.importWalletRestoredPublishedLabels':
        '{labelState, select, both {تمت استعادة {contacts, plural, one {جهة اتصال واحدة} other {# من جهات الاتصال}} و{labels, plural, one {تسمية عنوان واحدة} other {# من تسميات العناوين}}} contacts {تمت استعادة {contacts, plural, one {جهة اتصال واحدة} other {# من جهات الاتصال}}} other {تمت استعادة {labels, plural, one {تسمية عنوان واحدة} other {# من تسميات العناوين}}}} من تسمياتك المنشورة.',
    'onboarding.importWalletUnsupportedDroppedFile':
        'يمكن إفلات الملفات النصية العادية (.txt / .asc) أو صور QR (.png / .jpg) فقط هنا.',
    'onboarding.importWalletWalletImportedButCouldntContinue':
        'تم استيراد المحفظة، لكن تعذّر على التطبيق المتابعة. حاول مرة أخرى.',
    'onboarding.importWalletWalletNameMaximumLength':
        'يجب ألا يتجاوز اسم المحفظة {maximum} حرفًا.',
    'onboarding.importWalletWifPrivateKeyRequired': 'مفتاح WIF الخاص مطلوب.',
};

export default messages;
