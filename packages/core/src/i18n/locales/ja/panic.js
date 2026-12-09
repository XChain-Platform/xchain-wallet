// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'panic.send.title': 'パニックモードがオンです。この送信には署名できません。',
    'panic.send.detail': '署名はあと{remaining}凍結されます。フォームには入力できますが、承認すると拒否されます。今すぐ送信するには、「設定」>「安全性」でパニックモードをオフにしてください。',
    'panic.rejectOnly.detail': '残り{remaining}です。ウォレットでパニックモードをオフにするまで、ここでは何も署名または送信できません。{reject}を選ぶとこのリクエストを閉じます。',
    'panic.rejectOnly.detailBack': '残り{remaining}です。ウォレットでパニックモードをオフにするまで、ここでは何も署名または送信できません。戻るとこの画面を閉じます。',
    'panic.frozen.title': 'パニックモードがオンです。署名は凍結されています。',
    'panic.sign.detail': '残り{remaining}です。「設定」>「安全性」でパニックモードをオフにするまで、承認は拒否されます。',
    'panic.home.detail': 'あと{remaining}は何も送信または署名できません。残高と履歴は引き続き利用できます。「設定」>「安全性」でオフにしてください。',
    'panic.refusal': 'パニックモードがオンのため、何も送信されませんでした。署名はあと{remaining}凍結されます。続けるには、「設定」>「安全性」でパニックモードをオフにしてください。',
};

export default messages;
