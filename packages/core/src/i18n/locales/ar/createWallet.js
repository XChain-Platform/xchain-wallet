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
    'createWallet.backToPreviousStep': 'العودة إلى الخطوة السابقة',
    'createWallet.walletCreationStatus': 'حالة إنشاء المحفظة',
    'createWallet.step3Of3': 'الخطوة 3 من 3',
    'createWallet.createWallet': 'إنشاء المحفظة',
    'createWallet.walletAlreadyCreated': 'تم إنشاء المحفظة بالفعل',
    'createWallet.staleWindowNotice': 'لم يتم حفظ عبارة الاسترداد المعروضة في هذه النافذة، لأن نافذة أخرى أنشأت محفظة. لا تكتب شيئا من هذه النافذة.',
    'createWallet.verifyRecoveryPhrase': 'التحقق من عبارة الاسترداد',
    'createWallet.word': 'كلمة {p}',
    'createWallet.wordHelp': 'الكلمة رقم {p} من عبارة الاسترداد التي كتبتها للتو، مكتوبة تمامًا كما دوّنتها.',
    'createWallet.step2Of3': 'الخطوة 2 من 3',
    'createWallet.copyingIsDisabledToKeep': 'تم تعطيل النسخ لإبقاء عبارة الاسترداد خارج الحافظة المشتركة.',
    'createWallet.iHaveSavedMyRecovery': 'لقد قمت بحفظ عبارة الاسترداد الخاصة بي بأمان.',
    'createWallet.revealPhraseFirst': 'اكشف عن عبارتك أولاً.',
    'createWallet.tickSavedFirst': 'حدد هذا المربع بمجرد حفظ العبارة الخاصة بك.',
    'createWallet.savedPhraseHelp': 'يؤكد أن عبارة الاسترداد مكتوبة في مكان آمن. بعد ذلك تكتب بعض كلماتها لإثبات ذلك.',
    'createWallet.step1Of3': 'الخطوة 1 من 3',
    'createWallet.walletNameHelp': 'الاسم الذي تظهره هذه المحفظة تحته على هذا الجهاز. ويمكنك إعادة تسميته لاحقًا.',
    'createWallet.vaultPassword': 'Vault password',
    'createWallet.vaultPasswordHelp': 'Use your existing wallet password.',
    'createWallet.vaultPasswordRequired': 'Enter your vault password.',
    'createWallet.passwordAdvice': 'كلمة المرور الخاصة بك تقوم بتشفير هذه المحفظة على هذا الجهاز. إذا نسيتها، يمكنك استعادة المحفظة باستخدام عبارة الاسترداد الموضحة بعد ذلك. على الأقل {MIN_PASSWORD_LENGTH} حرفًا؛ استخدم كلمة مرور فريدة، والأطول أقوى.',
    'createWallet.confirmPasswordHelp': 'اكتب كلمة المرور نفسها مرة أخرى حتى لا يؤدي الخطأ المطبعي إلى منعك من الدخول أبدًا.',
    'createWallet.recoveryPhraseLengthHelp': 'كم عدد الكلمات التي تحتوي عليها عبارة الاسترداد الخاصة بك. كلاهما آمن. 12 كلمة أسرع في الكتابة والتحقق.',
    'createWallet.confirmPassphraseHelp': 'اكتب عبارة المرور الإضافية مرة أخرى. يجب أن تتطابق تمامًا، بما في ذلك الأحرف الكبيرة والمسافات.',
    'createWallet.useABip39PassphraseAdvanced': 'استخدم عبارة مرور إضافية',
    'createWallet.extraPassphraseTitle': 'عبارة المرور الإضافية',
    'createWallet.extraPassphraseOn': 'تشغيل',
    'createWallet.extraPassphraseOff': 'إيقاف',
    'createWallet.thisExtraSecretCombinesWith': 'يُدمج هذا السر الإضافي مع عبارة الاسترداد الخاصة بك لإنشاء محفظة مختلفة، ويجب أن يتطابق تمامًا عند الاستعادة. تتعامل محافظ الأجهزة معه على الجهاز.',
    'createWallet.saveThisPassphraseSeparatelyFrom': 'احفظ عبارة المرور هذه بشكل منفصل عن عبارة الاسترداد. أنت بحاجة إلى كليهما لاستعادة هذه المحفظة. لا يمكن إعادة تعيينها أو استردادها، وتؤدي عبارة المرور المفقودة أو المكتوبة بشكل خاطئ إلى فتح محفظة مختلفة دون سابق إنذار. الكتابة بالأحرف الكبيرة والمسافات مهمة.',
    'createWallet.requiredWhenEnabled': 'مطلوب عند التمكين.',
    'createWallet.recoveryPhraseLength': 'طول عبارة الاسترداد',
    'createWallet.xchainPlatformIsEncryptingYour': 'تقوم منصة XChain بتشفير محفظتك بكلمة المرور الخاصة بك. قد يستغرق هذا دقيقة واحدة على بعض الأجهزة. أبقِ التطبيق مفتوحًا.',
    'createWallet.showRecoveryPhraseTitle': 'إظهار عبارة الاسترداد',
    'createWallet.showRecoveryPhrasePasswordHelp': 'كلمة المرور التي تفتح هذه المحفظة على هذا الجهاز. أدخلها، ثم اضغط على كشف؛ لا تظهر عبارة الاسترداد إلا بعد التحقق منها.',
    'createWallet.recoveryPhraseScreenShare': 'إذا كنت تقوم بمشاركة الشاشة أو التسجيل، توقف الآن.',
    'createWallet.recoveryPhraseNotice': 'اكتب هذه الكلمات، واحتفظ بها دون اتصال بالإنترنت، ولا تشاركها مع أي شخص أبدًا.',
    'createWallet.enterTheExtraPassphraseOrUncheck': 'أدخل عبارة المرور الإضافية، أو قم بإلغاء تحديد المربع لإنشاء محفظة بدون واحدة.',
    'createWallet.extraPassphrasesDoNotMatch': 'عبارات المرور الإضافية غير متطابقة.',
};

export default messages;
