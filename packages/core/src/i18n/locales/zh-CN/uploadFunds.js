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
    'uploadFunds.short': '{ticker} 不足，无法上传此文件。要完成整个上传，此地址须持有约 {need} {ticker}，未用完的部分会退回。目前持有 {have} {ticker}。',
    'uploadFunds.shortLeast': '{ticker} 不足，无法上传此文件。整个上传最多预留约 {need} {ticker}，未用完的部分会退回。此地址至少须持有 {least} {ticker}。目前持有 {have} {ticker}。',
    'uploadFunds.help': '请选择更小的文件或更低的手续费，或充入 {ticker}。',
    'uploadFunds.helpSize': '此余额可上传最大约 {size} 的文件。请选择更小的文件或更低的手续费，或充入 {ticker}。',
};

export default messages;
