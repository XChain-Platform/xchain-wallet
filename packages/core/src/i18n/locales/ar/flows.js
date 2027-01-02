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
    'flows.broadcastQueue.unavailable': 'تعذر التحقق من عمليات الإرسال المعلقة. لم يتم التوقيع على أي شيء. حاول مرة أخرى.',
    'flows.changeWait.waiting': 'في انتظار الباقي من معاملتك الأخيرة. يستغرق هذا عادةً أقل من دقيقة.',
    'flows.changeWait.notReady': 'تم إرسال معاملتك الأخيرة، لكن الباقي منها ليس جاهزًا للإنفاق بعد. انتظر دقيقة ثم حاول مرة أخرى. لم يتم توقيع أو إرسال أي شيء.',
    'flows.coinsSetAside.all': 'كل العملات في هذا العنوان مخصصة لإرسال جماعي غير مكتمل. افتح «الإرسال الجماعي» لإكماله أو إنهائه، ثم حاول مرة أخرى.',
    'flows.coinsSetAside.chosen': 'عملة تحتاجها هذه المعاملة مخصصة لإرسال جماعي غير مكتمل. اختر عملات أخرى، أو افتح «الإرسال الجماعي» لإكماله أو إنهائه.',
    'flows.coinsSetAside.rest': 'العملات المتاحة في هذا العنوان لا تغطي ذلك. العملات الأخرى مخصصة لإرسال جماعي غير مكتمل. افتح «الإرسال الجماعي» لإكماله أو إنهائه، ثم حاول مرة أخرى.',
    'flows.nameSale.alreadyListed': '{tick} مدرج بالفعل للبيع من هذه المحفظة.',
    'flows.dispenserAddress.self': 'هذا هو عنوان المصدر نفسه، لذا يمكنه دائمًا استضافة الموزع الخاص به.',
    'flows.dispenserAddress.preference': 'مسموح به: يتيح هذا العنوان لأي شخص فتح موزع عليه.',
    'flows.dispenserAddress.fresh': 'مسموح به: هذا العنوان ليس له تاريخ على السلسلة، لذلك يمكن لأي شخص فتح أول موزع عليه.',
    'flows.dispenserAddress.origin': 'مسموح به: لقد فتح عنوان المصدر الخاص بك موزعًا هنا من قبل، لذلك قد يفتح موزعًا آخر.',
    'flows.dispenserAddress.ownerOnly': 'يتيح هذا العنوان لمالكه فتح الموزعات فقط.',
    'flows.dispenserAddress.unknown': 'تعذر التأكد من أن هذا العنوان يقبل موزعك؛ ستقرر الشبكة. إذا رفضته، فستُفقد رسوم الشبكة.',
    'flows.pairPartner.unavailableHelp': 'ينطبق الاقتران فقط على المحفظة التي تم إعدادها بهاتف آخر. اختر ما يفعله هذا الهاتف أولاً، ثم قم بإقرانه بالهاتف الآخر.',
    'flows.pairPartner.pairSigner': 'قم بإقران هاتف المُوقع',
    'flows.pairPartner.pairWatcher': 'قم بإقران الهاتف الآخر',
    'flows.pairPartner.watcherHelp': 'تعرض هذه المحفظة عملاتك وتُنشئ معاملات غير موقعة. أقرنها بالهاتف الآخر الذي يحمل عبارة الاسترداد نفسها ويوقّعها دون اتصال بالشبكة.',
    'flows.pairPartner.signerHelp': 'توقّع هذه المحفظة المعاملات دون اتصال بالشبكة. أقرنها بالهاتف الآخر الذي يحمل عبارة الاسترداد نفسها ويعرض عملاتك.',
    'flows.pairPartner.modeMismatch': 'تم إعداد كلا الهاتفين لنفس الوظيفة. يقوم أحدهما بالتوقيع والآخر ببناء المعاملات، لذا قم بإعداد أحدهما مرة أخرى مع الوظيفة الأخرى.',
    'flows.pairPartner.noSharedChains': 'لا توجد شبكة مشتركة بين المحفظتين، لذلك لا يوجد شيء للمقارنة. قم بتشغيل شبكة مطابقة واحدة على الأقل في كلتا المحفظتين وحاول مرة أخرى.',
    'flows.pairPartner.seedMismatch': 'أُنشئت هاتان المحفظتان من عبارتي استرداد مختلفتين ({chains} غير متطابقة). استعد كلا النصفين من العبارة نفسها وأقرنهما مرة أخرى.',
    'flows.pairPartner.paired': 'تم الاقتران. تأتي كلتا المحفظتين من عبارة الاسترداد نفسها وتتفقان على {count, plural, one{# شبكة} other{# شبكات}}.',
    'flows.protocolFee.freeLabel': 'هذا الإجراء ليس له رسوم بروتوكول',
    'flows.protocolFee.freeHint': 'يتم تطبيق رسوم الشبكة فقط، لذلك ليس هناك ما يجب دفعه فوقها.',
    'flows.protocolFee.forfeit': 'يتم إرسال الرسوم عبر السلسلة ولا يتم استردادها إذا رفضت الشبكة هذه المعاملة.',
    'flows.protocolFee.conditionalForfeit': 'إذا كان هذا الإجراء يفرض رسوم بروتوكول، فتُرسل على السلسلة ولا تُسترد إذا رفضت الشبكة هذه المعاملة.',
    'flows.protocolFee.amount': 'رسوم بروتوكول هذا الإجراء هي {amount} XCHAIN.',
    'flows.protocolFee.paidIn': 'يتم دفع رسوم البروتوكول في {ticker}',
    'flows.protocolFee.paidInPlural': 'يتم دفع رسوم البروتوكول بالـ {ticker}',
    'flows.protocolFee.onlyWay': '{ticker} هي الطريقة الوحيدة لدفع رسوم البروتوكول على هذه الشبكة.',
    'flows.protocolFee.coinOnScreen': 'تدفع هذه الشاشة رسوم البروتوكول بعملة {ticker}.',
    'flows.protocolFee.unverifiedNotice': 'المبلغ دقيق، لكن الشبكة لا تتحقق من إجراءات العقد مقدمًا، لذلك لا يمكنها إخبارك مسبقًا ما إذا كان هذا الإجراء سيُقبل. وإذا رُفض، فستظل الرسوم منفقة.',
    'flows.protocolFee.unverifiedNoticeInParts': 'لا تتحقق الشبكة من إجراءات العقد مقدمًا، لذلك لا يمكنها إخبارك مسبقًا ما إذا كان هذا الإجراء سيُقبل. وإذا رُفض، فستظل الرسوم منفقة.',
    'flows.protocolFee.toggleLabel': 'دفع رسوم البروتوكول في {ticker}',
    'flows.protocolFee.toggleHelp': 'يختار الرصيد الذي يدفع رسوم البروتوكول لهذا الإجراء: {ticker}، المرسل في هذه المعاملة، أو رصيد XCHAIN الخاص بك.',
    'flows.feesCard.calculating': 'جارٍ الحساب',
    'flows.feesCard.free': 'مجاني',
    'flows.feesCard.pricedAtReview': 'يُحدد السعر عند المراجعة',
    'flows.feesCard.total': 'المجموع',
    'flows.feesCard.title': 'السرعة والرسوم',
    'flows.feesCard.networkFeeHelpLabel': 'مساعدة في رسوم الشبكة',
    'flows.feesCard.networkFeeHelp': 'تُدفع للمعدّنين الذين يؤكدون هذه المعاملة. تدفع السرعة الأعلى رسومًا أكثر ويأتي التأكيد أسرع.',
    'flows.feesCard.protocolFeeLoading': 'تحميل رسوم البروتوكول',
    'flows.feesCard.protocolAtReview': 'رسوم البروتوكول عند المراجعة',
    'flows.rbf.unsupportedBuild': 'استبدال الرسوم غير مدعوم في هذا الإصدار.',
    'flows.rbf.noEntry': 'لا توجد معاملة لاستبدالها.',
    'flows.rbf.noHash': 'لا توجد قيمة تجزئة للمعاملة في هذا الإدخال.',
    'flows.rbf.alreadyConfirmed': 'تم تأكيده بالفعل.',
    'flows.rbf.notAllowed': 'لم تسمح هذه المعاملة باستبدال الرسوم.',
    'flows.rbf.nothingToUndo': 'لا يوجد شيء للتراجع عنه.',
    'flows.rbf.cancelConfirmed': 'تم تأكيد الإلغاء بالفعل.',
    'flows.signRisk.alwaysConfirm': 'لقد ضبطت المحفظة لتطلب دائمًا تأكيدًا صريحًا للتحقق المتقاطع عند التوقيع بمحفظة الأجهزة.',
    'flows.signRisk.multisig': 'تستحق مساهمات التوقيع المتعدد فحصًا واضحًا. يثق المشاركون في التوقيع بهذا التوقيع.',
    'flows.signRisk.firstRecipient': 'مستلم لأول مرة. تأكد من تطابق العنوان الموجود على جهازك مع المعروض هنا.',
    'flows.signRisk.largeAmount': 'مبلغ كبير ({amount} ساتس). أكد المسار والعنوان على جهازك.',
    'flows.pasteIntegrity.changed': 'تم تغيير محتويات الحافظة بين اللصق وإعادة القراءة.',
    'flows.submit.nothingSigned': 'لم يتم التوقيع على أي شيء.',
    'flows.coinpay.paymentInFlight': 'هناك دفعة لهذه المطابقة في طريقها بالفعل. لم يُرسل شيء: سيؤدي الدفع مرة أخرى إلى إرسال العملة مرة ثانية. تحقق من السجل للاطلاع على الدفعة السابقة.',
};

export default messages;
