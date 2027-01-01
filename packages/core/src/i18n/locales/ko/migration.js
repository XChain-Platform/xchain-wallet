// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'migration.defaultWalletName': "XChain 복구 지갑",
    'migration.backupRestore': "이 12개 단어가 새 복구 문구입니다. 종이에 적어 안전하게 보관하세요. 이 문구로 다른 기기에서 새 지갑을 복원할 수 있습니다.",
    'migration.encryptingWallet': "XChain Platform이 비밀번호로 새 지갑을 암호화하고 있습니다. 일부 기기에서는 1분 정도 걸릴 수 있습니다. 앱을 열어 두세요. 기존 지갑은 변경되지 않습니다.",
    'migration.setupWallet': "새 지갑 설정",
    'migration.walletNameHelp': "이 기기의 지갑 목록에서 새 지갑에 사용할 이름입니다.",
    'migration.title': "지갑 업그레이드",
    'migration.backupPageLabel': "새 복구 문구 백업",
    'migration.backupConfirmLabel': "새 복구 문구를 적어 안전하게 보관했습니다.",
    'migration.backupConfirmHelp': "새 문구를 안전한 곳에 저장했음을 확인합니다. 새 지갑을 만들기 전에 문구의 일부 단어를 다시 입력하여 증명합니다.",
    'migration.verifyPageLabel': "새 복구 문구 확인",
    'migration.verifyNote': "방금 적어 둔 복구 문구에서 요청한 단어를 입력하세요. 모든 단어가 일치해야 새 지갑이 생성됩니다.",
    'migration.wordLabel': "{position}번째 단어",
    'migration.wordHelp': "방금 적어 둔 새 복구 문구의 {position}번째 단어를 입력하세요.",
    'migration.doneNote': "새 복구 문구가 확인되었고 지갑이 저장되었습니다. 기존 지갑은 변경되지 않으며, 스윕을 검토하고 제출할 때까지 아무것도 이동하지 않습니다. 각 스윕은 토큰 잔액과 토큰 소유권을 이동할 수 있으며, 먼저 접근 제한 콘텐츠 잠금 해제 키가 안전하게 저장되었는지 확인합니다.",
    'migration.sendCoinsSeparately': "네이티브 코인 잔액은 별도로 보내세요.",
    'migration.loadFailed': "일부 마이그레이션 주소를 불러오지 못했습니다.",
    'migration.loading': "마이그레이션 주소 불러오는 중…",
    'migration.noneToSweep': "스윕할 수 있는 기존 주소가 없습니다.",
    'migration.noLegacyAddress': "이 네트워크에 기존 주소가 없습니다.",
    'migration.legacyAddress': "기존 주소",
    'migration.newAddress': "새 주소",
    'migration.swept': "스윕됨",
    'migration.reviewSweep': "스윕 검토",
    'migration.dismissList': "목록 닫기",
    'migration.finish': "완료",
    'migration.whyUpgrade': "이 업그레이드는 선택 사항입니다. 가져온 지갑은 업그레이드하지 않아도 계속 사용할 수 있습니다. 표준 복구 문구와 새 주소로 새 지갑을 만듭니다. 새 문구를 적은 다음 기존 지갑의 토큰을 새 지갑으로 옮깁니다. 코인(BTC, LTC, DOGE)은 직접 보낼 때만 이동하므로 네트워크 수수료용 코인을 일부 남겨 두세요. 기존 지갑은 이 기기에서 변경되지 않습니다. 새 지갑에는 이 기기에서 이미 사용 중인 지갑 비밀번호를 사용합니다.",
    'migration.generatePhrase': "복구 문구 생성",
    'migration.walletNameLabel': "새 지갑 이름",
    'migration.passwordHelp': "이 기기에서 이미 사용 중인 기존 지갑 비밀번호를 입력하세요.",
};

export default messages;
