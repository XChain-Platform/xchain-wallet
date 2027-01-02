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
    'screen.TokenPicker.selectAsset': '{asset}{chain} 선택',
    'screen.TokenPicker.onChain': ' {chain}에서',
    'screen.TokenPicker.loadBalancesFailed': '잔액을 불러오지 못했습니다.',
    'screen.TokenPicker.filter': '코인 및 토큰 필터링',
    'screen.TokenPicker.noTokensTitle': '선택할 토큰 없음',
    'screen.TokenPicker.incompleteBalanceTitle': '불완전한 잔액 데이터',
    'screen.TokenPicker.noMatchesTitle': '일치하는 잔액 없음',
    'screen.TokenPicker.noReceiveBalancesTitle': '아직 받을 수 있는 잔액 없음',
    'screen.TokenPicker.noNetworkBalancesTitle': '이 네트워크에 잔액 없음',
    'screen.TokenPicker.explicitEmptyBody': '이 양식에서 사용할 수 있는 토큰이 여기에 표시됩니다.',
    'screen.TokenPicker.incompleteBalanceBody': '일부 토큰 잔액을 읽지 못했으므로 이 목록이 완전하지 않을 수 있습니다.',
    'screen.TokenPicker.noMatchesBody': '"{query}"와(과) 일치하는 잔액이 없습니다.',
    'screen.TokenPicker.receiveEmptyBody': '네트워크를 선택하면 새 받기 주소가 표시됩니다.',
    'screen.TokenPicker.sendEmptyBody': '자금을 받으면 보낼 수 있는 코인 및 토큰 잔액이 여기에 표시됩니다.',
    'screen.TokenPicker.networkEmptyBody': '이 지갑이 자금을 받으면 이 네트워크의 잔액이 여기에 표시됩니다.',
    'screen.TokenPicker.heldElsewhereFrom': '이 지갑의 다른 주소에 {tokens}이(가) 있습니다. 보내는 주소에서 해당 주소를 선택하세요.',
    'screen.TokenPicker.heldElsewhereActive': '이 지갑의 다른 주소에 {tokens}이(가) 있습니다. 여기서 사용하려면 해당 주소를 활성으로 설정하세요.',
    'screen.TokenPicker.onPlatform': '플랫폼에서',
    'screen.TokenPicker.searchingPlatform': '플랫폼 검색 중',

    'screen.TradeOwnerActionForm.editLower': '편집',
    'screen.TradeOwnerActionForm.actionTitle': '{noun} {action}',
    'screen.TradeOwnerActionForm.queuedAction': '대기 중인 {noun} {action}',
    'screen.TradeOwnerActionForm.unsignedAction': '서명되지 않은 {noun} {action}',
    'screen.TradeOwnerActionForm.actionResult': '{noun} {action} 결과',
    'screen.TradeOwnerActionForm.cancelBroadcast': '취소 브로드캐스트',
    'screen.TradeOwnerActionForm.editBroadcast': '편집 브로드캐스트',
    'screen.TradeOwnerActionForm.viewOnExplorer': '탐색기에서 보기 ↗',
    'screen.TradeOwnerActionForm.watcherModeBody': '감시 모드에서는 오프라인 서명자가 사용할 거래를 준비합니다. 오프라인 서명자에서 서명한 다음, 서명된 거래를 브로드캐스트할 수 있는 지갑으로 가져오세요.',
    'screen.TradeOwnerActionForm.ownerOnly': '이 {noun}을(를) 등록한 주소만 변경할 수 있습니다.',
    'screen.TradeOwnerActionForm.changesTitle': '{noun} 변경 사항',
    'screen.TradeOwnerActionForm.noChanges': '변경 사항 없음',
    'screen.TradeOwnerActionForm.changeCount': '{count}건의 {unit}',
    'screen.TradeOwnerActionForm.change': '변경',
    'screen.TradeOwnerActionForm.changes': '변경',
    'screen.TradeOwnerActionForm.give': '지급',
    'screen.TradeOwnerActionForm.get': '수령',
    'screen.TradeOwnerActionForm.keepAllowList': '현재 허용 목록 유지',
    'screen.TradeOwnerActionForm.keepBlockList': '현재 차단 목록 유지',

    'screen.VerifySignatureForm.verifyFailed': '이 서명을 확인하지 못했습니다. 네트워크, 주소, 메시지 및 서명을 확인하세요.',
    'screen.VerifySignatureForm.signerAddressRequired': '서명자 주소를 입력하세요.',
    'screen.VerifySignatureForm.messageRequired': '원본 메시지를 입력하세요.',
    'screen.VerifySignatureForm.signatureRequired': '서명을 입력하세요.',

    'screen.ViewPrivateKey.noExportableKeyError': '이 주소에는 내보낼 수 있는 개인 키가 없습니다.',
    'screen.ViewPrivateKey.loadKeyFailed': '비밀번호를 확인하지 못했거나 이 개인 키를 불러오지 못했습니다.',
    'screen.ViewPrivateKey.hardwareTitle': '개인 키가 하드웨어 기기에 있습니다',
    'screen.ViewPrivateKey.hardwareBody': '이 주소의 개인 키는 {device}에 있습니다. 지갑에서는 이 키를 보거나 저장하지 않습니다.',
    'screen.ViewPrivateKey.hardwareRecoveryBody': '이 키를 복구하려면 {device}의 자체 복구 도구(복구 문구, 복구 카드 또는 제조사 복구 앱)를 사용하세요.',
    'screen.ViewPrivateKey.watchOnlyTitle': '이 주소의 개인 키 없음',
    'screen.ViewPrivateKey.watchOnlyBody': '이 주소는 보기 전용입니다. 지갑에서는 주소만 관찰합니다. 여기에 개인 키가 저장되어 있지 않으며 이 주소에서 아무것도 서명할 수 없습니다.',
    'screen.ViewPrivateKey.beforeContinue': '계속하기 전에',
    'screen.ViewPrivateKey.understandAction': '이해했습니다',
    'screen.ViewPrivateKey.qrCodeAlt': '개인 키 QR 코드',
    'screen.ViewPrivateKey.addressHelp': '이 키가 제어하는 주소입니다. 키를 가진 사람은 누구나 이 주소가 보유한 자금을 사용할 수 있습니다.',
    'screen.ViewPrivateKey.copyPrivateKey': '개인 키 복사',
    'screen.ViewPrivateKey.clipboardNoExpiry': '클립보드에 복사한 민감한 정보는 다른 내용으로 바꿀 때까지 남아 있습니다.',
    'screen.ViewPrivateKey.clipboardExpiry': '클립보드에 복사한 민감한 정보는 {seconds}초 후 만료됩니다.',
    'screen.ViewPrivateKey.passwordHelp': '이 기기에서 이 지갑의 잠금을 해제하는 비밀번호입니다. 비밀번호가 확인된 후에만 개인 키가 표시됩니다.',

    'screen.ViewRecoveryPhrase.noRecoveryPhraseError': '이 지갑은 개인 키만으로 가져왔으므로 표시할 복구 문구가 없습니다.',
    'screen.ViewRecoveryPhrase.revealFailed': '복구 문구를 표시하지 못했습니다. 다시 시도하세요.',

    'screen.WalletDetails.exitDemoFailed': '데모 모드를 종료하지 못했습니다.',
    'screen.WalletDetails.walletListUnavailable': '이 셸에서는 지갑 목록 기능을 사용할 수 없습니다.',
    'screen.WalletDetails.walletNotFound': '지갑을 찾을 수 없습니다.',
    'screen.WalletDetails.freewalletLegacy': 'FreeWallet(Counterwallet 레거시)',
    'screen.WalletDetails.showRecoveryPhrase': '복구 문구 표시',
    'screen.WalletDetails.passphraseDisabled': '사용 안 함',
    'screen.WalletDetails.passphraseStored': '저장됨',
    'screen.WalletDetails.passphraseNeeded': '암호가 한 번 필요합니다. 지갑을 잠그면 잠금 해제 화면에서 암호를 요청합니다.',
    'screen.WalletDetails.autoWipeImminent': '곧 자동 삭제',
    'screen.WalletDetails.autoWipeHoursMinutes': '{hours}시간 {minutes}분 후 자동 삭제',
    'screen.WalletDetails.autoWipeHours': '{hours}시간 후 자동 삭제',
    'screen.WalletDetails.autoWipeMinutes': '{minutes}분 후 자동 삭제',
    'screen.WalletDetails.autoWipeUnderMinute': '1분 이내 자동 삭제',

    'screen.WalletPicker.switchFailed': '지갑을 전환하지 못했습니다. 다시 시도하세요.',
};

export default messages;
