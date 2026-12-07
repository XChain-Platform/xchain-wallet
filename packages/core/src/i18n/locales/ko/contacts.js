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
    'contacts.profile.kind.postal': "우편 주소",
    'contacts.profile.kind.birthday': "생일",
    'contacts.profile.label.mobile': "휴대전화",
    'contacts.profile.label.home': "집",
    'contacts.profile.label.work': "직장",
    'contacts.profile.label.shipping': "배송",
    'contacts.profile.label.billing': "청구",
    'contacts.profile.label.other': "기타",
    'contacts.profile.postal.recipient': "받는 사람",
    'contacts.profile.postal.street': "도로명 주소",
    'contacts.profile.postal.extended': "아파트, 호수 또는 층",
    'contacts.profile.postal.locality': "시/군/구",
    'contacts.profile.postal.region': "시/도 또는 지역",
    'contacts.profile.postal.postalCode': "우편번호",
    'contacts.profile.postal.country': "국가",
    'contacts.profile.birthday.day': "일",
    'contacts.profile.birthday.month': "월",
    'contacts.profile.birthday.year': "년",
    'contacts.profile.help.website': "이 연락처의 웹사이트 주소를 입력하세요.",
    'contacts.profile.help.birthdayDay': "이 연락처가 태어난 날을 선택하세요.",
    'contacts.profile.help.birthdayMonth': "이 연락처가 태어난 달을 선택하세요.",
    'contacts.profile.help.birthdayYear': "이 연락처가 태어난 연도를 입력하거나 비워 두세요.",
    'contacts.profile.help.postalType': "이 우편 주소의 분류를 선택하세요.",
    'contacts.profile.help.postalLine': "이 연락처의 우편 주소에서 해당 부분을 입력하세요.",
    'contacts.profile.help.postalCountry': "이 우편 주소의 국가를 선택하세요.",
    'contacts.profile.help.valueType': "이 전화번호 또는 이메일 주소의 분류를 선택하세요.",
    'contacts.profile.help.value': "이 연락처의 전화번호 또는 이메일 주소를 입력하세요.",
    'contacts.profile.addField': "필드 추가",
    'contacts.profile.addFieldHelp':
        "전화번호, 이메일, 우편 주소, 웹사이트 또는 생일을 추가합니다. 각 항목은 다시 삭제할 수 있습니다.",
    'contacts.profile.remove':
        "{kind, select, phone {전화번호} email {이메일} postal {우편 주소} website {웹사이트} birthday {생일} other {필드}} 삭제",
    'contacts.profile.error.phone': "숫자가 3개 이상인 전화번호를 입력하세요.",
    'contacts.profile.error.email': "name@example.com과 같은 이메일 주소를 입력하세요.",
    'contacts.profile.error.website': "http:// 또는 https://로 시작하는 웹 주소를 입력하세요.",
    'contacts.profile.error.birthday': "실제로 존재하는 날짜의 일과 월을 선택하세요.",
    'contacts.profile.error.postalEmpty': "이 우편 주소의 항목을 하나 이상 입력하세요.",
    'contacts.profile.error.tooLong': "{max, number}자 이하로 입력하세요.",
    'contacts.profile.error.needsDetail': "암호화폐 주소 또는 연락처 정보를 추가하세요.",
    'contacts.profile.view.contactInfo': "연락처 정보",
    'contacts.profile.editLine': "이름, 아이콘, 메모 및 연락처 정보 변경",
    'contacts.exportCard.action': "연락처 카드 내보내기",
    'contacts.exportCard.actionLine': "이 연락처를 vCard 파일로 저장",
    'contacts.exportCard.title': "연락처 카드 내보내기",
    'contacts.exportCard.includeCrypto': "암호화폐 주소 포함",
    'contacts.exportCard.includeCryptoLine': "다른 앱에서는 이 주소를 무시하지만 이 지갑에서는 다시 읽을 수 있습니다",
    'contacts.exportCard.notEncrypted':
        "이 파일은 암호화되지 않았습니다. 파일을 여는 사람은 누구나 모든 필드를 읽을 수 있습니다.",
    'contacts.settings.vcardFile': "vCard 파일",
    'contacts.settings.csvAddressesOnly':
        "CSV에는 이름과 암호화폐 주소만 저장됩니다. 전화번호, 이메일 및 우편 주소를 보관하려면 vCard 또는 JSON을 선택하세요.",
    'contacts.settings.exportRowLine': "JSON, CSV 또는 vCard 형식",
    'contacts.settings.importRowLine': "JSON, CSV 또는 vCard 파일",
    'contacts.import.title': "가져오기 검토",
    'contacts.import.summary':
        "{found, plural, one {연락처 #개} other {연락처 #개}} 발견: 신규 {added, number}개, 병합 예정 {merged, number}개, 이미 저장됨 {saved, number}개.",
    'contacts.import.fields':
        "{kept, plural, one {필드 #개} other {필드 #개}} 유지, {dropped, number}개 제외.",
    'contacts.import.status.new': "신규",
    'contacts.import.status.merge': "병합",
    'contacts.import.status.duplicate': "중복",
    'contacts.import.include': "이 연락처 가져오기",
    'contacts.import.mergeInto': "{name}에 병합",
    'contacts.import.keepBoth': "둘 다 유지",
    'contacts.import.addsAddress': "주소 추가",
    'contacts.import.addsFields':
        "{count, plural, one {필드 #개 추가} other {필드 #개 추가}}",
    'contacts.import.photos': "연락처 사진",
    'contacts.import.photosLine': "각 연락처에 포함된 사진 유지",
    'contacts.import.submit': "연락처 가져오기",
    'contacts.import.done':
        "{count, plural, one {연락처 #개를} other {연락처 #개를}} 가져왔습니다.",
    'contacts.import.couldNotSave':
        "{count, plural, one {연락처 #개를} other {연락처 #개를}} 저장하지 못했습니다.",
    'contacts.import.tooMany':
        "이 파일에는 연락처가 {max, number}개 넘게 들어 있습니다. 파일을 나누어 각 부분을 가져오세요.",
    'contacts.import.noneFound': "이 파일에서 연락처를 찾지 못했습니다.",
    'contacts.import.refused':
        "{count, plural, one {연락처 카드 #개를} other {연락처 카드 #개를}} 읽지 못했습니다.",
    'contacts.import.unreadable': "이 연락처를 읽지 못했습니다.",
    'contacts.picker.open': "휴대전화 연락처에서 선택",
};

export default messages;
