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
    'panic.send.title': "패닉 모드가 켜져 있습니다. 이 보내기에 서명할 수 없습니다.",
    'panic.send.detail': "앞으로 {remaining} 동안 서명이 계속 중지됩니다. 양식을 작성할 수 있지만 승인은 거부됩니다. 지금 보내려면 설정 > 안전에서 패닉 모드를 끄세요.",
    'panic.rejectOnly.detail': "{remaining} 남았습니다. 지갑에서 패닉 모드를 끌 때까지 여기에서 서명하거나 보낼 수 없습니다. {reject}을(를) 누르면 이 요청이 닫힙니다.",
    'panic.rejectOnly.detailBack': "{remaining} 남았습니다. 지갑에서 패닉 모드를 끌 때까지 여기에서 서명하거나 보낼 수 없습니다. 이 화면을 나가려면 뒤로 이동하세요.",
    'panic.frozen.title': "패닉 모드가 켜져 있습니다. 서명이 중지되었습니다.",
    'panic.sign.detail': "{remaining} 남았습니다. 설정 > 안전에서 패닉 모드를 끌 때까지 승인이 거부됩니다.",
    'panic.home.detail': "앞으로 {remaining} 동안 보내거나 서명할 수 없습니다. 잔액과 내역은 계속 사용할 수 있습니다. 설정 > 안전에서 끄세요.",
    'panic.refusal': "패닉 모드가 켜져 있어 아무것도 보내지 않았습니다. 앞으로 {remaining} 동안 서명이 계속 중지됩니다. 계속하려면 설정 > 안전에서 패닉 모드를 끄세요.",
};

export default messages;
