// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'hardwareManage.actionsList': 'ハードウェアウォレットの操作',
    'hardwareManage.setActive': '使用中のウォレットに設定',
    'hardwareManage.reconnect': '再接続',
    'hardwareManage.reconnectLine': '再び使用するには接続してロックを解除します',
    'hardwareManage.rename': '名前を変更',
    'hardwareManage.renameLine': 'このアプリに表示される名前を変更します',
    'hardwareManage.accountsLine': 'アカウントの表示、追加、編集を行います',
    'hardwareManage.unlink': '連携を解除',
    'hardwareManage.unlinkLine': 'このアプリから削除します。資産は安全に保たれます',
    'hardwareManage.detail.added': 'このアプリに追加した日',
    'hardwareManage.status.unlock': 'ロック解除が必要',
    'hardwareManage.balancesTitle': 'デバイスへのアクセス',
    'hardwareManage.balancesNote': '残高はデバイスなしでも表示できます。送信するにはデバイスの接続が必要です。',
    'hardwareManage.addNetworkTitle': 'ネットワークを追加',
    'hardwareManage.addNetworkList': '追加するネットワーク',
    'hardwareManage.addNetworkRow': '{network}を追加',
    'hardwareManage.addNetworkLine': '{vendor}からアドレスを読み取ります',
    'hardwareManage.addNetworkReading': '{vendor}から読み取っています。',
    'hardwareManage.addNetworkFailed': '{vendor}から読み取れませんでした。接続され、ロックが解除されていることを確認して、もう一度お試しください。',
    'hardwareManage.waitingTitle': '待機中のネットワーク',
    'hardwareManage.waitingList': 'アプリの起動を待っているネットワーク',
    'hardwareManage.waitingNoticeTitle': 'アカウントを追加しました',
    'hardwareManage.waitingLine': '{nameState, select, named {{name}} other {アカウント}}を追加しました。Ledgerで以下の各アプリを開いてネットワークを追加するか、後でアカウントの「アドレス」タブから追加してください。',
    'hardwareManage.unlinkTitle': 'ウォレットの連携を解除',
    'hardwareManage.unlinkNoticeTitle': '資産は安全に保たれます',
    'hardwareManage.unlinkNoticeOne': 'このアプリから{name}とそのアカウント1件を削除します。資産は{vendor}に残り、いつでも再接続して表示できます。',
    'hardwareManage.unlinkNoticeMany': 'このアプリから{name}とそのアカウント{count}件を削除します。資産は{vendor}に残り、いつでも再接続して表示できます。',
    'hardwareManage.unlinkFailed': 'このウォレットの連携を解除できませんでした。もう一度お試しください。',
    'hardwareManage.unlinkUnavailable': 'このアプリでは連携を解除できません。',
};

export default messages;
