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
    'uploadFunds.short': 'このファイルには{ticker}が足りません。アップロード全体を送信するには、このアドレスに約{need} {ticker}が必要です。使われなかった分は戻ります。現在の残高は{have} {ticker}です。',
    'uploadFunds.shortLeast': 'このファイルには{ticker}が足りません。アップロード全体で最大約{need} {ticker}を確保し、使われなかった分は戻ります。このアドレスには少なくとも{least} {ticker}が必要です。現在の残高は{have} {ticker}です。',
    'uploadFunds.help': 'より小さいファイルか低い手数料を選ぶか、{ticker}を追加してください。',
    'uploadFunds.helpSize': 'この残高では約{size}までのファイルに対応できます。より小さいファイルか低い手数料を選ぶか、{ticker}を追加してください。',
};

export default messages;
