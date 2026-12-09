// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': '네트워크에서 이 거래를 수락했지만 모든 명령을 확인하지는 않았습니다({total}개 중 {accepted}개 확인). 나머지는 네트워크 승인을 받지 않았습니다.',
    'screen.PreflightPanel.networkVerdictUnavailable': '네트워크 판정을 받지 못해 로컬 검사만 실행되었습니다. 이는 네트워크 승인이 아닙니다.',
    'screen.PreflightPanel.commandUnjudged': '네트워크가 이 명령을 판정하지 않아 로컬 검사만 적용됩니다. 이는 이 명령에 대한 네트워크 승인이 아닙니다.',
    'screen.PreflightPanel.oracleFeesUnverified': '이 배치에는 사전 검사로 지불 여부를 확인할 수 없는 오라클 사용 수수료가 있습니다. 서명하기 전에 아래 금액을 확인하세요.',
    'screen.issueTokenForm.initialMintExceedsSupply': '초기 민트는 최대 공급량보다 클 수 없습니다.',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': '주소당 최대 민트는 거래당 최대 민트보다 작을 수 없습니다.',
    'screen.issueTokenForm.invalidOwnershipAddress': '소유권 이전 주소가 현재 네트워크에 유효하지 않습니다.',
    'screen.issueTokenForm.invalidInitialMintDestination': '초기 민트 대상 주소가 현재 네트워크에 유효하지 않습니다.',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': '{parent}이(가) 이 지갑이 소유한 토큰인지 확인할 수 없습니다. 티커와 연결을 확인한 후 다시 시도하세요.',
    'screen.issueTokenForm.parentNotOwned': '이 지갑은 {parent}을(를) 소유하지 않습니다. 하위 토큰은 상위 토큰 소유자만 생성할 수 있습니다.',
    'screen.BridgeMoveForm.loadAddressesError': '주소를 불러오지 못했습니다. 다시 시도하세요.',
    'screen.BridgeMoveForm.destinationUnsupported': '이 토큰은 선택한 대상 네트워크로 이동할 수 없습니다.',
    'screen.BridgeMoveForm.sourceBalanceError': '원본 주소에 {balance} {token}이(가) 있습니다. 브리지 이동은 부분 자금으로 진행할 수 없습니다. 수량을 줄이거나 다른 토큰을 이동하세요.',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': '이 지갑에 필요한 대상 네트워크의 주소가 아직 없습니다. 먼저 받기에서 주소를 생성하세요. 이 브리지 사본은 원래 네트워크로만 돌아갈 수 있으며 적용된 후에는 해제 대상을 변경할 수 없습니다.',
    'screen.BridgeMoveForm.noOtherNetworkAddress': '다른 네트워크의 주소가 아직 없습니다. 먼저 받기에서 주소를 생성하세요. 브리지 전송은 본인이 관리하는 주소로 입금되며 적용된 후에는 입금 대상을 변경할 수 없습니다.',
    'screen.BridgeMoveForm.destinationNetworkHelp': '토큰을 받는 네트워크입니다. 본인이 관리하는 아래의 받기 주소로 입금되며 적용된 후에는 입금 대상을 변경할 수 없습니다.',
    'screen.MessagingInbox.partialLoadWarningOne': '네트워크 서비스가 응답하지 않아 {count}개 주소에서 메시지를 불러오지 못했습니다. 다시 시도하세요.',
    'screen.MessagingInbox.partialLoadWarningMany': '네트워크 서비스가 응답하지 않아 {count}개 주소에서 메시지를 불러오지 못했습니다. 다시 시도하세요.',
    'screen.MessagingInbox.searchMessages': '메시지 검색',
    'screen.MessagingInbox.replyInputLabel': '답장을 입력하고 엔터 키로 전송',
    'screen.MessagingInbox.decryptionFailed': '🔒 이 암호화된 메시지를 복호화할 수 없습니다. 손상되었거나 다른 키로 전송된 메시지일 수 있습니다.',
};

export default messages;
