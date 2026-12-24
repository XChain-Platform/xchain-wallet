// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned03.cannotEditOutsideOwner': '列表 #{oldIndex} 归 {owner} 所有，该地址不在此钱包中。此钱包无法编辑该列表。',
    'screen.pinned03.cannotShareOutsideOwner': '此列表归不在本钱包中的地址所有，因此本钱包无法共享该列表。',
    'screen.pinned03.editPublished': '编辑已发布',
    'screen.pinned03.forkCopyHelp': '每行输入一个{itemKindState, select, list {源列表索引} token {代币} other {地址}}。你不拥有列表 #{oldIndex}，因此分叉将创建一个由这些成员组成并归“付款地址”所有的新列表；列表 #{oldIndex} 本身不会改变。{addressNotice, select, yes {分叉发布后，新增地址会成为链上永久公开数据，这与创建新列表相同。} other {}}',
    'screen.pinned03.items': '项目',
    'screen.pinned03.invalidMemoCharacters': '备注不能包含 | 或 ; 字符。',
    'screen.pinned03.loading': '正在加载…',
    'screen.pinned03.notActiveNetwork': '不属于当前网络。',
    'screen.pinned03.notOnList': '不在列表 #{oldIndex} 中，因此无法移除：{items}。',
    'screen.pinned03.notSelectedNetwork': '不属于所选网络。',
    'screen.pinned03.publishEdit': '发布编辑',
    'screen.pinned03.reconcileBlocked': '已发布列表中包含 {count, plural, one {1 个地址} other {# 个地址}}是你未提交的：{addresses}。此空投会向{count, plural, one {该地址} other {这些地址}}付款，因此已阻止签名。请开始新的空投以发布更正后的列表，或在“现有列表”下选择你已核对的列表。',
    'screen.pinned03.removalUnsupported': '此列表以当前网络规则无法移除的格式存储该地址。现在签名会支付手续费，但列表不会改变。',
    'screen.pinned03.repointInactiveWarning': '列表 #{oldIndex} 会在所有引用它的位置保持有效，直到你手动重新指向每个使用方。钱包无法确认是否已完成，因此无论你接下来执行什么操作，此警告都会显示。',
    'screen.pinned03.repointUnknownWarning': '除非此网络已启用列表编辑解析，否则列表 #{oldIndex} 会在所有引用它的位置保持有效，直到你手动重新指向每个使用方。',
    'screen.pinned03.reviewListEdit': '检查列表编辑',
    'screen.pinned03.reviewRemove': '检查移除操作',
    'screen.pinned03.semicolonNotAllowed': '不能包含 ; 字符。',
    'screen.pinned03.shareOutsideOwner': '当前所有者 {owner} 不是此钱包中的地址。网络会拒绝由其他地址签名的共享，因此此钱包无法共享该列表。',
    'screen.pinned03.singleHyphenNotAllowed': '不允许单独使用 -。',
    'screen.pinned03.transferOutsideOwner': '当前所有者 {owner} 不是此钱包中的地址。网络会拒绝由其他地址签名的转移，因此此钱包无法转移该列表。',
    'screen.pinned03.unionListCannotCount': '它组合了其他列表，本钱包无法计数。',
    'screen.pinned03.unionListUnsupported': '此列表组合了其他列表，因此本钱包无法计算其收款方数量。请选择普通地址列表或代币列表。',
    'screen.pinned03.waitingForFork': '正在等待分叉建立索引',
};

export default messages;
