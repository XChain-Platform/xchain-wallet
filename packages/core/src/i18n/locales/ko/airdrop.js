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
    'airdrop.reviewAirdrop': "에어드랍 검토",
    'airdrop.title.reviewTokenList': "토큰 목록 검토",
    'airdrop.title.reviewAddressList': "주소 목록 검토",
    'airdrop.title.waitingForIndex': "목록이 색인화되기를 기다리는 중",
    'airdrop.title.complete': "에어드랍 완료",
    'airdrop.title.compose': "토큰 에어드랍",
    'airdrop.picker.selectToken': "토큰 선택",
    'airdrop.picker.addToken': "토큰 추가",
    'airdrop.picker.chooseList': "목록을 선택하세요",
    'airdrop.summary.existingList': "기존 목록",
    'airdrop.summary.holders': "{count} {count, plural, one {토큰} other {토큰}} 보유자",
    'airdrop.summary.addresses': "{count} {count, plural, one {주소} other {주소}}",
    'airdrop.summary.each': "{amount} {tick}씩",
    'airdrop.action.reviewRecipients': "수신자 검토",
    'airdrop.otherChain.paidNotice': '승인하기 전: 이 목록의 {count, plural, one {주소 #개가} other {주소 #개가}} 다른 코인 네트워크에 {count, plural, one {속해 있습니다} other {속해 있습니다}}. 네트워크는 {count, plural, one {해당 주소} other {해당 주소들}}에도 에어드랍을 적립하고 {count, plural, one {그 주소만큼} other {그 주소들만큼}} 사용자에게 청구합니다.',
    'airdrop.from.networkHelp': "에어드랍이 기록되는 체인입니다. 보내는 주소, 토큰, 수신자와 수수료가 모두 이 네트워크에 있어야 합니다.",
    'airdrop.from.addressHelp': "에어드랍을 보내는 주소입니다. 토큰을 보유하고 수수료를 지불해야 합니다.",
    'airdrop.section.airdrop': "에어드랍",
    'airdrop.file.label': "수신자 파일(CSV 또는 TXT)",
    'airdrop.file.help': "주소를 한 줄에 하나씩 또는 쉼표로 구분한 CSV 또는 텍스트 파일입니다. 파일의 주소가 위 수신자 입력란에 채워지며 게시 전에 확인할 수 있습니다.",
    'airdrop.file.inputLabel': "주소 CSV 파일 업로드",
    'airdrop.ticksFile.label': "토큰 파일(CSV 또는 TXT)",
    'airdrop.ticksFile.help': "토큰 티커를 한 줄에 하나씩 적은 CSV 또는 텍스트 파일입니다. 파일의 토큰이 위 토큰 입력란에 채워지며 게시 전에 확인할 수 있습니다.",
    'airdrop.ticksFile.inputLabel': "토큰 CSV 파일 업로드",
    'airdrop.ticksFile.badLines': "{count}{count, plural, one {개 줄이} other {개 줄이}} 토큰 이름이 아닙니다:",
    'airdrop.ticksFile.badLine': "라인 {line}:",
};

export default messages;
