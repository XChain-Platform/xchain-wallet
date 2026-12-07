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
    'hardwareManage.actionsList': "하드웨어 지갑 작업",
    'hardwareManage.setActive': "활성 지갑으로 설정",
    'hardwareManage.reconnect': "다시 연결",
    'hardwareManage.reconnectLine': "다시 사용하려면 연결하고 잠금을 해제하세요",
    'hardwareManage.rename': "이름 변경",
    'hardwareManage.renameLine': "이 앱에 표시되는 이름 변경",
    'hardwareManage.accountsLine': "계정 보기, 추가 및 수정",
    'hardwareManage.unlink': "연결 해제",
    'hardwareManage.unlinkLine': "이 앱에서 제거해도 코인은 안전합니다",

    'hardwareManage.detail.added': "이 앱에 추가됨",
    'hardwareManage.status.unlock': "잠금 해제 필요",
    'hardwareManage.balancesTitle': "기기 접근",
    'hardwareManage.balancesNote': "기기 없이도 잔액을 볼 수 있지만, 보내려면 기기를 연결해야 합니다.",
    'hardwareManage.addNetworkTitle': "네트워크 추가",
    'hardwareManage.addNetworkList': "추가할 네트워크",
    'hardwareManage.addNetworkRow': "{network} 추가",
    'hardwareManage.addNetworkLine': "{vendor}에서 주소 읽기",
    'hardwareManage.addNetworkReading': "{vendor}에서 읽는 중입니다.",
    'hardwareManage.addNetworkFailed': "{vendor}에서 읽을 수 없습니다. 기기가 연결되고 잠금 해제되었는지 확인한 후 다시 시도하세요.",
    'hardwareManage.waitingTitle': "대기 중인 네트워크",
    'hardwareManage.waitingList': "앱을 기다리는 네트워크",
    'hardwareManage.waitingNoticeTitle': "계정 추가됨",
    'hardwareManage.waitingLine': "{nameState, select, named {{name}} other {계정}}이 추가되었습니다. 아래의 각 앱을 Ledger에서 열어 해당 네트워크를 추가하거나, 나중에 계정의 주소 탭에서 추가하세요.",

    'hardwareManage.unlinkTitle': "지갑 연결 해제",
    'hardwareManage.unlinkNoticeTitle': "코인은 안전하게 유지됩니다",
    'hardwareManage.unlinkNoticeOne': "이 앱에서 {name} 및 계정 1개가 제거됩니다. 코인은 {vendor}에 그대로 있으며, 언제든 다시 연결하여 볼 수 있습니다.",
    'hardwareManage.unlinkNoticeMany': "이 앱에서 {name} 및 계정 {count}개가 제거됩니다. 코인은 {vendor}에 그대로 있으며, 언제든 다시 연결하여 볼 수 있습니다.",
    'hardwareManage.unlinkFailed': "이 지갑의 연결을 해제할 수 없습니다. 다시 시도하세요.",
    'hardwareManage.unlinkUnavailable': "이 앱에서는 연결 해제를 사용할 수 없습니다.",
};

export default messages;
