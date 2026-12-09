// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.OracleForm.consumerCheckFailed': '无法检查',
    'screen.OracleForm.firstPriceWarning': '这是该交易对的首个价格。它在 24 小时内不会用于任何定价，在此之前指向它的自动售卖器也无法结算。',
    'screen.OracleForm.crossChainConsumerWarning': '钱包无法检查哪些自动售卖器使用此预言机。请假定买家正在关注此次发布；从此网络看不到出售 {priceCoin} 代币的自动售卖器。',
    'screen.OracleForm.consumerWarning': '钱包无法检查哪些自动售卖器使用此预言机。请假定买家正在关注此次发布。',
    'screen.OracleForm.noPublishedPrices': '此地址尚未发布任何价格。您发布的第一个价格将在 24 小时后开始用于定价。',
};

export default messages;
