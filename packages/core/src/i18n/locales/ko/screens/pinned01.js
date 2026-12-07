// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': '{row}행: {action} 작업은 {chain}에서 사용할 수 없습니다.',
    'screen.ParallelComposer.actionUnavailableInBuild': '{row}행: {action} 작업은 이 빌드에서 사용할 수 없습니다.',
    'screen.ParallelComposer.backToComposer': '작성기로 돌아가기',
    'screen.ParallelComposer.batchStepUnavailableInBuild': '{row}행: BATCH 단계는 이 빌드에서 사용할 수 없습니다.',
    'screen.ParallelComposer.noRollbackLabel': '롤백 불가:',
    'screen.ParallelComposer.rawActionHelp': '이 행에서 보내는 원시 작업입니다. 각 행은 별도의 트랜잭션이며 차례로 서명되고 브로드캐스트됩니다. 대기열은 원자적이지 않으므로 이후 실패가 이전 트랜잭션을 되돌리지 않습니다.',
    'screen.ParallelComposer.resumePartWay': '이전 실행이 도중에 중지되었습니다. {sent}{sent, plural, one {개 행은 이미 브로드캐스트되어} other {개 행은 이미 브로드캐스트되어}} 다시 전송되지 않습니다. {unsent}{unsent, plural, one {개 행은 아직 전송되지 않았습니다} other {개 행은 아직 전송되지 않았습니다}}.',
    'screen.ParallelComposer.rowTitle': '{row}행',
    'screen.SweepForm.invalidAddress': '유효한 {chainName} 주소가 아닙니다. 오타가 있는지 확인하세요.',
    'screen.SweepForm.memoInvalidCharacters': '메모에는 "|" 또는 ";"를 포함할 수 없습니다.',
    'screen.SweepForm.recoverKeysFailed': '잠금 해제 키를 복구할 수 없습니다. 연결을 확인하고 다시 시도하세요.',
    'screen.SweepForm.sweepDetails': '스윕 세부 정보',
    'screen.AdvancedActionsForm.signerModeUnavailable': '이 지갑은 서명자 모드이므로 고급 액션을 사용할 수 없습니다. 읽기 전용 지갑의 서명되지 않은 거래에 서명하려면 거래 서명을 사용하세요. 지갑 모드는 지갑 세부 정보에 표시됩니다.',
};

export default messages;
