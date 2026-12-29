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
    'actionsMenu.airdropDescription': "붙여 넣거나 업로드한 주소 목록에 토큰을 배포합니다.",
    'actionsMenu.airdropLabel': "토큰 에어드랍",
    'actionsMenu.batchDescription': "한 체인의 여러 작업을 단일 거래로 묶습니다. 전부 성공하거나 전부 실패하는 방식이 아니며 각 작업은 개별적으로 확인되거나 실패합니다. 새 토큰 하나와 원하는 수만큼의 하위 토큰을 발행하고, 각 토큰은 한 번만 민트하며, 컨트랙트 배포는 최대 하나까지 추가하여 총 250개 작업을 처리할 수 있습니다. 일괄 처리 안에 다른 일괄 처리를 넣을 수 없습니다.",
    'actionsMenu.betMarketsDescription': "예측 시장을 둘러보고 포지션을 구매하고 추적하거나 직접 오라클이 되어 시장을 운영합니다.",
    'actionsMenu.bridgeMoveDescription': "토큰을 다른 체인으로 이동합니다. 대상 체인에 반영된 토큰은 되돌리거나 다른 곳으로 보낼 수 없습니다.",
    'actionsMenu.bridgeSettingsDescription': "발행한 토큰을 브리지에 개방하거나, 필요한 확인 깊이를 높이거나, 두 설정을 모두 영구적으로 동결합니다.",
    'actionsMenu.broadcastDescription': "온체인에 텍스트, 오라클 값 또는 피드 참조를 게시합니다.",
    'actionsMenu.coinpayDescription': "코인 측 대금을 지불하여 체결된 주문을 완료합니다.",
    'actionsMenu.coinpayLabel': "체결된 주문 결제",
    'actionsMenu.contactsDescription': "로컬 주소록에서 거래 상대방에 레이블을 붙이고 저장된 수신자에게 빠르게 보내거나 메시지를 작성합니다.",
    'actionsMenu.cosignerAccountsDescription': "자동화된 에이전트와 2-of-2 주소를 공유합니다. 이 지갑은 설정한 정책에 맞는 각 요청에 공동 서명합니다. 출시 시점에는 Bitcoin만 지원합니다.",
    'actionsMenu.createOrderDescription': "설정한 가격 또는 더 유리한 가격으로 토큰 대 토큰 또는 토큰 대 코인(예: BTC)을 거래하는 주문을 등록합니다. 만료 시간과 허용 목록 또는 차단 목록은 선택 사항입니다.",
    'actionsMenu.crossChainOrderDescription': "한 체인에서 토큰을 주고 다른 체인에서 토큰을 받는 지정가 주문을 등록합니다. 네트워크 주문장에 대기하며 일부만 체결될 수도 있고 자동으로 체결됩니다.",
    'actionsMenu.crossChainSwapDescription': "한 체인에서 토큰을 주고 다른 체인에서 토큰을 받는 스왑을 엽니다. 상대방이 제안을 체결하면 양쪽이 함께 정산됩니다(전부 성공하거나 전부 실패).",
    'actionsMenu.descriptionDescription': "토큰의 온체인 설명을 변경합니다.",
    'actionsMenu.destroyDescription': "잔액 일부를 소각합니다. 되돌릴 수 없습니다.",
    'actionsMenu.dispenserDescription': "토큰을 코인이나 법정화폐에 판매하는 디스펜서를 엽니다.",
    'actionsMenu.dispenserExplorerDescription': "토큰이나 주소로 열려 있는 디스펜서를 검색합니다.",
    'actionsMenu.dispensersListDescription': "내가 연 디스펜서를 확인하고 취소합니다.",
    'actionsMenu.dividendDescription': "토큰의 모든 보유자에게 보유량에 비례하여 배당금을 지급합니다.",
    'actionsMenu.governancePollsDescription': "토큰 보유량에 따라 가중치가 정해지는 거버넌스 투표를 만들고 투표에 참여하며, 투표 가중치를 위임합니다.",
    'actionsMenu.groupSharedControl': "커뮤니티 및 공유 지갑",
    'actionsMenu.groupWalletTools': "지갑 도구",
    'actionsMenu.groupWorkflows': "게시 및 멀티체인",
    'actionsMenu.issueDescription': "전체 사용자 지정 설정을 포함해 새 토큰의 템플릿을 선택합니다.",
    'actionsMenu.issueLabel': "토큰 발행",
    'actionsMenu.linkDescription': "서로 다른 체인의 기존 작업 두 개를 연결하여 내역에서 연결된 것으로 표시합니다.",
    'actionsMenu.linkLabel': "크로스체인 작업 연결",
    'actionsMenu.lockAddressDescription': "안전을 위해 선택한 블록까지 이 주소의 모든 작업을 차단합니다. 잠금이 풀릴 때까지 되돌릴 수 없습니다.",
    'actionsMenu.lockAddressLabel': "주소 잠금",
    'actionsMenu.lockDescription': "소유한 토큰의 하나 이상의 설정(공급량, 민트, 설명 등)을 영구적으로 잠급니다.",
    'actionsMenu.mintDescription': "소유한 토큰의 공급량을 추가로 민트합니다.",
    'actionsMenu.more': "추가 작업",
    'actionsMenu.multisigCreateDescription': "각 결제에 여러 사람의 승인이 필요한 공유 지갑을 설정합니다. 출시 시점에는 Bitcoin만 지원합니다.",
    'actionsMenu.multisigSignDescription': "공유 지갑 결제에 대한 승인을 모읍니다. 서명을 추가해 서명 절차를 완료하거나 다음 단계로 진행합니다.",
    'actionsMenu.myDispensers': "내 디스펜서",
    'actionsMenu.myOrdersDescription': "모든 거래 쌍의 미체결 주문을 보고 수정하고 취소합니다.",
    'actionsMenu.mySwapsDescription': "모든 거래 쌍의 미체결 스왑을 보고 수정하고 취소합니다.",
    'actionsMenu.oracleDescription': "디스펜서가 해당 환율로 판매할 수 있도록 토큰의 통화 표시 가치를 게시합니다.",
    'actionsMenu.pairSignerDescription': "이 지갑에 Trezor 또는 Ledger를 추가합니다.",
    'actionsMenu.pairSignerLabel': "하드웨어 지갑 페어링",
    'actionsMenu.pairSignerLedgerOnly': "이 지갑에 Ledger를 추가합니다. Trezor 페어링은 XChain 웹 지갑과 데스크톱 지갑에서 사용할 수 있습니다.",
    'actionsMenu.publishFileDescription': "체인에 파일을 저장합니다. 모두에게 공개하거나 내 토큰 보유자만 열 수 있게 암호화합니다.",
    'actionsMenu.signMessageDescription': "소유권을 증명하기 위해 내 주소 중 하나로 임의의 메시지에 서명합니다.",
    'actionsMenu.signPsbtDescription': "서명되지 않은 거래를 붙여 넣고 내 키 중 하나로 서명합니다.",
    'actionsMenu.swapDescription': "전부 성공하거나 전부 실패하는 토큰 쌍 스왑(양쪽이 함께 완료되거나 어느 쪽도 완료되지 않음)입니다. 네이티브 코인은 사용하지 않으며 후속 결제가 필요 없습니다.",
    'actionsMenu.sweepDescription': "주소의 모든 토큰 잔액과 소유권을 대상 주소로 이동하고, 선택적으로 미체결 제안을 강제 종료합니다.",
    'actionsMenu.title': "모든 작업",
    'actionsMenu.transferDescription': "토큰 소유권을 다른 주소로 이전합니다.",
    'actionsMenu.unavailable': "사용할 수 없음: {reason}",
    'actionsMenu.verifySignatureDescription': "내 주소든 다른 사람의 주소든 모든 주소의 서명을 확인합니다.",
};

export default messages;
