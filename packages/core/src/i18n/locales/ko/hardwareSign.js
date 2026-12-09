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
    'hardwareSign.title': "{vendor}에서 서명",
    'hardwareSign.backToConfirm': "확인으로 돌아가기",
    'hardwareSign.heading': "{vendor}에서 확인하세요",
    'hardwareSign.checkSend': "기기 화면에서 금액과 주소를 확인하세요",
    'hardwareSign.checkMessage': "기기 화면에서 메시지를 확인하세요",
    'hardwareSign.ledgerRegtestPrefix': "Ledger에는 이 주소가 tb1으로 시작하는 것으로 표시됩니다.",
    'hardwareSign.statusLabel': "서명 진행 상황",
    'hardwareSign.step.device': "기기",
    'hardwareSign.failed.unplugged': "{vendor}가 연결되어 있지 않습니다. 연결하고 잠금을 해제하세요.",
    'hardwareSign.failed.rejected': "{vendor}에서 서명이 거부되었습니다. 아무것도 서명되지 않았습니다.",
    'hardwareSign.failed.timeout': "{vendor}가 제시간에 응답하지 않았습니다. 아무것도 서명되지 않았습니다.",
    'hardwareSign.failed.other': "{vendor}가 서명하지 못했습니다. 아무것도 서명되지 않았습니다.",
    'hardwareSign.failed.wrongApp': "Ledger에서 {app} 앱을 연 후 다시 시도하세요.",
    'hardwareSign.failed.wrongAppAny': "Ledger에서 이 네트워크용 앱을 연 후 다시 시도하세요.",
    'hardwareSign.notConnected': "{vendor}가 아직 연결되어 있지 않습니다. 기기를 연결하고 잠금을 해제한 다음, 승인을 선택하여 연결하세요.",
};

export default messages;
