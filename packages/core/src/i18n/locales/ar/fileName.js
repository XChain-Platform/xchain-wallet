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
    'fileName.help': 'الاسم المحفوظ على السلسلة مع الملف. لا يؤدي تغييره إلى إعادة تسمية الملف على جهازك ولا إلى تغيير نوعه الذي يبقى {type}. لا يمكن أن يحتوي على | أو ;.',
    'fileName.endingHint': 'ينتهي الملف المختار بـ {ending}. يبقى نوعه {type}.',
    'fileName.emptyHint': 'سيُحفظ الملف بلا اسم.',
    'fileName.none': 'بلا اسم ملف',
    'fileName.tooLong': 'لا يمكن أن يتجاوز اسم الملف {max} حرفًا.',
    'fileName.brokenCharacter': 'يحتوي اسم الملف على حرف تالف. احذفه واكتبه من جديد.',
};

export default messages;
