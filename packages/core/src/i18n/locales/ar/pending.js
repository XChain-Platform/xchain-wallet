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
    'pending.row.awaitingNetwork': 'في انتظار الشبكة',
    'pending.row.seen': 'في انتظار',
    'pending.row.notSeen': 'لم ترصدها الشبكة',
    'pending.row.dropped': 'لم تعد الشبكة ترصدها',
    'pending.row.replaced': 'تم استبدالها',
    'pending.row.confirmed': 'مؤكد',
    'pending.row.failed': 'فشلت، ولم تُرسل قط',
    'pending.detail.sectionLabel': 'المعاملة المعلقة',
    'pending.detail.failedSectionLabel': 'معاملة فاشلة',
    'pending.detail.failed': 'فشل قبل أن يصل إلى الشبكة',
    'pending.detail.failedHelp': 'لم تتمكن هذه المحفظة من إكمال عملية الإرسال. لم يتم بث أي شيء، لذلك لم يتم نقل أي عملات معدنية ولم يتم دفع أي رسوم. يمكنك الإرسال مرة أخرى.',
    'pending.detail.dismissFailed': 'إزالة من السجل',
    'pending.detail.confirmedSectionLabel': 'معاملة مؤكدة',
    'pending.detail.confirmed': 'تم التأكيد على الشبكة',
    'pending.detail.confirmedHelp': 'هذه المعاملة موجودة في سجل الشبكة الدائم. لم تنقل سوى العملات، لذا لا يوجد إجراء آخر لعرضه.',
    'pending.detail.confirmedNoEffect': 'تم التأكيد، لا يوجد أي تأثير',
    'pending.detail.confirmedNoEffectHelp': 'هذه المعاملة موجودة في سجل الشبكة الدائم، لكنها لم تكمل أي إجراء. أي حركة للعملة المعدنية لا تزال سارية المفعول.',
    'pending.detail.confirmedBlock': 'مضمنة في الكتلة {block}',
    'pending.detail.awaitingNetwork': 'البث، في انتظار الشبكة',
    'pending.detail.seen': 'تحتفظ بها الشبكة، في انتظار كتلة',
    'pending.detail.notSeen': 'لم ترصدها الشبكة',
    'pending.detail.dropped': 'لم تعد الشبكة ترصدها',
    'pending.detail.replaced': 'تم استبداله بمعاملة أحدث',
    'pending.detail.replacedElsewhere': 'تم استبداله',
    'pending.detail.awaitingNetworkHelp': 'تم إرسال المعاملة. قد يستغرق الأمر دقيقة واحدة قبل أن تقوم الشبكة بالإبلاغ عنها.',
    'pending.detail.seenHelp': 'لدى الشبكة هذه المعاملة، لكنها لا تزال تنتظر إضافتها إلى سجلها الدائم.',
    'pending.detail.notSeenHelp': 'لم تبلغ الشبكة عن هذه المعاملة منذ إرسالها، لذا ربما لم تصل أبدًا.',
    'pending.detail.droppedHelp': 'أبلغت الشبكة عن هذه المعاملة في وقت سابق ولكنها لم تعد تفعل ذلك، وهي ليست في السجل الدائم.',
    'pending.detail.replacedHelp': 'استبدلت هذه المحفظة هذه المعاملة بمعاملة أحدث. اتبع الاستبدال بدلا من ذلك.',
    'pending.detail.replacedElsewhereHelp': 'أنفقت معاملة أخرى العملات نفسها. لن يتم تأكيد هذه المعاملة.',
    'pending.detail.notValidated': 'معلقة، ولم تتحقق الخدمة من صحتها بعد.',
    'pending.detail.firstSeen': 'شوهد لأول مرة بواسطة الشبكة {when}',
    'pending.detail.broadcastAt': 'البث من هذه المحفظة {when}',
    'pending.detail.replacementTx': 'معاملة الاستبدال: {txHash}',
    'pending.detail.decodedHeading': 'ما الذي تفعله هذه المعاملة',
    'pending.detail.sendOutput': '{amount} {tick} إلى {destination}',
    'pending.detail.memo': 'مذكرة: {memo}',
    'pending.detail.undecodable': 'هذه المحفظة لا تقرأ بيانات {action}. تظهر الحقول أدناه تمامًا كما تحملها الشبكة.',
    'pending.detail.localRecordNote': 'مأخوذة من سجل الإرسال الخاص بهذه المحفظة. لم تقم الشبكة بالإبلاغ عن بيانات المعاملة بعد.',
    'pending.detail.localRecordNoteIn': 'مأخوذة من سجل هذه المحفظة الخاصة بالتحويلات الواردة. لم تقم الشبكة بالإبلاغ عن بيانات المعاملة بعد.',
    'pending.detail.localRecordNoteSelf': 'مأخوذ من سجل التحويل الخاص بهذه المحفظة. لم تقم الشبكة بالإبلاغ عن بيانات المعاملة بعد.',
    'pending.detail.noData': 'لم يتم الإبلاغ عن أي بيانات إجراء لهذه المعاملة حتى الآن.',
    'pending.amount.entry': '{amount} {tick}',
    'pending.amount.separator': ', ',
    'pending.amount.sending': 'إرسال {amounts}',
    'pending.amount.receiving': 'تلقي {amounts}',
    'pending.amount.moving': 'ينقل {amounts}',
    'pending.amount.caveat': 'معلق، لم يتم التحقق من صحته بعد بواسطة الخدمة: {summary}',
    'pending.lockedOutcome.sentLead': 'تم الإرسال بينما كانت المحفظة مقفلة.',
    'pending.lockedOutcome.sent': '{summary}. معرّف المعاملة {transactionId}.',
    'pending.lockedOutcome.queuedLead': 'لم ترسل بعد.',
    'pending.lockedOutcome.queued': '{summary}. تعذر الوصول إلى الشبكة أثناء قفل المحفظة، لذلك ينتظر الإرسال الموقع في قائمة انتظار الإرسال.',
    'pending.lockedOutcome.failedLead': 'لم يتم إرسالها.',
    'pending.lockedOutcome.failed': '{summary}. رفضت الشبكة ذلك أثناء قفل المحفظة. لم يغادر شيء المحفظة.',
    'pending.lockedOutcome.unsent': '{summary}. تم قفل المحفظة قبل الإرسال. لم يغادر شيء المحفظة.',
    'pending.lockedOutcome.amountSummary': 'إرسال {amount} {tick}',
    'pending.lockedOutcome.plainSummary': 'عملية الإرسال الخاصة بك',
};

export default messages;
