// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'gatedPublish.title': 'アクセス制限付きコンテンツ · {tick}',
    'gatedPublish.watcherSavedKey':
        'パックの鍵はこのウォレットに保存されています。このウォレットの署名に使うスマートフォンでトランザクションに署名し、ネットワークへ送信できるウォレットからブロードキャストしてください。',
    'gatedPublish.queuedWhat': 'アクセス制限付きファイルの公開',
    'gatedPublish.success': '暗号化ファイルを公開しました',
    'gatedPublish.transaction': 'トランザクション:',
    'gatedPublish.packKeyHash': 'パック鍵のハッシュ:',
    'gatedPublish.successHint.beforeToken':
        '復号鍵はこのウォレットに保存され、自分のアドレス用に暗号化されてオンチェーンにも記録されています。通常の送信で',
    'gatedPublish.successHint.afterToken':
        'を受け取った人には、鍵も自動的に渡ります。一緒にロックを解除するファイルを増やすには、再度公開してこのパックを選択してください。',
    'gatedPublish.pack.new': '新しいパック（新しい鍵）',
    'gatedPublish.previewAlt': '{file}のプレビュー',
    'gatedPublish.fileMetadata': '{name} · {bytes} · {type}',
    'gatedPublish.pack': 'パック',
    'gatedPublish.unlockThreshold': 'ロック解除の最低保有量',
    'gatedPublish.permanentHint':
        '永久に残ります。暗号化されたデータはオンチェーンに永久保存され、後からアクセス制限を削除することはできません。できるのは鍵の再共有だけです。1件のトランザクションでファイルを公開し、復旧用の鍵のコピーも記録するため、鍵が存在しない時間はありません。',
    'gatedPublish.watcherHint':
        'このウォレットの署名は別のスマートフォンで行います。ここでは、そのスマートフォン用にトランザクションを準備します。どちらの場合もパックの鍵はこのウォレットに残ります。',
    'gatedPublish.gatedContent': 'アクセス制限付きコンテンツ',
    'gatedPublish.fromHelp':
        'このトークンの現在の所有者だけが、アクセス制限付きファイルを公開できます。',
    'gatedPublish.tokens.noneTitle': '所有しているトークンがありません',
    'gatedPublish.tokens.noneBody':
        '保有者向けのアクセス制限付きファイルを公開できるのは、あなたが所有するトークンだけです。',
    'gatedPublish.tokens.lookupFailed':
        '所有しているトークンをすべて検索できません。現在のアクセス用トークンは引き続き利用できます。',
    'gatedPublish.tokens.lookupPartial':
        '一部のトークンの所有権を確認できませんでした。トークン一覧が不完全な可能性があります。',
    'gatedPublish.formHint.beforeToken': '次のトークン',
    'gatedPublish.formHint.afterToken':
        'の保有者だけが読めるファイルを公開します。ファイルはネットワークへ送られる前に暗号化されます。トークンを通常どおり送信するたび、鍵も自動的に引き継がれます。',
    'gatedPublish.fileLimit': 'ファイル（最大{bytes}）',
    'gatedPublish.fileToPublish': '公開するファイル',
    'gatedPublish.titleField': 'タイトル',
    'gatedPublish.titleHelp':
        '暗号化ファイルとともにトークン保有者へ表示する、任意のタイトルを追加します。',
    'gatedPublish.noThreshold': '最低保有量なし',
    'gatedPublish.thresholdHint':
        '送信後にロック解除鍵を受け取るには、保有者が少なくともこの数量の{tick}を保有している必要があります。これは初回アクセスを制限するもので、コピーを防止するものではありません。一度でも鍵を受け取った人は、その後の保有量が減っても鍵を保持します。',
    'gatedPublish.pack.add': 'パックに追加',
    'gatedPublish.pack.unlockTogether': '（このパック内のファイルは一緒にロック解除されます）',
    'gatedPublish.pack.loading': '再利用できるパックを読み込んでいます…',
    'gatedPublish.pack.empty':
        '同じパックで公開されたファイルは1つの鍵を共有し、一緒にロック解除されます。',
    'gatedPublish.noAddress': 'このウォレットには、このネットワーク上で{tick}向けに公開できるアドレスがありません。',
    'gatedPublish.sectionFile': 'ファイル',
    'gatedPublish.sectionAccess': 'アクセス',
    'gatedPublish.confirmNotice':
        '暗号化されたファイルはブロックチェーン上に永久に残り、{tick}保有者だけがロックを解除できます。',
    'gatedPublish.tokenHelp':
        'その保有者がこのファイルのロックを解除できるトークンです。あなたが所有するトークンだけが表示されます。',
    'gatedPublish.tokens.pickToken': 'その保有者がこのファイルのロックを解除できるトークンを選択してください。',
    'gatedPublish.tokens.noneSummary': 'アクセス制限付き',
    'gatedPublish.tokens.lookingUp': '所有しているトークンを検索しています…',
    'gatedPublish.tokens.lookupUnavailable': 'このウォレットでは、アクセス制限付き公開に使うトークンを検索できません。',
    'gatedPublish.tokens.lookupFailedNoToken':
        'アクセス制限付き公開に使うトークンを検索できませんでした。接続を確認して、この画面を開き直してください。',
    'gatedPublish.tokens.noneToGate':
        'アクセス制限付きファイルを公開できるのはトークンの所有者だけです。まずトークンを作成してから、保有者向けコンテンツを公開してください。',
    'gatedPublish.formHint.noToken':
        '選択したトークンの保有者だけが読めるファイルを公開します。ファイルはネットワークへ送られる前に暗号化されます。トークンを通常どおり送信するたび、鍵も自動的に引き継がれます。',
    'gatedPublish.carriedTooLarge':
        'このファイルのサイズは{bytes}です。このタイトルとメモを付ける場合、暗号化ファイルの上限は{max}です。より小さいファイルを選ぶか、公開ファイルとして公開してください。',
    'gatedPublish.networkHelp': 'ファイルを公開するネットワークです。トークンによるアクセス制限付きファイルは、そのトークンのネットワークに公開されます。',
    'gatedPublish.multipartFallback': '分割アップロードを続行できませんでした。',
    'gatedPublish.multipartFailure.fileBytesAmbiguous':
        'アップロードでファイルを2種類の形式で受け取りました。ファイルを選び直してください。',
    'gatedPublish.multipartFailure.fileRawDataTooLarge':
        'このファイルは大きすぎるため、1件のトランザクションでは送信できません。',
    'gatedPublish.multipartFailure.fileSourceAmbiguous':
        'アップロードで2つのファイル取得元を受け取りました。ファイルを選び直してください。',
    'gatedPublish.multipartFailure.fileRefResolverMissing':
        'このウォレットでは、選択したファイルを分割アップロード用に開けません。',
    'gatedPublish.multipartFailure.fileRefMissing':
        '選択したファイルは利用できなくなりました。選び直してください。',
    'gatedPublish.multipartFailure.fileMultipartSizesInvalid':
        'このネットワークでは分割アップロードのサイズを見積もれません。',
    'gatedPublish.multipartFailure.fileUploadNotFound':
        'このアップロードは保存されていません。',
    'gatedPublish.multipartFailure.fileUploadWalletMismatch':
        'このアップロードを開始したウォレットに切り替えてください。',
    'gatedPublish.multipartFailure.gateIvInvalid':
        '暗号化ファイルを準備できませんでした。ファイルを選び直してください。',
    'gatedPublish.multipartFailure.gatedBytesTooLarge':
        'この暗号化ファイルは分割アップロードには大きすぎます。',
    'gatedPublish.multipartFailure.originalBytesTooLarge':
        'このファイルは分割アップロードには大きすぎます。',
    'gatedPublish.multipartFailure.tooManyParts':
        'このファイルのアップロードには、分割数が多くなりすぎます。',
    'gatedPublish.multipartFailure.emptyFile':
        '空でないファイルを選択してください。',
    'gatedPublish.multipartFailure.storedBytesTooLarge':
        '準備したファイルは分割アップロードには大きすぎます。',
    'gatedPublish.multipartFailure.partSourceReadInvalid':
        '選択したファイルを読み取れませんでした。選び直してください。',
    'gatedPublish.multipartFailure.streamGatedUnsupported':
        'この暗号化ファイルでは、選択したアップロード方法を使用できません。',
    'gatedPublish.multipartFailure.deflateFailed':
        'アップロード用にファイルを圧縮できませんでした。',
    'gatedPublish.multipartFailure.partDigestChanged':
        'アップロード中に選択したファイルが変更されました。選び直してください。',
};

export default messages;
