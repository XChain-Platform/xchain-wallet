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

    'walletDetails.title': "지갑 세부 정보",
    'walletDetails.name': "이름",
    'walletDetails.type': "유형",
    'walletDetails.origin': "출처",
    'walletDetails.originLabel.created': "이 지갑에서 생성됨",
    'walletDetails.originLabel.demo': "데모 모드용으로 생성됨",
    'walletDetails.originLabel.importedMnemonic': "복구 문구에서 가져옴",
    'walletDetails.originLabel.importedWif': "단일 개인 키를 가져옴",
    'walletDetails.originLabel.importedBackup': "백업 파일에서 복원됨",
    'walletDetails.originLabel.importedFreewallet': "FreeWallet에서 가져옴",
    'walletDetails.originLabel.connectedHardware': "하드웨어 지갑",
    'walletDetails.originLabel.unknown': "기록되지 않음",
    'walletDetails.passphrase': "추가 암호 문구 상태",
    'walletDetails.created': "생성일",
    'walletDetails.demoWallet': "데모 지갑(일회용)",
    'walletDetails.id': "ID",
    'walletDetails.upgradeRecovery': "복구 문구 업그레이드",
    'walletDetails.continueMigration': "마이그레이션 계속",
    'walletDetails.actionsList': "지갑 작업",
    'walletDetails.exportBackupAction': "백업 내보내기",
    'walletDetails.action.setActive': "잔액 확인과 보내기에 이 지갑으로 전환",
    'walletDetails.action.rename': "지갑 이름과 타일 변경",
    'walletDetails.action.recoveryPhrase': "이 지갑을 복원하는 단어 보기",
    'walletDetails.action.exportBackup': "이 지갑의 암호화된 백업 파일 저장",
    'walletDetails.action.checkAddresses': "각 체인에서 사용된 주소 찾기",
    'walletDetails.action.upgradeRecovery': "이 지갑을 표준 복구 문구로 이전",
    'walletDetails.action.exitDemo': "데모 지갑과 일회용 데이터 삭제",
    'walletDetails.action.remove': "이 기기에서 이 지갑 제거",
    'walletDetails.walletMode': "지갑 모드",
    'walletDetails.walletMode.full': "일반",
    'walletDetails.walletMode.watcher': "다른 휴대폰에서 서명",
    'walletDetails.walletMode.signer': "다른 휴대폰용 서명자",
    'walletDetails.walletMode.fullHint': "이 기기에서 거래에 서명하고 보냅니다.",
    'walletDetails.walletMode.watcherHint': "잔액을 표시하고, 다른 휴대폰이 서명할 서명되지 않은 거래를 만듭니다. 이 휴대폰은 서명하지 않습니다.",
    'walletDetails.walletMode.signerHint': "다른 휴대폰에서 만든 거래에 서명합니다. 이 휴대폰에는 보내기와 받기가 표시되지 않으며 브로드캐스트하지 않습니다.",
    'walletDetails.walletMode.help': "이 지갑이 거래를 처리하는 방식입니다. 일반은 여기서 서명하고 보내고, 다른 휴대폰에서 서명은 짝지은 휴대폰이 서명할 서명되지 않은 거래를 만들며, 다른 휴대폰용 서명자는 짝지은 휴대폰이 만든 거래에만 서명합니다.",
    'walletDetails.walletMode.final': "이 지갑에는 한 번만 선택할 수 있습니다. 다른 모드를 사용하려면 해당 모드로 지갑을 다시 설정하세요.",
    'walletDetails.remove.title': "지갑 제거",
    'walletDetails.remove.notListed': "이 지갑은 더 이상 목록에 없습니다.",

};

export default messages;
