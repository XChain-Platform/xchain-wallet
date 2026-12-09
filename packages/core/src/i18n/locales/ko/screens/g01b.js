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
    'screen.AdvancedSection.unknownTransaction': '알 수 없는 거래',
    'screen.GiveGetQuick.amountWithTicker': '{label} ({tick})',
    'screen.GiveGetQuick.asset': '{label}: {tick}',
    'screen.GiveGetQuick.assetOnChain': '{label}: {chain}의 {tick}',
    'screen.GiveGetQuick.assetPlaceholder': '{label}: {placeholder}',
    'screen.GiveGetQuick.edit': '편집',
    'screen.GiveGetQuick.editSummary': '{editLabel} {title}: {summary}',
    'screen.GiveGetQuick.editTitle': '{editLabel} {title}:',
    'screen.HardwareFirstRun.createWalletFailed': '지갑을 만들지 못했습니다. 다시 시도하세요.',
    'screen.HardwareFirstRun.hardwareWalletUnavailable': '여기서는 이 앱으로 하드웨어 지갑을 만들 수 없습니다.',
    'screen.HardwareFirstRun.passwordHelp': '비밀번호로 이 기기에서 이 앱을 열 수 있습니다. 키는 하드웨어 지갑에 보관되므로 비밀번호를 잊어도 하드웨어 지갑을 다시 연결할 수 있습니다. 최소 {minLength}자.',
    'screen.HardwareFirstRun.setPassword': '비밀번호 설정',
    'screen.HwFirmwareBanner.checkInstalledVersion': '서명하기 전에 제조사 앱에서 설치된 버전을 확인하세요. 업데이트한 뒤에는 기기를 다시 연결하고 잠금을 해제하세요.',
    'screen.HwFirmwareBanner.doNotSignLatestFirmware': '아직 서명하지 마세요. 제조사 업데이트 도구로 최신 펌웨어를 설치한 다음 기기를 다시 연결하고 잠금을 해제하세요.',
    'screen.HwFirmwareBanner.firmwareStatusUnknown': '펌웨어 상태를 알 수 없음',
    'screen.HwFirmwareBanner.firmwareUpdateRecommended': '펌웨어 업데이트 권장',
    'screen.HwFirmwareBanner.installLatestFirmware': '제조사 업데이트 도구로 최신 펌웨어를 설치한 다음 기기를 다시 연결하고 잠금을 해제하세요.',
    'screen.HwFirmwareBanner.installRecommendedVersion': '제조사 업데이트 도구로 {recommended} 버전 이상을 설치한 다음 기기를 다시 연결하고 잠금을 해제하세요.',
    'screen.HwFirmwareBanner.unsupportedFirmware': '지원되지 않는 펌웨어',
    'screen.HwFirmwareBanner.updateFirmwareBeforeSigning': '서명하기 전에 펌웨어 업데이트',
    'screen.HwSignBlock.connectionAdvice': '연결 상태를 확인하고 기기 잠금을 해제한 후 다시 시도하세요.',
    'screen.HwSignBlock.deviceLocked': '기기가 잠겨 있습니다. 잠금을 해제한 후 다시 시도하세요.',
    'screen.HwSignBlock.deviceNotDetected': '기기가 감지되지 않았습니다. 연결 상태를 확인하고 기기 잠금을 해제한 후 다시 시도하세요.',
    'screen.HwSignBlock.deviceNotDetectedDetail': '기기가 감지되지 않았습니다. {detail}',
    'screen.HwSignBlock.openCorrectLedgerApp': 'Ledger에서 올바른 앱을 열고 다시 시도하세요.',
    'screen.HwSignBlock.openLedgerApp': 'Ledger에서 {app} 앱을 열고 다시 시도하세요.',
    'screen.HwSignBlock.reachDevice': '기기와 통신할 수 없습니다.',
    'screen.HwSignBlock.reachDeviceAdvice': '연결 상태를 확인하고 다시 시도하세요.',
    'screen.HwSignBlock.reachDeviceDetail': '기기와 통신할 수 없습니다. {detail}',
    'screen.HwSignBlock.ready': '준비되었습니다. 1. 아래의 서명 버튼을 선택하세요. 2. 기기에서 모든 세부 정보를 검토하세요. 3. 모든 내용이 일치할 때만 기기에서 승인하세요. 취소하려면 기기에서 거부하세요. 아무것도 서명되지 않습니다.',
    'screen.HwSignBlock.signingCancelled': '기기에서 서명이 취소되었습니다. 아무것도 서명되지 않았습니다. 세부 정보를 검토하고 준비되면 다시 시도하세요.',
    'screen.HwSignBlock.trezorLocked': '기기가 잠겨 있습니다. Trezor에서 PIN을 입력하세요.',
    'screen.HwSignBlock.unsupportedNetwork': '{network}에서는 이 기기로 서명할 수 없습니다. 대신 소프트웨어 지갑의 주소를 사용하세요.',
    'screen.HwSignBlock.unsupportedUnknownNetwork': '이 네트워크에서는 이 기기로 서명할 수 없습니다. 대신 소프트웨어 지갑의 주소를 사용하세요.',
    'screen.LearnNote.actionBody': '브로드캐스트된 거래는 되돌릴 수 없으므로 네트워크에서 승인하기 전에 금액과 주소를 확인하세요.',
    'screen.LearnNote.actionNetworkBody': '브로드캐스트된 거래는 되돌릴 수 없으므로 {chainLabel} 네트워크에서 승인하기 전에 금액과 주소를 확인하세요.',
    'screen.LearnNote.dismissLearnNote': '학습 안내 닫기',
    'screen.LearnNote.learnMore': '자세히 알아보기',
    'screen.LearnNote.messageBody': '이해하는 텍스트에만 서명하세요. 서명은 코인을 이동하거나 수수료를 지불하지 않고도 승인했다는 사실을 증명합니다.',
    'screen.LearnNote.psbtBody': '지갑이 아닌 다른 앱에서 이 거래를 만들었으므로 승인하기 전에 모든 입력과 출력을 확인하세요.',
    'screen.MarketLifecycleTimeline.edited': '편집됨',
    'screen.MarketLifecycleTimeline.filledMatched': '체결됨 / 매칭됨',
    'screen.MarketLifecycleTimeline.loadTimelineFailed': '타임라인을 불러오지 못했습니다.',
    'screen.MarketLifecycleTimeline.timelineUnavailable': '타임라인을 사용할 수 없습니다.',
    'screen.MultipartUploadPanel.allPartsUploaded': '총 {totalParts}개 파트를 모두 업로드했습니다. 파일 조립이 끝날 때까지 기다리는 중입니다.',
    'screen.MultipartUploadPanel.paidTransactions': '{count}{count, plural, one {건의 거래} other {건의 거래}} 비용을 이미 지불함',
    'screen.MultipartUploadPanel.uploadingPart': '파트 {totalParts}개 중 {currentPart}개 업로드 중',
    'screen.MultipartUploadPanel.waitingForFileAssembly': '파일 조립 대기 중',
};

export default messages;
