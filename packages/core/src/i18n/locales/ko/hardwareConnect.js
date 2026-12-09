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

    'hardwareConnect.title': "하드웨어 지갑",
    'hardwareConnect.step': "3단계 중 {step}단계: {name}",
    'hardwareConnect.step.choose': "선택",
    'hardwareConnect.step.connect': "연결",
    'hardwareConnect.step.accounts': "계정",
    'hardwareConnect.openInTab': "탭에서 열기",

    'hardwareConnect.choose.formLabel': "하드웨어 지갑을 선택하세요",
    'hardwareConnect.choose.noticeLead': "키는 하드웨어 지갑에 그대로 보관됩니다.",
    'hardwareConnect.choose.notice': "이 지갑은 주소만 읽고 하드웨어 지갑에 서명을 요청합니다.",
    'hardwareConnect.choose.listLabel': "하드웨어 지갑",
    'hardwareConnect.vendor.trezor': "Trezor",
    'hardwareConnect.vendor.ledger': "Ledger",
    'hardwareConnect.vendor.other': "하드웨어 지갑",
    'hardwareConnect.vendor.trezorModels': "세이프 3, 세이프 5, 모델 T, 모델 원",
    'hardwareConnect.vendor.ledgerModels': "Nano S 플러스, Nano X, Stax, 플렉스",
    'hardwareConnect.vendor.unavailable': "이 앱에서는 사용할 수 없습니다.",
    'hardwareConnect.vendor.webHidFirefox': "Firefox에는 없는 WebHID가 필요합니다. Chrome, Edge 또는 Brave를 사용하세요.",
    'hardwareConnect.vendor.webHidSafari': "Safari에는 없는 WebHID가 필요합니다. Chrome, Edge 또는 Brave를 사용하세요.",
    'hardwareConnect.vendor.webHidOther': "이 브라우저에는 없는 WebHID가 필요합니다. Chrome, Edge 또는 Brave를 사용하세요.",

    'hardwareConnect.connect.formLabel': "하드웨어 지갑 연결",
    'hardwareConnect.connect.statusLabel': "연결 진행 상황",
    'hardwareConnect.connect.pluggedIn': "연결됨",
    'hardwareConnect.connect.unlock': "잠금 해제",
    'hardwareConnect.connect.allow': "XChain 허용",
    'hardwareConnect.connect.optionsLabel': "연결 옵션",
    'hardwareConnect.connect.tryAgain': "다시 시도하세요",
    'hardwareConnect.connect.tryAgainLine': "하드웨어 지갑을 다시 찾아보세요",
    'hardwareConnect.connect.help': "연결에 대한 도움말",
    'hardwareConnect.connect.helpLine': "케이블, PIN, 브라우저 도움말",
    'hardwareConnect.connect.continue': "계속",
    'hardwareConnect.help.formLabel': "연결에 대한 도움말",
    'hardwareConnect.help.lead': "{vendor}를 찾을 수 없는 경우:",
    'hardwareConnect.help.cable': "허브를 통하지 않고 이 컴퓨터에 직접 연결된 데이터 케이블을 사용하세요.",
    'hardwareConnect.help.pin': "{vendor}에서 PIN을 입력해 잠금을 해제하고 홈 화면을 열어 두세요.",
    'hardwareConnect.help.ledgerApp': "Bitcoin 등 Ledger에서 원하는 네트워크에 대한 앱을 엽니다.",
    'hardwareConnect.help.trezorPopup': "Trezor 연결 창이 열리면 연결을 승인하세요.",
    'hardwareConnect.help.otherApps': "Trezor 스위트, Ledger 라이브 및 장치를 점유하고 있을 수 있는 다른 지갑 탭을 닫으세요.",
    'hardwareConnect.help.browser': "컴퓨터에서 Chrome, Edge 또는 Brave를 사용하고 브라우저의 요청이 표시되면 기기를 허용하세요.",

    'hardwareConnect.error.notFound': "{vendor}를 찾을 수 없습니다. 플러그를 꽂고 잠금을 해제한 후 다시 시도해 보세요.",
    'hardwareConnect.error.locked': "{vendor}가 잠겨 있습니다. 기기에서 PIN을 입력한 후 다시 시도하세요.",
    'hardwareConnect.error.ledgerApp': "Ledger에서 Bitcoin 앱이 열려 있지 않습니다. Ledger에서 열고 다시 시도하세요.",
    'hardwareConnect.error.busy': "다른 앱이나 브라우저 탭에서 이 {vendor}를 사용하고 있습니다. {tool} 및 기타 지갑 탭을 닫은 후 다시 시도하세요.",
    'hardwareConnect.error.cancelled': "연결이 허용되지 않았습니다. {vendor}와 브라우저의 확인 창에서 연결을 승인한 후 다시 시도하세요.",
    'hardwareConnect.error.generic': "{vendor}를 연결할 수 없습니다. 플러그를 꽂고 잠금을 해제한 후 다시 시도해 보세요.",
    'hardwareConnect.error.firmware': "이 {vendor} 펌웨어는 너무 오래되었습니다. {tool}로 업데이트하고 다시 연결한 후 다시 시도하세요.",
    'hardwareConnect.error.firmwareVersion': "이 {vendor} 펌웨어는 너무 오래되었습니다. {tool}를 사용하여 버전 {version} 이상으로 업데이트하고 다시 연결한 후 다시 시도하세요.",

    'hardwareConnect.updateLink': "업데이트 도구 열기",

    'hardwareConnect.accounts.formLabel': "하드웨어 지갑 추가",
    'hardwareConnect.accounts.name': "지갑 이름",
    'hardwareConnect.accounts.nameHelp': "지갑 목록에 표시됩니다. 나중에 변경할 수 있습니다.",
    'hardwareConnect.accounts.nameRequired': "지갑 이름을 입력하세요.",
    'hardwareConnect.accounts.defaultName': "내 {vendor}",

    'hardwareConnect.accounts.tabsLabel': "네트워크, 계정 및 주소",
    'hardwareConnect.accounts.networksTab': "네트워크",
    'hardwareConnect.accounts.accountsTab': "계정",

    'hardwareConnect.accounts.networksLabel': "네트워크",
    'hardwareConnect.accounts.accountsLabel': "계정을 찾았습니다",

    'hardwareConnect.accounts.accountCounts': "{networks}에 {addresses}",
    'hardwareConnect.accounts.addressCountOne': "1 주소",
    'hardwareConnect.accounts.addressCountMany': "{count} 주소",
    'hardwareConnect.accounts.networkCountOne': "1 네트워크",
    'hardwareConnect.accounts.networkCountMany': "{count} 네트워크",
    'hardwareConnect.accounts.addressesEmpty': "표시할 주소가 없습니다.",
    'hardwareConnect.accounts.addressesEmptyBody': "주소를 보려면 네트워크와 계정을 켜세요.",
    'hardwareConnect.accounts.nothingSelected': "하나 이상의 네트워크와 하나의 계정을 활성화하세요.",
    'hardwareConnect.accounts.notSupported': "지원되지 않음",
    'hardwareConnect.accounts.supportedBy': "{device}에서 지원됨",
    'hardwareConnect.accounts.notSupportedBy': "{device}에서는 지원되지 않습니다.",
    'hardwareConnect.accounts.networkName': "{name} {network}",
    'hardwareConnect.accounts.accountName': "계정 {number}",
    'hardwareConnect.accounts.amount': "{amount} {ticker}",
    'hardwareConnect.accounts.finding': "{vendor}에서 계정 찾는 중.",
    'hardwareConnect.accounts.none': "아직 계정이 없습니다. {device}는 여기에 표시된 네트워크에서 서명하지 않습니다.",
    'hardwareConnect.accounts.findFailed': "{vendor}에서 계정을 읽을 수 없습니다. 전원이 연결되어 있고 잠금 해제되어 있는지 확인한 후 다시 시도하세요.",

    'hardwareConnect.accounts.openApp': "Ledger에서 {app} 앱을 엽니다.",
    'hardwareConnect.accounts.openAppAny': "Ledger에서 이 네트워크에 대한 앱을 엽니다.",

    'hardwareConnect.accounts.tryAgainOn': "{network}에서 다시 시도하세요.",
    'hardwareConnect.accounts.differentDevice': "처음 사용한 Ledger 기기가 아닙니다. 처음 사용한 기기를 연결한 뒤 다시 시도하세요.",

    'hardwareConnect.accounts.addAccountLine': "활성화된 모든 네트워크의 다음 계정",
    'hardwareConnect.accounts.addWallet': "지갑 추가",
    'hardwareConnect.accounts.saveFailed': "지갑을 추가할 수 없습니다. 다시 시도해 보세요.",
    'hardwareConnect.accounts.saveUnavailable': "이 앱은 아직 하드웨어 지갑을 추가할 수 없습니다.",

    'hardwareConnect.accounts.backToAccounts': "계정으로 돌아가기",

    'hardwareConnect.device.found': "USB로 찾음",
    'hardwareConnect.device.connected': "연결됨",
    'hardwareConnect.device.notConnected': "연결되지 않음",
    'hardwareConnect.device.unlock': "{vendor}를 잠금 해제하세요",

    'hardwareConnect.statusLine.label': "진행상황",
    'hardwareConnect.statusLine.done': "{label}: 완료",
    'hardwareConnect.statusLine.active': "{label}: 진행 중",
    'hardwareConnect.statusLine.todo': "{label}: 시작되지 않음",
    'hardwareConnect.statusLine.failed': "{label}: 실패",
};

export default messages;
