// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'flows.broadcastQueue.unavailable': '保留中の送信を確認できませんでした。何も署名されていません。もう一度お試しください。',
    'flows.changeWait.waiting': '前回のトランザクションのおつりを待っています。通常は1分もかかりません。',
    'flows.changeWait.notReady': '前回のトランザクションは送信されましたが、そのおつりはまだ使用できません。1分ほど待ってから、もう一度お試しください。何も署名または送信されていません。',
    'flows.coinsSetAside.all': 'このアドレスのコインはすべて、未完了の一括送信のために確保されています。「一括送信」を開いて完了または終了してから、もう一度お試しください。',
    'flows.coinsSetAside.chosen': 'このトランザクションに必要なコインは、未完了の一括送信のために確保されています。別のコインを選ぶか、「一括送信」を開いて完了または終了してください。',
    'flows.coinsSetAside.rest': 'このアドレスで使えるコインだけでは足りません。残りのコインは未完了の一括送信のために確保されています。「一括送信」を開いて完了または終了してから、もう一度お試しください。',
    'flows.coinsInUpload.all': 'このアドレスのコインはすべて、未完了のアップロードのために確保されています。「ファイルを公開」を開いて「続行」または「破棄」を選んでから、もう一度お試しください。',
    'flows.coinsInUpload.chosen': 'このトランザクションに必要なコインは、未完了のアップロードのために確保されています。最初からやり直して別のコインを使うか、「ファイルを公開」を開いて「続行」または「破棄」を選んでください。',
    'flows.coinsInUpload.rest': 'このアドレスで使えるコインだけでは足りません。残りのコインは未完了のアップロードのために確保されています。「ファイルを公開」を開いて「続行」または「破棄」を選んでから、もう一度お試しください。',
    'flows.nameSale.alreadyListed': '{tick}はこのウォレットからすでに売りに出されています。',
    'flows.dispenserAddress.self':
        '送信元アドレスそのものなので、常に自身のディスペンサーを設置できます。',
    'flows.dispenserAddress.preference':
        '許可されています。このアドレスは、誰でもディスペンサーを開設できる設定です。',
    'flows.dispenserAddress.fresh':
        '許可されています。このアドレスにはオンチェーン履歴がないため、誰でも最初のディスペンサーを開設できます。',
    'flows.dispenserAddress.origin':
        '許可されています。あなたの送信元アドレスは以前ここでディスペンサーを開設したため、もう一度開設できます。',
    'flows.dispenserAddress.ownerOnly': 'このアドレスでは、所有者だけがディスペンサーを開設できます。',
    'flows.dispenserAddress.unknown':
        'このアドレスがディスペンサーを受け入れるか確認できませんでした。可否はネットワークが判断します。拒否された場合、ネットワーク手数料は戻りません。',

    'flows.pairPartner.unavailableHelp':
        'ペアリングは、別のスマートフォンと組み合わせて設定したウォレットでのみ利用できます。まずこのスマートフォンの役割を選び、次にもう一方のスマートフォンとペアリングしてください。',
    'flows.pairPartner.pairSigner': '署名用スマートフォンをペアリング',
    'flows.pairPartner.pairWatcher': 'もう一方のスマートフォンをペアリング',
    'flows.pairPartner.watcherHelp':
        'このウォレットはコインを表示し、未署名のトランザクションを作成します。同じリカバリーフレーズを保持し、オフラインで署名するもう一方のスマートフォンとペアリングしてください。',
    'flows.pairPartner.signerHelp':
        'このウォレットはトランザクションにオフラインで署名します。同じリカバリーフレーズを保持し、コインを表示するもう一方のスマートフォンとペアリングしてください。',
    'flows.pairPartner.modeMismatch':
        '両方のスマートフォンが同じ役割に設定されています。一方が署名し、もう一方がトランザクションを作成する必要があるため、どちらかを別の役割で設定し直してください。',
    'flows.pairPartner.noSharedChains':
        '2つのウォレットに共通のネットワークがないため、比較できません。両方のウォレットで少なくとも1つの同じネットワークを有効にして、もう一度お試しください。',
    'flows.pairPartner.seedMismatch':
        'この2つのウォレットは異なるリカバリーフレーズから作成されています（{chains}が一致しません）。両方を同じフレーズから復元し、もう一度ペアリングしてください。',
    'flows.pairPartner.paired':
        'ペアリングしました。両方のウォレットは同じリカバリーフレーズから作成され、{count, plural, one {#個のネットワーク} other {#個のネットワーク}}が一致しています。',

    'flows.protocolFee.freeLabel': 'このアクションにプロトコル手数料はかかりません',
    'flows.protocolFee.freeHint':
        'かかるのはネットワーク手数料だけで、追加の支払いはありません。',
    'flows.protocolFee.forfeit': '手数料はオンチェーンで送信され、ネットワークがこのトランザクションを拒否しても返金されません。',
    'flows.protocolFee.conditionalForfeit':
        'このアクションに手数料がかかる場合、その手数料はオンチェーンで送信され、ネットワークがこのトランザクションを拒否しても返金されません。',
    'flows.protocolFee.amount': 'このアクションのプロトコル手数料は{amount} XCHAINです。',
    'flows.protocolFee.paidIn': 'プロトコル手数料は{ticker}で支払います',
    'flows.protocolFee.paidInPlural': 'プロトコル手数料は{ticker}で支払います',
    'flows.protocolFee.onlyWay':
        'このネットワークでは、プロトコル手数料を支払えるのは{ticker}だけです。',
    'flows.protocolFee.coinOnScreen': 'この画面ではプロトコル手数料を{ticker}で支払います。',
    'flows.protocolFee.unverifiedNotice':
        '金額は確定していますが、ネットワークはコントラクトのアクションを事前に確認しないため、受け入れられるかを前もって判断できません。拒否された場合も手数料は消費されます。',
    'flows.protocolFee.unverifiedNoticeInParts': 'ネットワークはコントラクトのアクションを事前に確認しないため、受け入れられるかを前もって判断できません。拒否された場合も手数料は消費されます。',
    'flows.protocolFee.toggleLabel': 'プロトコル手数料を{ticker}で支払う',
    'flows.protocolFee.toggleHelp': 'このアクションのプロトコル手数料を、同じトランザクションで送る{ticker}残高とXCHAIN残高のどちらから支払うか選びます。',
    'flows.feesCard.calculating': '計算中',
    'flows.feesCard.free': '無料',
    'flows.feesCard.pricedAtReview': '確認時に算出',
    'flows.feesCard.total': '合計',
    'flows.feesCard.title': '速度と手数料',
    'flows.feesCard.networkFeeHelpLabel': 'ネットワーク手数料の説明',
    'flows.feesCard.networkFeeHelp':
        'このトランザクションを承認するマイナーへ支払われます。速度を上げるほど支払額が増え、早く承認されます。',
    'flows.feesCard.protocolFeeLoading': 'プロトコル手数料を読み込んでいます',
    'flows.feesCard.protocolAtReview': '確認時のプロトコル手数料',

    'flows.rbf.unsupportedBuild': 'このビルドは手数料の差し替えに対応していません。',
    'flows.rbf.noEntry': '差し替える項目がありません。',
    'flows.rbf.noHash': 'この項目にはトランザクションハッシュがありません。',
    'flows.rbf.alreadyConfirmed': 'すでに承認されています。',
    'flows.rbf.notAllowed': 'このトランザクションでは手数料の差し替えが許可されていません。',
    'flows.rbf.nothingToUndo': '取り消せるものがありません。',
    'flows.rbf.cancelConfirmed': '取り消しはすでに承認されています。',

    'flows.signRisk.alwaysConfirm':
        'ハードウェア署名では常に明示的な照合確認を求めるよう、ウォレットが設定されています。',
    'flows.signRisk.multisig':
        'マルチシグへの署名参加は、明示的に照合してください。共同署名者はこの署名を信頼します。',
    'flows.signRisk.firstRecipient':
        '初めての受取人です。端末に表示されたアドレスがここに表示されているものと一致するか確認してください。',
    'flows.signRisk.largeAmount':
        '高額です（{amount} サトシ）。端末上でパスとアドレスの両方を確認してください。',

    'flows.pasteIntegrity.changed': '貼り付けてから再読み込みするまでに、クリップボードの内容が変わりました。',

    'flows.submit.nothingSigned': '何も署名されていません。',
    'flows.coinpay.paymentInFlight':
        'この約定への支払いはすでに送信中です。何も送信されませんでした。もう一度支払うと、コインが二重に送信されます。以前の支払いは履歴で確認してください。',
};

export default messages;
