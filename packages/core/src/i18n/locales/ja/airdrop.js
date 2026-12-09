// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'airdrop.reviewAirdrop': 'エアドロップを確認',
    'airdrop.title.reviewTokenList': 'トークン一覧を確認',
    'airdrop.title.reviewAddressList': 'アドレス一覧を確認',
    'airdrop.title.waitingForIndex': '一覧のインデックス作成を待っています',
    'airdrop.title.complete': 'エアドロップ完了',
    'airdrop.title.compose': 'トークンをエアドロップ',
    'airdrop.picker.selectToken': 'トークンを選択',
    'airdrop.picker.addToken': 'トークンを追加',
    'airdrop.picker.chooseList': '一覧を選択',
    'airdrop.summary.existingList': '既存の一覧',
    'airdrop.summary.holders': '{count} {count, plural, one {個のトークンの保有者} other {個のトークンの保有者}}',
    'airdrop.summary.addresses': '{count} {count, plural, one {件のアドレス} other {件のアドレス}}',
    'airdrop.summary.each': '各 {amount} {tick}',
    'airdrop.action.reviewRecipients': '受取人を確認',
    'airdrop.otherChain.paidNotice': '承認する前に: この一覧の {count, plural, one {# 件のアドレス} other {# 件のアドレス}}は別のコインネットワークに{count, plural, one {属しています} other {属しています}}。ネットワークは{count, plural, one {そのアドレス} other {それらのアドレス}}にもエアドロップを記帳し、{count, plural, one {そのアドレス分} other {それらのアドレス分}}をあなたに請求します。',
    'airdrop.from.networkHelp': 'エアドロップが記録されるチェーンです。送信元アドレス、トークン、受取人、手数料はすべてこのネットワーク上にあります。',
    'airdrop.from.addressHelp': 'エアドロップを送信するアドレスです。トークンを保有し、手数料を支払う必要があります。',
    'airdrop.section.airdrop': 'エアドロップ',
    'airdrop.file.label': '受取人ファイル（CSV または TXT）',
    'airdrop.file.help': '1行に1件、またはカンマ区切りでアドレスを記載した CSV またはテキストファイルです。アドレスが上の受取人欄に入力され、公開前に確認できます。',
    'airdrop.file.inputLabel': 'アドレスの CSV をアップロード',
    'airdrop.ticksFile.label': 'トークンファイル（CSV または TXT）',
    'airdrop.ticksFile.help': '1行に1件のトークンティッカーを記載した CSV またはテキストファイルです。トークンが上のトークン欄に入力され、公開前に確認できます。',
    'airdrop.ticksFile.inputLabel': 'トークンの CSV をアップロード',
    'airdrop.ticksFile.badLines': '{count} {count, plural, one {行はトークン名ではありません:} other {行はトークン名ではありません:}}',
    'airdrop.ticksFile.badLine': '{line} 行目:',
};

export default messages;
