// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'execute.review.title': 'コントラクト呼び出しを確認',
    'execute.loadingAddresses': 'アドレスを読み込んでいます…',
    'execute.success': 'メソッド呼び出しをブロードキャストしました。',
    'execute.contract': 'コントラクト',
    'execute.contractName': 'コントラクト名',
    'execute.title': 'コントラクトを実行',
    'execute.contractHelp': 'メソッドを呼び出すコントラクトです。一覧アイコンから別のコントラクトを選択できます。',
    'execute.pickContract': '別のコントラクトを選択',
    'execute.deposit': 'デポジット',
    'execute.tokenLabel': 'トークン',
    'execute.method': 'メソッド',
    'execute.params': '引数',
    'execute.protocolFee': 'プロトコル手数料',
    'execute.tokenToDeposit': 'デポジットするトークン',
    'execute.callContract': 'コントラクトを呼び出す',
    'execute.caller': '送信元',
    'execute.callerHelp': 'コントラクトを呼び出し、ネットワーク手数料と呼び出し手数料を支払い、署名するアドレスです。',
    'execute.methodHelp': 'コントラクトで宣言されているメソッドから、呼び出すものを選びます。',
    'execute.paramHelp': 'メソッドに渡す{name}引数です。型は{type}です。',
    'execute.methodsLoading': 'コントラクトのメソッドを読み込んでいます…',
    'execute.methodsLoadFailed': 'このコントラクトのメソッドを読み込めませんでした。接続を確認して、もう一度お試しください。',
    'execute.noMethods': 'このコントラクトには呼び出せるメソッドが宣言されていません。',
    'execute.chooseMethod': 'メソッドを選択してください。',
    'execute.linkUnknownMethod': 'このリンクはメソッド{method}を指定していますが、このコントラクトでは宣言されていません。一覧からメソッドを選択してください。',
    'execute.linkTooManyArgs': 'このリンクには、{method}が受け取る数（{count}個）を超える引数が渡されています。一覧からメソッドを選択してください。',
    'execute.noDeposit': 'デポジットなし',
    'execute.depositTokenHelp':
        'メソッドが実行される前に、同じトランザクションでコントラクトへ送る任意のトークンです。デポジットなしでメソッドを呼び出す場合は空欄にします。',
    'execute.depositAmount': 'デポジット数量',
    'execute.depositHint':
        '呼び出し前に、同じトランザクションでコントラクト#{contract}へ送信されます。デポジットできるのは{chain}上のトークンだけです。',
    'execute.balanceAvailable': '利用可能: {amount} {tick}',
    'execute.removeDeposit': 'デポジットを削除',
    'execute.depositStaysIfCallFails': "呼び出しが失敗しても、デポジットは実行され、コントラクトに残ります。",
    'execute.depositWithCallUnavailable': "このネットワークでは、コントラクト呼び出しと一緒にデポジットを送ることはできません。ここでプロトコル手数料を支払う方法は{coin}だけで、その方法で支払う呼び出しは単独で送信した場合にのみ全量のガスを得られるためです。署名も送信も行われていません。2つのトランザクションに分けて送信してください。デポジットを削除し、先にこのコントラクトの「デポジット」操作を使ってから、デポジットなしでメソッドを呼び出してください。",
    'execute.networkHelp': 'コントラクトが動作するネットワークです。呼び出すコントラクトによって決まります。',
};

export default messages;
