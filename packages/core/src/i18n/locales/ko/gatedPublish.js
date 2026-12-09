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

    'gatedPublish.title': "접근 제한 콘텐츠 · {tick}",
    'gatedPublish.watcherSavedKey':
        "팩 키는 이 지갑에 저장됩니다. 이 지갑의 거래에 서명하는 휴대전화에서 거래에 서명한 다음, 네트워크로 전송할 수 있는 지갑에서 브로드캐스트하세요.",
    'gatedPublish.queuedWhat': "접근 제한 파일 게시",
    'gatedPublish.success': "암호화된 파일이 게시되었습니다.",
    'gatedPublish.transaction': "거래:",
    'gatedPublish.packKeyHash': "팩 키 해시:",
    'gatedPublish.successHint.beforeToken':
        "복호화 키는 이 지갑에 저장되며 자신의 주소로 암호화된 온체인으로 기록됩니다. 누구든지",
    'gatedPublish.successHint.afterToken':
        "을(를) 일반 전송으로 받으면 키도 자동으로 받습니다. 함께 잠금 해제되는 파일을 더 추가하려면 다시 게시하고 이 팩을 선택하세요.",
    'gatedPublish.pack.new': "새 팩(새 키)",
    'gatedPublish.previewAlt': "{file} 미리보기",
    'gatedPublish.fileMetadata': "{name} · {bytes} · {type}",
    'gatedPublish.pack': "팩",
    'gatedPublish.unlockThreshold': "잠금 해제 기준",
    'gatedPublish.permanentHint':
        "영구 저장됩니다. 암호화된 파일은 체인에 계속 남고 나중에 접근 제한을 없앨 수 없으며, 키만 다시 공유할 수 있습니다. 한 거래에서 파일을 게시하고 키의 복구 사본도 기록하므로 키 없이 기다리는 시간은 없습니다.",
    'gatedPublish.watcherHint':
        "다른 휴대전화가 이 지갑의 거래에 서명합니다. 여기에서는 서명할 거래를 준비하며, 팩 키는 어떤 경우에도 이 지갑에 남습니다.",
    'gatedPublish.gatedContent': "제한 콘텐츠",
    'gatedPublish.fromHelp':
        "이 토큰의 현재 소유자만이 이에 대한 제한 파일을 게시할 수 있습니다.",
    'gatedPublish.tokens.noneTitle': "소유한 토큰 없음",
    'gatedPublish.tokens.noneBody':
        "소유한 토큰에 대해서만 보유자용 접근 제한 파일을 게시할 수 있습니다.",
    'gatedPublish.tokens.lookupFailed':
        "소유한 모든 토큰을 조회할 수 없습니다. 현재 게이트 토큰은 계속 사용할 수 있습니다.",
    'gatedPublish.tokens.lookupPartial':
        "일부 토큰 소유권 확인에 실패했습니다. 토큰 목록이 불완전할 수 있습니다.",
    'gatedPublish.formHint.beforeToken': "다음 토큰을 보유한 사람만 읽을 수 있는 파일을 게시하세요:",
    'gatedPublish.formHint.afterToken':
        ". 파일은 네트워크에 접근하기 전에 암호화됩니다. 키는 토큰을 정상적으로 보낼 때마다 자동으로 이동합니다.",
    'gatedPublish.fileLimit': "파일(최대 {bytes})",
    'gatedPublish.fileToPublish': "게시할 파일",
    'gatedPublish.titleField': "제목",
    'gatedPublish.titleHelp':
        "토큰 보유자가 암호화된 파일과 함께 볼 수 있는 선택적 제목을 추가하세요.",
    'gatedPublish.noThreshold': "임계값 없음",
    'gatedPublish.thresholdHint':
        "보유자는 잠금 해제 키를 받으려면 전송 후 최소 이만큼의 {tick}을(를) 보유해야 합니다. 이는 복사 방지가 아닌 최초 액세스 잠금입니다. 나중에 보유량이 줄어도 키를 받은 사람은 계속 키를 보유합니다.",
    'gatedPublish.pack.add': "팩에 추가",
    'gatedPublish.pack.unlockTogether': "(이 팩의 파일은 함께 잠금 해제됩니다)",
    'gatedPublish.pack.loading': "재사용 가능한 팩 로드 중…",
    'gatedPublish.pack.empty':
        "하나의 팩으로 게시된 파일은 단일 키를 공유하고 함께 잠금 해제됩니다.",
    'gatedPublish.noAddress': "이 지갑의 어떤 주소도 이 네트워크의 {tick}에 대해 게시할 수 없습니다.",
    'gatedPublish.sectionFile': "파일",
    'gatedPublish.sectionAccess': "액세스",
    'gatedPublish.confirmNotice':
        "암호화된 파일은 영원히 블록체인에 유지되며 {tick} 보유자만이 잠금을 해제할 수 있습니다.",
    'gatedPublish.tokenHelp':
        "보유자가 이 파일을 잠금 해제할 수 있는 토큰입니다. 내가 소유한 토큰만 표시됩니다.",
    'gatedPublish.tokens.pickToken': "보유자가 이 파일을 잠금 해제할 수 있는 토큰을 선택하세요.",
    'gatedPublish.tokens.noneSummary': "접근 제한",
    'gatedPublish.tokens.lookingUp': "소유한 토큰을 찾는 중…",
    'gatedPublish.tokens.lookupUnavailable': "이 지갑은 제한 게시를 위한 토큰을 조회할 수 없습니다.",
    'gatedPublish.tokens.lookupFailedNoToken':
        "제한 게시를 위한 토큰을 조회할 수 없습니다. 연결을 확인하고 이 화면을 다시 열어보세요.",
    'gatedPublish.tokens.noneToGate':
        "토큰 소유자만 이에 대한 제한 파일을 게시할 수 있으므로 먼저 토큰을 만든 다음 토큰 보유자를 위한 제한 콘텐츠를 게시하세요.",
    'gatedPublish.formHint.noToken':
        "선택한 토큰 보유자만 읽을 수 있는 파일을 게시하세요. 파일은 네트워크에 접근하기 전에 암호화됩니다. 키는 토큰을 정상적으로 보낼 때마다 자동으로 이동합니다.",
    'gatedPublish.carriedTooLarge':
        "이 파일은 {bytes}입니다. 암호화된 파일은 이 제목과 메모가 포함된 최대 {max}까지 가능합니다. 더 작은 파일을 선택하거나 공개로 게시하세요.",
    'gatedPublish.networkHelp': "파일이 게시되는 네트워크입니다. 토큰으로 접근을 제한한 파일은 해당 토큰의 네트워크에 게시됩니다.",
    'gatedPublish.multipartFallback': "멀티파트 업로드를 계속할 수 없습니다.",
    'gatedPublish.multipartFailure.fileBytesAmbiguous':
        "업로드는 두 가지 형식으로 파일을 받았습니다. 파일을 다시 선택하세요.",
    'gatedPublish.multipartFailure.fileRawDataTooLarge':
        "이 파일은 너무 커서 한 번의 거래로 보낼 수 없습니다.",
    'gatedPublish.multipartFailure.fileSourceAmbiguous':
        "업로드에는 두 개의 파일 소스가 수신되었습니다. 파일을 다시 선택하세요.",
    'gatedPublish.multipartFailure.fileRefResolverMissing':
        "이 지갑은 다중 부분 업로드를 위해 선택한 파일을 열 수 없습니다.",
    'gatedPublish.multipartFailure.fileRefMissing':
        "선택한 파일을 더 이상 사용할 수 없습니다. 다시 선택하세요.",
    'gatedPublish.multipartFailure.fileMultipartSizesInvalid':
        "이 네트워크는 멀티파트 업로드를 예측할 수 없습니다.",
    'gatedPublish.multipartFailure.fileUploadNotFound':
        "이 업로드는 더 이상 저장되지 않습니다.",
    'gatedPublish.multipartFailure.fileUploadWalletMismatch':
        "이 업로드를 시작한 지갑으로 전환하세요.",
    'gatedPublish.multipartFailure.gateIvInvalid':
        "암호화된 파일을 준비할 수 없습니다. 파일을 다시 선택하세요.",
    'gatedPublish.multipartFailure.gatedBytesTooLarge':
        "이 암호화된 파일은 여러 부분으로 업로드하기에는 너무 큽니다.",
    'gatedPublish.multipartFailure.originalBytesTooLarge':
        "이 파일은 여러 부분으로 업로드하기에는 너무 큽니다.",
    'gatedPublish.multipartFailure.tooManyParts':
        "이 파일에는 업로드 부분이 너무 많이 필요합니다.",
    'gatedPublish.multipartFailure.emptyFile':
        "비어 있지 않은 파일을 선택하세요.",
    'gatedPublish.multipartFailure.storedBytesTooLarge':
        "여러 부분으로 업로드하기에는 준비된 파일이 너무 큽니다.",
    'gatedPublish.multipartFailure.partSourceReadInvalid':
        "선택한 파일을 읽을 수 없습니다. 다시 선택하세요.",
    'gatedPublish.multipartFailure.streamGatedUnsupported':
        "이 암호화된 파일은 선택한 업로드 방법을 사용할 수 없습니다.",
    'gatedPublish.multipartFailure.deflateFailed':
        "파일을 압축하여 업로드할 수 없습니다.",
    'gatedPublish.multipartFailure.partDigestChanged':
        "선택한 파일이 업로드 중에 변경되었습니다. 다시 선택하세요.",
};

export default messages;
