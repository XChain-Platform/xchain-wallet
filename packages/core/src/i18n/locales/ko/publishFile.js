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
    'publishFile.title': "파일 게시",
    'publishFile.publishing': "파일 게시 중…",
    'publishFile.titleReview': "게시 검토",
    'publishFile.formLabel': "파일 게시",
    'publishFile.reviewLabel': "게시 검토",
    'publishFile.queuedWhat': "파일 게시",
    'publishFile.loadNoAddress': "아직 어떤 네트워크에도 주소가 없습니다. 먼저 받기에서 주소를 생성하세요.",
    'publishFile.fileEmpty': "파일이 비어 있습니다.",
    'publishFile.fileUnreadable': "파일을 읽을 수 없습니다.",
    'publishFile.fileTooLarge': "파일 크기는 {size}이며, 이 메타데이터를 포함한 온체인 한도는 {cap}입니다.",
    'publishFile.metadataTooLarge': "이 제목과 메모를 포함한 온체인 한도는 {cap}이고 파일 크기는 {size}입니다. 제목이나 메모를 줄이세요.",
    'publishFile.pickFile': "먼저 파일을 선택하세요.",
    'publishFile.quote.wait': "지갑에서 구성 부분과 수수료를 계산할 때까지 기다리세요.",
    'publishFile.quote.failed': "지갑에서 구성 부분과 수수료를 계산할 수 없습니다. 파일을 다시 선택하세요.",
    'publishFile.noSigner': "이 네트워크에서 사용할 수 있는 서명 주소가 없습니다.",
    'publishFile.fileNameBadCharacters': "파일 이름에는 | 또는 ; 문자를 포함할 수 없습니다",
    'publishFile.titleBadCharacters': "제목에는 | 또는 ; 문자를 포함할 수 없습니다",
    'publishFile.memoBadCharacters': "메모에는 | 또는 ; 문자를 포함할 수 없습니다",
    'publishFile.signOnConfirm': "게시는 확인 화면에서 서명됩니다. 돌아가서 파일 게시를 다시 선택하세요.",
    'publishFile.failed': "게시하지 못했습니다.",
    'publishFile.publishAs.legend': "게시 방식",
    'publishFile.publishAs.help': "이 파일을 모두가 읽을 수 있게 할지, 소유한 토큰의 보유자만 읽도록 암호화할지 선택하세요.",
    'publishFile.publishAs.public': "공개",
    'publishFile.publishAs.publicDescription': "누구나 체인에서 바로 파일을 읽을 수 있습니다.",
    'publishFile.publishAs.gated': "암호화 및 토큰 접근 제한",
    'publishFile.publishAs.gatedDescription': "소유한 토큰의 보유자만 암호화된 파일의 잠금을 해제할 수 있습니다.",
    'publishFile.confirm.notice': "파일은 블록체인에 영구적으로 남으며 삭제할 수 없습니다.",
    'publishFile.done.title': "파일 게시됨",
    'publishFile.done.transaction': "거래",
    'publishFile.done.actionIndex': "작업 인덱스",
    'publishFile.done.hint': "확인되면 파일은 체인에 영구적으로 존재하며 누구나 읽을 수 있습니다. 토큰의 공식 작품으로 만들려면 해당 토큰 관리 페이지에서 작품 첨부를 사용하세요.",
    'publishFile.review.createUnsigned': "서명되지 않은 거래 만들기",
    'publishFile.review.signAndPublish': "서명 및 게시",
    'publishFile.review.from': "게시 주소",
    'publishFile.review.permanent': "영구적: 게시된 바이트는 온체인에 영원히 남으며 나중에 삭제하거나 수정할 수 없습니다.",
    'publishFile.previewAlt': "{name} 미리보기",
    'publishFile.previewAltFile': "파일 미리보기",
    'publishFile.from.networkHelp': "파일이 게시되는 체인입니다. 보내는 주소와 수수료는 이 네트워크에 있으며 파일 바이트가 이 네트워크의 거래에 저장됩니다.",
    'publishFile.from.addressHelp': "네트워크 수수료를 지불하고 파일 게시자로 기록되는 지갑 주소입니다.",
    'publishFile.titleField.help': "게시된 파일과 함께 온체인에 저장되는 짧은 레이블입니다.",
    'publishFile.fileField.label': "파일(최대 {cap})",
    'publishFile.fileField.help': "현재 제목과 메모를 포함하여 약 {cap}까지 가능합니다. 정확한 한도는 업로드마다 다릅니다. 이름과 제목이 짧을수록 파일 자체에 조금 더 많은 공간이 생깁니다.",
    'publishFile.fileField.helpEnvelope': "이 네트워크와 계정은 더 큰 한도를 가능하게 하는 간결한 Taproot 인코딩을 지원합니다. 파일이 더 작아지는 경우 자동으로 압축되므로 실제 온체인 크기는 여기에 표시된 크기보다 훨씬 작을 때가 많습니다.",
    'publishFile.fileField.helpLegacy': "파일이 더 작아지는 경우 자동으로 압축되므로 실제 온체인 크기는 파일 크기보다 작을 때가 많습니다.",
    'publishFile.details.type': "유형",
    'publishFile.details.size': "크기",
    'publishFile.details.bytes': "{bytes}",
    'publishFile.multipartFallback': "여러 부분 업로드를 계속할 수 없습니다. 다시 시도하거나 완료되지 않은 업로드를 사용하세요.",
    'publishFile.multipartStopped': "여러 부분 업로드를 계속할 수 없습니다.",
};

export default messages;
