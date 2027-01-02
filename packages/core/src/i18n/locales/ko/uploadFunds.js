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
    'uploadFunds.short': '이 파일을 올리기에 {ticker}이(가) 부족합니다. 전체 업로드를 보내려면 이 주소에 약 {need} {ticker}이(가) 있어야 하며, 쓰지 않은 금액은 돌아옵니다. 현재 잔액은 {have} {ticker}입니다.',
    'uploadFunds.shortLeast': '이 파일을 올리기에 {ticker}이(가) 부족합니다. 전체 업로드는 최대 약 {need} {ticker}을(를) 따로 떼어 두며, 쓰지 않은 금액은 돌아옵니다. 이 주소에는 최소 {least} {ticker}이(가) 있어야 합니다. 현재 잔액은 {have} {ticker}입니다.',
    'uploadFunds.help': '더 작은 파일이나 더 낮은 수수료를 선택하거나 {ticker}을(를) 추가하세요.',
    'uploadFunds.helpSize': '이 잔액으로는 약 {size}까지의 파일을 올릴 수 있습니다. 더 작은 파일이나 더 낮은 수수료를 선택하거나 {ticker}을(를) 추가하세요.',
};

export default messages;
