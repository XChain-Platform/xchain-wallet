// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': '行 {row}: {action} は {chain} では利用できません。',
    'screen.ParallelComposer.actionUnavailableInBuild': '行 {row}: {action} はこのビルドでは利用できません。',
    'screen.ParallelComposer.backToComposer': 'コンポーザーに戻る',
    'screen.ParallelComposer.batchStepUnavailableInBuild': '行 {row}: BATCH ステップはこのビルドでは利用できません。',
    'screen.ParallelComposer.noRollbackLabel': 'ロールバック不可:',
    'screen.ParallelComposer.rawActionHelp': 'この行が送信する未加工のアクションです。各行は個別のトランザクションとして順番に署名、ブロードキャストされます。キューはアトミックではないため、後の失敗によって前のトランザクションが取り消されることはありません。',
    'screen.ParallelComposer.resumePartWay': '前回の実行は途中で停止しました。{sent} {sent, plural, one {行はすでにブロードキャストされており} other {行はすでにブロードキャストされており}}、再送信されません。{unsent} {unsent, plural, one {行はまだ送信されていません} other {行はまだ送信されていません}}。',
    'screen.ParallelComposer.rowTitle': '行 {row}',
    'screen.SweepForm.invalidAddress': 'これは有効な {chainName} アドレスではありません。入力ミスがないか確認してください。',
    'screen.SweepForm.memoInvalidCharacters': 'メモに「|」または「;」を含めることはできません。',
    'screen.SweepForm.recoverKeysFailed': 'ロック解除キーを復元できませんでした。接続を確認して、もう一度お試しください。',
    'screen.SweepForm.sweepDetails': 'スイープの詳細',
    'screen.AdvancedActionsForm.signerModeUnavailable': 'このウォレットは署名者モードのため、高度なアクションは利用できません。読み取り専用ウォレットの未署名トランザクションに署名するには、「トランザクションに署名」を使用してください。ウォレットのモードは「ウォレットの詳細」に表示されます。',
};

export default messages;
