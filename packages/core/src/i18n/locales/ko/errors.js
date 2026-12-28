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
    'offline.empty.title': "오프라인 상태입니다",
    'reachability.notice.offline': "오프라인 상태입니다. 일부 정보는 최신 정보가 아닐 수 있습니다.",

    'loading.opening': "지갑 여는 중",
    'loading.failure.title': "지갑을 사용할 수 없음",
    'loading.error.body': "지갑 데이터는 안전하며 변경되지 않았습니다. 다시 시도하거나 앱을 다시 시작하세요.",

    'routeNotFound.title': "페이지를 찾을 수 없음",
    'routeNotFound.emptyTitle': "해당 페이지는 여기에 없습니다",
    'routeNotFound.body': "이 페이지는 존재하지 않거나 더 이상 사용할 수 없습니다.",

    'vaultUnavailable.title': "지갑을 열 수 없습니다",
    'vaultUnavailable.locked.body':
        "지갑이 아직 이 기기에 저장되어 있지만 기기 자체를 잠금 해제할 때까지 기기의 보안 저장소가 잠겨 있기 때문에 읽을 수 없습니다.",
    'vaultUnavailable.corrupt.body':
        "지갑이 아직 이 기기에 저장되어 있지만 저장된 지갑 파일이 손상되어 읽을 수 없으며 다시 시도해도 복구되지 않습니다.",
    'vaultUnavailable.unavailable.body':
        "지갑이 아직 이 기기에 저장되어 있지만 기기의 보안 저장소에 접근할 수 없어 읽을 수 없습니다. 이는 일반적으로 일시적입니다.",
    'vaultUnavailable.evicted.body':
        "지갑의 암호화된 데이터는 브라우저가 이를 제거했기 때문에 더 이상 이 브라우저에 저장되지 않습니다. 지갑은 이를 제거하지 않았습니다. 저장 공간이 부족할 때, 종료 시 지우기 또는 개인정보 보호 설정이 켜져 있을 때, 정리 도구가 실행될 때 브라우저는 사이트 데이터를 지울 수 있으며, Safari는 방문 없이 7일 후에 사이트 데이터를 지웁니다. 이런 일이 다시 발생하지 않도록 지갑 앱을 설치하거나 이 사이트를 홈 화면에 추가하세요.",
    'vaultUnavailable.recoverySafe': "복구 문구에는 여전히 모든 것이 포함되어 있습니다.",
    'vaultUnavailable.blockchainSafe':
        "코인은 이 앱이 아니라 블록체인에 있습니다. 여기에 저장된 내용은 복사본일 뿐이며 복구 문구로 이 기기나 다른 기기에서 복원할 수 있습니다.",

    'vaultUnavailable.actions.label': "복구 조치",
    'vaultUnavailable.actions.retry.title': "다시 시도하세요",
    'vaultUnavailable.actions.retry.description': "이 기기에서 지갑을 다시 엽니다",
    'vaultUnavailable.actions.restore.title': "복구 문구 또는 백업에서 복원",
    'vaultUnavailable.actions.restore.description': "읽을 수 없는 데이터를 삭제한 후 지갑을 다시 가져오세요.",
    'vaultUnavailable.actions.reset.title': "이 지갑 재설정",
    'vaultUnavailable.actions.reset.description': "재설정을 완료한 후 지갑을 다시 가져오세요.",
    'vaultUnavailable.wipeWarning':
        "복구 문구나 암호화된 백업 파일이 없으면 이 작업을 수행하지 마세요.",
    'vaultUnavailable.wipeConfirm': "확인하려면 WIPE를 입력하세요.",
    'vaultUnavailable.removeDamagedDataRegion': "손상된 지갑 데이터 삭제",
    'vaultUnavailable.removeDamagedDataBody':
        "이 기기에서 손상된 지갑 데이터를 삭제하여 지갑을 다시 가져올 수 있게 합니다. 블록체인에서는 아무것도 바뀌지 않습니다. 복구 문구가 없으면 이 작업을 되돌릴 수 없습니다.",
    'vaultUnavailable.removeDamagedDataAction': "손상된 데이터 삭제",
    'vaultUnavailable.removeDamagedDataFailed':
        "손상된 지갑 데이터를 삭제할 수 없습니다. 다시 시도하거나 앱을 다시 시작한 후 한 번 더 시도하세요.",
    'vaultUnavailable.clearOldWalletRegion': "이전 지갑에 남은 데이터 지우기",
    'vaultUnavailable.clearOldWalletBody':
        "이 기기에서 이전 지갑의 남은 기록을 지워 복구 문구로 지갑을 다시 가져올 수 있게 합니다. 블록체인에서는 아무것도 바뀌지 않습니다. 데이터가 돌아오는지 먼저 확인하려면 ‘다시 시도하세요’를 사용하세요.",
    'vaultUnavailable.clearOldWalletAction': "지우고 처음부터 다시 시작",
    'vaultUnavailable.clearOldWalletFailed':
        "이전 지갑 데이터를 지울 수 없습니다. 다시 시도하거나 앱을 다시 시작한 후 한 번 더 시도하세요.",

    'vaultUnavailable.incomplete.title': "이 지갑의 데이터가 불완전합니다",
    'vaultUnavailable.incomplete.body':
        "이 기기에 저장된 지갑의 일부가 사라져서 열 수 없으며, 남은 지갑 위에는 새 지갑을 설정할 수 없습니다. 도중에 중지된 재설정은 이렇게 남습니다.",
    'vaultUnavailable.incomplete.nextStep':
        "이 지갑을 재설정한 다음 복구 문구나 암호화된 백업에서 복원하세요.",
    'vaultUnavailable.incomplete.reset': "이 지갑 재설정",
    'vaultUnavailable.incomplete.region': "이 지갑에 남은 것을 지우세요",
    'vaultUnavailable.incomplete.note':
        "이렇게 하면 이 기기의 지갑에 남아 있는 내용이 삭제되어 복구 문구나 암호화된 백업에서 복원할 수 있습니다. 블록체인에서는 아무것도 바뀌지 않습니다.",
    'vaultUnavailable.incomplete.failed':
        "이 지갑을 재설정할 수 없습니다. 다시 시도하거나 앱을 다시 시작한 후 다시 시도해 보세요.",
    'encoder.trackerNotReady':
        '사용 가능한 잔액을 추적하는 서비스가 아직 최신 상태를 따라잡는 중입니다. 이 지연은 저희 쪽 문제이며 지갑이나 주소의 문제가 아닙니다. 서명되거나 전송된 것은 없으며, 사용된 금액도 없습니다. 잠시 기다린 후 다시 시도하세요.',
    'encoder.trackerCatchingUp':
        '사용 가능한 잔액을 추적하는 서비스가 아직 최신 상태를 따라잡는 중입니다. 이 지연은 저희 쪽 문제이며 지갑이나 주소의 문제가 아닙니다. 잠시 기다린 후 다시 시도하세요.',
};

export default messages;
