// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'offline.empty.title': 'オフラインです',
    'reachability.notice.offline': 'オフラインです。一部の情報が最新でない可能性があります。',

    'loading.opening': 'ウォレットを開いています',
    'loading.failure.title': 'ウォレットを利用できません',
    'loading.error.body': 'ウォレットのデータは安全で、変更されていません。もう一度試すか、アプリを再起動してください。',

    'routeNotFound.title': 'ページが見つかりません',
    'routeNotFound.emptyTitle': 'このページはありません',
    'routeNotFound.body': 'このページは存在しないか、利用できなくなりました。',

    'vaultUnavailable.title': 'ウォレットを開けませんでした',
    'vaultUnavailable.locked.body':
        'ウォレットはこの端末のストレージに残っていますが、端末自体のロックを解除するまで安全なストレージがロックされたままのため、読み取れませんでした。',
    'vaultUnavailable.corrupt.body':
        'ウォレットはこの端末のストレージに残っていますが、保存されたウォレットファイルが破損しているため読み取れませんでした。再試行しても修復されません。',
    'vaultUnavailable.unavailable.body':
        'ウォレットはこの端末のストレージに残っていますが、端末の安全なストレージにアクセスできないため読み取れませんでした。通常は一時的な問題です。',
    'vaultUnavailable.evicted.body':
        'ブラウザによって削除されたため、このブラウザのストレージにウォレットの暗号化データが残っていません。ウォレットが削除したものではありません。ブラウザは、空き容量が少ない場合、終了時に消去する設定やプライバシー設定が有効な場合、クリーンアップツールが実行された場合にサイトデータを消去することがあります。また Safari は7日間アクセスがないと消去します。再発を防ぐため、ウォレットアプリをインストールするか、このサイトをホーム画面に追加してください。',
    'vaultUnavailable.recoverySafe': 'リカバリーフレーズがあれば、すべて復元できます。',
    'vaultUnavailable.blockchainSafe':
        'コインはこのアプリではなくブロックチェーン上にあります。ここに保存されているものはコピーにすぎず、リカバリーフレーズを使えば、この端末でも別の端末でも復元できます。',
    'vaultUnavailable.actions.label': '復旧操作',
    'vaultUnavailable.actions.retry.title': 'もう一度試す',
    'vaultUnavailable.actions.retry.description': 'この端末でウォレットをもう一度開く',
    'vaultUnavailable.actions.restore.title': 'リカバリーフレーズまたはバックアップから復元',
    'vaultUnavailable.actions.restore.description': '読み取れないデータを消去してから、ウォレットをもう一度インポートします',
    'vaultUnavailable.actions.reset.title': 'このウォレットをリセット',
    'vaultUnavailable.actions.reset.description': 'リセットを完了してから、ウォレットをもう一度インポートします',
    'vaultUnavailable.wipeWarning':
        'リカバリーフレーズまたは暗号化済みのバックアップファイルをすぐ使える状態で用意していない場合は、実行しないでください。',
    'vaultUnavailable.wipeConfirm': '確認するには「WIPE」と入力してください',
    'vaultUnavailable.removeDamagedDataRegion': '破損したウォレットデータを削除',
    'vaultUnavailable.removeDamagedDataBody':
        'この端末から破損したウォレットデータを削除し、ウォレットをもう一度インポートできるようにします。ブロックチェーン上のデータは一切変わりません。リカバリーフレーズがなければ、この操作は取り消せません。',
    'vaultUnavailable.removeDamagedDataAction': '破損したデータを削除',
    'vaultUnavailable.removeDamagedDataFailed':
        '破損したウォレットデータを削除できませんでした。もう一度試すか、アプリを再起動して再度お試しください。',
    'vaultUnavailable.clearOldWalletRegion': '以前のウォレットに残っているデータを消去',
    'vaultUnavailable.clearOldWalletBody':
        'この端末に残っている以前のウォレットの記録を消去し、そのリカバリーフレーズからウォレットをもう一度インポートできるようにします。ブロックチェーン上のデータは一切変わりません。データが戻るか先に確認する場合は、「もう一度試す」を使用してください。',
    'vaultUnavailable.clearOldWalletAction': '消去して最初からやり直す',
    'vaultUnavailable.clearOldWalletFailed':
        '以前のウォレットデータを消去できませんでした。もう一度試すか、アプリを再起動して再度お試しください。',

    'vaultUnavailable.incomplete.title': 'このウォレットのデータは不完全です',
    'vaultUnavailable.incomplete.body':
        'この端末に保存されたウォレットの一部が失われているため開けません。また、残ったデータがある状態では新しいウォレットも設定できません。途中で停止したリセットにより、この状態になることがあります。',
    'vaultUnavailable.incomplete.nextStep':
        'このウォレットをリセットしてから、リカバリーフレーズまたは暗号化済みバックアップで復元してください。',
    'vaultUnavailable.incomplete.reset': 'このウォレットをリセット',
    'vaultUnavailable.incomplete.region': 'このウォレットに残っているデータを消去',
    'vaultUnavailable.incomplete.note':
        'この端末に残っているウォレットデータを消去し、リカバリーフレーズまたは暗号化済みバックアップから復元できるようにします。ブロックチェーン上のデータは一切変わりません。',
    'vaultUnavailable.incomplete.failed':
        'このウォレットをリセットできませんでした。もう一度試すか、アプリを再起動して再度お試しください。',
    'encoder.trackerNotReady':
        '使用可能残高を管理するサービスが、まだ最新の状態に追いついていません。この遅れは当方によるもので、お使いのウォレットやアドレスの問題ではありません。署名も送信も行われておらず、何も使われていません。少し待ってから、もう一度お試しください。',
    'encoder.trackerCatchingUp':
        '使用可能残高を管理するサービスが、まだ最新の状態に追いついていません。この遅れは当方によるもので、お使いのウォレットやアドレスの問題ではありません。少し待ってから、もう一度お試しください。',
};

export default messages;
