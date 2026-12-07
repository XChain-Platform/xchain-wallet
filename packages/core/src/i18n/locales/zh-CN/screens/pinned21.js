// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned21.actionText.controlCharacters': '{label}不能包含控制字符。',
    'screen.pinned21.actionText.directionControls': '{label}不能包含文本方向控制字符。',
    'screen.pinned21.actionText.zeroWidth': '{label}不能包含零宽字符。',
    'screen.pinned21.linkForm.selfLink': '不能将一个操作链接到其自身。',
    'screen.pinned21.linkForm.verifyAction1': '无法验证操作 1。请检查编号并重试。',
    'screen.pinned21.migrate.secondWalletUnsupported': '此版本的应用不支持添加第二个钱包。',
    'screen.pinned21.migrate.wordMismatch': '第 {position} 个单词与恢复短语不匹配。',
    'screen.pinned21.order.notOwned': '此订单由不属于该钱包的地址下单，因此该钱包无法更改它。',
    'screen.pinned21.submit.notOnBitcoin': '无法从 Bitcoin 地址发送 {action} 版本 {version}。请从其他网络的地址发送，或移除该操作。',
    'screen.pinned21.submit.signedNotBroadcast': '你的交易已签名，但无法到达网络。它正在排队交易横幅中等待，只有当你从那里广播时才会发出；网络恢复后钱包会提醒你。请勿再次提交。',
    'screen.pinned21.submit.signedNotBroadcastUnsaved': '你的已签名交易无法保存到队列中。它仅保留在此窗口中，关闭窗口后将会丢失。请立即从排队交易横幅中广播，或先复制已签名的字节。',
    'screen.pinned21.swap.notOwned': '此兑换由不属于该钱包的地址创建，因此该钱包无法更改它。',
    'screen.pinned21.wipe.appFailure': '无法清除此应用存储在你电脑上的钱包数据：{reason}',
    'screen.pinned21.wipe.appNoReason': '应用未说明原因',
    'screen.pinned21.wipe.browser': '无法清除此浏览器存储的钱包数据：{reason}',
    'screen.pinned21.wipe.browserNoReason': '浏览器未说明原因',
};

export default messages;
