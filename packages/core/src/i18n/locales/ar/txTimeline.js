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
    'txTimeline.transactionConfirmed': 'تم تأكيد المعاملة.',
    'txTimeline.transactionStatus': 'حالة المعاملة',
    'txTimeline.fullyProcessedAtBlock': 'تمت معالجتها بالكامل · وصلت الخدمة إلى الكتلة {block, number}',
    'txTimeline.confirmedAtBlock': 'تم التأكيد عند الكتلة {block, number}',
    'txTimeline.mempool.seenLabel': 'تحتفظ بها الشبكة',
    'txTimeline.mempool.seenSub': 'تحتفظ العقدة بها، في انتظار أن يقوم عامل التعدين بإدراجها في كتلة',
    'txTimeline.mempool.awaitingNetworkSub': 'تم الإرسال. لم تبلغ أي عقدة عن احتفاظها بها حتى الآن، الأمر الذي قد يستغرق دقيقة واحدة',
    'txTimeline.mempool.notSeenSub': 'لم تبلغ أي عقدة عن احتفاظها بهذه المعاملة. ربما لم تصل إلى الشبكة',
    'txTimeline.mempool.failedLabel': 'فشل',
    'txTimeline.mempool.droppedSub': 'توقفت الشبكة عن الإبلاغ عن هذه المعاملة ولم تؤكدها',
    'txTimeline.mempool.replacedLabel': 'تم استبدالها',
    'txTimeline.mempool.replacedSub': 'لقد استبدلت هذه المعاملة بإصدار برسوم أعلى',
    'txTimeline.mempool.localFailureSub': 'هذا الإرسال لم يصل إلى الشبكة. قم بمراجعة سبب الفشل في تفاصيل هذه المعاملة، وقم بتصحيح المشكلة، وحاول مرة أخرى',
    'txTimeline.mempool.acceptedLabel': 'مقبول',
    'txTimeline.mempool.acceptedSub': 'أُدرجت عند تعدين الكتلة',
    'txTimeline.mempool.pendingBroadcastLabel': 'في انتظار البث',
    'txTimeline.signed.label': 'موقعة',
    'txTimeline.signed.approved': 'تمت الموافقة عليها وتوقيعها',
    'txTimeline.signed.notReached': 'لم تصل هذه المرحلة: فشل الإرسال أولًا',
    'txTimeline.signed.waiting': 'في انتظار موافقتك وتوقيعك',
    'txTimeline.broadcast.label': 'بث',
    'txTimeline.broadcast.neverSent': 'لم تُرسل قط',
    'txTimeline.broadcast.notSentYet': 'لم تُرسل بعد',
    'txTimeline.confirmed.label': 'تم التأكيد',
    'txTimeline.processed.label': 'تمت معالجتها',
    'txTimeline.processed.noAction': 'لا تسجل الخدمة أي إجراء لهذه المعاملة',
    'txTimeline.processed.catchingUp': 'لا تزال الخدمة تلحق بهذه الكتلة',
    'txTimeline.processed.searchable': 'تمت معالجتها بالكامل وقابلة للبحث',
    'txTimeline.processed.waitingToConfirm': 'في انتظار التأكيد قبل أن تتم معالجته',
    'txTimeline.state.complete': 'مكتملة',
    'txTimeline.state.currentFailed': 'المرحلة الحالية: فاشلة',
    'txTimeline.state.current': 'المرحلة الحالية',
    'txTimeline.state.notStarted': 'لم يبدأ',
};

export default messages;
