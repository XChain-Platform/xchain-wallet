// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'scan.scannerAlt': 'QRコードをスキャン',
    'scan.routing': 'スキャンしました。移動しています…',
    'scan.pasteLabel': 'または、ここに貼り付けます',
    'scan.pastePlaceholder': 'xchain:… / bitcoin:… / アドレス / トランザクションコード',
    'scan.classifyPaste': '貼り付けたテキストを使用',
    'scan.error.pasteEmpty': '先に何かを貼り付けてください。',
    'scan.error.unknownXchainIntent': 'このXChainリンクには対応していません。リンクを確認して、もう一度お試しください。',
    'scan.error.paymentRequest': 'この支払いリクエストは、対応しているネットワークまたは有効なアドレスと一致しません。リクエストを確認してもう一度スキャンするか、代わりにアドレスを貼り付けてください。',
    'scan.error.wif': 'これは秘密鍵です。「ウォレットをインポート」を開いて「秘密鍵」を選び、そこでスキャンしてください。',
    'scan.error.mnemonic': 'これはシードフレーズです。「ウォレットをインポート」を開いて「シードフレーズ」を選び、そこでスキャンしてください。',
    'scan.error.xcwChunk': '複数フレームのQRコードの{total}個中{n}個目をスキャンしました。このコードを求めた画面を開き、すべてのフレームをそこで読み取ってください。',
    'scan.error.transactionHex': 'これは署名済みトランザクションです。「トランザクションをブロードキャスト」を開き、そこでスキャンまたは貼り付けてください。',
    'scan.error.backupPointer': 'これは暗号化バックアップのコードです。コードが指すバックアップファイルを保存してから、「ウォレットをインポート」を開き、「バックアップ」を選んでそのファイルを選択してください。',
    'scan.error.pairingCode': 'これはウォレットのペアリングコードです。「設定」、「詳細設定」、「別のスマートフォンを署名者として使用」の順に開き、そこでスキャンしてください。',
    'scan.error.unknown': 'このQRコードには、ウォレットで扱えないテキストが含まれています。対応している支払いコードまたはトランザクションコードをスキャンするか、下に貼り付けてください。',
};

export default messages;
