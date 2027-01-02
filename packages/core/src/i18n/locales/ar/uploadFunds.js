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
    'uploadFunds.short': 'لا يوجد ما يكفي من {ticker} لهذا الملف. لإرسال الرفع الكامل يجب أن يحتوي هذا العنوان على نحو {need} {ticker}، وما لا يُستخدم منه يعود إليه. يحتوي الآن على {have} {ticker}.',
    'uploadFunds.shortLeast': 'لا يوجد ما يكفي من {ticker} لهذا الملف. يخصص الرفع الكامل ما يصل إلى نحو {need} {ticker}، وما لا يُستخدم منه يعود. يجب أن يحتوي هذا العنوان على {least} {ticker} على الأقل. يحتوي الآن على {have} {ticker}.',
    'uploadFunds.help': 'اختر ملفًا أصغر أو رسومًا أقل، أو أضف {ticker}.',
    'uploadFunds.helpSize': 'يكفي هذا الرصيد لملف يصل حجمه إلى نحو {size}. اختر ملفًا أصغر أو رسومًا أقل، أو أضف {ticker}.',
};

export default messages;
