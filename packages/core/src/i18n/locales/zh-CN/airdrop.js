// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'airdrop.reviewAirdrop': '检查空投',
    'airdrop.title.reviewTokenList': '检查代币列表',
    'airdrop.title.reviewAddressList': '检查地址列表',
    'airdrop.title.waitingForIndex': '正在等待列表编入索引',
    'airdrop.title.complete': '空投完成',
    'airdrop.title.compose': '空投代币',
    'airdrop.picker.selectToken': '选择代币',
    'airdrop.picker.addToken': '添加代币',
    'airdrop.picker.chooseList': '选择列表',
    'airdrop.summary.existingList': '现有列表',
    'airdrop.summary.holders': '{count} 个{count, plural, one {代币} other {代币}}的持有者',
    'airdrop.summary.addresses': '{count} {count, plural, one {个地址} other {个地址}}',
    'airdrop.summary.each': '每个地址 {amount} {tick}',
    'airdrop.action.reviewRecipients': '检查接收方',
    'airdrop.otherChain.paidNotice': '批准前请确认：此列表中有 {count, plural, one {# 个地址} other {# 个地址}}{count, plural, one {属于} other {属于}}另一个币网络。网络仍会向{count, plural, one {该地址} other {这些地址}}记入空投，并向你收取{count, plural, one {该地址} other {这些地址}}的相应费用。',
    'airdrop.from.networkHelp': '记录空投的链。发送地址、代币、接收方和费用都在此网络上。',
    'airdrop.from.addressHelp': '发送空投的地址。该地址必须持有代币，并支付费用。',
    'airdrop.section.airdrop': '空投',
    'airdrop.file.label': '接收方文件（CSV 或 TXT）',
    'airdrop.file.help': '包含地址的 CSV 或文本文件，每行一个地址，或用逗号分隔。文件中的地址会填入上方的接收方框，您可以在发布前检查。',
    'airdrop.file.inputLabel': '上传地址 CSV',
    'airdrop.ticksFile.label': '代币文件（CSV 或 TXT）',
    'airdrop.ticksFile.help': '包含代币代码的 CSV 或文本文件，每行一个。文件中的代币会填入上方的代币框，您可以在发布前检查。',
    'airdrop.ticksFile.inputLabel': '上传代币 CSV',
    'airdrop.ticksFile.badLines': '{count} {count, plural, one {行不是有效的代币名称：} other {行不是有效的代币名称：}}',
    'airdrop.ticksFile.badLine': '第 {line} 行：',
};

export default messages;
