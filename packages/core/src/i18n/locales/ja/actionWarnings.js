// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'actionWarnings.title': '承認する前に',
    'actionWarnings.noUndo.title': '元に戻せません',
    'actionWarnings.listTransfer.newOwnerOnly': 'このブロック以降、このリストは新しい所有者だけが管理します。',
    'actionWarnings.listShare.title': '共有は取り消せません',
    'actionWarnings.listShare.permanent': '共有を解除することはできません。',
    'actionWarnings.tokenTransfer.newOwnerOnly': '承認後、このトークンを管理できるのは新しい所有者だけです。',
    'actionWarnings.tokenLock.permanent': 'ロックした設定は二度と変更できません。',
    'actionWarnings.destroy.permanent': '破棄したトークンは完全に焼却されます。',
    'actionWarnings.addressLock.title': 'このアドレスはロックされます',
    'actionWarnings.addressLock.noEarlyWake': '再開ブロックより前にロックを解除することはできません。',
    'actionWarnings.tokenPause.title': 'トークンを一時停止します',
    'actionWarnings.tokenPause.transfersRejected': '再開ブロックまで、このトークンを使った新しい XChain アクションは拒否されます。',
    'actionWarnings.sweep.everythingMoves': '選択した分類内のすべてが移動します。プレビューに表示されなかった項目も含まれます。',
    'actionWarnings.controllerBind.title': 'コントラクトがこのアドレスを制御します',
    'actionWarnings.controllerBind.gates': 'バインドされたクラスに対するこのアドレスのアクションを拒否または制限できます。',
    'actionWarnings.controllerUnbind.title': 'ポリシーは当面残ります',
    'actionWarnings.controllerUnbind.cooldown': 'コントローラーポリシーはクールダウンが終わるまで有効です。',
    'actionWarnings.dispenserClose.title': '終了には1時間かかります',
    'actionWarnings.dispenserClose.escrowReturns': '売れ残ったトークンは1時間の終了待機時間後に所有者へ戻ります。',
    'actionWarnings.delegationClear.title': '代理人による投票が停止します',
    'actionWarnings.delegationClear.stops': '承認後、代理人はあなたのトークン保有量に基づく投票を行わなくなります。',
    'actionWarnings.callback.recallsAll': 'コールバック条件に基づき、すべての保有者から全数量を回収します。',
    'actionWarnings.marketCreate.title': '市場の条件は確定後に変更できません',
    'actionWarnings.marketCreate.oracleDuty': 'あなたがオラクルです。結果を確定するか市場を取り消してください。行わない場合、あなたの記録に基づいて参加者へ返金されます。',
    'actionWarnings.marketResolve.paysOut': 'この結果の支持者が払戻原資を分け合い、それ以外の全員はポジションへの拠出分を失います。',
    'actionWarnings.marketCancel.refundsAll': 'すべての未決済ポジションが全額返金され、市場は終了します。',
    'actionWarnings.bridgeMove.noUndo': '適用後は送信先を変更できません。アドレスとチェーンを確認してください。',
    'actionWarnings.orderCancel.title': '取り消すと注文が終了します',
    'actionWarnings.orderCancel.closes': 'エスクロー中の資産はあなたに戻ります。',
    'actionWarnings.swapCancel.title': '取り消すとスワップの提示が終了します',
    'actionWarnings.swapCancel.closes': 'エスクロー中の資産はあなたに戻ります。',
};

export default messages;
