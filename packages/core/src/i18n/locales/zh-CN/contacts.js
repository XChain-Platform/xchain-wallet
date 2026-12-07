// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'contacts.profile.kind.postal': '邮寄地址',
    'contacts.profile.kind.birthday': '生日',
    'contacts.profile.label.mobile': '手机',
    'contacts.profile.label.home': '住宅',
    'contacts.profile.label.work': '工作',
    'contacts.profile.label.shipping': '收货',
    'contacts.profile.label.billing': '账单',
    'contacts.profile.label.other': '其他',
    'contacts.profile.postal.recipient': '收件人',
    'contacts.profile.postal.street': '街道地址',
    'contacts.profile.postal.extended': '公寓、套房或楼层',
    'contacts.profile.postal.locality': '城市',
    'contacts.profile.postal.region': '州或地区',
    'contacts.profile.postal.postalCode': '邮政编码',
    'contacts.profile.postal.country': '国家',
    'contacts.profile.birthday.day': '日',
    'contacts.profile.birthday.month': '月',
    'contacts.profile.birthday.year': '年',
    'contacts.profile.help.website': '输入此联系人的网站地址。',
    'contacts.profile.help.birthdayDay': '选择此联系人出生的日期。',
    'contacts.profile.help.birthdayMonth': '选择此联系人出生的月份。',
    'contacts.profile.help.birthdayYear': '输入此联系人的出生年份，也可以留空。',
    'contacts.profile.help.postalType': '选择此邮寄地址的类别。',
    'contacts.profile.help.postalLine': '输入此联系人邮寄地址的这一部分。',
    'contacts.profile.help.postalCountry': '选择此邮寄地址所在的国家或地区。',
    'contacts.profile.help.valueType': '选择此电话号码或电子邮件地址的类别。',
    'contacts.profile.help.value': '输入此联系人的电话号码或电子邮件地址。',
    'contacts.profile.addField': '添加字段',
    'contacts.profile.addFieldHelp':
        '添加电话号码、电子邮件、邮寄地址、网站或生日。每一项都可再次移除。',
    'contacts.profile.remove':
        '移除{kind, select, phone {电话号码} email {电子邮件} postal {邮寄地址} website {网站} birthday {生日} other {字段}}',
    'contacts.profile.error.phone': '请输入至少含 3 位数字的电话号码。',
    'contacts.profile.error.email': '请输入类似 name@example.com 的电子邮件地址。',
    'contacts.profile.error.website': '请输入以 http:// 或 https:// 开头的网址。',
    'contacts.profile.error.birthday': '请选择实际存在的日期和月份。',
    'contacts.profile.error.postalEmpty': '请至少填写此邮寄地址的一行。',
    'contacts.profile.error.tooLong': '请限制在 {max, number} 个字符以内。',
    'contacts.profile.error.needsDetail': '请添加一个加密货币地址或一项联系信息。',
    'contacts.profile.view.contactInfo': '联系信息',
    'contacts.profile.editLine': '更改姓名、图标、备注和联系信息',
    'contacts.exportCard.action': '导出联系人名片',
    'contacts.exportCard.actionLine': '将此联系人保存为 vCard 文件',
    'contacts.exportCard.title': '导出联系人名片',
    'contacts.exportCard.includeCrypto': '包含加密货币地址',
    'contacts.exportCard.includeCryptoLine': '其他应用会忽略这些地址；此钱包可将其重新读入',
    'contacts.exportCard.notEncrypted':
        '此文件未加密。任何打开它的人都能读取其中的每个字段。',
    'contacts.settings.vcardFile': 'vCard 文件',
    'contacts.settings.csvAddressesOnly':
        'CSV 仅包含姓名和加密货币地址。若要保留电话号码、电子邮件和邮寄地址，请选择 vCard 或 JSON。',
    'contacts.settings.exportRowLine': '导出为 JSON、CSV 或 vCard',
    'contacts.settings.importRowLine': 'JSON、CSV 或 vCard 文件',
    'contacts.import.title': '检查导入内容',
    'contacts.import.summary':
        '{found, plural, one {找到 # 个联系人} other {找到 # 个联系人}}：{added, number} 个新增，{merged, number} 个待合并，{saved, number} 个已保存。',
    'contacts.import.fields':
        '{kept, plural, one {保留 # 个字段} other {保留 # 个字段}}，丢弃 {dropped, number} 个。',
    'contacts.import.status.new': '新增',
    'contacts.import.status.merge': '合并',
    'contacts.import.status.duplicate': '重复',
    'contacts.import.include': '导入此联系人',
    'contacts.import.mergeInto': '合并到 {name}',
    'contacts.import.keepBoth': '两者都保留',
    'contacts.import.addsAddress': '添加加密货币地址',
    'contacts.import.addsFields':
        '添加{count, plural, one { # 个字段} other { # 个字段}}',
    'contacts.import.photos': '联系人照片',
    'contacts.import.photosLine': '保留每位联系人自带的照片',
    'contacts.import.submit': '导入联系人',
    'contacts.import.done':
        '{count, plural, one {已导入 # 个联系人。} other {已导入 # 个联系人。}}',
    'contacts.import.couldNotSave':
        '{count, plural, one {无法保存 # 个联系人。} other {无法保存 # 个联系人。}}',
    'contacts.import.tooMany':
        '此文件包含超过 {max, number} 个联系人。请将其拆分后逐一导入。',
    'contacts.import.noneFound': '此文件中未找到联系人。',
    'contacts.import.refused':
        '{count, plural, one {有 # 张联系人名片无法读取。} other {有 # 张联系人名片无法读取。}}',
    'contacts.import.unreadable': '无法读取此联系人。',
    'contacts.picker.open': '从手机通讯录中选择',
};

export default messages;
