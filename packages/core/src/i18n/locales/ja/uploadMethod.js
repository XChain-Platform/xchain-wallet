// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'uploadMethod.label': 'アップロード方法',
    'uploadMethod.help': 'ファイルをチェーンへ届ける方法です。Taprootアップロードでは、コミットトランザクションとリビールトランザクションを使い、ファイル全体を1つのTaproot入力に書き込むため、費用が最も安くなります。「標準」は従来の方式です。小さいファイルは1つのデータ出力に載せ、大きいファイルはスクリプト出力に分割して2つ目のトランザクションで公開します。',
    'uploadMethod.taproot': 'Taprootアップロード',
    'uploadMethod.taprootDescription': '1回のコミット後、ファイル全体を載せたリビールを実行します。',
    'uploadMethod.standard': '標準',
    'uploadMethod.standardDescription': '従来の方式: ファイルを小さなスクリプト出力に分割します。',
    'uploadMethod.cheapest': '最安',
    'uploadMethod.fee': 'ネットワーク手数料の概算: {amount} {ticker}',
    'uploadMethod.feeAfterFile': 'ファイルを選ぶと表示されます',
    'uploadMethod.multipartPending': '分割方法と手数料を計算しています。',
    'uploadMethod.reason.hardware': 'ハードウェアウォレットはまだリビールトランザクションに署名できません。',
    'uploadMethod.reason.watcher': '別のスマートフォンで署名する場合は利用できません。そのスマートフォンではリビールに署名できません。',
    'uploadMethod.reason.watchOnly': 'ウォッチ専用アドレスではリビールトランザクションに署名できません。',
    'uploadMethod.reason.signer': 'この送信元アドレスではリビールトランザクションに署名できません。',
    'uploadMethod.reason.litecoinPending': 'ウォレットでTaprootアドレスが有効になるまで、Litecoinでは利用できません。',
    'uploadMethod.reason.noTaproot': 'DogecoinにはTaprootがありません。',
    'uploadMethod.reason.chain': 'このネットワークにはTaprootがありません。',
    'uploadMethod.reason.tooLarge': 'このファイルは大きすぎます。「標準」では最大{cap}まで扱えます。',
    'uploadMethod.reason.tooLargeFor': 'この方法には大きすぎます。最大{cap}まで扱えます。',
    'uploadMethod.review.fee': 'アップロード手数料の見積もり',
    'uploadMethod.review.multipartMethod': '{method}、{summary}',
    'uploadMethod.confirmLine': 'アップロード方法: {method}。',
};

export default messages;
