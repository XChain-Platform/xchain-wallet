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
    'parallelComposer.title': "작업 대기열",
    'parallelComposer.summary': "{networks, plural, one {네트워크 #개에서} other {네트워크 #개에서}} {actions, plural, one {작업 #개} other {작업 #개}}",
    'parallelComposer.noRollback': "서로 다른 네트워크의 작업은 하나의 단위로 정산되지 않습니다. 개별 스왑만 함께 완료됩니다.",
    'parallelComposer.confirmNotice': "대기열의 각 작업은 독립적으로 서명되고 브로드캐스트됩니다. 나중 작업이 실패해도 이미 보낸 작업은 전송된 상태로 유지됩니다.",
    'parallelComposer.statusPrefix': "상태",
    'parallelComposer.rowStatusPrefix': "{row}행 상태",
    'parallelComposer.rowEmpty': "아직 작업 없음",
    'parallelComposer.fileLabel': "파일 내용",
    'parallelComposer.fileHelp': "이 FILE 작업에서 바이트를 게시할 파일을 선택하세요.",
    'parallelComposer.fileHint': "검토하거나 서명하려면 비어 있지 않은 파일이 필요합니다.",
    'parallelComposer.fileLoading': "{name} 불러오는 중…",
    'parallelComposer.fileSelected': "선택됨: {name}",
    'parallelComposer.fileFallbackName': "파일",
    'parallelComposer.fileRequired': "게시할 비어 있지 않은 파일을 선택하세요.",
    'parallelComposer.fileEmpty': "선택한 파일이 비어 있습니다. 비어 있지 않은 파일을 선택하세요.",
    'parallelComposer.fileUnreadable': "지갑에서 선택한 파일을 읽을 수 없습니다. 다시 선택하거나 다른 파일을 사용하세요.",
    'parallelComposer.fileReading': "선택한 파일을 모두 불러올 때까지 기다리세요.",
};

export default messages;
