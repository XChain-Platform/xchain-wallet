// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'adsNotice.title': '自动捐赠',
    'adsNotice.subtitle': 'XChain Platform 包含自动捐赠功能，用于支持持续开发。',
    'adsNotice.defaultBehavior': '自动捐赠默认开启。您每发送一笔主网交易，就会向一个队列增加 {perTransaction}；队列达到 {sendAt} 后，会在您下一笔余额足够的主网发送中一并捐出。使用默认设置时，大约每 100 笔交易捐赠一次。批准前，确认页面会显示捐赠金额。',
    'adsNotice.optional': '使用 XChain Platform 无需捐赠。',
    'adsNotice.settings': '您可以在“设置”→“自动捐赠”中选择金额、捐赠时机和接收方。选择“无”可关闭自动捐赠。',
};

export default messages;
