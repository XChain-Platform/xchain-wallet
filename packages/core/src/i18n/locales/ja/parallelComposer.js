// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'parallelComposer.title': '操作キュー',
    'parallelComposer.summary': '{networks, plural, one {#ネットワーク上の} other {#ネットワーク上の}}{actions, plural, one {#件の操作} other {#件の操作}}',
    'parallelComposer.noRollback': '異なるネットワーク上の操作は1つの単位として決済されません。同時に完了するのは個別のスワップだけです。',
    'parallelComposer.confirmNotice': 'キュー内の各操作は個別に署名、ブロードキャストされます。後の操作が失敗しても、すでに送信された操作は送信済みのままです。',
    'parallelComposer.statusPrefix': 'ステータス',
    'parallelComposer.rowStatusPrefix': '行{row}のステータス',
    'parallelComposer.rowEmpty': '操作はまだありません',
    'parallelComposer.fileLabel': 'ファイルの内容',
    'parallelComposer.fileHelp': 'このFILE操作でバイト列を公開するファイルを選択してください。',
    'parallelComposer.fileHint': '確認または署名する前に、空でないファイルが必要です。',
    'parallelComposer.fileLoading': '{name}を読み込み中…',
    'parallelComposer.fileSelected': '選択済み：{name}',
    'parallelComposer.fileFallbackName': 'ファイル',
    'parallelComposer.fileRequired': '公開する空でないファイルを選択してください。',
    'parallelComposer.fileEmpty': '選択したファイルは空です。空でないファイルを選択してください。',
    'parallelComposer.fileUnreadable': '選択したファイルをウォレットで読み取れませんでした。もう一度選択するか、別のファイルを使用してください。',
    'parallelComposer.fileReading': '選択したファイルの読み込みが完了するまでお待ちください。',
};

export default messages;
