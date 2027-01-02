// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'uploadMethod.label': '上传方式',
    'uploadMethod.help': '文件如何上传到链上。主根上传会将整个文件写入一个主根输入，通过一次提交交易和一次揭示交易完成，费用最低。标准上传是原有方式：小文件放入一个数据输出，较大的文件会拆分到多个脚本输出中，再由第二笔交易揭示。',
    'uploadMethod.taproot': '主根上传',
    'uploadMethod.taprootDescription': '先提交，再由揭示交易携带整个文件。',
    'uploadMethod.standard': '标准',
    'uploadMethod.standardDescription': '原有方式：将文件拆分到多个小型脚本输出中。',
    'uploadMethod.cheapest': '最便宜',
    'uploadMethod.fee': '网络费用约为 {amount} {ticker}',
    'uploadMethod.feeAfterFile': '选择文件后显示',
    'uploadMethod.multipartPending': '正在计算分段和费用。',
    'uploadMethod.reason.hardware': '硬件钱包还无法签署揭示交易。',
    'uploadMethod.reason.watcher': '由另一部手机签名时不可用：该手机无法签署揭示交易。',
    'uploadMethod.reason.watchOnly': '仅监视地址无法签署揭示交易。',
    'uploadMethod.reason.signer': '此来源地址无法签署揭示交易。',
    'uploadMethod.reason.litecoinPending': '钱包启用主根地址后才能在 Litecoin 上使用。',
    'uploadMethod.reason.noTaproot': 'Dogecoin 不支持主根。',
    'uploadMethod.reason.chain': '此网络不支持主根。',
    'uploadMethod.reason.tooLarge': '此文件过大：标准上传最多可承载 {cap}。',
    'uploadMethod.reason.tooLargeFor': '文件过大：此方式最多可承载 {cap}。',
    'uploadMethod.review.fee': '预计上传费用',
    'uploadMethod.review.multipartMethod': '{method}，{summary}',
    'uploadMethod.confirmLine': '上传方式：{method}。',
};

export default messages;

