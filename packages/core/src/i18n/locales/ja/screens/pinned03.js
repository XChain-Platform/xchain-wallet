// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned03.cannotEditOutsideOwner': 'リスト #{oldIndex} は、このウォレットにないアドレス {owner} が所有しています。このウォレットでは編集できません。',
    'screen.pinned03.cannotShareOutsideOwner': 'このリストは、このウォレットにないアドレスが所有しているため共有できません。',
    'screen.pinned03.editPublished': '編集を公開しました',
    'screen.pinned03.forkCopyHelp': '1 行に 1 つの{itemKindState, select, list {参照元リストのインデックス} token {トークン} other {アドレス}}を入力してください。リスト #{oldIndex} を所有していないため、フォークはこれらのメンバーから成る新しいリストとなり、送信元アドレスが所有します。リスト #{oldIndex} 自体は変更されません。{addressNotice, select, yes {追加したアドレスはフォークの公開後、新しいリストを作成した場合と同様に、永続的な公開オンチェーンデータになります。} other {}}',
    'screen.pinned03.items': '項目',
    'screen.pinned03.invalidMemoCharacters': 'メモに | または ; を含めることはできません。',
    'screen.pinned03.loading': '読み込んでいます…',
    'screen.pinned03.notActiveNetwork': '現在のネットワークに属していません。',
    'screen.pinned03.notOnList': 'リスト #{oldIndex} にないため削除できません: {items}。',
    'screen.pinned03.notSelectedNetwork': '選択したネットワークに属していません。',
    'screen.pinned03.publishEdit': '編集を公開',
    'screen.pinned03.reconcileBlocked': '公開済みリストには、送信していないアドレスが {count, plural, one {1 件} other {# 件}}含まれています: {addresses}。このエアドロップは{count, plural, one {そのアドレス} other {それらのアドレス}}にも支払うため、署名をブロックしました。新しいエアドロップで修正済みリストを公開するか、「既存のリスト」で確認済みのリストを選択してください。',
    'screen.pinned03.removalUnsupported': 'このリストは、現在のネットワークのルールでは削除できない形式でそのアドレスを保存しています。今署名すると、リストは変わらないまま手数料がかかります。',
    'screen.pinned03.repointInactiveWarning': 'リスト #{oldIndex} は、各参照元を手動で付け替えるまで、参照されているすべての場所で有効なままです。ウォレットでは完了を確認できないため、次の操作にかかわらずこの警告が表示されます。',
    'screen.pinned03.repointUnknownWarning': 'このネットワークでリスト編集の解決が有効でない限り、リスト #{oldIndex} は、各参照元を手動で付け替えるまで、参照されているすべての場所で有効なままです。',
    'screen.pinned03.reviewListEdit': 'リスト編集を確認',
    'screen.pinned03.reviewRemove': '削除を確認',
    'screen.pinned03.semicolonNotAllowed': '; を含めることはできません。',
    'screen.pinned03.shareOutsideOwner': '現在の所有者 {owner} は、このウォレット内のアドレスではありません。別のアドレスが署名した共有はネットワークに拒否されるため、このウォレットでは共有できません。',
    'screen.pinned03.singleHyphenNotAllowed': '- だけを指定することはできません。',
    'screen.pinned03.transferOutsideOwner': '現在の所有者 {owner} は、このウォレット内のアドレスではありません。別のアドレスが署名した移転はネットワークに拒否されるため、このウォレットでは移転できません。',
    'screen.pinned03.unionListCannotCount': 'ほかのリストを組み合わせているため、このウォレットでは件数を数えられません。',
    'screen.pinned03.unionListUnsupported': 'このリストはほかのリストを組み合わせているため、このウォレットでは受取人の数を数えられません。通常のアドレスリストまたはトークンリストを選択してください。',
    'screen.pinned03.waitingForFork': 'フォークのインデックス作成を待機中',
};

export default messages;
