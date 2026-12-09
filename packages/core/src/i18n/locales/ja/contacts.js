// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'contacts.profile.kind.postal': '郵便住所',
    'contacts.profile.kind.birthday': '誕生日',
    'contacts.profile.label.mobile': '携帯',
    'contacts.profile.label.home': '自宅',
    'contacts.profile.label.work': '勤務先',
    'contacts.profile.label.shipping': '配送先',
    'contacts.profile.label.billing': '請求先',
    'contacts.profile.label.other': 'その他',
    'contacts.profile.postal.recipient': '宛名',
    'contacts.profile.postal.street': '番地・通り',
    'contacts.profile.postal.extended': '建物名、部屋番号、または階',
    'contacts.profile.postal.locality': '市区町村',
    'contacts.profile.postal.region': '都道府県・地域',
    'contacts.profile.postal.postalCode': '郵便番号',
    'contacts.profile.postal.country': '国',
    'contacts.profile.birthday.day': '日',
    'contacts.profile.birthday.month': '月',
    'contacts.profile.birthday.year': '年',
    'contacts.profile.help.website': 'この連絡先のウェブサイトアドレスを入力してください。',
    'contacts.profile.help.birthdayDay': 'この連絡先が生まれた日を選択してください。',
    'contacts.profile.help.birthdayMonth': 'この連絡先が生まれた月を選択してください。',
    'contacts.profile.help.birthdayYear': 'この連絡先が生まれた年を入力するか、空欄のままにしてください。',
    'contacts.profile.help.postalType': 'この郵便住所の分類を選択してください。',
    'contacts.profile.help.postalLine': 'この連絡先の郵便住所の該当部分を入力してください。',
    'contacts.profile.help.postalCountry': 'この郵便住所の国を選択してください。',
    'contacts.profile.help.valueType': 'この電話番号またはメールアドレスの分類を選択してください。',
    'contacts.profile.help.value': 'この連絡先の電話番号またはメールアドレスを入力してください。',
    'contacts.profile.addField': '項目を追加',
    'contacts.profile.addFieldHelp':
        '電話番号、メールアドレス、郵便住所、ウェブサイト、または誕生日を追加します。追加した項目はそれぞれ削除できます。',
    'contacts.profile.remove':
        '{kind, select, phone {電話番号} email {メールアドレス} postal {郵便住所} website {ウェブサイト} birthday {誕生日} other {項目}}を削除',
    'contacts.profile.error.phone': '3桁以上の数字を含む電話番号を入力してください。',
    'contacts.profile.error.email':
        'name@example.comのようなメールアドレスを入力してください。',
    'contacts.profile.error.website':
        'http:// または https:// で始まるウェブアドレスを入力してください。',
    'contacts.profile.error.birthday': '実在する日付の月と日を選択してください。',
    'contacts.profile.error.postalEmpty': 'この郵便住所を1行以上入力してください。',
    'contacts.profile.error.tooLong': '{max, number}文字以内にしてください。',
    'contacts.profile.error.needsDetail': '暗号資産アドレスまたは連絡先情報を追加してください。',
    'contacts.profile.view.contactInfo': '連絡先情報',
    'contacts.profile.editLine': '名前、アイコン、メモ、連絡先情報を変更',
    'contacts.exportCard.action': '連絡先カードをエクスポート',
    'contacts.exportCard.actionLine': 'この連絡先をvCardファイルとして保存',
    'contacts.exportCard.title': '連絡先カードをエクスポート',
    'contacts.exportCard.includeCrypto': '暗号資産アドレスを含める',
    'contacts.exportCard.includeCryptoLine':
        'ほかのアプリでは無視されますが、このウォレットでは再び読み込めます',
    'contacts.exportCard.notEncrypted':
        'このファイルは暗号化されていません。開いた人は、すべての項目を読み取れます。',
    'contacts.settings.vcardFile': 'vCardファイル',
    'contacts.settings.csvAddressesOnly':
        'CSVには名前と暗号資産アドレスだけが保存されます。電話番号、メールアドレス、郵便住所を保持するには、vCardまたはJSONを選択してください。',
    'contacts.settings.exportRowLine': 'JSON、CSV、またはvCard形式',
    'contacts.settings.importRowLine': 'JSON、CSV、またはvCardファイル',
    'contacts.import.title': 'インポート内容を確認',
    'contacts.import.summary':
        '{found, plural, one {#件の連絡先} other {#件の連絡先}}が見つかりました: 新規{added, number}件、統合予定{merged, number}件、保存済み{saved, number}件。',
    'contacts.import.fields':
        '{kept, plural, one {#件の項目} other {#件の項目}}を保持し、{dropped, number}件を除外しました。',
    'contacts.import.status.new': '新規',
    'contacts.import.status.merge': '統合',
    'contacts.import.status.duplicate': '重複',
    'contacts.import.include': 'この連絡先をインポート',
    'contacts.import.mergeInto': '{name}の連絡先に統合',
    'contacts.import.keepBoth': '両方を保存',
    'contacts.import.addsAddress': '暗号資産アドレスを追加',
    'contacts.import.addsFields':
        '{count, plural, one {#件の項目を追加} other {#件の項目を追加}}',
    'contacts.import.photos': '連絡先の写真',
    'contacts.import.photosLine': '各連絡先に含まれる写真を保持',
    'contacts.import.submit': '連絡先をインポート',
    'contacts.import.done':
        '{count, plural, one {#件の連絡先} other {#件の連絡先}}をインポートしました。',
    'contacts.import.couldNotSave':
        '{count, plural, one {#件の連絡先} other {#件の連絡先}}を保存できませんでした。',
    'contacts.import.tooMany':
        'このファイルには{max, number}件を超える連絡先が含まれています。分割して、それぞれをインポートしてください。',
    'contacts.import.noneFound': 'このファイルに連絡先が見つかりませんでした。',
    'contacts.import.refused':
        '{count, plural, one {#件の連絡先カード} other {#件の連絡先カード}}を読み取れませんでした。',
    'contacts.import.unreadable': 'この連絡先を読み取れませんでした。',
    'contacts.picker.open': '端末の連絡先から選択',
};

export default messages;
